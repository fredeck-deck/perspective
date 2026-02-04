/**
 * Loop Mutations
 * 
 * Pure functions that transform Loop state.
 * Loop state is IMMUTABLE - mutations return new Loop objects.
 * 
 * Every operation validates before mutating.
 * No silent failures - every operation reports success or failure.
 */

import { 
  Loop, 
  Step, 
  Action, 
  Surface, 
  ActionType, 
  GuidanceType,
  Guidance 
} from "@/types/loop";
import { validateLoop, validateStepRemoval } from "@/validators/loop";

// Generate unique IDs
function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

export interface MutationResult {
  success: boolean;
  loop?: Loop;
  error?: string;
  change?: string;
}

/**
 * Creates a new empty Loop
 */
export function createLoop(goal: string): Loop {
  return {
    id: generateId(),
    goal,
    status: "draft",
    steps: []
  };
}

/**
 * Adds a step to the Loop at the specified position
 */
export function addStep(
  loop: Loop,
  name: string,
  surface: Surface,
  position?: number
): MutationResult {
  const newStep: Step = {
    id: generateId(),
    name,
    surface,
    actions: []
  };

  const newSteps = [...loop.steps];
  const insertPos = position ?? newSteps.length;
  newSteps.splice(insertPos, 0, newStep);

  const newLoop = { ...loop, steps: newSteps };

  return {
    success: true,
    loop: newLoop,
    change: `Added step "${name}" (${surface}) at position ${insertPos + 1}`
  };
}

/**
 * Moves a step to a new position
 */
export function moveStep(
  loop: Loop,
  stepId: string,
  newPosition: number
): MutationResult {
  const stepIndex = loop.steps.findIndex(s => s.id === stepId);
  
  if (stepIndex === -1) {
    return {
      success: false,
      error: `Step with id ${stepId} not found`
    };
  }

  const newSteps = [...loop.steps];
  const [step] = newSteps.splice(stepIndex, 1);
  
  // Clamp position to valid range
  const clampedPosition = Math.max(0, Math.min(newPosition, newSteps.length));
  newSteps.splice(clampedPosition, 0, step);

  const newLoop = { ...loop, steps: newSteps };

  return {
    success: true,
    loop: newLoop,
    change: `Moved step "${step.name}" from position ${stepIndex + 1} to ${clampedPosition + 1}`
  };
}

/**
 * Removes a step from the Loop
 * Validates that removal maintains Loop integrity
 */
export function removeStep(
  loop: Loop,
  stepId: string
): MutationResult {
  const stepIndex = loop.steps.findIndex(s => s.id === stepId);
  
  if (stepIndex === -1) {
    return {
      success: false,
      error: `Step with id ${stepId} not found`
    };
  }

  // Validate removal won't break Loop
  const validation = validateStepRemoval(loop, stepId);
  if (!validation.valid) {
    return {
      success: false,
      error: validation.errors?.[0] || "Cannot remove step"
    };
  }

  const removedStep = loop.steps[stepIndex];
  const newSteps = loop.steps.filter(s => s.id !== stepId);
  const newLoop = { ...loop, steps: newSteps };

  return {
    success: true,
    loop: newLoop,
    change: `Removed step "${removedStep.name}"`
  };
}

/**
 * Renames a step
 */
export function renameStep(
  loop: Loop,
  stepId: string,
  newName: string
): MutationResult {
  const stepIndex = loop.steps.findIndex(s => s.id === stepId);
  
  if (stepIndex === -1) {
    return {
      success: false,
      error: `Step with id ${stepId} not found`
    };
  }

  const oldName = loop.steps[stepIndex].name;
  const newSteps = [...loop.steps];
  newSteps[stepIndex] = { ...newSteps[stepIndex], name: newName };

  return {
    success: true,
    loop: { ...loop, steps: newSteps },
    change: `Renamed step "${oldName}" to "${newName}"`
  };
}

/**
 * Changes a step's surface
 */
export function changeStepSurface(
  loop: Loop,
  stepId: string,
  newSurface: Surface
): MutationResult {
  const stepIndex = loop.steps.findIndex(s => s.id === stepId);
  
  if (stepIndex === -1) {
    return {
      success: false,
      error: `Step with id ${stepId} not found`
    };
  }

  const newSteps = [...loop.steps];
  newSteps[stepIndex] = { ...newSteps[stepIndex], surface: newSurface };

  const newLoop = { ...loop, steps: newSteps };
  
  // Validate the change doesn't break surface diversity
  const validation = validateLoop(newLoop);
  if (!validation.valid && validation.errors?.some(e => e.includes("2 different systems"))) {
    return {
      success: false,
      error: "Cannot change surface - Loop must span at least 2 different systems"
    };
  }

  return {
    success: true,
    loop: newLoop,
    change: `Changed step "${newSteps[stepIndex].name}" surface to ${newSurface}`
  };
}

/**
 * Adds an action to a step
 */
export function addAction(
  loop: Loop,
  stepId: string,
  description: string,
  type: ActionType,
  constraints?: string[]
): MutationResult {
  const stepIndex = loop.steps.findIndex(s => s.id === stepId);
  
  if (stepIndex === -1) {
    return {
      success: false,
      error: `Step with id ${stepId} not found`
    };
  }

  const newAction: Action = {
    id: generateId(),
    description,
    type,
    constraints
  };

  const newSteps = [...loop.steps];
  newSteps[stepIndex] = {
    ...newSteps[stepIndex],
    actions: [...newSteps[stepIndex].actions, newAction]
  };

  const newLoop = { ...loop, steps: newSteps };

  return {
    success: true,
    loop: newLoop,
    change: `Added action "${description}" to step "${newSteps[stepIndex].name}"`
  };
}

/**
 * Updates an action's description
 */
export function updateAction(
  loop: Loop,
  actionId: string,
  description: string
): MutationResult {
  let found = false;
  let stepName = "";
  
  const newSteps = loop.steps.map(step => {
    const actionIndex = step.actions.findIndex(a => a.id === actionId);
    if (actionIndex !== -1) {
      found = true;
      stepName = step.name;
      const newActions = [...step.actions];
      newActions[actionIndex] = { ...newActions[actionIndex], description };
      return { ...step, actions: newActions };
    }
    return step;
  });

  if (!found) {
    return {
      success: false,
      error: `Action with id ${actionId} not found`
    };
  }

  return {
    success: true,
    loop: { ...loop, steps: newSteps },
    change: `Updated action in step "${stepName}"`
  };
}

/**
 * Updates an action's type
 */
export function updateActionType(
  loop: Loop,
  actionId: string,
  type: ActionType
): MutationResult {
  let found = false;
  let stepName = "";
  
  const newSteps = loop.steps.map(step => {
    const actionIndex = step.actions.findIndex(a => a.id === actionId);
    if (actionIndex !== -1) {
      found = true;
      stepName = step.name;
      const newActions = [...step.actions];
      newActions[actionIndex] = { ...newActions[actionIndex], type };
      return { ...step, actions: newActions };
    }
    return step;
  });

  if (!found) {
    return {
      success: false,
      error: `Action with id ${actionId} not found`
    };
  }

  return {
    success: true,
    loop: { ...loop, steps: newSteps },
    change: `Changed action type to "${type}" in step "${stepName}"`
  };
}

/**
 * Removes an action from a step
 */
export function removeAction(
  loop: Loop,
  actionId: string
): MutationResult {
  let found = false;
  let stepName = "";
  let actionDesc = "";
  
  const newSteps = loop.steps.map(step => {
    const actionIndex = step.actions.findIndex(a => a.id === actionId);
    if (actionIndex !== -1) {
      found = true;
      stepName = step.name;
      actionDesc = step.actions[actionIndex].description;
      return { 
        ...step, 
        actions: step.actions.filter(a => a.id !== actionId) 
      };
    }
    return step;
  });

  if (!found) {
    return {
      success: false,
      error: `Action with id ${actionId} not found`
    };
  }

  return {
    success: true,
    loop: { ...loop, steps: newSteps },
    change: `Removed action "${actionDesc}" from step "${stepName}"`
  };
}

/**
 * Moves an action within a step
 */
export function moveAction(
  loop: Loop,
  stepId: string,
  actionId: string,
  newPosition: number
): MutationResult {
  const stepIndex = loop.steps.findIndex(s => s.id === stepId);
  
  if (stepIndex === -1) {
    return {
      success: false,
      error: `Step with id ${stepId} not found`
    };
  }

  const step = loop.steps[stepIndex];
  const actionIndex = step.actions.findIndex(a => a.id === actionId);
  
  if (actionIndex === -1) {
    return {
      success: false,
      error: `Action with id ${actionId} not found in step`
    };
  }

  const newActions = [...step.actions];
  const [action] = newActions.splice(actionIndex, 1);
  const clampedPosition = Math.max(0, Math.min(newPosition, newActions.length));
  newActions.splice(clampedPosition, 0, action);

  const newSteps = [...loop.steps];
  newSteps[stepIndex] = { ...step, actions: newActions };

  return {
    success: true,
    loop: { ...loop, steps: newSteps },
    change: `Moved action in step "${step.name}" from position ${actionIndex + 1} to ${clampedPosition + 1}`
  };
}

/**
 * Updates the Loop goal
 */
export function updateGoal(
  loop: Loop,
  newGoal: string
): MutationResult {
  return {
    success: true,
    loop: { ...loop, goal: newGoal },
    change: `Updated goal to: "${newGoal}"`
  };
}

/**
 * Sets the Loop cadence
 */
export function setCadence(
  loop: Loop,
  cadence: string
): MutationResult {
  return {
    success: true,
    loop: { ...loop, cadence },
    change: `Set cadence to: "${cadence}"`
  };
}

/**
 * Updates the Loop status
 */
export function setStatus(
  loop: Loop,
  status: "draft" | "deployed" | "paused"
): MutationResult {
  // Validate before deploying
  if (status === "deployed") {
    const validation = validateLoop(loop);
    if (!validation.valid) {
      return {
        success: false,
        error: validation.errors?.[0] || "Loop is not valid for deployment"
      };
    }
  }

  return {
    success: true,
    loop: { ...loop, status },
    change: `Changed status to: "${status}"`
  };
}

/**
 * Adds guidance to a step or action
 */
export function addGuidance(
  loop: Loop,
  targetId: string,
  content: string,
  type: GuidanceType
): MutationResult {
  const newGuidance: Guidance = { 
    type, 
    content, 
    attached_to: targetId 
  };

  // Try to find target as a step
  const stepIndex = loop.steps.findIndex(s => s.id === targetId);
  if (stepIndex !== -1) {
    const newSteps = [...loop.steps];
    const guidance = newSteps[stepIndex].guidance || [];
    newSteps[stepIndex] = {
      ...newSteps[stepIndex],
      guidance: [...guidance, newGuidance]
    };
    return {
      success: true,
      loop: { ...loop, steps: newSteps },
      change: `Added ${type} guidance to step "${newSteps[stepIndex].name}"`
    };
  }

  // Try to find target as an action
  let found = false;
  let stepName = "";
  const newSteps = loop.steps.map(step => {
    const actionIndex = step.actions.findIndex(a => a.id === targetId);
    if (actionIndex !== -1) {
      found = true;
      stepName = step.name;
      const guidance = step.guidance || [];
      return {
        ...step,
        guidance: [...guidance, newGuidance]
      };
    }
    return step;
  });

  if (!found) {
    return {
      success: false,
      error: `Target with id ${targetId} not found`
    };
  }

  return {
    success: true,
    loop: { ...loop, steps: newSteps },
    change: `Added ${type} guidance to action in step "${stepName}"`
  };
}

/**
 * Removes guidance from a step or action
 */
export function removeGuidance(
  loop: Loop,
  stepId: string,
  guidanceIndex: number
): MutationResult {
  const stepIndex = loop.steps.findIndex(s => s.id === stepId);
  
  if (stepIndex === -1) {
    return {
      success: false,
      error: `Step with id ${stepId} not found`
    };
  }

  const step = loop.steps[stepIndex];
  if (!step.guidance || guidanceIndex >= step.guidance.length) {
    return {
      success: false,
      error: "Guidance not found"
    };
  }

  const newGuidance = [...step.guidance];
  newGuidance.splice(guidanceIndex, 1);

  const newSteps = [...loop.steps];
  newSteps[stepIndex] = {
    ...step,
    guidance: newGuidance.length > 0 ? newGuidance : undefined
  };

  return {
    success: true,
    loop: { ...loop, steps: newSteps },
    change: `Removed guidance from step "${step.name}"`
  };
}

/**
 * Adds constraints to an action
 */
export function addActionConstraint(
  loop: Loop,
  actionId: string,
  constraint: string
): MutationResult {
  let found = false;
  let stepName = "";
  
  const newSteps = loop.steps.map(step => {
    const actionIndex = step.actions.findIndex(a => a.id === actionId);
    if (actionIndex !== -1) {
      found = true;
      stepName = step.name;
      const newActions = [...step.actions];
      const constraints = newActions[actionIndex].constraints || [];
      newActions[actionIndex] = { 
        ...newActions[actionIndex], 
        constraints: [...constraints, constraint] 
      };
      return { ...step, actions: newActions };
    }
    return step;
  });

  if (!found) {
    return {
      success: false,
      error: `Action with id ${actionId} not found`
    };
  }

  return {
    success: true,
    loop: { ...loop, steps: newSteps },
    change: `Added constraint to action in step "${stepName}"`
  };
}

// Export all mutations as a named object for the compiler
export const mutations = {
  createLoop,
  addStep,
  moveStep,
  removeStep,
  renameStep,
  changeStepSurface,
  addAction,
  updateAction,
  updateActionType,
  removeAction,
  moveAction,
  updateGoal,
  setCadence,
  setStatus,
  addGuidance,
  removeGuidance,
  addActionConstraint,
} as const;

export type MutationType = keyof typeof mutations;
