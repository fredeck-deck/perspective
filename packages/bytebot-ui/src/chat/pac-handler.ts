/**
 * PAC (Perspective AI Chat) Handler
 * 
 * Uses Claude to intelligently break down user requests into
 * goals, steps, schedules, and sources for Loop building.
 */

import Anthropic from "@anthropic-ai/sdk";
import { PAC_SYSTEM_PROMPT, PACResponse, parsePACResponse } from "@/prompts/pac-system";

// Initialize Anthropic client
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY || process.env.NEXT_PUBLIC_ANTHROPIC_API_KEY,
});

export interface PACConversationContext {
  previousMessages: Array<{ role: 'user' | 'assistant'; content: string }>;
  currentPlan: PACResponse | null;
}

/**
 * Process a user message through PAC and get structured response
 */
export async function processPACMessage(
  userMessage: string,
  context: PACConversationContext
): Promise<PACResponse | null> {
  
  // Build conversation history
  const messages: Anthropic.MessageParam[] = [];
  
  // Add previous messages for context
  context.previousMessages.forEach(msg => {
    messages.push({
      role: msg.role,
      content: msg.content
    });
  });
  
  // Add current plan context if exists
  let currentPlanContext = '';
  if (context.currentPlan) {
    currentPlanContext = `

Current Loop Plan (to be refined based on this message):
- Goal: ${context.currentPlan.goal}
- Systems: ${context.currentPlan.systems.map(s => s.name).join(', ')}
- Steps: ${context.currentPlan.steps.length}
- Schedule: ${context.currentPlan.schedule.detail || context.currentPlan.schedule.type}
`;
  }
  
  // Add the new user message
  messages.push({
    role: 'user',
    content: `${userMessage}${currentPlanContext}

Analyze this message and return a structured Loop plan as JSON. If this is a clarification or refinement of an existing plan, update the plan accordingly.`
  });

  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 4000,
      system: PAC_SYSTEM_PROMPT,
      messages
    });

    // Extract text content
    const content = response.content[0].type === 'text' 
      ? response.content[0].text 
      : '';

    // Parse the response
    const parsed = parsePACResponse(content);
    
    if (!parsed) {
      console.error("Failed to parse PAC response:", content);
      return null;
    }

    return parsed;

  } catch (error) {
    console.error("PAC API error:", error);
    return null;
  }
}

/**
 * Quick classification of message intent (can be done client-side)
 */
export function classifyPACIntent(message: string): 'new_loop' | 'clarification' | 'url_response' | 'question' {
  const lower = message.toLowerCase();
  
  // URL response patterns
  if (message.match(/https?:\/\/[^\s]+/) || lower.includes('.com') || lower.includes('.io')) {
    return 'url_response';
  }
  
  // Question patterns
  if (lower.startsWith('what') || lower.startsWith('how') || lower.startsWith('why') || lower.includes('?')) {
    return 'question';
  }
  
  // If we're just providing more info
  if (lower.startsWith('use ') || lower.startsWith('it should') || lower.startsWith('actually')) {
    return 'clarification';
  }
  
  return 'new_loop';
}

/**
 * Convert PAC response to display format
 */
export function formatPACResponseForDisplay(response: PACResponse): {
  reasoning: string[];
  message: string;
  planCard: {
    goal: string;
    schedule: string;
    systems: Array<{ name: string; url?: string; connected: boolean }>;
    steps: Array<{ id: number; description: string; system: string }>;
    confidence: 'high' | 'medium' | 'low';
    isReady: boolean;
  };
} {
  return {
    reasoning: response.reasoning,
    message: response.responseMessage,
    planCard: {
      goal: response.goal,
      schedule: response.schedule.detail || response.schedule.type,
      systems: response.systems.map(s => ({
        name: s.name,
        url: s.url || undefined,
        connected: !s.needsUrl && !!s.url
      })),
      steps: response.steps.map(s => ({
        id: s.order,
        description: s.description,
        system: s.system
      })),
      confidence: response.confidence,
      isReady: response.confidence === 'high' && 
               response.systems.every(s => !s.needsUrl) &&
               response.steps.length >= 2
    }
  };
}
