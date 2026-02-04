/**
 * Unified Procedure Types
 * 
 * ProcedureStep is the single canonical primitive for both Loops and Tasks.
 * - Loop = container that runs steps with trigger/schedule/cadence
 * - Task = reusable named sequence of steps with inputs/outputs
 */

// ============================================================
// CORE PRIMITIVES
// ============================================================

export interface AttachmentRef {
  id: string;
  name: string;
  url: string;
  type: 'doc' | 'video' | 'link' | 'image';
}

export interface StepGuidance {
  text?: string;
  links?: string[];
  attachments?: AttachmentRef[];
}

export interface StepInput {
  key: string;
  label?: string;
  description?: string;
  required?: boolean;
  type?: 'text' | 'email' | 'url' | 'number' | 'select';
  options?: string[]; // For select type
  defaultValue?: string;
}

export interface StepOutput {
  key: string;
  label?: string;
  description?: string;
}

export interface StepSystem {
  name?: string;
  url?: string;
}

export type StepRisk = 'low' | 'medium' | 'high';

export interface StepMeta {
  risk?: StepRisk;
  tags?: string[];
  estimatedDuration?: number; // seconds
}

/**
 * ProcedureStep - The universal unit of work
 * Used identically in Loops and Tasks
 */
export interface ProcedureStep {
  id: string;
  title: string;
  instruction: string;
  system?: StepSystem;
  guidance?: StepGuidance;
  inputs?: StepInput[];
  outputs?: StepOutput[];
  meta?: StepMeta;
}

/**
 * TaskRefStep - A reference to a Task within a Loop
 * When executed, expands to run all steps from the referenced Task
 */
export interface TaskRefStep {
  kind: 'task_ref';
  id: string;
  taskId: string;
  titleOverride?: string;
}

/**
 * Type guard for TaskRefStep
 */
export function isTaskRefStep(step: ProcedureStep | TaskRefStep): step is TaskRefStep {
  return 'kind' in step && step.kind === 'task_ref';
}

/**
 * Type guard for ProcedureStep
 */
export function isProcedureStep(step: ProcedureStep | TaskRefStep): step is ProcedureStep {
  return !('kind' in step) || step.kind !== 'task_ref';
}

// ============================================================
// TASK (Reusable procedure)
// ============================================================

export type TaskCategory = 
  | 'customer-ops' 
  | 'marketing' 
  | 'collection' 
  | 'compliance' 
  | 'admin' 
  | 'other';

export type TaskStatus = 'draft' | 'published' | 'archived';

export interface TaskProcedure {
  id: string;
  title: string;
  description?: string;
  category?: TaskCategory;
  steps: ProcedureStep[];
  inputs?: StepInput[]; // Task-level inputs (in addition to step inputs)
  outputs?: StepOutput[]; // Task-level outputs
  status: TaskStatus;
  createdAt: string;
  updatedAt: string;
  totalAttempts: number;
  successfulCompletions: number;
  // Derived
  systems?: string[]; // Computed from steps
}

// ============================================================
// LOOP (Continuous/scheduled execution container)
// ============================================================

export type LoopTrigger = 'scheduled' | 'event' | 'continuous' | 'manual';

export type LoopCadence = 'continuous' | 'scheduled' | 'event';

export interface LoopSchedule {
  cron?: string;
  interval?: string; // e.g., "30m", "1h", "1d"
  timezone?: string;
  description?: string; // e.g., "Every morning at 9am"
}

export interface LoopEscalation {
  onFailure?: 'alert' | 'pause' | 'continue';
  maxRetries?: number;
  alertChannels?: string[];
}

export type LoopStatus = 'draft' | 'deployed' | 'paused' | 'archived';

export interface LoopDefinition {
  id: string;
  title: string;
  goal?: string;
  steps: Array<ProcedureStep | TaskRefStep>;
  trigger?: LoopTrigger;
  cadence?: LoopCadence;
  schedule?: LoopSchedule;
  escalation?: LoopEscalation;
  status: LoopStatus;
  createdAt: string;
  updatedAt: string;
  // Derived
  systems?: string[]; // Computed from steps + task refs
  stepCount?: number; // Including expanded task steps
}

// ============================================================
// UTILITIES
// ============================================================

/**
 * Extract all systems from a loop (including from task refs)
 */
export function deriveLoopSystems(
  loop: LoopDefinition, 
  taskLibrary: TaskProcedure[]
): string[] {
  const systems = new Set<string>();
  
  for (const step of loop.steps) {
    if (isTaskRefStep(step)) {
      const task = taskLibrary.find(t => t.id === step.taskId);
      if (task) {
        task.steps.forEach(s => {
          if (s.system?.name) systems.add(s.system.name);
          if (s.system?.url) systems.add(s.system.url);
        });
      }
    } else {
      if (step.system?.name) systems.add(step.system.name);
      if (step.system?.url) systems.add(step.system.url);
    }
  }
  
  return Array.from(systems);
}

/**
 * Count total steps including expanded task refs
 */
export function countLoopSteps(
  loop: LoopDefinition,
  taskLibrary: TaskProcedure[]
): number {
  let count = 0;
  
  for (const step of loop.steps) {
    if (isTaskRefStep(step)) {
      const task = taskLibrary.find(t => t.id === step.taskId);
      count += task?.steps.length || 1;
    } else {
      count++;
    }
  }
  
  return count;
}

/**
 * Generate a unique step ID
 */
export function generateStepId(): string {
  return `step_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
}

/**
 * Create a blank ProcedureStep
 */
export function createBlankStep(partialData?: Partial<ProcedureStep>): ProcedureStep {
  return {
    id: generateStepId(),
    title: '',
    instruction: '',
    ...partialData
  };
}

/**
 * Create a TaskRefStep
 */
export function createTaskRefStep(taskId: string, titleOverride?: string): TaskRefStep {
  return {
    kind: 'task_ref',
    id: generateStepId(),
    taskId,
    titleOverride
  };
}

// ============================================================
// ADAPTERS (for migrating existing data)
// ============================================================

/**
 * Convert legacy Task format to TaskProcedure
 */
export function adaptLegacyTask(legacy: {
  id: string;
  title: string;
  description?: string;
  type?: string;
  systems?: string[];
  procedureSteps?: Array<{
    id: string;
    instructions: string;
    guidance?: string;
    source?: string;
  }>;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
  totalAttempts?: number;
  successfulCompletions?: number;
}): TaskProcedure {
  return {
    id: legacy.id,
    title: legacy.title,
    description: legacy.description,
    category: (legacy.type as TaskCategory) || 'other',
    steps: (legacy.procedureSteps || []).map(ps => ({
      id: ps.id,
      title: ps.instructions.slice(0, 50),
      instruction: ps.instructions,
      system: ps.source ? { url: ps.source } : undefined,
      guidance: ps.guidance ? { text: ps.guidance } : undefined
    })),
    status: (legacy.status as TaskStatus) || 'draft',
    createdAt: legacy.createdAt || new Date().toISOString(),
    updatedAt: legacy.updatedAt || new Date().toISOString(),
    totalAttempts: legacy.totalAttempts || 0,
    successfulCompletions: legacy.successfulCompletions || 0,
    systems: legacy.systems
  };
}

/**
 * Convert TaskProcedure back to legacy format (for compatibility)
 */
export function toLegacyTask(task: TaskProcedure): {
  id: string;
  title: string;
  description: string;
  type: string;
  systems: string[];
  procedureSteps: Array<{
    id: string;
    instructions: string;
    guidance?: string;
    source?: string;
  }>;
  escalationRules?: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  totalAttempts: number;
  successfulCompletions: number;
} {
  return {
    id: task.id,
    title: task.title,
    description: task.description || '',
    type: task.category || 'other',
    systems: task.systems || task.steps.map(s => s.system?.name || s.system?.url).filter(Boolean) as string[],
    procedureSteps: task.steps.map(s => ({
      id: s.id,
      instructions: s.instruction,
      guidance: s.guidance?.text,
      source: s.system?.url || s.system?.name
    })),
    status: task.status,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    totalAttempts: task.totalAttempts,
    successfulCompletions: task.successfulCompletions
  };
}
