/**
 * Loop Validators
 * 
 * Validation functions for Loop state integrity.
 * Validation happens BEFORE mutation, not after.
 */

import { Loop, Surface, ValidationResult } from "@/types/loop";

/**
 * Validates a complete Loop for structural integrity.
 * 
 * Rules:
 * - Must have at least 2 steps
 * - Must span at least 2 different surfaces
 * - Every step must have at least 1 action
 */
export function validateLoop(loop: Loop): ValidationResult {
  const errors: string[] = [];
  const suggestions: string[] = [];

  // Rule 1: Minimum 2 steps
  if (loop.steps.length < 2) {
    errors.push("Loop must have at least 2 steps");
    suggestions.push("Add another step to create a multi-step workflow");
  }

  // Rule 2: Minimum 2 unique surfaces
  const uniqueSurfaces = new Set(loop.steps.map(s => s.surface));
  if (uniqueSurfaces.size < 2) {
    errors.push("Loop must span at least 2 different systems");
    suggestions.push(
      "Perspective is for cross-system work. " +
      "For single-surface automation, try Director instead."
    );
  }

  // Rule 3: Every step must have actions
  loop.steps.forEach((step, idx) => {
    if (!step.actions || step.actions.length === 0) {
      errors.push(`Step ${idx + 1} "${step.name}" has no actions`);
    }
  });

  return {
    valid: errors.length === 0,
    errors: errors.length > 0 ? errors : undefined,
    suggestions: suggestions.length > 0 ? suggestions : undefined
  };
}

/**
 * Validates whether adding a step would maintain Loop validity.
 */
export function validateStepAddition(
  currentLoop: Loop,
  proposedSurface: Surface
): ValidationResult {
  const wouldHaveTwoSteps = currentLoop.steps.length + 1 >= 2;
  
  const surfaces = new Set(currentLoop.steps.map(s => s.surface));
  surfaces.add(proposedSurface);
  const wouldHaveTwoSurfaces = surfaces.size >= 2;

  if (!wouldHaveTwoSteps || !wouldHaveTwoSurfaces) {
    return {
      valid: false,
      errors: ["This addition would not create a valid Loop"],
      suggestions: ["Consider adding steps that span multiple systems"]
    };
  }

  return { valid: true };
}

/**
 * Validates whether removing a step would maintain Loop validity.
 */
export function validateStepRemoval(
  currentLoop: Loop,
  stepIdToRemove: string
): ValidationResult {
  const remainingSteps = currentLoop.steps.filter(s => s.id !== stepIdToRemove);
  
  if (remainingSteps.length < 2) {
    return {
      valid: false,
      errors: ["Cannot remove step - Loop must have at least 2 steps"],
      suggestions: ["Add another step before removing this one"]
    };
  }

  const remainingSurfaces = new Set(remainingSteps.map(s => s.surface));
  if (remainingSurfaces.size < 2) {
    return {
      valid: false,
      errors: ["Cannot remove step - Loop must span at least 2 systems"],
      suggestions: ["Add a step with a different surface before removing this one"]
    };
  }

  return { valid: true };
}

/**
 * Validates a Loop is ready for deployment.
 * More strict than basic validation.
 */
export function validateForDeployment(loop: Loop): ValidationResult {
  // First run basic validation
  const basicValidation = validateLoop(loop);
  if (!basicValidation.valid) {
    return basicValidation;
  }

  const errors: string[] = [];
  const suggestions: string[] = [];

  // Must have a goal
  if (!loop.goal || loop.goal.trim().length === 0) {
    errors.push("Loop must have a goal defined");
    suggestions.push("Describe what this Loop should accomplish");
  }

  // All actions should have descriptions
  loop.steps.forEach((step, stepIdx) => {
    step.actions.forEach((action, actionIdx) => {
      if (!action.description || action.description.trim().length === 0) {
        errors.push(`Step ${stepIdx + 1}, Action ${actionIdx + 1} has no description`);
      }
    });
  });

  return {
    valid: errors.length === 0,
    errors: errors.length > 0 ? errors : undefined,
    suggestions: suggestions.length > 0 ? suggestions : undefined
  };
}

/**
 * Quick check if a Loop has the minimum structural requirements.
 * Faster than full validation for UI feedback.
 */
export function isLoopStructurallyValid(loop: Loop): boolean {
  if (loop.steps.length < 2) return false;
  
  const uniqueSurfaces = new Set(loop.steps.map(s => s.surface));
  if (uniqueSurfaces.size < 2) return false;
  
  return loop.steps.every(step => step.actions && step.actions.length > 0);
}

/**
 * Returns a human-readable summary of Loop validity issues.
 */
export function getValiditySummary(loop: Loop): string {
  const validation = validateLoop(loop);
  
  if (validation.valid) {
    return "Loop is valid and ready for deployment";
  }

  const issues = validation.errors?.join("; ") || "Unknown validation error";
  const suggestion = validation.suggestions?.[0] || "";
  
  return `${issues}. ${suggestion}`.trim();
}
