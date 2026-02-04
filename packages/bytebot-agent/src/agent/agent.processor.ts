import { TasksService } from '../tasks/tasks.service';
import { MessagesService } from '../messages/messages.service';
import { Injectable, Logger } from '@nestjs/common';
import {
  Message,
  Role,
  Task,
  TaskPriority,
  TaskStatus,
  TaskType,
} from '@prisma/client';
import { AnthropicService } from '../anthropic/anthropic.service';
import {
  isComputerToolUseContentBlock,
  isSetTaskStatusToolUseBlock,
  isCreateTaskToolUseBlock,
  isReportRecaptchaScoreToolUseBlock,
  SetTaskStatusToolUseBlock,
  ImageContentBlock,
  MessageContentBlock,
  MessageContentType,
  ToolResultContentBlock,
  TextContentBlock,
  isTextContentBlock,
  isImageContentBlock,
} from '@bytebot/shared';
import { InputCaptureService } from './input-capture.service';
import { OnEvent } from '@nestjs/event-emitter';
import { OpenAIService } from '../openai/openai.service';
import { GoogleService } from '../google/google.service';
import {
  BytebotAgentModel,
  BytebotAgentService,
  BytebotAgentResponse,
} from './agent.types';
import {
  AGENT_SYSTEM_PROMPT,
  SUMMARIZATION_SYSTEM_PROMPT,
} from './agent.constants';
import { SummariesService } from '../summaries/summaries.service';
import { handleComputerToolUse } from './agent.computer-use';
import { ProxyService } from '../proxy/proxy.service';
import { RecaptchaService } from '../recaptcha/recaptcha.service';
import { PeerHelpService } from '../peer-help/peer-help.service';
import { SupervisorService } from '../supervisor/supervisor.service';

// Thresholds for automatic help triggering
const PEER_HELP_THRESHOLD = 3; // Trigger peer help after 3 consecutive errors
const SUPERVISOR_THRESHOLD = 2; // Escalate to supervisor after 2 peer help attempts
const ERROR_WINDOW_SIZE = 5; // Check last N iterations for errors

interface TaskHelpState {
  consecutiveErrors: number;
  peerHelpAttempts: number;
  supervisorHelpAttempts: number;
  lastPeerHelpIteration: number;
  recentToolErrors: string[];
}

@Injectable()
export class AgentProcessor {
  private readonly logger = new Logger(AgentProcessor.name);
  private currentTaskId: string | null = null;
  private isProcessing = false;
  private abortController: AbortController | null = null;
  private services: Record<string, BytebotAgentService> = {};
  private taskHelpStates: Map<string, TaskHelpState> = new Map();
  private iterationCount: Map<string, number> = new Map();

  constructor(
    private readonly tasksService: TasksService,
    private readonly messagesService: MessagesService,
    private readonly summariesService: SummariesService,
    private readonly anthropicService: AnthropicService,
    private readonly openaiService: OpenAIService,
    private readonly googleService: GoogleService,
    private readonly proxyService: ProxyService,
    private readonly inputCaptureService: InputCaptureService,
    private readonly recaptchaService: RecaptchaService,
    private readonly peerHelpService: PeerHelpService,
    private readonly supervisorService: SupervisorService,
  ) {
    this.services = {
      anthropic: this.anthropicService,
      openai: this.openaiService,
      google: this.googleService,
      proxy: this.proxyService,
    };
    this.logger.log('AgentProcessor initialized');
  }

  /**
   * Get or initialize help state for a task
   */
  private getHelpState(taskId: string): TaskHelpState {
    if (!this.taskHelpStates.has(taskId)) {
      this.taskHelpStates.set(taskId, {
        consecutiveErrors: 0,
        peerHelpAttempts: 0,
        supervisorHelpAttempts: 0,
        lastPeerHelpIteration: -10,
        recentToolErrors: [],
      });
    }
    return this.taskHelpStates.get(taskId)!;
  }

  /**
   * Reset help state for a task (called on successful completion)
   */
  private resetHelpState(taskId: string): void {
    this.taskHelpStates.delete(taskId);
    this.iterationCount.delete(taskId);
  }

  /**
   * Check if the processor is currently processing a task
   */
  isRunning(): boolean {
    return this.isProcessing;
  }

  /**
   * Get the current task ID being processed
   */
  getCurrentTaskId(): string | null {
    return this.currentTaskId;
  }

  @OnEvent('task.takeover')
  handleTaskTakeover({ taskId }: { taskId: string }) {
    this.logger.log(`Task takeover event received for task ID: ${taskId}`);

    // If the agent is still processing this task, abort any in-flight operations
    if (this.currentTaskId === taskId && this.isProcessing) {
      this.abortController?.abort();
    }

    // Always start capturing user input so that emitted actions are received
    this.inputCaptureService.start(taskId);
  }

  @OnEvent('task.resume')
  handleTaskResume({ taskId }: { taskId: string }) {
    if (this.currentTaskId === taskId && this.isProcessing) {
      this.logger.log(`Task resume event received for task ID: ${taskId}`);
      this.abortController = new AbortController();

      void this.runIteration(taskId);
    }
  }

  @OnEvent('task.cancel')
  async handleTaskCancel({ taskId }: { taskId: string }) {
    this.logger.log(`Task cancel event received for task ID: ${taskId}`);

    await this.stopProcessing();
  }

  processTask(taskId: string) {
    this.logger.log(`Starting processing for task ID: ${taskId}`);

    if (this.isProcessing) {
      this.logger.warn('AgentProcessor is already processing another task');
      return;
    }

    this.isProcessing = true;
    this.currentTaskId = taskId;
    this.abortController = new AbortController();

    // Initialize help state and iteration counter
    this.getHelpState(taskId);
    this.iterationCount.set(taskId, 0);
    this.peerHelpService.resetForNewTask();

    // Kick off the first iteration without blocking the caller
    void this.runIteration(taskId);
  }

  /**
   * Runs a single iteration of task processing and schedules the next
   * iteration via setImmediate while the task remains RUNNING.
   */
  private async runIteration(taskId: string): Promise<void> {
    if (!this.isProcessing) {
      return;
    }

    try {
      const task: Task = await this.tasksService.findById(taskId);

      if (task.status !== TaskStatus.RUNNING) {
        this.logger.log(
          `Task processing completed for task ID: ${taskId} with status: ${task.status}`,
        );
        this.isProcessing = false;
        this.currentTaskId = null;
        return;
      }

      this.logger.log(`Processing iteration for task ID: ${taskId}`);

      // Refresh abort controller for this iteration to avoid accumulating
      // "abort" listeners on a single AbortSignal across iterations.
      this.abortController = new AbortController();

      const latestSummary = await this.summariesService.findLatest(taskId);
      const unsummarizedMessages =
        await this.messagesService.findUnsummarized(taskId);
      const messages = [
        ...(latestSummary
          ? [
              {
                id: '',
                createdAt: new Date(),
                updatedAt: new Date(),
                taskId,
                summaryId: null,
                role: Role.USER,
                content: [
                  {
                    type: MessageContentType.Text,
                    text: latestSummary.content,
                  },
                ],
              },
            ]
          : []),
        ...unsummarizedMessages,
      ];
      this.logger.debug(
        `Sending ${messages.length} messages to LLM for processing`,
      );

      const model = task.model as unknown as BytebotAgentModel;
      let agentResponse: BytebotAgentResponse;

      const service = this.services[model.provider];
      if (!service) {
        this.logger.warn(
          `No service found for model provider: ${model.provider}`,
        );
        await this.tasksService.update(taskId, {
          status: TaskStatus.FAILED,
        });
        this.isProcessing = false;
        this.currentTaskId = null;
        return;
      }

      agentResponse = await service.generateMessage(
        AGENT_SYSTEM_PROMPT,
        messages,
        model.name,
        true,
        this.abortController.signal,
      );

      const messageContentBlocks = agentResponse.contentBlocks;

      this.logger.debug(
        `Received ${messageContentBlocks.length} content blocks from LLM`,
      );

      if (messageContentBlocks.length === 0) {
        this.logger.warn(
          `Task ID: ${taskId} received no content blocks from LLM, marking as failed`,
        );
        await this.tasksService.update(taskId, {
          status: TaskStatus.FAILED,
        });
        this.isProcessing = false;
        this.currentTaskId = null;
        return;
      }

      await this.messagesService.create({
        content: messageContentBlocks,
        role: Role.ASSISTANT,
        taskId,
      });

      // Calculate if we need to summarize based on token usage
      const contextWindow = model.contextWindow || 200000; // Default to 200k if not specified
      const contextThreshold = contextWindow * 0.75;
      const shouldSummarize =
        agentResponse.tokenUsage.totalTokens >= contextThreshold;

      if (shouldSummarize) {
        try {
          // After we've successfully generated a response, we can summarize the unsummarized messages
          const summaryResponse = await service.generateMessage(
            SUMMARIZATION_SYSTEM_PROMPT,
            [
              ...messages,
              {
                id: '',
                createdAt: new Date(),
                updatedAt: new Date(),
                taskId,
                summaryId: null,
                role: Role.USER,
                content: [
                  {
                    type: MessageContentType.Text,
                    text: 'Respond with a summary of the messages above. Do not include any additional information.',
                  },
                ],
              },
            ],
            model.name,
            false,
            this.abortController.signal,
          );

          const summaryContentBlocks = summaryResponse.contentBlocks;

          this.logger.debug(
            `Received ${summaryContentBlocks.length} summary content blocks from LLM`,
          );
          const summaryContent = summaryContentBlocks
            .filter(
              (block: MessageContentBlock) =>
                block.type === MessageContentType.Text,
            )
            .map((block: TextContentBlock) => block.text)
            .join('\n');

          const summary = await this.summariesService.create({
            content: summaryContent,
            taskId,
          });

          await this.messagesService.attachSummary(taskId, summary.id, [
            ...messages.map((message) => {
              return message.id;
            }),
          ]);

          this.logger.log(
            `Generated summary for task ${taskId} due to token usage (${agentResponse.tokenUsage.totalTokens}/${contextWindow})`,
          );
        } catch (error: any) {
          this.logger.error(
            `Error summarizing messages for task ID: ${taskId}`,
            error.stack,
          );
        }
      }

      this.logger.debug(
        `Token usage for task ${taskId}: ${agentResponse.tokenUsage.totalTokens}/${contextWindow} (${Math.round((agentResponse.tokenUsage.totalTokens / contextWindow) * 100)}%)`,
      );

      const generatedToolResults: ToolResultContentBlock[] = [];

      let setTaskStatusToolUseBlock: SetTaskStatusToolUseBlock | null = null;

      for (const block of messageContentBlocks) {
        if (isComputerToolUseContentBlock(block)) {
          const result = await handleComputerToolUse(block, this.logger);
          generatedToolResults.push(result);
        }

        if (isCreateTaskToolUseBlock(block)) {
          const type = block.input.type?.toUpperCase() as TaskType;
          const priority = block.input.priority?.toUpperCase() as TaskPriority;

          await this.tasksService.create({
            description: block.input.description,
            type,
            createdBy: Role.ASSISTANT,
            ...(block.input.scheduledFor && {
              scheduledFor: new Date(block.input.scheduledFor),
            }),
            model: task.model,
            priority,
          });

          generatedToolResults.push({
            type: MessageContentType.ToolResult,
            tool_use_id: block.id,
            content: [
              {
                type: MessageContentType.Text,
                text: 'The task has been created',
              },
            ],
          });
        }

        if (isSetTaskStatusToolUseBlock(block)) {
          setTaskStatusToolUseBlock = block;

          generatedToolResults.push({
            type: MessageContentType.ToolResult,
            tool_use_id: block.id,
            is_error: block.input.status === 'failed',
            content: [
              {
                type: MessageContentType.Text,
                text: block.input.description,
              },
            ],
          });
        }

        if (isReportRecaptchaScoreToolUseBlock(block)) {
          const { score, url } = block.input;
          this.recaptchaService.setScore(score, url);
          this.logger.log(`reCAPTCHA score reported via tool: ${score} from ${url || 'unknown'}`);

          generatedToolResults.push({
            type: MessageContentType.ToolResult,
            tool_use_id: block.id,
            content: [
              {
                type: MessageContentType.Text,
                text: `reCAPTCHA score ${score} has been recorded.`,
              },
            ],
          });
        }

        // Auto-extract reCAPTCHA scores from text content when LLM mentions them
        if (isTextContentBlock(block)) {
          const { score: extractedScore, source } = this.extractRecaptchaScoreFromText(block.text);
          if (extractedScore !== null) {
            this.recaptchaService.setScore(extractedScore, source);
            this.logger.log(`reCAPTCHA score auto-extracted from text: ${extractedScore} (source: ${source})`);
          }
        }
      }

      if (generatedToolResults.length > 0) {
        await this.messagesService.create({
          content: generatedToolResults,
          role: Role.USER,
          taskId,
        });
      }

      // Track errors and automatically trigger help if needed
      const currentIteration = (this.iterationCount.get(taskId) || 0) + 1;
      this.iterationCount.set(taskId, currentIteration);

      const helpTriggered = await this.trackErrorsAndTriggerHelp(
        taskId,
        generatedToolResults,
        messages,
        currentIteration,
      );

      // Update the task status after all tool results have been generated if we have a set task status tool use block
      if (setTaskStatusToolUseBlock) {
        switch (setTaskStatusToolUseBlock.input.status) {
          case 'completed':
            this.resetHelpState(taskId);
            await this.tasksService.update(taskId, {
              status: TaskStatus.COMPLETED,
              completedAt: new Date(),
            });
            break;
          case 'needs_help':
            // INTERCEPT: Try automatic help before actually setting needs_help status
            const helpState = this.getHelpState(taskId);
            const problemDescription = setTaskStatusToolUseBlock.input.description || 'Agent requested help';

            // Try peer help first if not exhausted
            if (helpState.peerHelpAttempts < SUPERVISOR_THRESHOLD) {
              this.logger.log(
                `Task ${taskId}: Intercepting needs_help - trying peer help first (attempt ${helpState.peerHelpAttempts + 1})`,
              );

              // Inject the problem as context and get peer help
              await this.triggerAutomaticPeerHelpWithProblem(taskId, messages, helpState, problemDescription);
              helpState.peerHelpAttempts++;

              // DON'T set needs_help status - let the agent continue with the guidance
              // The tool result already acknowledges the request
              break;
            }

            // Try supervisor help if peer help exhausted
            if (helpState.supervisorHelpAttempts < 2) {
              this.logger.log(
                `Task ${taskId}: Peer help exhausted - trying supervisor help (attempt ${helpState.supervisorHelpAttempts + 1})`,
              );

              await this.triggerAutomaticSupervisorHelpWithProblem(taskId, messages, helpState, problemDescription);
              helpState.supervisorHelpAttempts++;

              // DON'T set needs_help status - let the agent continue with guidance
              break;
            }

            // All automatic help exhausted - now actually set needs_help for human intervention
            this.logger.log(
              `Task ${taskId}: All automatic help exhausted - escalating to human`,
            );
            await this.tasksService.update(taskId, {
              status: TaskStatus.NEEDS_HELP,
            });
            break;
        }
      }

      // Schedule the next iteration without blocking
      // If help was triggered, we still continue - the help message is injected into the conversation
      if (this.isProcessing) {
        setImmediate(() => this.runIteration(taskId));
      }
    } catch (error: any) {
      if (error?.name === 'BytebotAgentInterrupt') {
        this.logger.warn(`Processing aborted for task ID: ${taskId}`);
      } else {
        this.logger.error(
          `Error during task processing iteration for task ID: ${taskId} - ${error.message}`,
          error.stack,
        );
        await this.tasksService.update(taskId, {
          status: TaskStatus.FAILED,
        });
        this.isProcessing = false;
        this.currentTaskId = null;
      }
    }
  }

  async stopProcessing(): Promise<void> {
    if (!this.isProcessing) {
      return;
    }

    this.logger.log(`Stopping execution of task ${this.currentTaskId}`);

    // Signal any in-flight async operations to abort
    this.abortController?.abort();

    await this.inputCaptureService.stop();

    this.isProcessing = false;
    this.currentTaskId = null;
  }

  /**
   * Track errors in tool results and automatically trigger help if needed
   * Returns true if help was triggered
   */
  private async trackErrorsAndTriggerHelp(
    taskId: string,
    toolResults: ToolResultContentBlock[],
    messages: Message[],
    currentIteration: number,
  ): Promise<boolean> {
    const helpState = this.getHelpState(taskId);

    // Count errors in this iteration's tool results
    const errorCount = toolResults.filter((result) => result.is_error).length;
    const errorMessages = toolResults
      .filter((result) => result.is_error)
      .map((result) => {
        const textBlock = result.content?.find(
          (c) => c.type === MessageContentType.Text,
        ) as TextContentBlock | undefined;
        return textBlock?.text || 'Unknown error';
      });

    // Update error tracking
    if (errorCount > 0) {
      helpState.consecutiveErrors += errorCount;
      helpState.recentToolErrors.push(...errorMessages);
      // Keep only recent errors
      if (helpState.recentToolErrors.length > ERROR_WINDOW_SIZE) {
        helpState.recentToolErrors = helpState.recentToolErrors.slice(
          -ERROR_WINDOW_SIZE,
        );
      }
      this.logger.debug(
        `Task ${taskId}: ${errorCount} errors this iteration, ${helpState.consecutiveErrors} consecutive total`,
      );
    } else {
      // Reset consecutive errors on successful iteration
      helpState.consecutiveErrors = 0;
    }

    // Check if we should trigger peer help
    const shouldTriggerPeerHelp =
      helpState.consecutiveErrors >= PEER_HELP_THRESHOLD &&
      helpState.peerHelpAttempts < SUPERVISOR_THRESHOLD &&
      currentIteration - helpState.lastPeerHelpIteration >= 2; // Wait at least 2 iterations between peer help

    if (shouldTriggerPeerHelp) {
      this.logger.log(
        `Task ${taskId}: Auto-triggering peer help after ${helpState.consecutiveErrors} consecutive errors`,
      );
      await this.triggerAutomaticPeerHelp(taskId, messages, helpState);
      helpState.peerHelpAttempts++;
      helpState.lastPeerHelpIteration = currentIteration;
      helpState.consecutiveErrors = 0; // Reset after getting help
      return true;
    }

    // Check if we should escalate to supervisor
    const shouldEscalateToSupervisor =
      helpState.peerHelpAttempts >= SUPERVISOR_THRESHOLD &&
      helpState.consecutiveErrors >= PEER_HELP_THRESHOLD;

    if (shouldEscalateToSupervisor) {
      this.logger.log(
        `Task ${taskId}: Auto-escalating to supervisor after ${helpState.peerHelpAttempts} peer help attempts`,
      );
      await this.triggerAutomaticSupervisorHelp(taskId, messages, helpState);
      helpState.supervisorHelpAttempts++;
      helpState.consecutiveErrors = 0;
      return true;
    }

    return false;
  }

  /**
   * Automatically trigger peer help and inject guidance into the conversation
   */
  private async triggerAutomaticPeerHelp(
    taskId: string,
    messages: Message[],
    helpState: TaskHelpState,
  ): Promise<void> {
    try {
      // Find the most recent screenshot from messages
      let currentScreenshot: ImageContentBlock | undefined;
      for (let i = messages.length - 1; i >= 0; i--) {
        const content = messages[i].content as MessageContentBlock[];
        for (const contentBlock of content) {
          if (isImageContentBlock(contentBlock)) {
            currentScreenshot = contentBlock;
            break;
          }
        }
        if (currentScreenshot) break;
      }

      // Build problem description from recent errors
      const problemDescription = `The agent has encountered ${helpState.consecutiveErrors} consecutive errors while working on this task.\n\nRecent errors:\n${helpState.recentToolErrors.map((e, i) => `${i + 1}. ${e}`).join('\n')}`;

      // Request peer help
      const peerResponse = await this.peerHelpService.requestPeerHelp({
        taskId,
        problem: problemDescription,
        recentMessages: messages.slice(-10),
        currentScreenshot,
      });

      this.logger.log(
        `Peer help received for task ${taskId} with ${peerResponse.confidence} confidence`,
      );

      // Format and inject the guidance as a message
      let guidanceText = `**[Automatic Peer Agent Assistance]**\n\nI noticed you've been encountering some difficulties. Here's guidance from a peer agent:\n\n${peerResponse.guidance}`;

      if (
        peerResponse.suggestedActions &&
        peerResponse.suggestedActions.length > 0
      ) {
        guidanceText += `\n\n**Suggested Next Steps:**\n`;
        peerResponse.suggestedActions.forEach((action, index) => {
          guidanceText += `${index + 1}. ${action}\n`;
        });
      }

      guidanceText += `\n\n---\n*This guidance was automatically triggered after detecting repeated errors. Please try the suggested approach.*`;

      // Inject the guidance as a user message
      await this.messagesService.create({
        content: [
          {
            type: MessageContentType.Text,
            text: guidanceText,
          } as TextContentBlock,
        ],
        role: Role.USER,
        taskId,
      });

      this.logger.log(`Peer guidance injected into task ${taskId}`);
    } catch (error: any) {
      this.logger.error(
        `Error triggering automatic peer help for task ${taskId}: ${error.message}`,
        error.stack,
      );
    }
  }

  /**
   * Automatically trigger supervisor help and inject guidance into the conversation
   */
  private async triggerAutomaticSupervisorHelp(
    taskId: string,
    messages: Message[],
    helpState: TaskHelpState,
  ): Promise<void> {
    try {
      // Get the task
      const task = await this.tasksService.findById(taskId);

      // Generate supervisor guidance
      const guidance = await this.supervisorService.generateSupervisorGuidance(
        task,
        messages,
      );

      this.logger.log(`Supervisor guidance generated for task ${taskId}`);

      // Format and inject the guidance as a message
      const guidanceText = `**[Automatic Supervisor Intervention]**\n\nThe supervisor has been automatically notified after peer help was insufficient. Here is supervisor-level guidance:\n\n${guidance}\n\n---\n*This intervention was automatically triggered. The supervisor has analyzed your progress and errors to provide this guidance.*`;

      // Inject the guidance as a user message
      await this.messagesService.create({
        content: [
          {
            type: MessageContentType.Text,
            text: guidanceText,
          } as TextContentBlock,
        ],
        role: Role.USER,
        taskId,
      });

      this.logger.log(`Supervisor guidance injected into task ${taskId}`);
    } catch (error: any) {
      this.logger.error(
        `Error triggering automatic supervisor help for task ${taskId}: ${error.message}`,
        error.stack,
      );
    }
  }

  /**
   * Trigger peer help with explicit problem description (when agent calls needs_help)
   */
  private async triggerAutomaticPeerHelpWithProblem(
    taskId: string,
    messages: Message[],
    helpState: TaskHelpState,
    problem: string,
  ): Promise<void> {
    try {
      // Find the most recent screenshot from messages
      let currentScreenshot: ImageContentBlock | undefined;
      for (let i = messages.length - 1; i >= 0; i--) {
        const content = messages[i].content as MessageContentBlock[];
        for (const contentBlock of content) {
          if (isImageContentBlock(contentBlock)) {
            currentScreenshot = contentBlock;
            break;
          }
        }
        if (currentScreenshot) break;
      }

      // Request peer help with the agent's stated problem
      const peerResponse = await this.peerHelpService.requestPeerHelp({
        taskId,
        problem: `The agent has requested help with the following issue:\n\n${problem}`,
        recentMessages: messages.slice(-10),
        currentScreenshot,
      });

      this.logger.log(
        `Peer help received for task ${taskId} with ${peerResponse.confidence} confidence`,
      );

      // Format and inject the guidance as a message
      let guidanceText = `**[Automatic Peer Agent Assistance]**\n\nYou requested help. A peer agent has analyzed your situation and provides the following guidance:\n\n${peerResponse.guidance}`;

      if (
        peerResponse.suggestedActions &&
        peerResponse.suggestedActions.length > 0
      ) {
        guidanceText += `\n\n**Suggested Next Steps:**\n`;
        peerResponse.suggestedActions.forEach((action, index) => {
          guidanceText += `${index + 1}. ${action}\n`;
        });
      }

      guidanceText += `\n\n---\n*This guidance was automatically provided instead of pausing for human help. Please try the suggested approach and continue working on the task.*`;

      // Inject the guidance as a user message
      await this.messagesService.create({
        content: [
          {
            type: MessageContentType.Text,
            text: guidanceText,
          } as TextContentBlock,
        ],
        role: Role.USER,
        taskId,
      });

      this.logger.log(`Peer guidance (from needs_help) injected into task ${taskId}`);
    } catch (error: any) {
      this.logger.error(
        `Error triggering peer help for task ${taskId}: ${error.message}`,
        error.stack,
      );
    }
  }

  /**
   * Trigger supervisor help with explicit problem description (when peer help exhausted)
   */
  private async triggerAutomaticSupervisorHelpWithProblem(
    taskId: string,
    messages: Message[],
    helpState: TaskHelpState,
    problem: string,
  ): Promise<void> {
    try {
      // Get the task
      const task = await this.tasksService.findById(taskId);

      // Generate supervisor guidance
      const guidance = await this.supervisorService.generateSupervisorGuidance(
        task,
        messages,
      );

      this.logger.log(`Supervisor guidance generated for task ${taskId}`);

      // Format and inject the guidance as a message
      const guidanceText = `**[Automatic Supervisor Intervention]**\n\nYou've requested help multiple times. The supervisor has analyzed your situation:\n\n**Your stated problem:** ${problem}\n\n**Supervisor guidance:**\n${guidance}\n\n---\n*This is supervisor-level guidance. Please follow the instructions carefully. If this still doesn't resolve the issue, the task will be escalated to a human operator.*`;

      // Inject the guidance as a user message
      await this.messagesService.create({
        content: [
          {
            type: MessageContentType.Text,
            text: guidanceText,
          } as TextContentBlock,
        ],
        role: Role.USER,
        taskId,
      });

      this.logger.log(`Supervisor guidance (from needs_help) injected into task ${taskId}`);
    } catch (error: any) {
      this.logger.error(
        `Error triggering supervisor help for task ${taskId}: ${error.message}`,
        error.stack,
      );
    }
  }

  /**
   * Extract reCAPTCHA score from LLM text output
   * Looks for patterns like "score is 0.7", "score: 0.7", "0.7 score", etc.
   * Also detects JSON format from 2captcha.com: "riskAnalysis": { "score": 0.9 }
   */
  private extractRecaptchaScoreFromText(text: string): { score: number | null; source: string } {
    const lowerText = text.toLowerCase();
    
    this.logger.debug(`Checking text for reCAPTCHA score extraction (${text.length} chars)`);
    
    // Determine source based on content
    let source = 'unknown';
    if (lowerText.includes('2captcha') || lowerText.includes('riskanalysis') || lowerText.includes('tokenproperties') || lowerText.includes('captcha is passed')) {
      source = '2captcha.com/demo/recaptcha-v3-enterprise';
    } else if (lowerText.includes('antcpt')) {
      source = 'antcpt.com/score_detector';
    }

    // Only process if text mentions recaptcha, score, antcpt, 2captcha, riskAnalysis, or captcha passed
    if (
      !lowerText.includes('score') &&
      !lowerText.includes('recaptcha') &&
      !lowerText.includes('antcpt') &&
      !lowerText.includes('2captcha') &&
      !lowerText.includes('riskanalysis') &&
      !lowerText.includes('captcha is passed')
    ) {
      return { score: null, source };
    }

    this.logger.debug(`Text contains score-related keywords, attempting extraction. Source: ${source}`);

    // Patterns to match score mentions (ordered by specificity - most specific first)
    const patterns = [
      // 2captcha JSON format: "riskAnalysis": { "score": 0.9, "reasons": [] }
      /riskAnalysis[^}]*"score"\s*:\s*(\d+\.?\d*)/i,
      // JSON format: "score": 0.9 (generic)
      /"score"\s*:\s*(\d+\.?\d*)/i,
      // Plain number after "score" with colon
      /score["']?\s*:\s*(\d+\.?\d*)/i,
      // "score is 0.7" or "score is: 0.7"
      /score\s+(?:is|of|=|:)\s*[:\s]*(\d+\.?\d*)/i,
      // "Your score is: 0.7"
      /your\s+score\s+(?:is|=|:)\s*[:\s]*(\d+\.?\d*)/i,
      // "reCAPTCHA score of 0.7" or "reCAPTCHA score: 0.7"
      /recaptcha\s+(?:v3\s+)?(?:enterprise\s+)?score\s*(?:of|is|=|:)?\s*[:\s]*(\d+\.?\d*)/i,
      // "score 0.7" or "score: 0.7"
      /score[:\s]+(\d+\.?\d*)/i,
      // "0.7 score"
      /(\d+\.\d+)\s+(?:recaptcha\s+)?score/i,
      // "displayed score is 0.7"
      /displayed\s+(?:recaptcha\s+)?score\s*(?:is|of|=|:)?\s*[:\s]*(\d+\.?\d*)/i,
      // "shows 0.7" when in context of score
      /shows?\s+(?:a\s+)?(?:score\s+(?:of\s+)?)?(\d+\.\d+)/i,
      // "I see 0.7" or "I can see 0.7"
      /i\s+(?:can\s+)?see\s+(?:the\s+)?(?:score\s+(?:is\s+)?)?(\d+\.\d+)/i,
      // "riskAnalysis" section with score (fallback)
      /riskanalysis[^}]*score["\s:]+(\d+\.?\d*)/i,
      // "Captcha is passed successfully" followed by JSON with score
      /captcha\s+is\s+passed[^{]*\{[^}]*"score"\s*:\s*(\d+\.?\d*)/i,
      // Very simple: any decimal between 0 and 1 near the word "score" (within 50 chars)
      /score.{0,30}?(\d\.\d+)/i,
      /(\d\.\d+).{0,30}?score/i,
      // Direct number in context of risk analysis (common in 2captcha)
      /risk[^0-9]*(\d\.\d+)/i,
    ];

    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1]) {
        const score = parseFloat(match[1]);
        // Validate it's a reasonable reCAPTCHA score (0.0 to 1.0)
        if (!isNaN(score) && score >= 0 && score <= 1) {
          this.logger.log(`Score extracted using pattern: ${pattern.toString()} -> ${score}`);
          return { score, source };
        }
      }
    }

    this.logger.debug(`No score pattern matched in text`);
    return { score: null, source };
  }
}
