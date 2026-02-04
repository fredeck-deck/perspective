import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { AnthropicService } from '../anthropic/anthropic.service';
import { OpenAIService } from '../openai/openai.service';
import { GoogleService } from '../google/google.service';
import {
  SUPERVISOR_SYSTEM_PROMPT,
  SUPERVISOR_MODEL_ENV,
  DEFAULT_SUPERVISOR_MODEL,
} from './supervisor.constants';
import {
  MessageContentBlock,
  MessageContentType,
  TextContentBlock,
} from '@bytebot/shared';
import { Message, Role, TaskStatus } from '@prisma/client';

export interface InstanceInfo {
  id: number;
  baseUrl: string;
  agentUrl: string;
  status: 'online' | 'offline' | 'unknown';
  lastSeen?: Date;
  currentTask?: TaskInfo;
}

export interface TaskInfo {
  id: string;
  description: string;
  status: TaskStatus;
  createdAt: Date;
  failureCount: number;
  needsHelp: boolean;
  lastActivity?: Date;
}

export interface SupervisorGuidance {
  taskId: string;
  instanceId: number;
  guidance: string;
  timestamp: Date;
}

@Injectable()
export class SupervisorService implements OnModuleInit {
  private readonly logger = new Logger(SupervisorService.name);
  private instances: Map<number, InstanceInfo> = new Map();
  private guidanceHistory: SupervisorGuidance[] = [];
  private isEnabled: boolean = false;
  private readonly supervisorModel: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly anthropicService: AnthropicService,
    private readonly openaiService: OpenAIService,
    private readonly googleService: GoogleService,
  ) {
    this.supervisorModel = this.configService.get<string>(SUPERVISOR_MODEL_ENV) || DEFAULT_SUPERVISOR_MODEL;
    const provider = this.getProviderFromModel(this.supervisorModel);
    this.logger.log(`SupervisorService initialized with model: ${this.supervisorModel} (provider: ${provider})`);
  }

  /**
   * Determine the provider based on model name
   */
  private getProviderFromModel(model: string): 'anthropic' | 'openai' | 'google' {
    if (model.startsWith('claude')) return 'anthropic';
    if (model.startsWith('gpt') || model.startsWith('o1') || model.startsWith('o3')) return 'openai';
    if (model.startsWith('gemini')) return 'google';
    // Default to anthropic for unknown models (supervisor typically needs high capability)
    return 'anthropic';
  }

  /**
   * Get the appropriate service for the configured model
   */
  private getServiceForModel() {
    const provider = this.getProviderFromModel(this.supervisorModel);
    switch (provider) {
      case 'anthropic':
        return this.anthropicService;
      case 'openai':
        return this.openaiService;
      case 'google':
        return this.googleService;
      default:
        return this.anthropicService;
    }
  }

  onModuleInit() {
    this.initializeInstances();
  }

  /**
   * Initialize instance configurations from environment
   */
  private initializeInstances(): void {
    const instancesConfig = this.configService.get<string>('SUPERVISOR_INSTANCES');

    if (!instancesConfig) {
      // Default to discovering instances on standard ports
      this.logger.log('No SUPERVISOR_INSTANCES configured, using default discovery');
      this.discoverDefaultInstances();
      return;
    }

    try {
      const instances = JSON.parse(instancesConfig);
      for (const instance of instances) {
        this.instances.set(instance.id, {
          id: instance.id,
          baseUrl: instance.baseUrl,
          agentUrl: instance.agentUrl,
          status: 'unknown',
        });
      }
      this.isEnabled = true;
      this.logger.log(`Supervisor configured with ${this.instances.size} instances`);
    } catch (error) {
      this.logger.error('Failed to parse SUPERVISOR_INSTANCES configuration', error);
    }
  }

  /**
   * Discover instances on default ports
   */
  private discoverDefaultInstances(): void {
    // Standard port pattern: instance N uses port (N*10000 + 9990)
    const instancePorts = [
      { id: 1, port: 19991 },
      { id: 2, port: 29991 },
      { id: 3, port: 39991 },
      { id: 4, port: 49991 },
      { id: 5, port: 59991 },
    ];

    for (const { id, port } of instancePorts) {
      this.instances.set(id, {
        id,
        baseUrl: `http://localhost:${port - 1}`,
        agentUrl: `http://localhost:${port}`,
        status: 'unknown',
      });
    }

    this.isEnabled = this.instances.size > 1;
    this.logger.log(`Supervisor discovered ${this.instances.size} potential instances`);
  }

  /**
   * Check health and status of all instances
   */
  @Cron(CronExpression.EVERY_10_SECONDS)
  async monitorInstances(): Promise<void> {
    if (!this.isEnabled) return;

    this.logger.debug('Monitoring instances...');

    for (const [id, instance] of this.instances) {
      try {
        const response = await fetch(`${instance.agentUrl}/tasks?limit=1&statuses=RUNNING,NEEDS_HELP`, {
          signal: AbortSignal.timeout(5000),
        });

        if (response.ok) {
          const data = await response.json();
          instance.status = 'online';
          instance.lastSeen = new Date();

          if (data.tasks && data.tasks.length > 0) {
            const task = data.tasks[0];
            instance.currentTask = {
              id: task.id,
              description: task.description,
              status: task.status,
              createdAt: new Date(task.createdAt),
              failureCount: 0,
              needsHelp: task.status === TaskStatus.NEEDS_HELP,
              lastActivity: new Date(task.updatedAt),
            };

            // Check if task needs supervisor intervention
            if (task.status === TaskStatus.NEEDS_HELP) {
              await this.handleTaskNeedsHelp(instance, task);
            }
          } else {
            instance.currentTask = undefined;
          }
        } else {
          instance.status = 'offline';
        }
      } catch (error) {
        instance.status = 'offline';
        this.logger.debug(`Instance ${id} is offline or unreachable`);
      }
    }
  }

  /**
   * Handle a task that needs help
   */
  private async handleTaskNeedsHelp(
    instance: InstanceInfo,
    task: any,
  ): Promise<void> {
    // Check if we've already provided guidance recently
    const recentGuidance = this.guidanceHistory.find(
      (g) =>
        g.taskId === task.id &&
        g.instanceId === instance.id &&
        Date.now() - g.timestamp.getTime() < 60000, // Within last minute
    );

    if (recentGuidance) {
      this.logger.debug(`Already provided guidance for task ${task.id} recently`);
      return;
    }

    this.logger.log(`Task ${task.id} on instance ${instance.id} needs help`);

    try {
      // Fetch task messages for context
      const messagesResponse = await fetch(
        `${instance.agentUrl}/tasks/${task.id}/messages?limit=20`,
        { signal: AbortSignal.timeout(10000) },
      );

      if (!messagesResponse.ok) {
        this.logger.warn(`Failed to fetch messages for task ${task.id}`);
        return;
      }

      const messages = await messagesResponse.json();
      const guidance = await this.generateSupervisorGuidance(task, messages);

      // Send guidance to the instance
      await this.sendGuidanceToInstance(instance, task.id, guidance);

      // Record guidance in history
      this.guidanceHistory.push({
        taskId: task.id,
        instanceId: instance.id,
        guidance,
        timestamp: new Date(),
      });

      // Cleanup old guidance history (keep last 100)
      if (this.guidanceHistory.length > 100) {
        this.guidanceHistory = this.guidanceHistory.slice(-100);
      }
    } catch (error) {
      this.logger.error(
        `Failed to provide guidance for task ${task.id}: ${error.message}`,
      );
    }
  }

  /**
   * Generate supervisor guidance for a struggling task
   */
  async generateSupervisorGuidance(
    task: any,
    messages: any[],
  ): Promise<string> {
    const provider = this.getProviderFromModel(this.supervisorModel);
    this.logger.log(`Generating supervisor guidance for task ${task.id} using ${this.supervisorModel} (${provider})`);

    // Build context for supervisor
    const contextMessages = this.buildSupervisorContext(task, messages);

    try {
      const service = this.getServiceForModel();
      const response = await service.generateMessage(
        SUPERVISOR_SYSTEM_PROMPT,
        contextMessages,
        this.supervisorModel,
        false, // No tools for supervisor
      );

      const textBlocks = response.contentBlocks.filter(
        (block) => block.type === MessageContentType.Text,
      ) as TextContentBlock[];

      return textBlocks.map((block) => block.text).join('\n\n');
    } catch (error) {
      this.logger.error(`Failed to generate supervisor guidance: ${error.message}`);
      return 'The supervisor was unable to provide guidance. Please try a different approach or wait for manual assistance.';
    }
  }

  /**
   * Build context messages for supervisor
   */
  private buildSupervisorContext(task: any, messages: any[]): Message[] {
    const contextContent: MessageContentBlock[] = [];

    // Task overview
    contextContent.push({
      type: MessageContentType.Text,
      text: `## Task Overview\n**ID:** ${task.id}\n**Description:** ${task.description}\n**Status:** ${task.status}\n**Created:** ${task.createdAt}`,
    } as TextContentBlock);

    // Recent message history
    const recentMessages = messages.slice(-15);
    let messageHistory = '## Recent Activity\n';

    for (const msg of recentMessages) {
      const content = msg.content as MessageContentBlock[];
      for (const block of content) {
        if (block.type === MessageContentType.Text) {
          const text = (block as TextContentBlock).text;
          const truncated = text.length > 300 ? text.substring(0, 300) + '...' : text;
          messageHistory += `\n[${msg.role}]: ${truncated}`;
        } else if (block.type === MessageContentType.ToolUse) {
          messageHistory += `\n[${msg.role}]: Used tool: ${(block as any).name}`;
        } else if (block.type === MessageContentType.ToolResult) {
          const isError = (block as any).is_error;
          messageHistory += `\n[System]: Tool result ${isError ? '(ERROR)' : ''}`;
        }
      }
    }

    contextContent.push({
      type: MessageContentType.Text,
      text: messageHistory,
    } as TextContentBlock);

    // Request for guidance
    contextContent.push({
      type: MessageContentType.Text,
      text: `## Supervisor Task\nThe agent working on this task has requested help. Analyze the situation and provide specific guidance to help them proceed. What should they try next?`,
    } as TextContentBlock);

    return [
      {
        id: 'supervisor-context',
        createdAt: new Date(),
        updatedAt: new Date(),
        taskId: task.id,
        summaryId: null,
        role: Role.USER,
        content: contextContent,
      },
    ] as Message[];
  }

  /**
   * Send guidance to an instance
   */
  private async sendGuidanceToInstance(
    instance: InstanceInfo,
    taskId: string,
    guidance: string,
  ): Promise<void> {
    try {
      const response = await fetch(
        `${instance.agentUrl}/tasks/${taskId}/messages`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: `**[Supervisor Guidance]**\n\n${guidance}\n\n---\n*This guidance was automatically generated by the supervisor agent. You may resume the task to continue with the suggested approach.*`,
          }),
          signal: AbortSignal.timeout(10000),
        },
      );

      if (response.ok) {
        this.logger.log(`Guidance sent to task ${taskId} on instance ${instance.id}`);
      } else {
        this.logger.warn(`Failed to send guidance to task ${taskId}: ${response.status}`);
      }
    } catch (error) {
      this.logger.error(`Error sending guidance to instance ${instance.id}: ${error.message}`);
    }
  }

  /**
   * Get current status of all instances
   */
  getInstancesStatus(): InstanceInfo[] {
    return Array.from(this.instances.values());
  }

  /**
   * Get recent guidance history
   */
  getGuidanceHistory(limit: number = 20): SupervisorGuidance[] {
    return this.guidanceHistory.slice(-limit);
  }

  /**
   * Manually trigger help for a specific task
   */
  async requestSupervisorHelp(
    instanceId: number,
    taskId: string,
  ): Promise<string> {
    const instance = this.instances.get(instanceId);
    if (!instance) {
      throw new Error(`Instance ${instanceId} not found`);
    }

    try {
      const messagesResponse = await fetch(
        `${instance.agentUrl}/tasks/${taskId}/messages?limit=20`,
        { signal: AbortSignal.timeout(10000) },
      );

      if (!messagesResponse.ok) {
        throw new Error('Failed to fetch task messages');
      }

      const messages = await messagesResponse.json();
      const taskResponse = await fetch(`${instance.agentUrl}/tasks/${taskId}`, {
        signal: AbortSignal.timeout(5000),
      });

      if (!taskResponse.ok) {
        throw new Error('Failed to fetch task details');
      }

      const task = await taskResponse.json();
      const guidance = await this.generateSupervisorGuidance(task, messages);

      await this.sendGuidanceToInstance(instance, taskId, guidance);

      return guidance;
    } catch (error) {
      this.logger.error(`Manual supervisor help failed: ${error.message}`);
      throw error;
    }
  }

  /**
   * Enable or disable supervisor
   */
  setEnabled(enabled: boolean): void {
    this.isEnabled = enabled;
    this.logger.log(`Supervisor ${enabled ? 'enabled' : 'disabled'}`);
  }

  /**
   * Check if supervisor is enabled
   */
  isRunning(): boolean {
    return this.isEnabled;
  }
}
