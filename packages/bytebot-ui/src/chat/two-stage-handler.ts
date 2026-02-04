/**
 * Two-Stage AI Chat Handler for Perspective Loop Compiler
 * 
 * This approach solves the over-constraint problem by:
 * 1. Letting AI reason naturally first (Stage 1)
 * 2. Extracting structure from that reasoning (Stage 2)
 * 
 * This produces better results than forcing JSON output immediately.
 */

import Anthropic from "@anthropic-ai/sdk";
import { Loop, Surface } from "@/types/loop";
import { mutations } from "@/mutations/loop";

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

export interface ParsedWorkflow {
  systems: string[];
  goal: string;
  steps: Array<{ name: string; system: string }>;
  questions?: string[];
  needsRejection?: boolean;
  rejectionReason?: string;
}

export interface ChatResult {
  response: string;
  updatedLoop?: Loop;
  options?: string[];
  parsed?: ParsedWorkflow;
}

// ============================================================================
// STAGE 1: Natural Reasoning
// ============================================================================

const REASONING_PROMPT = (userMessage: string, currentLoop: Loop) => `
You are helping a user build a Loop (automated workflow) in Perspective.

## What is a Loop?
A Loop is a persistent, cross-system workflow that agents execute automatically. 
Loops must connect at least 2 different systems (e.g., Greenhouse + Notion, Slack + Zendesk).

## Your Job
The user will describe what they want. You should:

1. **Identify all systems/platforms mentioned**
   - Common systems: Greenhouse, Notion, Slack, Zendesk, Salesforce, HubSpot, Browser
   - Be thorough - look for ANY platform names

2. **Extract the goal** (what they want to accomplish)

3. **Break down into logical steps**
   - Each step should focus on one primary system
   - Steps should be sequential
   - Keep steps high-level (complexity lives in actions)

4. **Ask clarifying questions if needed**
   - Where should outputs be delivered?
   - How often should it run?
   - What happens in edge cases?

## Critical Rules
- If you detect FEWER than 2 systems, explain this and suggest alternatives
- Be conversational and helpful
- Think through the workflow logically

## Current Context
User's request:
"""
${userMessage}
"""

Current Loop state:
${JSON.stringify(currentLoop, null, 2)}

## Your Response
Respond naturally. Explain:
- What systems you detected (be explicit about the count)
- What the goal is
- What the workflow steps would be (high-level)
- Any questions you need answered

Be thorough and clear. The user needs to understand what you're proposing.
`;

async function getAIReasoning(
  userMessage: string,
  currentLoop: Loop
): Promise<string> {
  
  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2000,
    messages: [{
      role: "user",
      content: REASONING_PROMPT(userMessage, currentLoop)
    }]
  });

  return response.content[0].type === 'text' 
    ? response.content[0].text 
    : '';
}

// ============================================================================
// STAGE 2: Structure Extraction
// ============================================================================

const EXTRACTION_PROMPT = (reasoning: string) => `
You are extracting structured data from an AI's analysis of a workflow request.

Given this analysis:
"""
${reasoning}
"""

Extract the following structure:

{
  "systems": ["System1", "System2", ...],
  "goal": "clear, specific goal statement",
  "steps": [
    {"name": "Step 1 name", "system": "PrimarySystem"},
    {"name": "Step 2 name", "system": "PrimarySystem"}
  ],
  "questions": ["question 1", "question 2"],
  "needsRejection": false,
  "rejectionReason": ""
}

Rules:
- "systems" must list ALL systems mentioned in the analysis
- "steps" should be the high-level workflow steps identified
- "questions" should list any clarifying questions asked
- Set "needsRejection" to true if the analysis says this workflow is invalid (e.g., only 1 system)
- If rejecting, put the reason in "rejectionReason"

Return ONLY valid JSON. No markdown. No explanation.
`;

async function extractStructure(
  reasoning: string
): Promise<ParsedWorkflow | null> {
  
  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 1500,
    messages: [{
      role: "user",
      content: EXTRACTION_PROMPT(reasoning)
    }]
  });

  const content = response.content[0].type === 'text' 
    ? response.content[0].text 
    : '';

  try {
    const jsonStr = content
      .replace(/```json\n?/g, '')
      .replace(/```\n?/g, '')
      .trim();
    
    const parsed = JSON.parse(jsonStr);
    
    // Validate basic structure
    if (!parsed.systems || !Array.isArray(parsed.systems)) {
      console.error("Invalid structure - no systems array");
      return null;
    }

    return parsed;
  } catch (e) {
    console.error("Failed to extract structure:", e, "\nContent:", content);
    return null;
  }
}

// ============================================================================
// MAIN HANDLER
// ============================================================================

export async function handleChatMessage(
  currentLoop: Loop,
  userMessage: string
): Promise<ChatResult> {
  
  try {
    // STAGE 1: Let AI reason naturally
    console.log("Stage 1: Getting AI reasoning...");
    const reasoning = await getAIReasoning(userMessage, currentLoop);
    console.log("AI Reasoning:", reasoning.substring(0, 200) + "...");

    // STAGE 2: Extract structure from reasoning
    console.log("Stage 2: Extracting structure...");
    const parsed = await extractStructure(reasoning);
    
    if (!parsed) {
      // If extraction fails, still show the reasoning (graceful degradation)
      console.warn("Structure extraction failed, returning reasoning only");
      return {
        response: reasoning
      };
    }

    console.log("Parsed structure:", JSON.stringify(parsed, null, 2));

    // Handle rejection case (single system detected)
    if (parsed.needsRejection || parsed.systems.length < 2) {
      return {
        response: reasoning, // AI already explained the issue conversationally
        parsed
      };
    }

    // Handle clarifying questions
    if (parsed.questions && parsed.questions.length > 0) {
      // Format the reasoning nicely and present options
      return {
        response: reasoning,
        options: parsed.questions.length <= 4 
          ? parsed.questions 
          : parsed.questions.slice(0, 4), // Limit to 4 options for UX
        parsed
      };
    }

    // If Loop has no goal, set it and ask to proceed
    if (!currentLoop.goal || currentLoop.goal === "") {
      const goalResult = mutations.updateGoal(currentLoop, parsed.goal);
      
      if (!goalResult.success) {
        return {
          response: `Error: ${goalResult.error}`,
          parsed
        };
      }

      return {
        response: `${reasoning}\n\n---\n\n✓ Goal set: "${parsed.goal}"\n\nReady to add the steps?`,
        updatedLoop: goalResult.loop,
        options: [
          "Yes, add the steps",
          "Let me modify the goal first",
          "Show me what the steps would be"
        ],
        parsed
      };
    }

    // If goal exists but no steps, offer to build them
    if (currentLoop.steps.length === 0 && parsed.steps.length > 0) {
      return {
        response: `${reasoning}\n\n---\n\nI can add these steps:\n\n${parsed.steps.map((s, i) => `${i + 1}. ${s.name} (${s.system})`).join('\n')}\n\nShould I proceed?`,
        options: [
          "Yes, add all steps",
          "Add them one by one",
          "Let me modify first"
        ],
        parsed
      };
    }

    // For modifications or other cases, just return the reasoning
    return {
      response: reasoning,
      parsed
    };

  } catch (error) {
    console.error("Two-stage handler error:", error);
    return {
      response: "Something went wrong. Please try again."
    };
  }
}

// ============================================================================
// STEP BUILDER HELPER
// ============================================================================

// Map system names to valid Surface types
const SURFACE_MAP: Record<string, Surface> = {
  'Greenhouse': 'Greenhouse',
  'Notion': 'Notion',
  'Slack': 'Slack',
  'Zendesk': 'Zendesk',
  'Salesforce': 'Salesforce',
  'HubSpot': 'HubSpot',
  'Browser': 'Browser',
  'Logic': 'Logic',
  'System': 'System'
};

/**
 * Build all steps from a parsed workflow structure
 */
export async function buildStepsFromParsed(
  currentLoop: Loop,
  parsed: ParsedWorkflow
): Promise<{ loop: Loop; added: string[] }> {
  
  let updatedLoop = currentLoop;
  const added: string[] = [];

  for (let i = 0; i < parsed.steps.length; i++) {
    const step = parsed.steps[i];
    const surface = SURFACE_MAP[step.system] || 'System';
    
    const result = mutations.addStep(
      updatedLoop,
      step.name,
      surface,
      i
    );

    if (result.success && result.loop) {
      updatedLoop = result.loop;
      added.push(`${step.name} (${surface})`);
    } else {
      console.error(`Failed to add step: ${step.name}`, result.error);
    }
  }

  return { loop: updatedLoop, added };
}

/**
 * Build a single step from parsed workflow
 */
export function buildSingleStep(
  currentLoop: Loop,
  step: { name: string; system: string },
  position?: number
): { loop: Loop | undefined; success: boolean; error?: string } {
  
  const surface = SURFACE_MAP[step.system] || 'System';
  const result = mutations.addStep(
    currentLoop,
    step.name,
    surface,
    position ?? currentLoop.steps.length
  );

  return {
    loop: result.loop,
    success: result.success,
    error: result.error
  };
}

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Format systems list for display
 */
export function formatSystemsList(systems: string[]): string {
  if (systems.length === 0) return "No systems detected";
  if (systems.length === 1) return systems[0];
  if (systems.length === 2) return `${systems[0]} and ${systems[1]}`;
  return `${systems.slice(0, -1).join(", ")}, and ${systems[systems.length - 1]}`;
}

/**
 * Check if a workflow is potentially valid (2+ systems)
 */
export function isValidWorkflow(parsed: ParsedWorkflow): boolean {
  return parsed.systems.length >= 2 && !parsed.needsRejection;
}
