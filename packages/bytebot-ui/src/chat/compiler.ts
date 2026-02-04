/**
 * Loop Chat Compiler
 * 
 * Transforms AI interpretations into Loop mutations.
 * This is the bridge between natural language and Loop state.
 * 
 * Chat NEVER executes work - only mutates state.
 * Agents execute from Loop state, not chat history.
 */

import { Loop } from "@/types/loop";
import { mutations, MutationResult } from "@/mutations/loop";
import { validateLoop } from "@/validators/loop";
import { 
  CompilerResponse, 
  MutationResponse, 
  ClarificationResponse, 
  RejectionResponse,
  parseCompilerResponse 
} from "@/prompts/loop-compiler-system";

export type ChatResponseType = 
  | "mutation_applied"
  | "clarification_needed"
  | "rejected"
  | "error";

export interface ChatResponse {
  type: ChatResponseType;
  message: string;
  loop?: Loop;
  options?: string[];
  change?: string;
  confidence?: "high" | "medium" | "low";
}

export interface CompilerContext {
  currentLoop: Loop;
  userMessage: string;
}

// Map from AI response function names to mutation function names
const MUTATION_FUNCTION_MAP: Record<string, keyof typeof mutations> = {
  addStep: "addStep",
  moveStep: "moveStep",
  removeStep: "removeStep",
  addAction: "addAction",
  updateAction: "updateAction",
  removeAction: "removeAction",
  updateGoal: "updateGoal",
  setCadence: "setCadence",
  addGuidance: "addGuidance"
};

/**
 * Compiles a raw AI response into a Loop mutation.
 * 
 * The AI provides JSON-only output, and we parse and execute
 * the appropriate mutation on the Loop state.
 */
export async function compileUserMessage(
  context: CompilerContext,
  rawAIResponse: string
): Promise<ChatResponse> {
  
  // Parse the AI response
  const parsed = parseCompilerResponse(rawAIResponse);
  
  if (!parsed) {
    return {
      type: "error",
      message: "I couldn't process that request. Please try rephrasing."
    };
  }

  // Handle based on response type
  switch (parsed.type) {
    case "clarification":
      return handleClarification(parsed);
    
    case "rejection":
      return handleRejection(parsed);
    
    case "mutation":
      return handleMutation(context.currentLoop, parsed);
    
    default:
      return {
        type: "error",
        message: "Unexpected response type from compiler."
      };
  }
}

/**
 * Handle clarification responses
 */
function handleClarification(response: ClarificationResponse): ChatResponse {
  const optionsList = response.options
    .map((opt, i) => `${i + 1}. ${opt}`)
    .join("\n");
  
  return {
    type: "clarification_needed",
    message: `${response.question}\n\n${optionsList}`,
    options: response.options
  };
}

/**
 * Handle rejection responses
 */
function handleRejection(response: RejectionResponse): ChatResponse {
  return {
    type: "rejected",
    message: `${response.reason}\n\n${response.suggestion}`
  };
}

/**
 * Handle mutation responses
 */
function handleMutation(currentLoop: Loop, response: MutationResponse): ChatResponse {
  const { function: fnName, params } = response.mutation;
  
  // Map function name to actual mutation
  const mutationKey = MUTATION_FUNCTION_MAP[fnName];
  
  if (!mutationKey || !(mutationKey in mutations)) {
    return {
      type: "error",
      message: `Unknown mutation function: ${fnName}`
    };
  }

  try {
    // Get the mutation function and execute it
    const mutationFn = mutations[mutationKey] as (...args: unknown[]) => MutationResult;
    const result: MutationResult = mutationFn(currentLoop, ...params);

    if (!result.success) {
      // Mutation failed - check if Loop would be invalid
      const validation = validateLoop(currentLoop);
      if (!validation.valid) {
        return {
          type: "rejected",
          message: `${result.error || "Change not applied"}\n\n${validation.suggestions?.[0] || "Review the Loop structure."}`
        };
      }

      return {
        type: "error",
        message: result.error || "Mutation failed"
      };
    }

    // Success!
    return {
      type: "mutation_applied",
      message: result.change || "Loop updated",
      loop: result.loop,
      change: result.change,
      confidence: response.confidence
    };
  } catch (error) {
    return {
      type: "error",
      message: error instanceof Error ? error.message : "Unknown error during mutation"
    };
  }
}

/**
 * Creates a user prompt for the AI with current Loop state
 */
export function createUserPrompt(loop: Loop, userMessage: string): string {
  return `Current Loop State:
${JSON.stringify(loop, null, 2)}

User Message: ${userMessage}`;
}

/**
 * Parses a raw AI response - delegates to the typed parser
 */
export function parseAIResponse(rawResponse: string): CompilerResponse | null {
  return parseCompilerResponse(rawResponse);
}

/**
 * Legacy validation function for backwards compatibility
 * Now delegates to the typed parser which does validation
 */
export function validateInterpretation(interpretation: unknown): boolean {
  if (!interpretation || typeof interpretation !== "object") {
    return false;
  }
  
  const resp = interpretation as CompilerResponse;
  
  if (!resp.type) {
    return false;
  }
  
  return ["mutation", "clarification", "rejection"].includes(resp.type);
}
