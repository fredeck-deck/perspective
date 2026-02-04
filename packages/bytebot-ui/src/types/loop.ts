/**
 * Loop Type Definitions
 * 
 * Core types for the Perspective Loop system.
 * Loop state is the SINGLE SOURCE OF TRUTH - chat compiles to mutations.
 */

export type Surface = 
  | "Greenhouse"
  | "Notion" 
  | "Slack" 
  | "Zendesk"
  | "Salesforce"
  | "HubSpot"
  | "Browser" 
  | "Logic" 
  | "System";

export type ActionType = 
  | "read" 
  | "write" 
  | "decide" 
  | "wait" 
  | "compute"
  | "run_playbook"; // Optional: execute a reusable playbook

export type LoopStatus = 
  | "draft" 
  | "deployed" 
  | "paused";

export type GuidanceType = 
  | "text" 
  | "document" 
  | "video";

export interface Action {
  id: string;
  title?: string; // Short action title
  description: string; // Full instruction (agent-readable)
  type: ActionType;
  constraints?: string[];
  guidance?: Guidance[]; // Optional action-level guidance, collapsed by default
  playbookId?: string; // If type is run_playbook, the playbook to execute
}

export interface Guidance {
  type: GuidanceType;
  content: string;
  attached_to: string; // ID of step or action
}

export interface Step {
  id: string;
  name: string;
  surface: Surface;
  intent?: string; // Success condition / what this step accomplishes
  actions: Action[];
  guidance?: Guidance[]; // Step-level guidance, collapsed by default
  playbookIds?: string[]; // Optional playbooks attached to this step
}

export interface Loop {
  id: string;
  goal: string;
  status: LoopStatus;
  cadence?: string;
  schedule?: string; // Cron or interval for scheduled loops
  steps: Step[];
}

// ============================================================
// PLAYBOOKS (formerly Task Library) - Reusable Procedures
// ============================================================
export interface Playbook {
  id: string;
  title: string;
  description: string;
  steps: string[]; // Instructions
  category?: string;
  isGlobal: boolean; // true = available in all loops
}

// ============================================================
// GUIDELINES (formerly Policies) - GLOBAL Rules
// ============================================================
export type GuidelineCategory = 'tone' | 'compliance' | 'business' | 'escalation' | 'other';

export interface GuidelineItem {
  id: string;
  title: string;
  category: GuidelineCategory;
  content: string;
  attachments?: Array<{ type: GuidanceType; url: string; name: string }>;
  isActive: boolean;
}

export interface GuidelinesConfig {
  guidelines: GuidelineItem[];
  lastUpdated: string;
}

export interface ValidationResult {
  valid: boolean;
  errors?: string[];
  suggestions?: string[];
}

// Surface metadata for UI rendering
export const SURFACE_METADATA: Record<Surface, { label: string; color: string; icon: string }> = {
  Greenhouse: { label: "Greenhouse", color: "bg-emerald-600", icon: "Users" },
  Notion: { label: "Notion", color: "bg-zinc-800", icon: "FileText" },
  Slack: { label: "Slack", color: "bg-purple-600", icon: "MessageSquare" },
  Zendesk: { label: "Zendesk", color: "bg-green-600", icon: "Headphones" },
  Salesforce: { label: "Salesforce", color: "bg-blue-500", icon: "Cloud" },
  HubSpot: { label: "HubSpot", color: "bg-orange-500", icon: "Target" },
  Browser: { label: "Browser", color: "bg-blue-600", icon: "Globe" },
  Logic: { label: "Logic", color: "bg-amber-600", icon: "Cpu" },
  System: { label: "System", color: "bg-zinc-600", icon: "Settings" },
};

// Action type metadata for UI rendering
export const ACTION_TYPE_METADATA: Record<ActionType, { label: string; color: string }> = {
  read: { label: "Read", color: "text-blue-400" },
  write: { label: "Write", color: "text-green-400" },
  decide: { label: "Decide", color: "text-amber-400" },
  wait: { label: "Wait", color: "text-zinc-400" },
  compute: { label: "Compute", color: "text-purple-400" },
  run_playbook: { label: "Playbook", color: "text-cyan-400" },
};
