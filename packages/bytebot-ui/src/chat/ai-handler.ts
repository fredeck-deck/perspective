/**
 * AI Handler for Loop Compiler
 * 
 * Orchestrates the flow between user input, AI interpretation,
 * and Loop state mutations using the Anthropic Claude API.
 */

import Anthropic from "@anthropic-ai/sdk";
import { Loop } from "@/types/loop";
import { compileUserMessage, ChatResponse } from "./compiler";
import { LOOP_COMPILER_SYSTEM_PROMPT } from "@/prompts/loop-compiler-system";
import { mutations } from "@/mutations/loop";

// Initialize Anthropic client
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

interface AIResponse {
  type: "mutation" | "clarification" | "rejection";
  intent: string;
  systems_detected: string[];
  mutation?: {
    function: string;
    params: unknown[];
  };
  question?: string;
  options?: string[];
  reason?: string;
  suggestion?: string;
}

export interface ChatHandlerResult {
  response: string;
  updatedLoop?: Loop;
  responseType: ChatResponse["type"];
  options?: string[];
  systemsDetected?: string[];
}

/**
 * Handles a chat message and returns the response with optional Loop update
 */
export async function handleChatMessage(
  currentLoop: Loop,
  userMessage: string
): Promise<ChatHandlerResult> {
  
  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2000,
      system: LOOP_COMPILER_SYSTEM_PROMPT,
      messages: [{
        role: "user",
        content: `
Current Loop State:
${JSON.stringify(currentLoop, null, 2)}

User Message: ${userMessage}

Return ONLY valid JSON with systems_detected field. No markdown. No prose.
`.trim()
      }]
    });

    // Extract text content
    const content = response.content[0].type === 'text' 
      ? response.content[0].text 
      : '';

    // Parse and validate JSON
    let aiResponse: AIResponse;
    try {
      // Strip markdown if AI disobeys
      const jsonStr = content
        .replace(/```json\n?/g, '')
        .replace(/```\n?/g, '')
        .trim();
      
      aiResponse = JSON.parse(jsonStr);

      // Validate structure
      if (!aiResponse.type || !["mutation", "clarification", "rejection"].includes(aiResponse.type)) {
        throw new Error("Invalid response type");
      }

    } catch {
      console.error("AI returned invalid JSON:", content);
      return {
        response: "I couldn't process that request. Please try rephrasing.",
        responseType: "error"
      };
    }

    // Handle clarification responses
    if (aiResponse.type === "clarification") {
      return {
        response: aiResponse.question || "I need more information to proceed.",
        responseType: "clarification_needed",
        options: aiResponse.options,
        systemsDetected: aiResponse.systems_detected
      };
    }

    // Handle rejection responses
    if (aiResponse.type === "rejection") {
      const systemsList = aiResponse.systems_detected?.length 
        ? `\n\nSystems detected: ${aiResponse.systems_detected.join(", ")}`
        : "";
      
      return {
        response: `${aiResponse.reason}${systemsList}\n\n${aiResponse.suggestion || ""}`.trim(),
        responseType: "rejected",
        systemsDetected: aiResponse.systems_detected
      };
    }

    // Handle mutation responses
    if (aiResponse.type === "mutation" && aiResponse.mutation) {
      const result = await compileUserMessage(
        { currentLoop, userMessage },
        JSON.stringify({
          type: "mutation",
          intent: aiResponse.intent,
          mutation: aiResponse.mutation
        })
      );

      return {
        response: result.message,
        updatedLoop: result.loop,
        responseType: result.type,
        systemsDetected: aiResponse.systems_detected
      };
    }

    return {
      response: "Unexpected response format.",
      responseType: "error"
    };

  } catch (error) {
    console.error("Anthropic API error:", error);
    return {
      response: "Failed to communicate with AI. Please try again.",
      responseType: "error"
    };
  }
}

/**
 * Creates a new Loop from a user's initial description
 */
export async function createLoopFromDescription(
  description: string
): Promise<{ loop: Loop | null; response: string; options?: string[] }> {
  
  const creationPrompt = `The user wants to create a new Loop. Analyze their request.

User's description: ${description}

Remember:
1. Count systems BEFORE deciding to reject
2. If 2+ systems detected, use clarification or mutation
3. Only reject if truly single-system
4. Start by setting the goal or asking clarifying questions`;

  try {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 2000,
      system: LOOP_COMPILER_SYSTEM_PROMPT,
      messages: [{
        role: "user",
        content: creationPrompt
      }]
    });

    const content = response.content[0].type === 'text' 
      ? response.content[0].text 
      : '';

    // Parse response
    let parsed: AIResponse;
    try {
      const jsonStr = content
        .replace(/```json\n?/g, '')
        .replace(/```\n?/g, '')
        .trim();
      parsed = JSON.parse(jsonStr);
    } catch {
      return {
        loop: null,
        response: "Could not understand the response. Please provide more details."
      };
    }

    // Handle rejection
    if (parsed.type === "rejection") {
      const systemsList = parsed.systems_detected?.length 
        ? `\n\nSystems detected: ${parsed.systems_detected.join(", ")}`
        : "";
      return {
        loop: null,
        response: `${parsed.reason}${systemsList}\n\n${parsed.suggestion || ""}`
      };
    }

    // Handle clarification
    if (parsed.type === "clarification") {
      // Create empty loop but return clarification
      const loop = mutations.createLoop("");
      return {
        loop,
        response: parsed.question || "I need more information.",
        options: parsed.options
      };
    }

    // Handle mutation (likely updateGoal to start)
    if (parsed.type === "mutation" && parsed.mutation?.function === "updateGoal") {
      const loop = mutations.createLoop(parsed.mutation.params[0] as string);
      return {
        loop,
        response: `Loop created.\n\nSystems detected: ${parsed.systems_detected?.join(", ") || "none"}\n\nYou can now add steps via chat.`
      };
    }

    // Default: create empty loop
    const loop = mutations.createLoop(description);
    return {
      loop,
      response: "Loop created. Describe the systems and steps you want to automate."
    };

  } catch (error) {
    console.error("Anthropic API error:", error);
    return {
      loop: null,
      response: "Failed to create Loop. Please try again."
    };
  }
}

/**
 * Suggests next actions based on current Loop state
 */
export function suggestNextActions(loop: Loop): string[] {
  const suggestions: string[] = [];

  // Check if Loop is valid
  if (loop.steps.length < 2) {
    suggestions.push("Add another step to create a multi-step workflow");
  }

  const uniqueSurfaces = new Set(loop.steps.map(s => s.surface));
  if (uniqueSurfaces.size < 2) {
    suggestions.push("Add a step that uses a different system");
  }

  // Check for empty steps
  const emptySteps = loop.steps.filter(s => s.actions.length === 0);
  if (emptySteps.length > 0) {
    suggestions.push(`Add actions to: ${emptySteps.map(s => s.name).join(", ")}`);
  }

  // Check if goal is set
  if (!loop.goal || loop.goal.trim() === "") {
    suggestions.push("Define a goal for this Loop");
  }

  // Check if cadence is set
  if (!loop.cadence) {
    suggestions.push("Set when this Loop should run (cadence)");
  }

  // If everything looks good
  if (suggestions.length === 0) {
    suggestions.push("Loop is ready to deploy!");
  }

  return suggestions;
}

/**
 * Formats a Loop summary for display
 */
export function formatLoopSummary(loop: Loop): string {
  const surfaces = [...new Set(loop.steps.map(s => s.surface))];
  const totalActions = loop.steps.reduce((sum, s) => sum + s.actions.length, 0);
  
  return `**${loop.goal || "Untitled Loop"}**
Status: ${loop.status}
${loop.cadence ? `Cadence: ${loop.cadence}` : ""}
Steps: ${loop.steps.length} across ${surfaces.join(", ")}
Actions: ${totalActions} total`;
}
