/**
 * PAC (Perspective AI Chat) API Route
 * 
 * Processes user messages through Claude to extract
 * goals, steps, schedules, and sources for Loop building.
 */

import { NextRequest, NextResponse } from 'next/server';
import Anthropic from "@anthropic-ai/sdk";
import { PAC_SYSTEM_PROMPT, parsePACResponse, PACResponse } from "@/prompts/pac-system";

// Initialize Anthropic client
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

interface PACRequestBody {
  message: string;
  conversationHistory: Array<{ role: 'user' | 'assistant'; content: string }>;
  currentPlan: PACResponse | null;
}

export async function POST(request: NextRequest) {
  try {
    const body: PACRequestBody = await request.json();
    const { message, conversationHistory, currentPlan } = body;

    if (!message || typeof message !== 'string') {
      return NextResponse.json(
        { error: 'Message is required' },
        { status: 400 }
      );
    }

    // Build conversation messages
    const messages: Anthropic.MessageParam[] = [];
    
    // Add previous messages for context (limit to last 10 for token efficiency)
    const recentHistory = (conversationHistory || []).slice(-10);
    recentHistory.forEach(msg => {
      messages.push({
        role: msg.role,
        content: msg.content
      });
    });

    // Add current plan context if exists
    let planContext = '';
    if (currentPlan) {
      planContext = `

CURRENT LOOP PLAN (refine based on this new message):
Goal: ${currentPlan.goal}
Systems: ${currentPlan.systems.map(s => `${s.name}${s.url ? ` (${s.url})` : s.needsUrl ? ' [needs URL]' : ''}`).join(', ')}
Steps:
${currentPlan.steps.map(s => `  ${s.order}. [${s.system}] ${s.description}`).join('\n')}
Schedule: ${currentPlan.schedule.detail || currentPlan.schedule.type}
Confidence: ${currentPlan.confidence}
${currentPlan.missingInfo.length > 0 ? `Missing Info: ${currentPlan.missingInfo.join(', ')}` : ''}
`;
    }

    // Add the new user message
    messages.push({
      role: 'user',
      content: `User message: "${message}"${planContext}

Analyze this and return a JSON Loop plan. If refining an existing plan, update accordingly. Be specific with steps - use action verbs and break down complex work into discrete steps.`
    });

    // Call Claude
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
      return NextResponse.json(
        { 
          error: 'Failed to parse AI response',
          raw: content 
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      response: parsed
    });

  } catch (error) {
    console.error("PAC API error:", error);
    return NextResponse.json(
      { 
        error: 'Failed to process message',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
