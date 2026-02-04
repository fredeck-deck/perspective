import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Message, Role } from '@prisma/client';
import { AnthropicService } from '../anthropic/anthropic.service';
import { OpenAIService } from '../openai/openai.service';
import { GoogleService } from '../google/google.service';
import {
  PEER_HELP_SYSTEM_PROMPT,
  PEER_MODEL_ENV,
  DEFAULT_PEER_MODEL,
} from '../supervisor/supervisor.constants';
import {
  MessageContentBlock,
  MessageContentType,
  TextContentBlock,
  ImageContentBlock,
} from '@bytebot/shared';
import { MessagesService } from '../messages/messages.service';

export interface PeerHelpRequest {
  taskId: string;
  problem: string;
  recentMessages: Message[];
  currentScreenshot?: ImageContentBlock;
}

export interface PeerHelpResponse {
  guidance: string;
  confidence: 'high' | 'medium' | 'low';
  suggestedActions?: string[];
}

@Injectable()
export class PeerHelpService {
  private readonly logger = new Logger(PeerHelpService.name);
  private consultationCount = 0;
  private maxConsultationsPerTask = 3;
  private readonly peerModel: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly anthropicService: AnthropicService,
    private readonly openaiService: OpenAIService,
    private readonly googleService: GoogleService,
    private readonly messagesService: MessagesService,
  ) {
    this.peerModel = this.configService.get<string>(PEER_MODEL_ENV) || DEFAULT_PEER_MODEL;
    const provider = this.getProviderFromModel(this.peerModel);
    this.logger.log(`PeerHelpService initialized with model: ${this.peerModel} (provider: ${provider})`);
  }

  /**
   * Determine the provider based on model name
   */
  private getProviderFromModel(model: string): 'anthropic' | 'openai' | 'google' {
    if (model.startsWith('claude')) return 'anthropic';
    if (model.startsWith('gpt') || model.startsWith('o1') || model.startsWith('o3')) return 'openai';
    if (model.startsWith('gemini')) return 'google';
    // Default to openai for unknown models
    return 'openai';
  }

  /**
   * Get the appropriate service for the configured model
   */
  private getServiceForModel() {
    const provider = this.getProviderFromModel(this.peerModel);
    switch (provider) {
      case 'anthropic':
        return this.anthropicService;
      case 'openai':
        return this.openaiService;
      case 'google':
        return this.googleService;
      default:
        return this.openaiService;
    }
  }

  /**
   * Request help from a peer agent
   * The peer analyzes the situation and provides guidance
   */
  async requestPeerHelp(request: PeerHelpRequest): Promise<PeerHelpResponse> {
    const provider = this.getProviderFromModel(this.peerModel);
    this.logger.log(`Peer help requested for task ${request.taskId} using ${this.peerModel} (${provider})`);
    this.logger.debug(`Problem: ${request.problem}`);

    try {
      // Build context for the peer agent
      const contextMessages = this.buildPeerContext(request);

      // Call the peer model for guidance using the configured provider
      const service = this.getServiceForModel();
      const response = await service.generateMessage(
        PEER_HELP_SYSTEM_PROMPT,
        contextMessages,
        this.peerModel,
        false, // No tools for peer consultation
      );

      // Extract the guidance from the response
      const guidance = this.extractGuidance(response.contentBlocks);
      const suggestedActions = this.extractSuggestedActions(guidance);

      this.consultationCount++;
      this.logger.log(
        `Peer help provided for task ${request.taskId} (consultation #${this.consultationCount})`,
      );

      return {
        guidance,
        confidence: this.assessConfidence(guidance),
        suggestedActions,
      };
    } catch (error) {
      this.logger.error(
        `Error getting peer help for task ${request.taskId}: ${error.message}`,
        error.stack,
      );

      return {
        guidance:
          'Unable to provide peer assistance at this time. Consider escalating to the supervisor or trying a different approach.',
        confidence: 'low',
      };
    }
  }

  /**
   * Check if peer help is available for a task
   * (limit consultations to avoid infinite loops)
   */
  canRequestPeerHelp(taskId: string): boolean {
    // For now, use a simple counter - could be enhanced to track per-task
    return this.consultationCount < this.maxConsultationsPerTask * 10;
  }

  /**
   * Reset consultation counter for a new task
   */
  resetForNewTask(): void {
    this.consultationCount = 0;
  }

  /**
   * Build context messages for the peer agent
   */
  private buildPeerContext(request: PeerHelpRequest): Message[] {
    const contextContent: MessageContentBlock[] = [];

    // Add task description
    contextContent.push({
      type: MessageContentType.Text,
      text: `## Task Being Worked On\n${this.extractTaskDescription(request.recentMessages)}`,
    } as TextContentBlock);

    // Add summary of recent actions
    const recentActions = this.summarizeRecentActions(request.recentMessages);
    contextContent.push({
      type: MessageContentType.Text,
      text: `## Recent Actions Taken\n${recentActions}`,
    } as TextContentBlock);

    // Add the specific problem
    contextContent.push({
      type: MessageContentType.Text,
      text: `## Current Problem\n${request.problem}`,
    } as TextContentBlock);

    // Add current screenshot if available
    if (request.currentScreenshot) {
      contextContent.push(request.currentScreenshot);
      contextContent.push({
        type: MessageContentType.Text,
        text: '## Current Screen State\nThe above screenshot shows the current state of the desktop.',
      } as TextContentBlock);
    }

    // Request for help
    contextContent.push({
      type: MessageContentType.Text,
      text: `## Your Task\nAnalyze the situation and provide specific guidance to help overcome the current obstacle. What should the agent try next?`,
    } as TextContentBlock);

    return [
      {
        id: 'peer-context',
        createdAt: new Date(),
        updatedAt: new Date(),
        taskId: request.taskId,
        summaryId: null,
        role: Role.USER,
        content: contextContent,
      },
    ] as Message[];
  }

  /**
   * Extract task description from messages
   */
  private extractTaskDescription(messages: Message[]): string {
    if (messages.length === 0) return 'No task description available';

    const firstMessage = messages[0];
    const content = firstMessage.content as MessageContentBlock[];

    for (const block of content) {
      if (block.type === MessageContentType.Text) {
        return (block as TextContentBlock).text;
      }
    }

    return 'Task description not found in messages';
  }

  /**
   * Summarize recent actions from message history
   */
  private summarizeRecentActions(messages: Message[]): string {
    const actions: string[] = [];
    const recentMessages = messages.slice(-10); // Last 10 messages

    for (const message of recentMessages) {
      const content = message.content as MessageContentBlock[];

      for (const block of content) {
        if (block.type === MessageContentType.Text) {
          const text = (block as TextContentBlock).text;
          // Truncate long texts
          if (text.length > 200) {
            actions.push(text.substring(0, 200) + '...');
          } else {
            actions.push(text);
          }
        } else if (block.type === MessageContentType.ToolUse) {
          actions.push(
            `[Tool: ${(block as any).name}] ${JSON.stringify((block as any).input).substring(0, 100)}`,
          );
        }
      }
    }

    if (actions.length === 0) {
      return 'No recent actions recorded';
    }

    return actions.slice(-15).join('\n- ');
  }

  /**
   * Extract guidance text from response blocks
   */
  private extractGuidance(contentBlocks: MessageContentBlock[]): string {
    const textBlocks = contentBlocks.filter(
      (block) => block.type === MessageContentType.Text,
    ) as TextContentBlock[];

    return textBlocks.map((block) => block.text).join('\n\n');
  }

  /**
   * Extract suggested actions from guidance
   */
  private extractSuggestedActions(guidance: string): string[] {
    const actions: string[] = [];

    // Look for numbered lists or bullet points
    const lines = guidance.split('\n');
    for (const line of lines) {
      const trimmed = line.trim();
      // Match numbered items (1. 2. etc) or bullet points (- * •)
      if (/^(\d+\.|[-*•])/.test(trimmed)) {
        actions.push(trimmed.replace(/^(\d+\.|[-*•])\s*/, ''));
      }
    }

    return actions.slice(0, 5); // Return top 5 suggested actions
  }

  /**
   * Assess confidence level based on guidance content
   */
  private assessConfidence(guidance: string): 'high' | 'medium' | 'low' {
    const lowerGuidance = guidance.toLowerCase();

    // Low confidence indicators
    if (
      lowerGuidance.includes('not sure') ||
      lowerGuidance.includes('unclear') ||
      lowerGuidance.includes('might') ||
      lowerGuidance.includes('perhaps') ||
      lowerGuidance.includes('difficult to say')
    ) {
      return 'low';
    }

    // High confidence indicators
    if (
      lowerGuidance.includes('should') ||
      lowerGuidance.includes('must') ||
      lowerGuidance.includes('clearly') ||
      lowerGuidance.includes('definitely') ||
      guidance.length > 300 // Longer, more detailed responses tend to be more confident
    ) {
      return 'high';
    }

    return 'medium';
  }
}
