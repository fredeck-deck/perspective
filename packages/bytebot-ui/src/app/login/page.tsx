"use client";

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight, 
  Loader2,
  PlusCircle,
  Globe,
  Hash,
  Database,
  Cpu,
  Check,
  CheckCircle,
  MoreHorizontal,
  Trash2,
  Lock,
  MousePointer,
  Cloud,
  MessageSquare,
  FileText,
  Paperclip,
  Upload,
  Image,
  Camera,
  Monitor,
  Zap,
  Clock,
  Play,
  Pause,
  BookOpen,
  FileOutput,
  Plus,
  Send,
  Linkedin,
  Twitter,
  FileSpreadsheet,
  Table,
  Layers,
  Headphones,
  HelpCircle,
  BarChart3,
  DollarSign,
  Receipt,
  Newspaper,
  Activity,
  Bot,
  AlertTriangle,
  Settings,
  X,
  ExternalLink,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Bell,
  Shield,
  Users,
  Eye,
  History,
  ShieldCheck,
  Link2,
  Building2,
  Mail,
  Trash,
  User,
  LogOut,
  CreditCard,
  Users2,
  Archive,
  Pencil,
  AlertCircle,
  Video,
  RotateCcw,
  Smartphone,
  Key,
  Edit3
} from 'lucide-react';

// Import unified procedure types and components
import type {
  TaskProcedure,
  TaskCategory
} from '@/types/procedure';

// Import UI components
import { InfoTooltip } from '@/components/ui/tooltip';
import { MoveToTaskModal, InsertTaskModal } from '@/components/procedure';

// Import PAC Invariant Spine - Ontology, Guardrails & Decision Engine
import {
  classifyArtifact,
  canPromoteProcedureToLoop,
  isExplicitLoopRequest,
  analyzeForExtraction,
  // materializeSteps,  // Available for future step materialization
  // inferTemporalDefaults,  // Available for future temporal inference
  classifyConsequence,
  checkSurfaceRequirement,
  detectScopeShift,
  runAcceptanceTests,
  PAC_CONFIG,
  type ClassificationResult,
  type ConsequenceClassification,
  type SurfaceRequirement,
  type ScopeShiftResult,
} from '@/lib/pac-invariants';

const SIDEBAR_MIN_WIDTH = 260;
const SIDEBAR_MAX_WIDTH = 560;
const SIDEBAR_DEFAULT_WIDTH = 320;
const SIDEBAR_STORAGE_KEY = 'perspective-sidebar-width';

// ============================================================
// PERSPECTIVE AI CHAT (PAC) - Bare-Bone Model
// ============================================================
// 
// Core Behaviors:
// 1. DETECT SOURCES - Identify systems (Slack, Notion, HubSpot, etc.) from user input
// 2. IDENTIFY STEPS - Extract the sequential steps of the Loop
// 3. OPPORTUNITY MINDSET - Every message is a chance to:
//    - Refine the current loop (add/modify sources, steps)
//    - Start fresh (if user clearly wants a different loop)
//    - Ask for clarification (when unsure)
// 4. VISUAL CLARITY - Sources shown at top, steps shown in sequence
// ============================================================

// Conversation Working Set (CWS) - Single Source of Truth
// All PAC state lives in ONE canonical structure. No scattered booleans, no duplicated tracking.
type ConversationWorkingSet = {
  // === ARTIFACT STATE ===
  artifact: {
    type: 'loop' | 'procedure' | null;
    goal: string | null;
    confidence: 'high' | 'medium' | 'low' | 'none';
  };
  
  // === SOURCES (keyed by stable ID) ===
  sources: Record<string, {
    id: string;              // Stable ID: normalized name (e.g., "zendesk")
    displayName: string;     // User-facing: "Zendesk"
    url: string | null;
    urlStatus: 'unknown' | 'provided' | 'provided_incomplete' | 'confirmed';
    urlAttempts: string[];   // All user attempts
  }>;
  
  // === STEPS ===
  steps: Array<{
    id: string;
    description: string;
    sourceId: string | null;
    inferred: boolean;
  }>;
  
  // === SCHEDULE ===
  schedule: {
    type: 'continuous' | 'scheduled' | 'event' | 'unknown';
    detail: string | null;
  };
  
  // === QUESTION REGISTRY (ask-once guarantee) ===
  questions: Record<string, {
    id: string;              // Stable ID: "q-url-zendesk", "q-schedule", "q-surface"
    text: string;
    priority: 'critical' | 'medium' | 'low';
    status: 'pending' | 'asked' | 'answered' | 'deferred';
    askedAt: number | null;
    answeredAt: number | null;
    answeredWith: string | null;
    sourceId?: string;
  }>;
  
  // === CONVERSATION META ===
  turnsWithoutProgress: number;
  lastWarningLevel: 'none' | 'gentle' | 'direct' | 'firm';
  
  // === ACTIONABILITY TRACKING ===
  // Helper guidance is allowed ONLY before first actionable input
  // After first actionable input: draft, refine, or ask targeted clarification only
  hasFirstActionableInput: boolean;  // Set to true once, never unset
};

// Helper to create empty CWS
function createEmptyCWS(): ConversationWorkingSet {
  return {
    artifact: { type: null, goal: null, confidence: 'none' },
    sources: {},
    steps: [],
    schedule: { type: 'unknown', detail: null },
    questions: {},
    turnsWithoutProgress: 0,
    lastWarningLevel: 'none',
    hasFirstActionableInput: false  // Set true on first actionable input, never unset
  };
}

// ============================================================
// ACTIONABILITY CLASSIFIER
// ============================================================
// Determines if a user message is actionable (contains intent/info PAC can act on)
// vs non-actionable noise (greetings, nonsense, empty)

function classifyActionability(userMessage: string): { actionable: boolean; reason?: string } {
  const trimmed = userMessage.trim();
  
  // Non-actionable: empty or very short
  if (trimmed.length < 3) {
    return { actionable: false, reason: 'too_short' };
  }
  
  // Non-actionable: pure greetings/noise
  const noisePatterns = [
    /^(hi|hello|hey|yo|sup|hiya|howdy)[\s!.?]*$/i,
    /^(thanks|thank you|thx|ty)[\s!.?]*$/i,
    /^(ok|okay|k|sure|yes|no|yep|nope)[\s!.?]*$/i,
    /^(test|testing|asdf|aaa+|zzz+)[\s!.?]*$/i,
    /^[\s\p{Emoji}\p{P}]+$/u,  // Only emoji/punctuation
  ];
  
  if (noisePatterns.some(p => p.test(trimmed))) {
    return { actionable: false, reason: 'noise' };
  }
  
  // Actionable: contains system names, URLs, action verbs, or substantive description
  const actionableSignals = [
    // System/tool names
    /\b(slack|notion|salesforce|hubspot|zendesk|jira|linear|github|airtable|gmail|intercom)\b/i,
    // URLs or domains
    /\b([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}\b/,
    // Action verbs
    /\b(connect|sync|monitor|check|update|create|send|fetch|pull|push|notify|alert|when|every|daily|hourly)\b/i,
    // Workflow language
    /\b(whenever|if|then|and then|after|before|step|workflow|automate|loop|procedure)\b/i,
    // Substantive length with verbs
    /.{20,}/,  // At least 20 chars suggests intent
  ];
  
  if (actionableSignals.some(p => p.test(trimmed))) {
    return { actionable: true };
  }
  
  // Default: if it's longer than 10 chars, assume actionable
  if (trimmed.length > 10) {
    return { actionable: true };
  }
  
  return { actionable: false, reason: 'unclear' };
}

// PAC Loop Definition - the extracted understanding
type PACLoopDefinition = {
  // Sources/Systems - shown visually at top of Machine
  sources: Array<{
    name: string;
    url?: string;
    needsUrl: boolean;
    order: number; // Sequential order of use
    status?: 'unknown' | 'provided' | 'provided_incomplete' | 'confirmed';  // URL provision status
  }>;
  // Steps - the sequential workflow
  steps: Array<{
    id: number;
    description: string;
    sourceIndex?: number; // Which source this step operates on
    system?: string; // System name (for backwards compatibility with UI)
  }>;
  // Schedule
  schedule: {
    type: 'continuous' | 'scheduled' | 'event' | 'unknown';
    detail?: string;
  };
  // Overall goal/intent
  goal: string | null;
  // Confidence in understanding
  confidence: 'high' | 'medium' | 'low' | 'none';
};

// For backwards compatibility
type PACReasoningResult = PACLoopDefinition & {
  missingInfo: string[];
  ambiguities: string[];
};

// PAC response type
type PACResponseType = 
  | 'understanding'     // Show what we understood
  | 'confirmatory'      // Ask 1-2 confirmatory questions
  | 'clarification'     // Need more info
  | 'url_request'       // Need URL for a system
  | 'plan_ready'        // Full plan ready
  | 'ready_pending'     // Almost ready, one blocker remains
  | 'scope_change_ask'  // Ask if user wants to start fresh
  | 'progressive_push'  // User not engaging, be direct
  | 'abuse_warning';

type PACResponse = {
  type: PACResponseType;
  reasoning?: string[];
  message: string;
  plan?: PACReasoningResult;
  followUpQuestions?: string[];
};

// ============================================================
// KNOWN SYSTEMS REGISTRY
// ============================================================
// These are systems we recognize and can auto-populate URLs for

const KNOWN_SYSTEMS: Record<string, { 
  defaultUrl?: string; 
  urlPattern?: RegExp;
  icon?: string;
}> = {
  // Communication
  'Slack': { defaultUrl: 'app.slack.com', urlPattern: /slack\.com/, icon: '#' },
  'Gmail': { defaultUrl: 'mail.google.com', urlPattern: /mail\.google\.com/, icon: '✉' },
  'Intercom': { urlPattern: /intercom\.io|intercom\.com/, icon: '💬' },
  
  // Productivity & Docs
  'Notion': { defaultUrl: 'notion.so', urlPattern: /notion\.so/, icon: '📝' },
  'Airtable': { defaultUrl: 'airtable.com', urlPattern: /airtable\.com/, icon: '📊' },
  'Google Docs': { defaultUrl: 'docs.google.com', urlPattern: /docs\.google\.com/, icon: '📄' },
  'Google Sheets': { defaultUrl: 'sheets.google.com', urlPattern: /sheets\.google\.com/, icon: '📈' },
  
  // CRM & Sales
  'Salesforce': { urlPattern: /salesforce\.com|force\.com/, icon: '☁' },
  'HubSpot': { defaultUrl: 'app.hubspot.com', urlPattern: /hubspot\.com/, icon: '🔶' },
  
  // Support
  'Zendesk': { urlPattern: /zendesk\.com/, icon: '🎫' },
  
  // Engineering
  'Jira': { urlPattern: /atlassian\.net|jira/, icon: '📋' },
  'Linear': { defaultUrl: 'linear.app', urlPattern: /linear\.app/, icon: '⚡' },
  'GitHub': { defaultUrl: 'github.com', urlPattern: /github\.com/, icon: '🐙' },
  'GitLab': { defaultUrl: 'gitlab.com', urlPattern: /gitlab\.com/, icon: '🦊' },
  
  // HR & Recruiting
  'Greenhouse': { urlPattern: /greenhouse\.io/, icon: '🌱' },
  'Lever': { urlPattern: /lever\.co/, icon: '🎯' },
  
  // News & External
  'New York Times': { defaultUrl: 'nytimes.com', urlPattern: /nytimes\.com/, icon: '📰' },
  'Reuters': { defaultUrl: 'reuters.com', urlPattern: /reuters\.com/, icon: '📰' },
  'Bloomberg': { defaultUrl: 'bloomberg.com', urlPattern: /bloomberg\.com/, icon: '📰' },
  
  // Generic
  'Browser': { icon: '🌐' },
};

// ============================================================
// PAC: EXTRACT LOOP DEFINITION FROM USER MESSAGE
// ============================================================
// This is the core function that parses user input and extracts:
// 1. Sources (systems) - in order of mention
// 2. Steps - sequential actions
// 3. Schedule - when to run
// 4. Goal - what they're trying to accomplish

function pacExtractReasoning(
  userMessage: string,
  conversationHistory: Array<{ role: 'user' | 'assistant'; text: string }>,
  currentState: PACReasoningResult | null
): PACReasoningResult {
  const lower = userMessage.toLowerCase();
  
  // Start fresh or build on current state
  const result: PACReasoningResult = {
    goal: currentState?.goal || null,
    steps: currentState?.steps ? [...currentState.steps] : [],
    schedule: currentState?.schedule || { type: 'unknown' },
    sources: currentState?.sources ? currentState.sources.map(s => ({ ...s })) : [],
    confidence: 'none',
    missingInfo: [],
    ambiguities: []
  };
  
  // ============================================================
  // 1. DETECT SOURCES (SYSTEMS)
  // ============================================================
  // Sources are KEY - they're shown at the top of the Machine
  // Order matters - first mentioned = first in sequence
  
  let sourceOrder = result.sources.length;
  
  // First: Extract URLs (highest priority - explicit)
  const urlMatches = userMessage.match(/https?:\/\/[^\s)]+/gi) || [];
  urlMatches.forEach(url => {
    let matched = false;
    
    // Try to match URL to a known system
    for (const [systemName, config] of Object.entries(KNOWN_SYSTEMS)) {
      if (config.urlPattern && config.urlPattern.test(url)) {
        // Check if this source already exists
        const existing = result.sources.find(s => s.name === systemName);
        if (existing) {
          existing.url = url;
          existing.needsUrl = false;
        } else {
          result.sources.push({ name: systemName, url, needsUrl: false, order: sourceOrder++ });
        }
        matched = true;
        break;
      }
    }
    
    // If not matched to known system, check if it matches a pending source
    if (!matched) {
      const pendingSource = result.sources.find(s => s.needsUrl);
      if (pendingSource) {
        pendingSource.url = url;
        pendingSource.needsUrl = false;
      } else {
        // Add as generic browser source
        try {
          const domain = new URL(url).hostname;
          result.sources.push({ name: domain, url, needsUrl: false, order: sourceOrder++ });
        } catch {
          // Invalid URL, skip
        }
      }
    }
  });
  
  // NEW: "Good Enough" URL Policy - Accept domain-like strings as partial URLs
  // This handles cases like "zendesk.com" without https:// prefix
  const domainLikePattern = /\b([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}\b/g;
  const domainMatches = userMessage.match(domainLikePattern) || [];
  
  domainMatches.forEach(domain => {
    // Skip if this looks like a full URL (already handled above)
    if (domain.startsWith('http')) return;
    
    // Check if this domain matches a known system
    let matched = false;
    for (const [systemName, config] of Object.entries(KNOWN_SYSTEMS)) {
      if (config.urlPattern && config.urlPattern.test(domain)) {
        // Check if this source already exists
        const existing = result.sources.find(s => s.name === systemName);
        if (existing && existing.needsUrl) {
          existing.url = domain;
          existing.needsUrl = false;
          existing.status = 'provided_incomplete'; // Mark as incomplete but accepted
        }
        matched = true;
        break;
      }
    }
    
    // If not matched, try to assign to a pending source (source needing URL)
    if (!matched) {
      const pendingSource = result.sources.find(s => s.needsUrl);
      if (pendingSource) {
        // Check if domain name roughly matches source name
        const domainBase = domain.split('.')[0].toLowerCase();
        const sourceMatch = pendingSource.name.toLowerCase().includes(domainBase) ||
                           domainBase.includes(pendingSource.name.toLowerCase());
        
        if (sourceMatch || result.sources.filter(s => s.needsUrl).length === 1) {
          pendingSource.url = domain;
          pendingSource.needsUrl = false;
          pendingSource.status = 'provided_incomplete'; // Mark as incomplete but accepted
        }
      }
    }
  });
  
  // Second: Detect system names mentioned in text
  for (const [systemName, config] of Object.entries(KNOWN_SYSTEMS)) {
    // Create a regex that matches the system name as a word
    const pattern = new RegExp(`\\b${systemName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    
    if (pattern.test(userMessage) && !result.sources.some(s => s.name === systemName)) {
      result.sources.push({
        name: systemName,
        url: config.defaultUrl,
        needsUrl: !config.defaultUrl,
        order: sourceOrder++
      });
    }
  }
  
  // Third: Detect generic system references that need URLs
  const genericPatterns = [
    { pattern: /\b(my|our|the)\s+crm\b/i, name: 'CRM', ask: 'Which CRM? (Salesforce, HubSpot, etc.)' },
    { pattern: /\b(my|our|the)\s+ticketing\b/i, name: 'Ticketing', ask: 'Which ticketing system? (Zendesk, Jira, etc.)' },
    { pattern: /\b(my|our|the)\s+(internal\s+)?(system|tool|app)\b/i, name: 'Custom System', ask: 'Please share the URL for this system.' },
    { pattern: /\b(my|our|the)\s+database?\b/i, name: 'Database', ask: 'What database URL should I connect to?' },
  ];
  
  for (const { pattern, name, ask } of genericPatterns) {
    if (pattern.test(userMessage) && !result.sources.some(s => s.name === name)) {
      result.sources.push({ name, needsUrl: true, order: sourceOrder++ });
      if (!result.ambiguities.includes(ask)) {
        result.ambiguities.push(ask);
      }
    }
  }
  
  // Sort sources by order
  result.sources.sort((a, b) => a.order - b.order);
  
  // ============================================================
  // 2. DETECT STEPS (SEQUENTIAL WORKFLOW)
  // ============================================================
  // Steps describe WHAT the agent does, in order
  
  // Look for explicit numbered steps - multiple patterns
  // Pattern 1: "1. step" or "1) step" at line start
  const lineStartPattern = /(?:^|\n)\s*(\d+)[.\)]\s*(.+?)(?=(?:\n\s*\d+[.\)])|$)/gm;
  // Pattern 2: "Step 1," or "Step 1." or "step 1:" inline
  const stepKeywordPattern = /step\s*(\d+)[,.:]\s*(.+?)(?=step\s*\d+|$)/gi;
  
  let numberedMatches = [...userMessage.matchAll(lineStartPattern)];
  
  // If no line-start numbers, try "Step N" format
  if (numberedMatches.length === 0) {
    numberedMatches = [...userMessage.matchAll(stepKeywordPattern)];
  }
  
  if (numberedMatches.length > 0) {
    // User gave explicit numbered steps - use these
    // Sort by step number to ensure correct order
    const sortedMatches = numberedMatches
      .map(m => ({ num: parseInt(m[1]), desc: m[2].trim() }))
      .sort((a, b) => a.num - b.num);
    
    result.steps = sortedMatches.map((m, i) => ({
      id: i + 1,
      description: m.desc
    }));
  } else {
    // Extract steps from action verbs and flow words
    const newSteps: Array<{ id: number; description: string; sourceIndex?: number }> = [];
    let stepId = result.steps.length + 1;
    
    // Action verb patterns
    const actionPatterns = [
      /\b(check|monitor|watch)\s+(.+?)(?:\.|,|then|and\s|$)/gi,
      /\b(read|fetch|get|pull|retrieve)\s+(.+?)(?:\.|,|then|and\s|$)/gi,
      /\b(send|post|write|update|create)\s+(.+?)(?:\.|,|then|and\s|$)/gi,
      /\b(notify|alert|message)\s+(.+?)(?:\.|,|then|and\s|$)/gi,
      /\b(sync|transfer|move|copy)\s+(.+?)(?:\.|,|then|and\s|$)/gi,
      /\b(analyze|process|filter|compare)\s+(.+?)(?:\.|,|then|and\s|$)/gi,
    ];
    
    for (const pattern of actionPatterns) {
      const matches = [...userMessage.matchAll(pattern)];
      for (const match of matches) {
        const stepDesc = `${match[1]} ${match[2]}`.trim();
        // Don't duplicate steps
        if (!result.steps.some(s => s.description.toLowerCase().includes(stepDesc.toLowerCase().slice(0, 15))) &&
            !newSteps.some(s => s.description.toLowerCase().includes(stepDesc.toLowerCase().slice(0, 15)))) {
          newSteps.push({ id: stepId++, description: stepDesc });
        }
      }
    }
    
    // Add new steps to existing
    result.steps = [...result.steps, ...newSteps];
  }
  
  // ============================================================
  // 3. DETECT SCHEDULE
  // ============================================================
  
  const schedulePatterns: Array<{ pattern: RegExp; type: 'continuous' | 'scheduled' | 'event'; detail: string }> = [
    { pattern: /continuous(ly)?/i, type: 'continuous', detail: 'Continuously' },
    { pattern: /real[ -]?time/i, type: 'continuous', detail: 'Real-time' },
    { pattern: /always running/i, type: 'continuous', detail: 'Always running' },
    { pattern: /every\s*(\d+)\s*(minute|min|hour|hr|day|week)s?/i, type: 'scheduled', detail: '' },
    { pattern: /hourly/i, type: 'scheduled', detail: 'Every hour' },
    { pattern: /daily/i, type: 'scheduled', detail: 'Once a day' },
    { pattern: /weekly/i, type: 'scheduled', detail: 'Once a week' },
    { pattern: /once a day/i, type: 'scheduled', detail: 'Once a day' },
    { pattern: /every morning/i, type: 'scheduled', detail: 'Every morning' },
    { pattern: /at\s+(\d{1,2})(:\d{2})?\s*(am|pm)/i, type: 'scheduled', detail: '' },
    { pattern: /when(ever)?\s+(.+?)(happens|occurs|arrives)/i, type: 'event', detail: '' },
    { pattern: /on (new|each)\s/i, type: 'event', detail: 'On new item' },
    { pattern: /trigger(ed)?\s+(by|on|when)/i, type: 'event', detail: 'Event triggered' },
  ];
  
  for (const { pattern, type, detail } of schedulePatterns) {
    const match = lower.match(pattern);
    if (match) {
      result.schedule = { 
        type, 
        detail: detail || match[0].replace(/^\s+/, '')
      };
      break;
    }
  }
  
  // ============================================================
  // 4. EXTRACT GOAL
  // ============================================================
  
  if (!result.goal) {
    const goalPatterns = [
      /i want to (.+?)(?:\.|$)/i,
      /i need to (.+?)(?:\.|$)/i,
      /help me (.+?)(?:\.|$)/i,
      /i'm trying to (.+?)(?:\.|$)/i,
      /goal is to (.+?)(?:\.|$)/i,
      /automate (.+?)(?:\.|$)/i,
      /build.+?(?:loop|workflow).+?(?:to|that|for) (.+?)(?:\.|$)/i,
    ];
    
    for (const pattern of goalPatterns) {
      const match = userMessage.match(pattern);
      if (match) {
        result.goal = match[1].trim();
        break;
      }
    }
    
    // If still no goal but we have sources, derive from context
    if (!result.goal && result.sources.length >= 2) {
      result.goal = `Connect ${result.sources.map(s => s.name).join(' and ')}`;
    } else if (!result.goal && userMessage.length > 20) {
      result.goal = userMessage.slice(0, 80);
    }
  }
  
  // ============================================================
  // 5. CALCULATE CONFIDENCE & MISSING INFO
  // ============================================================
  
  const hasSources = result.sources.length > 0;
  const hasMultipleSources = result.sources.length >= 2;
  const sourcesNeedUrls = result.sources.some(s => s.needsUrl);
  const hasSteps = result.steps.length > 0;
  const hasSchedule = result.schedule.type !== 'unknown';
  const hasGoal = !!result.goal;
  
  // Calculate what's missing
  if (!hasSources) {
    result.missingInfo.push('What systems should this loop connect to?');
  } else if (!hasMultipleSources) {
    result.missingInfo.push(`What other system should work with ${result.sources[0].name}?`);
  }
  if (sourcesNeedUrls) {
    const pendingSource = result.sources.find(s => s.needsUrl);
    if (pendingSource) {
      result.missingInfo.push(`What URL should I use for ${pendingSource.name}?`);
    }
  }
  if (!hasSchedule) {
    result.missingInfo.push('How often should this run?');
  }
  
  // Set confidence
  if (hasMultipleSources && !sourcesNeedUrls && hasSteps && hasSchedule) {
    result.confidence = 'high';
  } else if (hasSources && (hasSteps || hasSchedule)) {
    result.confidence = 'medium';
  } else if (hasSources || hasGoal) {
    result.confidence = 'low';
  } else {
    result.confidence = 'none';
  }
  
  return result;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
const genericSystemPatterns = [
  { pattern: /\b(my|our|the)\s+crm\b/i, ambiguity: 'Which CRM system do you use? (e.g., Salesforce, HubSpot)' },
  { pattern: /\b(my|our|the)\s+documentation?\b/i, ambiguity: 'Please share the URL for your documentation.' },
  { pattern: /\b(my|our|the)\s+ticketing\s*(system)?\b/i, ambiguity: 'Which ticketing system? (e.g., Zendesk, Jira, Linear)' },
  { pattern: /\b(my|our|the)\s+database\b/i, ambiguity: 'What database or system should I connect to? Please share the URL.' },
  { pattern: /\b(my|our|the)\s+(internal\s+)?(tool|system|platform)\b/i, ambiguity: 'Please share the URL for this system so I can connect to it.' },
];

// ============================================================
// CWS: CONVERSATION WORKING SET FUNCTIONS
// ============================================================

// Generate stable question ID
function generateQuestionId(type: 'url' | 'schedule' | 'surface' | 'goal' | 'high-consequence', sourceId?: string): string {
  switch (type) {
    case 'url': return `q-url-${sourceId || 'unknown'}`;
    case 'schedule': return 'q-schedule';
    case 'surface': return 'q-surface';
    case 'goal': return 'q-goal';
    case 'high-consequence': return `q-hc-${sourceId || 'unknown'}`;
  }
}

// Generate stable source ID from display name
function generateSourceId(displayName: string): string {
  return displayName.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// HARD RULE: Never ask a question that was already asked or answered
function canAskQuestion(questionId: string, cws: ConversationWorkingSet): boolean {
  const q = cws.questions[questionId];
  if (!q) return true; // New question, can ask
  // HARD RULE: Never ask a question that was already asked or answered
  return q.status === 'pending';
}

// Mark a question as asked in CWS
function markQuestionAsked(
  cws: ConversationWorkingSet, 
  questionId: string, 
  text: string,
  priority: 'critical' | 'medium' | 'low',
  sourceId?: string
): ConversationWorkingSet {
  return {
    ...cws,
    questions: {
      ...cws.questions,
      [questionId]: {
        id: questionId,
        text,
        priority,
        status: 'asked',
        askedAt: Date.now(),
        answeredAt: null,
        answeredWith: null,
        sourceId
      }
    }
  };
}

// Mark a question as answered in CWS
function markQuestionAnswered(
  cws: ConversationWorkingSet, 
  questionId: string, 
  answer: string
): ConversationWorkingSet {
  const existing = cws.questions[questionId];
  if (!existing) return cws;
  
  return {
    ...cws,
    questions: {
      ...cws.questions,
      [questionId]: {
        ...existing,
        status: 'answered',
        answeredAt: Date.now(),
        answeredWith: answer
      }
    }
  };
}

// Classify blocker priority based on CWS state
function classifyBlocker(questionId: string, cws: ConversationWorkingSet): 'critical' | 'medium' | 'low' {
  // 1. No actionable intent - CRITICAL
  if (questionId === 'q-goal' && !cws.artifact.goal) return 'critical';
  
  // 2. No surface once intent exists - CRITICAL
  if (questionId === 'q-surface' && cws.artifact.goal && Object.keys(cws.sources).length === 0) {
    return 'critical';
  }
  
  // 3. No trigger/cadence for Loops - CRITICAL
  if (questionId === 'q-schedule' && cws.artifact.type === 'loop' && cws.schedule.type === 'unknown') {
    return 'critical';
  }
  
  // 4. High-consequence questions - CRITICAL
  if (questionId.startsWith('q-hc-')) return 'critical';
  
  // 5. URL for detected source - MEDIUM (proceed with partial)
  if (questionId.startsWith('q-url-')) return 'medium';
  
  // Everything else - LOW
  return 'low';
}

// Detect answers to pending "asked" questions from user message
function detectAnswers(userMessage: string, cws: ConversationWorkingSet): ConversationWorkingSet {
  let updated = { ...cws };
  updated.questions = { ...cws.questions };
  updated.sources = { ...cws.sources };
  
  // Check each "asked" question for an answer
  for (const [qId, q] of Object.entries(cws.questions)) {
    if (q.status !== 'asked') continue;
    
    // URL questions: look for domain-like strings
    if (qId.startsWith('q-url-')) {
      const domain = userMessage.match(/\b([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}\b/)?.[0];
      if (domain) {
        updated = markQuestionAnswered(updated, qId, domain);
        // Also update the source
        const sourceId = qId.replace('q-url-', '');
        if (updated.sources[sourceId]) {
          updated.sources[sourceId] = {
            ...updated.sources[sourceId],
            url: domain,
            urlStatus: 'provided_incomplete',
            urlAttempts: [...updated.sources[sourceId].urlAttempts, domain]
          };
        }
      }
    }
    
    // Schedule questions: look for time patterns
    if (qId === 'q-schedule') {
      const timeMatch = userMessage.match(/every\s+\w+|daily|hourly|weekly|continuously|real-?time/i)?.[0];
      if (timeMatch) {
        updated = markQuestionAnswered(updated, qId, timeMatch);
        updated.schedule = { 
          ...updated.schedule, 
          type: 'scheduled', 
          detail: timeMatch 
        };
      }
    }
    
    // Surface questions: look for system names
    if (qId === 'q-surface') {
      // Check if any new sources were detected in the message
      const systemPatterns = /\b(slack|notion|salesforce|hubspot|zendesk|jira|linear|github|airtable|gmail|intercom)\b/gi;
      const matches = userMessage.match(systemPatterns);
      if (matches && matches.length > 0) {
        updated = markQuestionAnswered(updated, qId, matches.join(', '));
      }
    }
    
    // Goal questions: any substantive response is an answer
    if (qId === 'q-goal' && userMessage.length > 10) {
      updated = markQuestionAnswered(updated, qId, userMessage);
    }
  }
  
  return updated;
}

// Update CWS with reasoning results and user message
function updateCwsFromReasoning(
  cws: ConversationWorkingSet,
  reasoning: PACReasoningResult,
  userMessage: string
): ConversationWorkingSet {
  const updated = { ...cws };
  updated.sources = { ...cws.sources };
  updated.steps = [...cws.steps];
  
  // 1. Update artifact
  if (reasoning.goal) {
    updated.artifact = { ...updated.artifact, goal: reasoning.goal };
  }
  if (reasoning.confidence !== 'none') {
    updated.artifact = { ...updated.artifact, confidence: reasoning.confidence };
  }
  
  // 2. Update sources from reasoning
  for (const source of reasoning.sources) {
    const sourceId = generateSourceId(source.name);
    if (!updated.sources[sourceId]) {
      updated.sources[sourceId] = {
        id: sourceId,
        displayName: source.name,
        url: source.url || null,
        urlStatus: source.url ? (source.needsUrl ? 'provided_incomplete' : 'confirmed') : 'unknown',
        urlAttempts: source.url ? [source.url] : []
      };
    } else if (source.url && !updated.sources[sourceId].urlAttempts.includes(source.url)) {
      updated.sources[sourceId] = {
        ...updated.sources[sourceId],
        url: source.url,
        urlStatus: source.needsUrl ? 'provided_incomplete' : 'confirmed',
        urlAttempts: [...updated.sources[sourceId].urlAttempts, source.url]
      };
    }
  }
  
  // 3. Update steps from reasoning
  if (reasoning.steps.length > 0) {
    updated.steps = reasoning.steps.map((s, i) => ({
      id: `step-${i + 1}`,
      description: s.description,
      sourceId: s.system ? generateSourceId(s.system) : null,
      inferred: false
    }));
  }
  
  // 4. Update schedule
  if (reasoning.schedule.type !== 'unknown') {
    updated.schedule = {
      type: reasoning.schedule.type,
      detail: reasoning.schedule.detail || null
    };
  }
  
  // 5. Extract domain-like strings from user message as URL attempts
  const domainPattern = /\b([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}\b/g;
  const domainMatches = userMessage.match(domainPattern) || [];
  
  for (const domain of domainMatches) {
    // Find which source this might be for
    const matchingSource = Object.entries(updated.sources).find(
      ([, s]) => domain.toLowerCase().includes(s.displayName.toLowerCase())
    );
    
    const sourceWithUnknownUrl = Object.entries(updated.sources).find(
      ([, s]) => s.urlStatus === 'unknown'
    );
    
    const targetSource = matchingSource || sourceWithUnknownUrl;
    if (targetSource) {
      const [sourceId, source] = targetSource;
      if (!source.urlAttempts.includes(domain)) {
        updated.sources[sourceId] = {
          ...source,
          url: domain,
          urlStatus: 'provided_incomplete',
          urlAttempts: [...source.urlAttempts, domain]
        };
      }
    }
  }
  
  return updated;
}

// Compute pending questions based on CWS state
function computePendingQuestions(cws: ConversationWorkingSet): Array<{ id: string; text: string; priority: 'critical' | 'medium' | 'low'; sourceId?: string }> {
  const pending: Array<{ id: string; text: string; priority: 'critical' | 'medium' | 'low'; sourceId?: string }> = [];
  
  // Check goal
  if (!cws.artifact.goal) {
    const qId = 'q-goal';
    if (canAskQuestion(qId, cws)) {
      pending.push({
        id: qId,
        text: 'What would you like this to do?',
        priority: classifyBlocker(qId, cws)
      });
    }
  }
  
  // Check surfaces
  if (cws.artifact.goal && Object.keys(cws.sources).length === 0) {
    const qId = 'q-surface';
    if (canAskQuestion(qId, cws)) {
      pending.push({
        id: qId,
        text: 'What systems should this connect to?',
        priority: classifyBlocker(qId, cws)
      });
    }
  }
  
  // Check each source for URL needs
  for (const [sourceId, source] of Object.entries(cws.sources)) {
    if (source.urlStatus === 'unknown') {
      const qId = generateQuestionId('url', sourceId);
      if (canAskQuestion(qId, cws)) {
        pending.push({
          id: qId,
          text: `What's the URL for **${source.displayName}**?`,
          priority: classifyBlocker(qId, cws),
          sourceId
        });
      }
    }
  }
  
  // Check schedule for loops
  if (cws.artifact.type === 'loop' && cws.schedule.type === 'unknown' && Object.keys(cws.sources).length > 0) {
    const qId = 'q-schedule';
    if (canAskQuestion(qId, cws)) {
      pending.push({
        id: qId,
        text: 'How often should this run?',
        priority: classifyBlocker(qId, cws)
      });
    }
  }
  
  return pending;
}

// Generate repair response when accepting partial info
function generateRepairResponse(
  sourceName: string,
  userAnswer: string,
  reasoning: PACReasoningResult,
  cws: ConversationWorkingSet
): { response: PACResponse; updatedCws: ConversationWorkingSet } {
  const understanding: string[] = [];
  
  // System-specific acknowledgments
  if (/zendesk/i.test(sourceName)) {
    understanding.push(`Got it. Zendesk usually uses a subdomain like https://yourcompany.zendesk.com.`);
    understanding.push(`I'll proceed with **${userAnswer}** and we can update it later if needed.`);
  } else if (/salesforce/i.test(sourceName)) {
    understanding.push(`Got it. I'll use **${userAnswer}** for Salesforce.`);
    understanding.push(`If you have a specific subdomain (like yourcompany.my.salesforce.com), we can update it anytime.`);
  } else {
    understanding.push(`Got it, I'll use **${userAnswer}** for ${sourceName}.`);
    understanding.push(`We can refine this later if needed.`);
  }
  
  // Compute next question
  const pendingQuestions = computePendingQuestions(cws);
  const criticalBlockers = pendingQuestions.filter(q => q.priority === 'critical');
  
  if (criticalBlockers.length === 1) {
    // Readiness framing
    const blocker = criticalBlockers[0];
    const updatedCws = markQuestionAsked(cws, blocker.id, blocker.text, blocker.priority, blocker.sourceId);
    return {
      response: {
        type: 'ready_pending',
        reasoning: understanding,
        message: `Once you share ${blocker.text.toLowerCase().replace(/\?$/, '')}, I'll start building this.`,
        plan: reasoning
      },
      updatedCws
    };
  }
  
  if (criticalBlockers.length > 0) {
    const blocker = criticalBlockers[0];
    const updatedCws = markQuestionAsked(cws, blocker.id, blocker.text, blocker.priority, blocker.sourceId);
    return {
      response: {
        type: 'clarification',
        reasoning: understanding,
        message: blocker.text,
        plan: reasoning
      },
      updatedCws
    };
  }
  
  // No critical blockers - show plan
  return {
    response: {
      type: 'plan_ready',
      reasoning: understanding,
      message: `Here's what I'll build:`,
      plan: reasoning
    },
    updatedCws: cws
  };
}

// Get the source name for the last asked URL question
function getLastAskedUrlSource(cws: ConversationWorkingSet): string | undefined {
  for (const [qId, q] of Object.entries(cws.questions)) {
    if (qId.startsWith('q-url-') && q.status === 'asked') {
      const sourceId = qId.replace('q-url-', '');
      return cws.sources[sourceId]?.displayName;
    }
  }
  return undefined;
}

// ============================================================
// PAC: GENERATE RESPONSE (CWS-based)
// ============================================================
// Uses ConversationWorkingSet for single source of truth
// Respects ask-once guarantee via stable question IDs

function pacGenerateResponseWithCws(
  reasoning: PACReasoningResult,
  cws: ConversationWorkingSet,
  userMessage: string
): { response: PACResponse; updatedCws: ConversationWorkingSet } {
  // === Abuse check ===
  const abusePatterns = [
    /\b(fuck|shit|bitch|idiot|stupid)\b/i,
    /you('re| are)\s+(useless|dumb|stupid|trash)/i,
  ];
  if (abusePatterns.some(p => p.test(userMessage))) {
    return {
      response: {
        type: 'abuse_warning',
        message: `I don't appreciate that. Let's keep this professional. You've been locked out for 5 minutes.`
      },
      updatedCws: cws
    };
  }
  
  // === ACTIONABILITY CLASSIFICATION ===
  // Helper guidance allowed ONLY before first actionable input
  // After first actionable: draft, refine, or ask targeted clarification
  const actionability = classifyActionability(userMessage);
  
  // === Update CWS with reasoning and detect answers ===
  let updatedCws = updateCwsFromReasoning(cws, reasoning, userMessage);
  updatedCws = detectAnswers(userMessage, updatedCws);
  
  // Set hasFirstActionableInput once actionable input arrives (never unset)
  if (actionability.actionable && !updatedCws.hasFirstActionableInput) {
    updatedCws = { ...updatedCws, hasFirstActionableInput: true };
  }
  
  // === HELPER RECOVERY MECHANISM ===
  // Helper guidance ONLY as recovery when:
  // 1. No first actionable input yet, OR
  // 2. Latest message is non-actionable noise AND we can't apply patch/ask clarification
  if (!actionability.actionable && !updatedCws.hasFirstActionableInput) {
    // Before first actionable input - this is handled by creation screen placeholder, not chat
    // PAC should not emit unsolicited guidance - just wait for actionable input
    return {
      response: {
        type: 'clarification',
        message: `What would you like to build?`
      },
      updatedCws
    };
  }
  
  // After first actionable input with non-actionable noise - minimal acknowledgment
  if (!actionability.actionable && updatedCws.hasFirstActionableInput) {
    // Recovery: acknowledge and re-prompt based on current state
    const pendingQ = computePendingQuestions(updatedCws);
    if (pendingQ.length > 0) {
      const topQ = pendingQ[0];
      updatedCws = markQuestionAsked(updatedCws, topQ.id, topQ.text, topQ.priority, topQ.sourceId);
      return {
        response: {
          type: 'clarification',
          message: topQ.text
        },
        updatedCws
      };
    }
    // No pending questions - just acknowledge
    return {
      response: {
        type: 'understanding',
        message: `Got it. Anything else to add?`
      },
      updatedCws
    };
  }
  
  // === Build understanding summary ===
  const understanding: string[] = [];
  
  // "I got it" signaling for complex prompts
  const isComplexPrompt = userMessage.length > 200 || 
    userMessage.split('\n').length > 3 ||
    /step\s*\d|first.*then|after.*before/i.test(userMessage);
  
  if (isComplexPrompt && reasoning.goal) {
    understanding.push(`Got it — ${reasoning.goal}.`);
  }
  
  // Show detected sources
  if (Object.keys(updatedCws.sources).length > 0) {
    const sourcesList = Object.values(updatedCws.sources)
      .map(s => s.url ? `**${s.displayName}** (${s.url})` : `**${s.displayName}**${s.urlStatus === 'unknown' ? ' ⚠️' : ''}`)
      .join(' → ');
    understanding.push(`**Sources:** ${sourcesList}`);
  }
  
  // Show detected steps
  if (updatedCws.steps.length > 0) {
    understanding.push(`**Steps:** ${updatedCws.steps.length} detected`);
    updatedCws.steps.slice(0, 4).forEach((s, i) => {
      understanding.push(`  ${i + 1}. ${s.description}`);
    });
    if (updatedCws.steps.length > 4) {
      understanding.push(`  ...and ${updatedCws.steps.length - 4} more`);
    }
  }
  
  // Show schedule
  if (updatedCws.schedule.type !== 'unknown') {
    understanding.push(`**Schedule:** ${updatedCws.schedule.detail || updatedCws.schedule.type}`);
  }
  
  // === RESPONSE LOGIC (with CWS-based Ask-Once Guarantee) ===
  
  // Compute pending questions using CWS
  const pendingQuestions = computePendingQuestions(updatedCws);
  
  // Separate by priority
  const criticalBlockers = pendingQuestions.filter(q => q.priority === 'critical');
  const mediumBlockers = pendingQuestions.filter(q => q.priority === 'medium');
  
  // === Readiness Framing: Exactly 1 critical blocker ===
  if (criticalBlockers.length === 1 && mediumBlockers.length === 0) {
    const blocker = criticalBlockers[0];
    updatedCws = markQuestionAsked(updatedCws, blocker.id, blocker.text, blocker.priority, blocker.sourceId);
    
    return {
      response: {
        type: 'ready_pending',
        reasoning: understanding,
        message: `Once you share ${blocker.text.toLowerCase().replace(/\?$/, '')}, I'll start building this.`,
        plan: reasoning
      },
      updatedCws
    };
  }
  
  // === Critical blockers: ask exactly ONE ===
  if (criticalBlockers.length > 0) {
    const blocker = criticalBlockers[0];
    updatedCws = markQuestionAsked(updatedCws, blocker.id, blocker.text, blocker.priority, blocker.sourceId);
    
    return {
      response: {
        type: blocker.id.startsWith('q-url-') ? 'url_request' : 'clarification',
        reasoning: understanding,
        message: blocker.text,
        plan: reasoning
      },
      updatedCws
    };
  }
  
  // === No critical blockers - Check confidence ===
  
  // HIGH CONFIDENCE - Show the plan
  if (reasoning.confidence === 'high' || updatedCws.artifact.confidence === 'high') {
    return {
      response: {
        type: 'plan_ready',
        reasoning: understanding,
        message: `Got it. Here's the loop I'll build:`,
        plan: reasoning
      },
      updatedCws
    };
  }
  
  // MEDIUM CONFIDENCE with no critical blockers - proceed with plan
  if (reasoning.confidence === 'medium' || updatedCws.artifact.confidence === 'medium') {
    // If there are medium-priority questions, we can optionally mention them but proceed
    return {
      response: {
        type: 'plan_ready',
        reasoning: understanding,
        message: `Got it. Here's the loop I'll build:`,
        plan: reasoning
      },
      updatedCws
    };
  }
  
  // LOW/NO CONFIDENCE - Progressive directness
  const turnsWithoutProgress = updatedCws.turnsWithoutProgress;
  
  if (turnsWithoutProgress === 0) {
    const defaultQuestion = 'What systems should this loop connect? For example: "Connect Slack and Notion"';
    const qId = 'q-surface';
    
    if (canAskQuestion(qId, updatedCws)) {
      updatedCws = markQuestionAsked(updatedCws, qId, defaultQuestion, 'critical');
      return {
        response: {
          type: 'clarification',
          reasoning: understanding.length > 0 ? understanding : undefined,
          message: defaultQuestion,
          plan: reasoning
        },
        updatedCws
      };
    }
  }
  
  // After first actionable input: NO helper guidance
  // Ask targeted clarification only
  if (updatedCws.hasFirstActionableInput) {
    // Find next unanswered question
    const nextQ = computePendingQuestions(updatedCws)[0];
    if (nextQ && canAskQuestion(nextQ.id, updatedCws)) {
      updatedCws = markQuestionAsked(updatedCws, nextQ.id, nextQ.text, nextQ.priority, nextQ.sourceId);
      return {
        response: {
          type: 'clarification',
          reasoning: understanding.length > 0 ? understanding : undefined,
          message: nextQ.text,
          plan: reasoning
        },
        updatedCws
      };
    }
    
    // No more questions - proceed with what we have
    return {
      response: {
        type: 'plan_ready',
        reasoning: understanding,
        message: `Got it. Here's what I'll build:`,
        plan: reasoning
      },
      updatedCws
    };
  }
  
  // Before first actionable input (recovery from creation screen)
  // Minimal prompt, no helper guidance in chat
  return {
    response: {
      type: 'clarification',
      message: `What would you like to build?`,
      plan: reasoning
    },
    updatedCws
  };
}

// ============================================================
// PAC: DETECT IF USER WANTS A NEW LOOP
// ============================================================
// Every message is an OPPORTUNITY - but is it to:
// - REFINE the current loop (default assumption)
// - START FRESH with a different loop (need high confidence)
//
// Returns: { isNewScope: boolean; shouldAsk: boolean }

function pacDetectScopeChange(
  currentPlan: PACReasoningResult | null,
  newReasoning: PACReasoningResult
): { isNewScope: boolean; shouldAsk: boolean; reason?: string } {
  if (!currentPlan || currentPlan.sources.length === 0) {
    return { isNewScope: false, shouldAsk: false };
  }
  
  // Check for explicit signals user wants to start over
  // These are HIGH CONFIDENCE signals (for future use)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const startOverSignals = [
    /\b(start over|start fresh|forget|scratch|new loop|different loop|actually|instead)\b/i,
    /\b(not what I meant|wrong|no,? I want|let me start)\b/i,
  ];
  
  // Check the original message context
  const currentSystems = new Set(currentPlan.sources.map(s => s.name.toLowerCase()));
  const newSystems = new Set(newReasoning.sources.map(s => s.name.toLowerCase()));
  
  // Calculate overlap
  const systemOverlap = [...newSystems].filter(s => currentSystems.has(s));
  const hasNewSystems = newSystems.size > 0;
  const hasNoOverlap = systemOverlap.length === 0;
  
  // HIGH CONFIDENCE: Completely different systems mentioned
  if (hasNewSystems && hasNoOverlap && newSystems.size >= 2) {
    return { 
      isNewScope: true, 
      shouldAsk: true, // Ask to confirm before scrapping
      reason: `You mentioned new systems (${[...newSystems].join(', ')}) that don't overlap with what we were building. Do you want to start a new loop?`
    };
  }
  
  // MEDIUM CONFIDENCE: One new system, no overlap
  if (hasNewSystems && hasNoOverlap && newSystems.size === 1) {
    // This could be adding to current OR starting new - assume adding
    return { isNewScope: false, shouldAsk: false };
  }
  
  // DEFAULT: Treat as refinement
  return { isNewScope: false, shouldAsk: false };
}

// Legacy compatibility wrapper
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function pacDetectScopeChangeLegacy(
  currentPlan: PACReasoningResult | null,
  newReasoning: PACReasoningResult
): boolean {
  if (!currentPlan) return false;
  
  const currentSystems = new Set(currentPlan.sources.map(s => s.name));
  const newSystems = new Set(newReasoning.sources.map(s => s.name));
  const systemOverlap = [...newSystems].filter(s => currentSystems.has(s));
  
  if (newSystems.size > 0 && systemOverlap.length === 0) {
    return true;
  }
  
  return false;
}

// Loops tab layout constants (resizable panels)
const LOOPS_LAYOUT_STORAGE_KEY = 'loopsLayoutWidthsV1';
const TASKS_LAYOUT_STORAGE_KEY = 'tasksLayoutWidthsV1';
const GUTTER_SIZE = 8;

// Panel constraints for Loops tab
const LOOPS_PANEL_CONSTRAINTS = {
  list: { min: 260, max: 520, default: 280 },
  chat: { min: 400, max: 900, default: 480 },  // Wider chat panel
  vm: { min: 420, max: 1200, default: 480 }
};

// Panel constraints for Tasks tab (same as Loops for consistency)
const TASKS_PANEL_CONSTRAINTS = {
  chat: { min: 400, max: 900, default: 480 },
  right: { min: 420, max: 1200, default: 480 }
};

// Composer constants
const COMPOSER_MIN_HEIGHT = 52; // ~2 lines
const COMPOSER_MAX_HEIGHT = 240;
const COMPOSER_DEFAULT_HEIGHT = 52;

// Hook for auto-resizing textarea (Lovable-style)
function useAutosizeTextarea(
  textareaRef: React.RefObject<HTMLTextAreaElement | null>,
  value: string,
  maxHeight: number = COMPOSER_MAX_HEIGHT
) {
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    
    // Reset height to auto to get the correct scrollHeight
    textarea.style.height = 'auto';
    
    // Calculate new height
    const newHeight = Math.min(textarea.scrollHeight, maxHeight);
    textarea.style.height = `${Math.max(newHeight, COMPOSER_MIN_HEIGHT)}px`;
    
    // Enable/disable internal scrolling
    textarea.style.overflowY = textarea.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, [textareaRef, value, maxHeight]);
}

// Categories for compatibility section
const COMPATIBILITY_CATEGORIES = [
  {
    id: 'communication',
    label: 'Communication',
    systems: [
      { name: 'Slack', icon: Hash },
      { name: 'Microsoft Teams', icon: MessageSquare },
      { name: 'Discord', icon: MessageSquare },
      { name: 'Email', icon: FileText },
    ],
  },
  {
    id: 'customer-support',
    label: 'Customer Support',
    systems: [
      { name: 'Zendesk', icon: Headphones },
      { name: 'Intercom', icon: MessageSquare },
      { name: 'Freshdesk', icon: HelpCircle },
      { name: 'Help Scout', icon: Headphones },
    ],
  },
  {
    id: 'knowledge-productivity',
    label: 'Knowledge & Productivity',
    systems: [
      { name: 'Notion', icon: Database },
      { name: 'Google Docs', icon: FileText },
      { name: 'Confluence', icon: Layers },
      { name: 'Airtable', icon: Table },
    ],
  },
  {
    id: 'crm-sales',
    label: 'CRM & Sales',
    systems: [
      { name: 'Salesforce', icon: Cloud },
      { name: 'HubSpot', icon: BarChart3 },
      { name: 'Pipedrive', icon: BarChart3 },
      { name: 'Zoho CRM', icon: Database },
    ],
  },
  {
    id: 'finance-ops',
    label: 'Finance & Ops',
    systems: [
      { name: 'QuickBooks', icon: DollarSign },
      { name: 'Stripe', icon: Receipt },
      { name: 'Xero', icon: FileSpreadsheet },
      { name: 'NetSuite', icon: Database },
    ],
  },
  {
    id: 'public-media',
    label: 'Public & Media',
    systems: [
      { name: 'LinkedIn', icon: Linkedin },
      { name: 'X (Twitter)', icon: Twitter },
      { name: 'Reddit', icon: Newspaper },
      { name: 'Global Media', icon: Globe },
    ],
  },
];

// Primary categories (visible by default)
const PRIMARY_CATEGORIES = COMPATIBILITY_CATEGORIES.slice(0, 4);
// Overflow categories (behind "More")
const OVERFLOW_CATEGORIES = COMPATIBILITY_CATEGORIES.slice(4);

// Compatibility Section Component
function CompatibilitySection() {
  const [activeCategory, setActiveCategory] = useState('knowledge-productivity');
  const [showMore, setShowMore] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const sectionRef = useRef<HTMLDivElement>(null);
  
  const allVisibleCategories = showMore 
    ? COMPATIBILITY_CATEGORIES 
    : PRIMARY_CATEGORIES;
  
  const currentCategory = COMPATIBILITY_CATEGORIES.find(c => c.id === activeCategory);
  
  // Fade in when section enters view
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setIsVisible(true);
        }
      },
      { threshold: 0.1 }
    );
    
    if (sectionRef.current) {
      observer.observe(sectionRef.current);
    }
    
    return () => observer.disconnect();
  }, []);
  
  return (
    <div 
      ref={sectionRef}
      className={`w-full max-w-2xl mt-10 pt-6 px-4 transition-opacity duration-700 ${
        isVisible ? 'opacity-100' : 'opacity-0'
      }`}
    >
      {/* Subtle descriptor line */}
      <motion.p 
        initial={{ opacity: 0, y: 8 }}
        animate={isVisible ? { opacity: 0.4, y: 0 } : {}}
        transition={{ duration: 0.6, delay: 0.1 }}
        className="text-[10px] text-zinc-600 mb-5 font-medium tracking-widest uppercase"
      >
        Designed for workflows that span multiple systems
      </motion.p>
      
      {/* Category tabs - 4 visible + More overflow */}
      <div className="relative mb-5" role="tablist" aria-label="System categories">
        <div className="flex items-center gap-6 md:gap-8">
          {allVisibleCategories.map((category) => (
            <button
              key={category.id}
              role="tab"
              aria-selected={activeCategory === category.id}
              onClick={() => setActiveCategory(category.id)}
              className={`relative text-[13px] pb-2 transition-all duration-200 whitespace-nowrap focus:outline-none ${
                activeCategory === category.id 
                  ? 'text-white font-medium' 
                  : 'text-zinc-500 hover:text-zinc-300 hover:opacity-90'
              }`}
            >
              {category.label}
              {activeCategory === category.id && (
                <motion.div
                  layoutId="categoryUnderline"
                  className="absolute bottom-0 left-0 right-0 h-[1.5px] bg-white"
                  transition={{ type: 'spring', stiffness: 400, damping: 30 }}
                />
              )}
            </button>
          ))}
          
          {/* More button for overflow categories */}
          {OVERFLOW_CATEGORIES.length > 0 && (
            <button
              onClick={() => setShowMore(!showMore)}
              className="text-[12px] text-zinc-600 hover:text-zinc-400 transition-colors flex items-center gap-1"
            >
              {showMore ? 'Less' : 'More'}
              <motion.span
                animate={{ rotate: showMore ? 180 : 0 }}
                transition={{ duration: 0.2 }}
                className="inline-block"
              >
                <ArrowRight size={10} className="rotate-90" />
              </motion.span>
            </button>
          )}
        </div>
        
        {/* Subtle divider */}
        <div className="h-px bg-white/[0.04] mt-0" />
      </div>
      
      {/* Systems label - makes category → system relationship clear */}
      <div className="mb-3">
        <AnimatePresence mode="wait">
          <motion.span
            key={activeCategory}
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.5 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="text-[10px] text-zinc-500 tracking-wide"
          >
            Common systems in {currentCategory?.label}
          </motion.span>
        </AnimatePresence>
      </div>
      
      {/* Systems row - pills with connector affordance */}
      <div className="pb-2 min-h-[40px]">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeCategory}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="flex items-center flex-wrap gap-y-2.5"
          >
            {currentCategory?.systems.map((system, index) => (
              <div key={system.name} className="flex items-center">
                <button
                  className="px-3 py-1.5 rounded-full border border-white/[0.06] text-[10px] text-zinc-500 
                    hover:text-zinc-300 hover:border-white/12 hover:shadow-[0_0_8px_rgba(255,255,255,0.03)]
                    focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-500/30
                    transition-all duration-200 cursor-default font-medium bg-white/[0.01]"
                >
                  {system.name}
                </button>
                {/* Connector affordance - subtle arrow between pills */}
                {index < (currentCategory?.systems.length || 0) - 1 && (
                  <span className="mx-2 text-zinc-700 text-[8px] select-none">→</span>
                )}
              </div>
            ))}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

// Source configuration registry
const SOURCE_REGISTRY: Record<string, { 
  icon: React.ElementType; 
  domain: string; 
  color: string;
  authColor: string;
}> = {
  'Notion': { icon: Database, domain: 'notion.so', color: 'text-zinc-300', authColor: 'bg-black' },
  'Slack': { icon: Hash, domain: 'app.slack.com', color: 'text-[#E01E5A]', authColor: 'bg-[#4A154B]' },
  'Salesforce': { icon: Cloud, domain: 'salesforce.com', color: 'text-blue-400', authColor: 'bg-blue-600' },
  'HubSpot': { icon: MessageSquare, domain: 'app.hubspot.com', color: 'text-orange-400', authColor: 'bg-orange-500' },
  'Jira': { icon: FileText, domain: 'atlassian.net', color: 'text-blue-500', authColor: 'bg-blue-700' },
  'Logic': { icon: Cpu, domain: 'agent.logic', color: 'text-zinc-400', authColor: 'bg-zinc-700' },
  'System': { icon: Cpu, domain: 'agent.system', color: 'text-zinc-400', authColor: 'bg-zinc-700' },
};

// Rich message types for chat panel
type MessageType = 'text' | 'status' | 'inference' | 'questions' | 'plan_update' | 'execution' | 'loop_plan';

type InferenceSummary = {
  sources: { name: string; url?: string }[];
  trigger: { type: 'scheduled' | 'event' | 'manual' | 'tbd'; detail?: string };
  readActions: string[];
  writeActions: string[];
  logicSteps: string[];
  outputs: string[];
};

type FollowUpQuestion = {
  id: string;
  question: string;
  options?: string[];
  category?: 'intent' | 'sources' | 'steps'; // For execution-first blocking logic
};

type PlanDiff = {
  sourcesAdded: string[];
  sourcesRemoved: string[];
  triggerChange?: { from: string; to: string };
  stepsAdded: string[];
  stepsRemoved: string[];
  stepsReordered: boolean;
  logicChanges: string[];
};

// Loop Plan data for visual display
type LoopPlanCardData = {
  goal: string;
  schedule: string;
  sources: Array<{ name: string; url?: string; connected: boolean }>;
  steps: Array<{ id: number; description: string; system?: string }>;
  confidence: 'high' | 'medium' | 'low' | 'none';
  isReady: boolean;
};

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  type: MessageType;
  text?: string;
  status?: 'loading' | 'done';
  inference?: InferenceSummary;
  questions?: FollowUpQuestion[];
  planDiff?: PlanDiff;
  executionPlan?: {
    understood: string;
    steps: { id: string; title: string; status: 'pending' | 'running' | 'done' | 'error'; detail?: string }[];
    defaultsAssumed?: string[];
    outputs?: { name: string; summary?: string }[];
  };
  executionStepIndex?: number;
  loopPlanData?: LoopPlanCardData;
};

type SourceStatus = 'pending' | 'auth_required' | 'connected';

type LoopSource = {
  id: string;
  name: string;
  type: string;
  status: SourceStatus;
  config: Record<string, string>;
};

// ============================================================
// LOOP STATE: CANONICAL DATA MODEL (SOURCE OF TRUTH)
// ============================================================
// The LoopState is the SINGLE source of truth for all loop data.
// Chat is a COMPILER that produces patches to LoopState.
// UI renders FROM LoopState and edits UPDATE LoopState.

// Surface = system/platform the step operates on
type LoopSurface = 'Notion' | 'Slack' | 'Zendesk' | 'Salesforce' | 'HubSpot' | 
                   'Intercom' | 'Gmail' | 'Jira' | 'Browser' | 'Logic' | 'System';

// Attachment for guidance
type LoopAttachment = {
  id: string;
  type: 'doc' | 'video' | 'link';
  name: string;
  url: string;
};

// Guidance = optional help text + attachments (hidden by default)
type LoopGuidance = {
  text?: string;
  attachments?: LoopAttachment[];
};

// Action = atomic executable instruction within a Step
type LoopAction = {
  id: string;
  title: string;
  instruction: string; // Clear, imperative instruction
  inputs?: string[];   // Expected inputs
  outputs?: string[];  // Expected outputs
  guidance?: LoopGuidance; // Optional, hidden by default
};

// Step = sequential unit in a Loop, contains Actions
type CanonicalStep = {
  id: string;
  title: string;
  surface: LoopSurface;
  intent: string; // Success condition / what this step accomplishes
  actions: LoopAction[]; // MUST be non-empty after compile
  guidance?: LoopGuidance; // Optional step-level guidance, hidden by default
  isExpanded?: boolean; // UI state: whether actions are visible
};

// Loop cadence types
type LoopCadence = 'continuous' | 'scheduled' | 'event' | 'manual';

// LoopState = the canonical representation of a Loop
type LoopState = {
  id: string;
  title: string;
  goal: string; // What the loop accomplishes
  status: 'draft' | 'deployed' | 'paused';
  cadence: LoopCadence;
  schedule?: string; // Cron or interval string for scheduled loops
  steps: CanonicalStep[];
  // Derived/validation fields
  surfaceCount: number; // Count of distinct surfaces (must be >= 2)
  isValid: boolean; // True if meets all constraints
  validationErrors: string[];
};

// Helper to generate unique IDs
const generateLoopId = () => `loop_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
const generateStepId = () => `step_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
const generateActionId = () => `action_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

// Validate LoopState meets all constraints
// STRICT: Perspective is for multi-system work. Single-system = use Director.
const validateLoopState = (loop: LoopState): { isValid: boolean; errors: string[] } => {
  const errors: string[] = [];
  
  // Must have >= 2 steps
  if (loop.steps.length < 2) {
    errors.push('Perspective is for multi-system work. Please add at least 2 steps (2 systems), or use a single-site browser tool like Director.');
  }
  
  // Must have >= 2 distinct surfaces
  const surfaces = new Set(loop.steps.map(s => s.surface));
  if (surfaces.size < 2 && loop.steps.length >= 2) {
    errors.push('Loop must connect at least 2 different systems. For single-system automation, use Director instead.');
  }
  
  // Each step must have at least 1 action
  const emptySteps = loop.steps.filter(s => !s.actions || s.actions.length === 0);
  if (emptySteps.length > 0) {
    errors.push(`Actions required: ${emptySteps.map(s => s.title).join(', ')}`);
  }
  
  return { isValid: errors.length === 0, errors };
};

// ============================================================
// LEGACY TYPES (kept for backwards compatibility)
// ============================================================

// Task step = individual instruction within a task
type TaskStep = {
  id: number;
  instruction: string;
  guidelines?: string;
};

type StepType = 'observe' | 'decide_run' | 'act' | 'resolve';
type CompletionOutcome = 'none' | 'notification' | 'report';

// Temporal qualifiers for steps - affects when step fires WITHIN loop time
type StepTemporalQualifier = 'delayed' | 'end-of-day' | 'aggregated' | 'batched';

// ============================================================
// STEP INPUTS/OUTPUTS - Satisfiability model
// ============================================================
// Inputs: minimal info required to execute (credentials, identifiers, params)
// Outputs: data that crosses boundaries (reused by later steps, external comms, audit)

type InputSatisfiability = 'required' | 'any-of' | 'composite';

type StepInput = {
  id: string;
  label: string; // Natural language: "Loan ID", "Customer credentials", etc.
  satisfiability: InputSatisfiability;
  // For 'any-of': alternatives that can satisfy this input
  alternatives?: string[]; // e.g., ["Loan ID", "Customer ID", "Name + DOB"]
  // For 'composite': all must be provided together
  compositeOf?: string[]; // e.g., ["Name", "DOB"]
  // Status
  status?: 'satisfied' | 'missing' | 'invalid' | 'ambiguous';
  // Sensitivity flag for risky inputs
  sensitive?: boolean; // e.g., SSN, financial data
  validationNote?: string; // e.g., "avoid SSN unless necessary"
  // Source: where this input comes from
  source?: 'user' | 'prior-step' | 'system' | 'trigger';
};

type StepOutput = {
  id: string;
  label: string; // Natural language: "Account balance", "Confirmation message"
  // Why this output matters
  purpose: 'data-for-step' | 'external-comm' | 'audit' | 'decision';
  // Which step consumes this (if data-for-step)
  consumedBy?: string; // Step ID
  // For audit outputs
  auditReason?: string;
};

// Procedure reference for steps that invoke a reusable procedure
type ProcedureRef = {
  procedureId: string;      // References task.id from tasks array
  label: string;            // Human-readable: "Handle payment deferral"
  summary?: string;         // Short description of what this handling does
};

type LoopTask = {
  id: number;
  title: string;
  desc: string;
  sourceId: string;
  system: string;
  stepType?: StepType;
  // Task references - tasks this step may use (post-deploy feature)
  taskIds?: string[]; // IDs of tasks from Task Library that can be run by this step
  enabled?: boolean;
  trainingUrl?: string;
  taskSteps?: TaskStep[]; // Actions within the step
  completionOutcome?: CompletionOutcome;
  // Step-level guidance - collapsed by default
  stepGuidance?: LoopGuidance;
  // Step temporality - when step fires within loop time (optional)
  temporalQualifier?: StepTemporalQualifier;
  // Event emission - step declares it emits a named event
  emitsEvent?: string; // e.g., "DailySummaryGenerated", "TicketEscalated"
  // Step inputs/outputs (surfaced when needed)
  inputs?: StepInput[];
  outputs?: StepOutput[];
  // Procedure invocation (mutually exclusive with regular step content)
  // When set, this step invokes a reusable procedure instead of inline instructions
  procedureRef?: ProcedureRef;
};

// ============================================================
// NOTE: "Playbook" concept has been REPLACED by "Task"
// ============================================================
// Tasks are workspace-level reusable procedures.
// They are created via Task Library (not inside Loop Builder).
// Primary creation: from guidance alerts when an agent needs help.
// Secondary creation: Task Library page → "Create task" button.
// See TaskType and task-related state in the dashboard section.

// ============================================================
// GUIDELINES (formerly Policies) - GLOBAL Rules
// ============================================================
// Guidelines are GLOBAL and apply to all Loops unless overridden.
// They live ONLY in Configuration (accessed via subtle indicator).

type Guideline = {
  id: string;
  title: string;
  category: 'tone' | 'compliance' | 'business' | 'escalation' | 'other';
  content: string;
  attachments?: LoopAttachment[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

type GuidelinesConfig = {
  guidelines: Guideline[];
  lastUpdated: string;
};

// Loop type: sequential = ordered task sequence, situational = agent decides based on context
type LoopType = 'sequential' | 'situational';

// Backwards compatibility alias
type LoopStep = LoopTask;

// Extended LoopPlan with all editable attributes
type LoopPlanConfig = {
  // Trigger / cadence
  trigger?: {
    type: 'scheduled' | 'event' | 'manual' | 'tbd';
    detail?: string; // e.g., "Hourly", "Every 30 min", "Daily at 9am"
  };
  // Time windows - when the loop is allowed to be active
  timeWindow?: {
    enabled: boolean;
    value?: string; // e.g., "Mon–Fri 9am–5pm", "Business hours"
    startHour?: number; // 0-23
    endHour?: number; // 0-23
    days?: string[]; // e.g., ["Mon", "Tue", "Wed", "Thu", "Fri"]
    timezone?: string;
  };
  // Thresholds / rules
  thresholds?: Record<string, string>; // e.g., { "tier1": "60m", "tier2": "4h" }
  // Scope filters
  scope?: {
    type: 'all' | 'filtered';
    filters?: string[]; // e.g., ["Tier 1 customers", "Enterprise only"]
  };
  // Outputs
  outputs?: {
    reports?: string[];
    alerts?: string[];
    destinations?: string[];
  };
  // Delivery preferences
  delivery?: {
    inApp?: boolean;
    email?: boolean;
    slack?: boolean;
    digest?: 'immediate' | 'daily' | 'weekly' | 'none';
  };
  // Escalation policy
  escalation?: {
    enabled: boolean;
    conditions?: string[];
    notifyChannels?: string[];
  };
  // Constraints
  constraints?: string[];
  // Defaults that were assumed (can be overridden)
  defaults?: Record<string, string>;
  // Explicit overrides (user-provided values)
  overrides?: Record<string, string>;
};

type LoopPlan = {
  title: string;
  sources: LoopSource[];
  steps: LoopStep[];
  config: LoopPlanConfig;
  // Loop type: sequential = ordered execution, dynamic = context-selected
  loopType?: LoopType;
};

type ExecutionState = 'idle' | 'booting' | 'running' | 'auth_wait' | 'completed';

// Generate unique message ID
function generateMessageId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Extended source registry for step generation
const SOURCE_STEP_MAPPING: Record<string, { title: string; desc: string }> = {
  'Notion': { title: 'Load Customer Tiers', desc: 'Lookup customer tier in Notion database' },
  'Slack': { title: 'Monitor Channels', desc: 'Watch for new messages in specified channels' },
  'Salesforce': { title: 'Sync CRM Data', desc: 'Pull customer records from Salesforce' },
  'HubSpot': { title: 'Update Marketing', desc: 'Sync engagement data with HubSpot' },
  'Jira': { title: 'Create Tickets', desc: 'Open issues in Jira for breaches' },
  'Zendesk': { title: 'Review Tickets', desc: 'Check support tickets in Zendesk' },
  'Intercom': { title: 'Process Conversations', desc: 'Analyze Intercom conversations' },
  'Gmail': { title: 'Check Inbox', desc: 'Monitor Gmail inbox for messages' },
  'Outlook': { title: 'Check Email', desc: 'Monitor Outlook inbox for messages' },
  'Google Docs': { title: 'Load Documents', desc: 'Access Google Docs content' },
  'Confluence': { title: 'Load Wiki Pages', desc: 'Access Confluence documentation' },
  'Airtable': { title: 'Query Database', desc: 'Query Airtable records' },
};

// ============================================================
// CHAT-TO-LOOP COMPILER
// ============================================================
// Compiles user messages into LoopState patches.
// Enforces constraints: >= 2 steps, >= 2 surfaces, non-empty actions.

type CompilerResult = {
  type: 'patch' | 'error' | 'clarify';
  loop?: LoopState;
  patch?: Partial<LoopState>;
  error?: string;
  clarifyingQuestion?: string;
  chatResponse: string;
};

// Surface detection from text
const detectSurfacesFromText = (text: string): LoopSurface[] => {
  const lowerText = text.toLowerCase();
  const surfaces: LoopSurface[] = [];
  
  if (lowerText.includes('notion')) surfaces.push('Notion');
  if (lowerText.includes('slack')) surfaces.push('Slack');
  if (lowerText.includes('zendesk') || lowerText.includes('support ticket')) surfaces.push('Zendesk');
  if (lowerText.includes('salesforce') || lowerText.includes('crm')) surfaces.push('Salesforce');
  if (lowerText.includes('hubspot')) surfaces.push('HubSpot');
  if (lowerText.includes('intercom')) surfaces.push('Intercom');
  if (lowerText.includes('gmail') || lowerText.includes('email')) surfaces.push('Gmail');
  if (lowerText.includes('jira') || lowerText.includes('issue')) surfaces.push('Jira');
  if (lowerText.includes('browser') || lowerText.includes('website') || lowerText.includes('web page')) surfaces.push('Browser');
  
  return [...new Set(surfaces)];
};

// Detect cadence from text
const detectCadenceFromText = (text: string): { cadence: LoopCadence; schedule?: string } => {
  const lowerText = text.toLowerCase();
  
  if (lowerText.includes('every hour') || lowerText.includes('hourly')) {
    return { cadence: 'scheduled', schedule: '0 * * * *' };
  }
  if (lowerText.includes('every day') || lowerText.includes('daily')) {
    return { cadence: 'scheduled', schedule: '0 9 * * *' };
  }
  if (lowerText.includes('every week') || lowerText.includes('weekly')) {
    return { cadence: 'scheduled', schedule: '0 9 * * 1' };
  }
  if (lowerText.includes('monitor') || lowerText.includes('watch') || lowerText.includes('whenever')) {
    return { cadence: 'continuous' };
  }
  if (lowerText.includes('when') || lowerText.includes('on ') || lowerText.includes('trigger')) {
    return { cadence: 'event' };
  }
  
  return { cadence: 'manual' };
};

// Generate actions for a step based on surface and context
const generateActionsForStep = (
  surface: LoopSurface, 
  intent: string,
  userContext: string
): LoopAction[] => {
  const actions: LoopAction[] = [];
  const lowerContext = userContext.toLowerCase();
  
  switch (surface) {
    case 'Notion':
      actions.push({
        id: generateActionId(),
        title: 'Open Notion database',
        instruction: 'Navigate to the Notion database page and wait for content to load',
        outputs: ['database_loaded']
      });
      actions.push({
        id: generateActionId(),
        title: 'Extract relevant data',
        instruction: 'Read and extract the required fields from the database rows',
        inputs: ['database_loaded'],
        outputs: ['extracted_data']
      });
      break;
      
    case 'Slack':
      if (lowerContext.includes('monitor') || lowerContext.includes('watch')) {
        actions.push({
          id: generateActionId(),
          title: 'Monitor channels',
          instruction: 'Watch specified Slack channels for new messages',
          outputs: ['new_message']
        });
      }
      if (lowerContext.includes('reply') || lowerContext.includes('respond') || lowerContext.includes('send')) {
        actions.push({
          id: generateActionId(),
          title: 'Send message',
          instruction: 'Compose and send a response message to the channel or thread',
          inputs: ['message_content'],
          outputs: ['message_sent']
        });
      }
      break;
      
    case 'Zendesk':
      actions.push({
        id: generateActionId(),
        title: 'Check ticket queue',
        instruction: 'Open Zendesk and review the ticket queue for new or pending items',
        outputs: ['tickets_loaded']
      });
      if (lowerContext.includes('reply') || lowerContext.includes('respond')) {
        actions.push({
          id: generateActionId(),
          title: 'Draft response',
          instruction: 'Create an appropriate response based on ticket context and customer tier',
          inputs: ['ticket_context'],
          outputs: ['draft_response']
        });
        actions.push({
          id: generateActionId(),
          title: 'Submit response',
          instruction: 'Review and submit the drafted response to the ticket',
          inputs: ['draft_response'],
          outputs: ['response_submitted']
        });
      }
      break;
      
    case 'Salesforce':
      actions.push({
        id: generateActionId(),
        title: 'Query CRM records',
        instruction: 'Search Salesforce for relevant customer or opportunity records',
        outputs: ['crm_data']
      });
      break;
      
    case 'Logic':
      actions.push({
        id: generateActionId(),
        title: 'Evaluate conditions',
        instruction: 'Analyze the data and determine the appropriate action path',
        outputs: ['decision']
      });
      break;
      
    default:
      actions.push({
        id: generateActionId(),
        title: `Access ${surface}`,
        instruction: `Open ${surface} and perform the required operation`,
        outputs: ['operation_complete']
      });
  }
  
  // Ensure at least one action
  if (actions.length === 0) {
    actions.push({
      id: generateActionId(),
      title: `Process in ${surface}`,
      instruction: `Complete the required task in ${surface}`,
      outputs: ['task_complete']
    });
  }
  
  return actions;
};

// Main compiler function (for future use in advanced chat refinement)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const _compileUserMessageToLoop = (
  userMessage: string,
  existingLoop: LoopState | null,
  conversationHistory: string[] = []
): CompilerResult => {
  const allContext = [...conversationHistory, userMessage].join(' ');
  const surfaces = detectSurfacesFromText(allContext);
  const { cadence, schedule } = detectCadenceFromText(userMessage);
  
  // Check if we have enough surfaces for a valid loop
  if (surfaces.length < 2) {
    // Try to infer a second surface from context
    if (surfaces.length === 1) {
      // Add Logic as a second "surface" for decision-making
      surfaces.push('Logic');
    } else {
      return {
        type: 'error',
        error: 'Loop requires at least 2 different systems. Please specify which systems this workflow should connect.',
        chatResponse: "I need to understand which systems this loop should connect. Loops are designed for cross-system workflows (e.g., Slack → Notion, Zendesk → Salesforce). Could you tell me which 2+ systems you want to automate across?\n\nFor single-system automation, consider using a browser automation tool like Director."
      };
    }
  }
  
  // Generate steps for each surface
  const steps: CanonicalStep[] = surfaces.map((surface, idx) => {
    const stepTitle = getStepTitleForSurface(surface, userMessage);
    const intent = getStepIntentForSurface(surface, userMessage);
    
    return {
      id: existingLoop?.steps[idx]?.id || generateStepId(),
      title: stepTitle,
      surface,
      intent,
      actions: generateActionsForStep(surface, intent, allContext),
      isExpanded: false
    };
  });
  
  // If we're updating an existing loop, preserve unchanged steps
  if (existingLoop) {
    // Merge logic: keep existing steps, update with new info
    const updatedSteps = existingLoop.steps.map(existingStep => {
      const matchingNew = steps.find(s => s.surface === existingStep.surface);
      if (matchingNew) {
        return {
          ...existingStep,
          actions: matchingNew.actions.length > existingStep.actions.length 
            ? matchingNew.actions 
            : existingStep.actions
        };
      }
      return existingStep;
    });
    
    // Add any new surfaces not in existing loop
    const existingSurfaces = new Set(existingLoop.steps.map(s => s.surface));
    const newSteps = steps.filter(s => !existingSurfaces.has(s.surface));
    
    steps.length = 0;
    steps.push(...updatedSteps, ...newSteps);
  }
  
  // Build the loop
  const loopTitle = generateLoopTitleFromMessage(userMessage);
  const newLoop: LoopState = {
    id: existingLoop?.id || generateLoopId(),
    title: existingLoop?.title || loopTitle,
    goal: userMessage.slice(0, 200),
    status: existingLoop?.status || 'draft',
    cadence,
    schedule,
    steps,
    surfaceCount: new Set(steps.map(s => s.surface)).size,
    isValid: false,
    validationErrors: []
  };
  
  // Validate
  const validation = validateLoopState(newLoop);
  newLoop.isValid = validation.isValid;
  newLoop.validationErrors = validation.errors;
  
  // Generate chat response
  const surfaceList = [...new Set(steps.map(s => s.surface))].join(' → ');
  const actionCount = steps.reduce((sum, s) => sum + s.actions.length, 0);
  
  const chatResponse = `**Loop compiled:** ${newLoop.title}

**Flow:** ${surfaceList}
**Steps:** ${steps.length} | **Actions:** ${actionCount}

${steps.map((s, i) => `${i + 1}. **${s.title}** (${s.surface}) — ${s.actions.length} actions`).join('\n')}

${!newLoop.isValid ? `\n⚠️ ${newLoop.validationErrors.join('. ')}` : ''}`;
  
  return {
    type: 'patch',
    loop: newLoop,
    chatResponse
  };
};

// Helper: generate step title based on surface and context
const getStepTitleForSurface = (surface: LoopSurface, context: string): string => {
  const lowerContext = context.toLowerCase();
  
  switch (surface) {
    case 'Notion':
      if (lowerContext.includes('customer') || lowerContext.includes('tier')) return 'Load customer context';
      if (lowerContext.includes('database')) return 'Query Notion database';
      return 'Access Notion data';
    case 'Slack':
      if (lowerContext.includes('monitor') || lowerContext.includes('watch')) return 'Monitor Slack channels';
      if (lowerContext.includes('send') || lowerContext.includes('reply')) return 'Send Slack message';
      return 'Process Slack activity';
    case 'Zendesk':
      if (lowerContext.includes('monitor') || lowerContext.includes('watch')) return 'Monitor support tickets';
      if (lowerContext.includes('reply') || lowerContext.includes('respond')) return 'Respond to tickets';
      return 'Process Zendesk tickets';
    case 'Logic':
      return 'Evaluate and decide';
    default:
      return `Process in ${surface}`;
  }
};

// Helper: generate step intent based on surface and context
const getStepIntentForSurface = (surface: LoopSurface, context: string): string => {
  const lowerContext = context.toLowerCase();
  
  switch (surface) {
    case 'Notion':
      return 'Retrieve necessary context from Notion';
    case 'Slack':
      if (lowerContext.includes('monitor')) return 'Detect relevant messages requiring action';
      return 'Communicate via Slack';
    case 'Zendesk':
      return 'Handle support tickets appropriately';
    case 'Logic':
      return 'Make the right decision based on context';
    default:
      return `Complete ${surface} operations successfully`;
  }
};

// Helper: generate loop title from message
const generateLoopTitleFromMessage = (message: string): string => {
  // Extract key action words and objects
  const words = message.split(' ').slice(0, 6);
  const title = words.join(' ');
  return title.length > 40 ? title.slice(0, 40) + '...' : title;
};

// Comprehensive loop inference from conversation
type InferredLoop = {
  title: string;
  sources: { name: string; url?: string; status: 'pending' | 'connected' }[];
  trigger: { type: 'scheduled' | 'event' | 'manual' | 'tbd'; detail?: string };
  actions: { mode: 'READ' | 'WRITE'; text: string }[];
  logic: string[];
  outputs: string[];
  steps: LoopStep[];
  questions: FollowUpQuestion[];
  isRunnable: boolean;
};

function inferLoopFromConversation(
  messages: { role: string; text?: string }[],
  manualSources: { name: string; url?: string }[] = []
): InferredLoop {
  // Combine all user messages for analysis
  const userText = messages
    .filter(m => m.role === 'user' && m.text)
    .map(m => m.text)
    .join(' ');
  
  const lowerText = userText.toLowerCase();
  
  // === EXTRACT SOURCES ===
  const detectedSources: { name: string; url?: string }[] = [];
  
  // URL extraction with regex
  const urlRegex = /(https?:\/\/)?([a-zA-Z0-9-]+\.)?(notion\.so|notion\.com|slack\.com|app\.slack\.com|salesforce\.com|hubspot\.com|app\.hubspot\.com|atlassian\.net|zendesk\.com|intercom\.io|gmail\.com|docs\.google\.com|confluence\.atlassian\.com|airtable\.com)[^\s]*/gi;
  const urlMatches = userText.match(urlRegex) || [];
  
  urlMatches.forEach(url => {
    if (url.includes('notion')) {
      if (!detectedSources.some(s => s.name === 'Notion')) {
        detectedSources.push({ name: 'Notion', url: url.replace(/^https?:\/\//, '') });
      }
    } else if (url.includes('slack')) {
      if (!detectedSources.some(s => s.name === 'Slack')) {
        detectedSources.push({ name: 'Slack', url: url.replace(/^https?:\/\//, '') });
      }
    } else if (url.includes('salesforce')) {
      if (!detectedSources.some(s => s.name === 'Salesforce')) {
        detectedSources.push({ name: 'Salesforce', url: url.replace(/^https?:\/\//, '') });
      }
    } else if (url.includes('hubspot')) {
      if (!detectedSources.some(s => s.name === 'HubSpot')) {
        detectedSources.push({ name: 'HubSpot', url: url.replace(/^https?:\/\//, '') });
      }
    } else if (url.includes('atlassian') || url.includes('jira')) {
      if (!detectedSources.some(s => s.name === 'Jira')) {
        detectedSources.push({ name: 'Jira', url: url.replace(/^https?:\/\//, '') });
      }
    } else if (url.includes('zendesk')) {
      if (!detectedSources.some(s => s.name === 'Zendesk')) {
        detectedSources.push({ name: 'Zendesk', url: url.replace(/^https?:\/\//, '') });
      }
    } else if (url.includes('intercom')) {
      if (!detectedSources.some(s => s.name === 'Intercom')) {
        detectedSources.push({ name: 'Intercom', url: url.replace(/^https?:\/\//, '') });
      }
    } else if (url.includes('airtable')) {
      if (!detectedSources.some(s => s.name === 'Airtable')) {
        detectedSources.push({ name: 'Airtable', url: url.replace(/^https?:\/\//, '') });
      }
    }
  });
  
  // === STRICT KEYWORD-BASED SOURCE DETECTION ===
  // Only detect sources when EXPLICITLY mentioned by name (not inferred from context)
  // This prevents hallucinating sources like "Jira" when user just says "ticket"
  
  // High-confidence explicit mentions (the system name must appear literally)
  const explicitSourcePatterns: { pattern: RegExp; name: string }[] = [
    { pattern: /\bnotion\b/i, name: 'Notion' },
    { pattern: /\bslack\b/i, name: 'Slack' },
    { pattern: /\bsalesforce\b/i, name: 'Salesforce' },
    { pattern: /\bsfdc\b/i, name: 'Salesforce' },
    { pattern: /\bhubspot\b/i, name: 'HubSpot' },
    { pattern: /\bjira\b/i, name: 'Jira' },
    { pattern: /\bzendesk\b/i, name: 'Zendesk' },
    { pattern: /\bintercom\b/i, name: 'Intercom' },
    { pattern: /\bgmail\b/i, name: 'Gmail' },
    { pattern: /\boutlook\b/i, name: 'Outlook' },
    { pattern: /\bgoogle\s*docs?\b/i, name: 'Google Docs' },
    { pattern: /\bconfluence\b/i, name: 'Confluence' },
    { pattern: /\bairtable\b/i, name: 'Airtable' },
    { pattern: /\bteams\b/i, name: 'Microsoft Teams' },
    { pattern: /\bdiscord\b/i, name: 'Discord' },
    { pattern: /\basana\b/i, name: 'Asana' },
    { pattern: /\btrello\b/i, name: 'Trello' },
    { pattern: /\blinear\b/i, name: 'Linear' },
    { pattern: /\bgithub\b/i, name: 'GitHub' },
    { pattern: /\bgitlab\b/i, name: 'GitLab' },
  ];
  
  explicitSourcePatterns.forEach(({ pattern, name }) => {
    if (pattern.test(userText) && !detectedSources.some(s => s.name === name)) {
      detectedSources.push({ name });
    }
  });
  
  // Strong evidence patterns (Slack channel format, specific URLs without domain)
  if (/#[a-z0-9_-]+/.test(lowerText) && !detectedSources.some(s => s.name === 'Slack')) {
    // Slack channel pattern like #general, #support-tier1
    detectedSources.push({ name: 'Slack' });
  }
  
  // === AMBIGUOUS SIGNALS - generate questions instead of adding sources ===
  const ambiguousSignals: { signal: string; question: string; options?: string[] }[] = [];
  
  // Generic terms that could mean different systems - DO NOT auto-add sources
  if (lowerText.includes('crm') && !detectedSources.some(s => ['Salesforce', 'HubSpot', 'Zoho CRM', 'Pipedrive'].includes(s.name))) {
    ambiguousSignals.push({
      signal: 'crm',
      question: 'Which CRM system do you use?',
      options: ['Salesforce', 'HubSpot', 'Zoho CRM', 'Pipedrive', 'Other']
    });
  }
  
  if ((lowerText.includes('ticket') || lowerText.includes('issue tracker')) && 
      !detectedSources.some(s => ['Jira', 'Zendesk', 'Linear', 'Asana', 'GitHub'].includes(s.name))) {
    ambiguousSignals.push({
      signal: 'ticket',
      question: 'Which ticketing system do you use?',
      options: ['Jira', 'Zendesk', 'Linear', 'Asana', 'GitHub Issues', 'Other']
    });
  }
  
  if (lowerText.includes('email') && !detectedSources.some(s => ['Gmail', 'Outlook'].includes(s.name))) {
    ambiguousSignals.push({
      signal: 'email',
      question: 'Which email provider do you use?',
      options: ['Gmail', 'Outlook', 'Other']
    });
  }
  
  if ((lowerText.includes('chat') || lowerText.includes('message')) && 
      lowerText.includes('customer') &&
      !detectedSources.some(s => ['Intercom', 'Zendesk', 'Drift', 'Crisp'].includes(s.name))) {
    ambiguousSignals.push({
      signal: 'customer chat',
      question: 'Which customer messaging tool do you use?',
      options: ['Intercom', 'Zendesk Chat', 'Drift', 'Crisp', 'Other']
    });
  }
  
  // Merge manual sources (dedupe by name)
  manualSources.forEach(ms => {
    if (!detectedSources.some(s => s.name.toLowerCase() === ms.name.toLowerCase())) {
      detectedSources.push({ name: ms.name, url: ms.url });
    }
  });
  
  // Add status to sources
  const sources = detectedSources.map(s => ({ ...s, status: 'pending' as const }));
  
  // === EXTRACT TRIGGER ===
  let trigger: InferredLoop['trigger'] = { type: 'tbd' };
  
  // Check for schedule patterns
  const scheduleMatch = lowerText.match(/every\s*(\d+[-–]?\d*)\s*(minute|min|hour|hr|day|week)/i);
  if (scheduleMatch) {
    trigger = { type: 'scheduled', detail: `${scheduleMatch[1]} ${scheduleMatch[2]}s` };
  } else if (lowerText.includes('hourly')) {
    trigger = { type: 'scheduled', detail: 'Hourly' };
  } else if (lowerText.includes('daily')) {
    trigger = { type: 'scheduled', detail: 'Daily' };
  } else if (lowerText.includes('weekly')) {
    trigger = { type: 'scheduled', detail: 'Weekly' };
  } else if (lowerText.includes('schedule') || lowerText.includes('recurring')) {
    trigger = { type: 'scheduled', detail: 'Custom schedule' };
  } else if (lowerText.includes('when') || lowerText.includes('on new') || lowerText.includes('webhook') || lowerText.includes('event')) {
    trigger = { type: 'event', detail: 'On trigger event' };
  } else if (lowerText.includes('manually') || lowerText.includes('on demand')) {
    trigger = { type: 'manual' };
  }
  
  // === EXTRACT ACTIONS ===
  const actions: InferredLoop['actions'] = [];
  
  // READ actions based on sources and verbs
  sources.forEach(src => {
    if (src.name === 'Notion') {
      if (lowerText.includes('tier') || lowerText.includes('customer')) {
        actions.push({ mode: 'READ', text: `Read customer tiers from ${src.name}` });
      } else if (lowerText.includes('load') || lowerText.includes('get') || lowerText.includes('fetch')) {
        actions.push({ mode: 'READ', text: `Load records from ${src.name}` });
      } else {
        actions.push({ mode: 'READ', text: `Access ${src.name} data` });
      }
    } else if (src.name === 'Slack') {
      if (lowerText.includes('unanswered') || lowerText.includes('monitor')) {
        actions.push({ mode: 'READ', text: 'Monitor Slack channels for unanswered messages' });
      } else if (lowerText.includes('post') || lowerText.includes('send') || lowerText.includes('notify')) {
        actions.push({ mode: 'WRITE', text: 'Send notifications to Slack' });
      } else {
        actions.push({ mode: 'READ', text: 'Check Slack messages' });
      }
    } else if (src.name === 'Salesforce' || src.name === 'HubSpot') {
      if (lowerText.includes('update') || lowerText.includes('sync')) {
        actions.push({ mode: 'WRITE', text: `Update records in ${src.name}` });
      } else {
        actions.push({ mode: 'READ', text: `Pull data from ${src.name}` });
      }
    } else if (src.name === 'Jira' || src.name === 'Zendesk') {
      if (lowerText.includes('create') || lowerText.includes('open')) {
        actions.push({ mode: 'WRITE', text: `Create tickets in ${src.name}` });
      } else {
        actions.push({ mode: 'READ', text: `Check tickets in ${src.name}` });
      }
    } else if (src.name === 'Gmail' || src.name === 'Outlook') {
      if (lowerText.includes('send') || lowerText.includes('reply') || lowerText.includes('draft')) {
        actions.push({ mode: 'WRITE', text: `Send email via ${src.name}` });
      } else {
        actions.push({ mode: 'READ', text: `Check inbox in ${src.name}` });
      }
    } else {
      actions.push({ mode: 'READ', text: `Access ${src.name}` });
    }
  });
  
  // WRITE actions from output verbs
  if (lowerText.includes('flag') || lowerText.includes('alert') || lowerText.includes('escalate')) {
    if (!actions.some(a => a.text.includes('Flag') || a.text.includes('escalate'))) {
      actions.push({ mode: 'WRITE', text: 'Flag breaches for escalation' });
    }
  }
  if (lowerText.includes('report') || lowerText.includes('summary')) {
    if (!actions.some(a => a.text.includes('report') || a.text.includes('summary'))) {
      actions.push({ mode: 'WRITE', text: 'Generate summary report' });
    }
  }
  
  // === EXTRACT LOGIC ===
  const logic: string[] = [];
  
  // Time/threshold logic
  const thresholdMatch = lowerText.match(/(\d+)\s*(minute|min|hour|hr|h|m)\b/gi);
  if (thresholdMatch && (lowerText.includes('tier') || lowerText.includes('threshold') || lowerText.includes('slo'))) {
    logic.push('Apply tier-based response time thresholds');
  }
  if (lowerText.match(/tier\s*1[:\s]+(\d+)/i) || lowerText.includes('tier 1')) {
    const tier1Match = lowerText.match(/tier\s*1[:\s]*(\d+)\s*(m|min|minute|h|hr|hour)?/i);
    const othersMatch = lowerText.match(/(other|tier\s*2)[s]?[:\s]*(\d+)\s*(m|min|minute|h|hr|hour)?/i);
    if (tier1Match || othersMatch) {
      logic.push(`Tier thresholds: ${tier1Match ? `Tier 1: ${tier1Match[1]}${tier1Match[2] || 'm'}` : ''} ${othersMatch ? `Others: ${othersMatch[2]}${othersMatch[3] || 'h'}` : ''}`);
    }
  }
  if (lowerText.includes('response time') || lowerText.includes('elapsed')) {
    logic.push('Compute elapsed time since last reply');
  }
  if (lowerText.includes('business hour') || lowerText.includes('working hour')) {
    logic.push('Filter for business hours only');
  }
  if (lowerText.includes('filter') || lowerText.includes('only')) {
    if (!logic.some(l => l.includes('Filter'))) {
      logic.push('Apply specified filters');
    }
  }
  if (lowerText.includes('priority') || lowerText.includes('urgent')) {
    logic.push('Prioritize by urgency level');
  }
  if (lowerText.includes('dedupe') || lowerText.includes('duplicate')) {
    logic.push('Deduplicate results');
  }
  
  // === EXTRACT OUTPUTS ===
  const outputs: string[] = [];
  
  if (lowerText.includes('breach') || lowerText.includes('violation')) {
    outputs.push('Per-run breach list');
  }
  if (lowerText.includes('daily') && (lowerText.includes('report') || lowerText.includes('summary'))) {
    outputs.push('Daily summary report');
  } else if (lowerText.includes('report')) {
    outputs.push('Generated report');
  } else if (lowerText.includes('summary')) {
    outputs.push('In-app summary');
  }
  if (lowerText.includes('alert') || lowerText.includes('notification')) {
    outputs.push('Real-time alerts');
  }
  if (lowerText.includes('dashboard') || lowerText.includes('overview')) {
    outputs.push('Dashboard view');
  }
  
  // Default output if none detected
  if (outputs.length === 0 && sources.length > 0) {
    outputs.push('Execution log');
  }
  
  // === GENERATE STEPS ===
  const steps: LoopStep[] = [];
  let stepId = 1;
  
  sources.forEach((src) => {
    const mapping = SOURCE_STEP_MAPPING[src.name];
    if (mapping) {
      steps.push({
        id: stepId++,
        title: mapping.title,
        desc: mapping.desc,
        sourceId: `s${stepId - 1}`,
        system: src.name
      });
    } else {
      steps.push({
        id: stepId++,
        title: `Access ${src.name}`,
        desc: `Connect and retrieve data from ${src.name}`,
        sourceId: `s${stepId - 1}`,
        system: src.name
      });
    }
  });
  
  // Add logic/system steps
  if (logic.length > 0) {
    steps.push({
      id: stepId++,
      title: 'Apply Rules',
      desc: 'Process data through defined logic and thresholds',
      sourceId: 'logic',
      system: 'Logic'
    });
  }
  
  if (outputs.length > 0) {
    steps.push({
      id: stepId++,
      title: 'Generate Output',
      desc: outputs.join(', '),
      sourceId: 'system',
      system: 'System'
    });
  }
  
  // === GENERATE QUESTIONS ===
  const questions: FollowUpQuestion[] = [];
  
  // Priority 1: Ask about ambiguous sources BEFORE adding them
  // This prevents hallucinating systems like "Jira" when user just said "ticket"
  ambiguousSignals.forEach((signal, idx) => {
    questions.push({
      id: `q_ambiguous_${idx}`,
      question: signal.question,
      options: signal.options
    });
  });
  
  // Priority 2: No sources explicitly mentioned and no ambiguous signals
  if (sources.length === 0 && ambiguousSignals.length === 0) {
    questions.push({
      id: 'q_source',
      question: 'Which system(s) should I connect to?',
      options: ['Slack', 'Notion', 'Salesforce', 'Gmail', 'Other']
    });
  }
  
  // Priority 3: Have sources but unclear what to do
  if (actions.length === 0 && sources.length > 0 && questions.length === 0) {
    questions.push({
      id: 'q_action',
      question: 'What should the agent do with this data?',
      options: ['Monitor for changes', 'Generate report', 'Send alerts', 'Sync data']
    });
  }
  
  // Priority 4: Trigger unknown
  if (trigger.type === 'tbd' && sources.length > 0 && questions.length === 0) {
    questions.push({
      id: 'q_trigger',
      question: 'How often should this run?',
      options: ['Every 30 minutes', 'Hourly', 'On new event', 'Manually']
    });
  }
  
  // === DETERMINE TITLE ===
  let title = 'Custom Loop';
  if (lowerText.includes('slo') || lowerText.includes('response time')) {
    title = 'Response Time Monitor';
  } else if (lowerText.includes('monitor')) {
    title = `${sources[0]?.name || 'System'} Monitor`;
  } else if (lowerText.includes('sync')) {
    title = 'Data Sync Loop';
  } else if (lowerText.includes('report')) {
    title = 'Reporting Loop';
  } else if (sources.length > 0) {
    title = `${sources.map(s => s.name).join(' → ')} Loop`;
  }
  
  const isRunnable = sources.length > 0 && actions.length > 0 && questions.length === 0;
  
  return {
    title,
    sources,
    trigger,
    actions,
    logic,
    outputs,
    steps,
    questions: questions.slice(0, 3),
    isRunnable
  };
}

// Legacy analyze function (wrapper for backwards compatibility)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function analyzeIntent(intentText: string): { inference: InferenceSummary; isRunnable: boolean; questions: FollowUpQuestion[] } {
  const inferred = inferLoopFromConversation([{ role: 'user', text: intentText }]);
  
  const inference: InferenceSummary = {
    sources: inferred.sources.map(s => ({ name: s.name, url: s.url })),
    trigger: inferred.trigger,
    readActions: inferred.actions.filter(a => a.mode === 'READ').map(a => a.text),
    writeActions: inferred.actions.filter(a => a.mode === 'WRITE').map(a => a.text),
    logicSteps: inferred.logic,
    outputs: inferred.outputs
  };
  
  return {
    inference,
    isRunnable: inferred.isRunnable,
    questions: inferred.questions
  };
}

// ========================================
// STATEFUL LOOP EDITOR: Delta Detection
// ========================================

// Message intent classification
type MessageIntent = 'CREATE' | 'EDIT' | 'RUN' | 'QUESTION' | 'NOOP';

// Detected delta from a message
interface LoopDelta {
  field: string;
  oldValue?: string;
  newValue: string;
  confidence: 'high' | 'medium';
}


// Classify message intent
function classifyMessageIntent(message: string, hasExistingLoop: boolean): MessageIntent {
  const lower = message.toLowerCase().trim();
  
  // RUN/TEST intent
  if (/^(run|test|execute|replay|try)(\s|$)/i.test(lower) ||
      lower.includes('run now') || lower.includes('run it') ||
      lower.includes('test it') || lower.includes('try it')) {
    return 'RUN';
  }
  
  // QUESTION intent (asking about something, not changing)
  if (/^(what|how|why|when|where|who|can you|could you|would you|is there|are there|does|do)\s/i.test(lower) &&
      !lower.includes('set') && !lower.includes('make') && !lower.includes('change')) {
    return 'QUESTION';
  }
  
  // CREATE intent (no existing loop and descriptive)
  if (!hasExistingLoop && lower.length > 20) {
    return 'CREATE';
  }
  
  // EDIT intent - check for edit signals
  const editSignals = [
    // Direct modifiers
    /^(set|change|update|modify|make|switch|enable|disable|add|remove|use|turn)/i,
    // Schedule patterns
    /\b(hourly|daily|weekly|monthly|every\s+\d+|at\s+\d+|schedule)\b/i,
    // Time window patterns
    /\b(business\s*hours?|working\s*hours?|weekdays?|weekends?|9.?5|9\s*to\s*5|morning|afternoon|evening)\b/i,
    // Threshold patterns
    /\b(\d+\s*(min|minute|hour|h|m|second|s|day|d)s?)\b/i,
    // Boolean toggles
    /\b(on|off|enable|disable|yes|no|true|false|include|exclude)\b/i,
    // Source modifications
    /\b(slack|notion|salesforce|gmail|jira|zendesk|hubspot|airtable)\b/i,
    // Output modifications
    /\b(alert|notify|report|summary|email|dashboard|output)\b/i,
    // Scope modifications
    /\b(tier\s*[123]|all|only|specific|customer|segment|filter)\b/i,
    // Constraint patterns
    /\b(skip|ignore|exclude|avoid|don't|do not|never)\b/i
  ];
  
  for (const signal of editSignals) {
    if (signal.test(lower)) {
      return 'EDIT';
    }
  }
  
  // Short messages that look like values
  if (lower.length < 30 && !lower.includes(' is ') && !lower.includes('?')) {
    return 'EDIT'; // Likely a value being set
  }
  
  // Default based on context
  return hasExistingLoop ? 'NOOP' : 'CREATE';
}

// =====================================================
// VALUE FIDELITY RULES:
// 1. Apply exact values as provided - NEVER substitute defaults
// 2. If ambiguous, ask clarification OR state the assumption
// 3. Don't apply "typical" values unless explicitly requested
// 4. Every applied change must be explainable from user input
// =====================================================

// Detect specific deltas from a message against current loop state
function detectDeltas(
  message: string, 
  currentInference: InferenceSummary | null,
  loopPlan: LoopPlan | null
): LoopDelta[] {
  const deltas: LoopDelta[] = [];
  const lower = message.toLowerCase().trim();
  const original = message.trim(); // Preserve original case for exact values
  
  // === SCHEDULE / TRIGGER CHANGES ===
  // Extract EXACT values from user input - no substitution
  const schedulePatterns: [RegExp, (match: RegExpMatchArray) => string][] = [
    // Exact frequency words
    [/\b(hourly|every\s*hour)\b/i, () => 'Hourly'],
    [/\b(daily|every\s*day)\b/i, () => 'Daily'],
    [/\b(weekly|every\s*week)\b/i, () => 'Weekly'],
    [/\b(monthly|every\s*month)\b/i, () => 'Monthly'],
    // Custom intervals - preserve exact numbers
    [/\bevery\s*(\d+)\s*(minute|min|m)s?\b/i, (m) => `Every ${m[1]} minute${m[1] === '1' ? '' : 's'}`],
    [/\bevery\s*(\d+)\s*(hour|hr|h)s?\b/i, (m) => `Every ${m[1]} hour${m[1] === '1' ? '' : 's'}`],
    // Specific times - preserve exact time provided
    [/\bat\s*(\d{1,2})(:\d{2})?\s*(am|pm)\b/i, (m) => `At ${m[1]}${m[2] || ':00'} ${m[3].toUpperCase()}`],
    [/\bat\s*(\d{1,2})(:\d{2})\b/i, (m) => `At ${m[1]}${m[2]}`], // 24-hour format
    // Mode changes
    [/\b(on\s*demand|manual|manually)\b/i, () => 'Manual'],
    [/\b(realtime|real.?time|instant|immediately)\b/i, () => 'Real-time'],
    [/\b(on\s*new\s*event|event.?driven|event.?based)\b/i, () => 'Event-based'],
  ];
  
  for (const [pattern, formatter] of schedulePatterns) {
    const match = lower.match(pattern);
    if (match) {
      const newValue = formatter(match);
      const oldValue = currentInference?.trigger?.detail || 'Scheduled';
      if (oldValue.toLowerCase() !== newValue.toLowerCase()) {
        deltas.push({
          field: 'Schedule',
          oldValue,
          newValue,
          confidence: 'high'
        });
      }
      break; // Only one schedule change per message
    }
  }
  
  // === TIME WINDOW CHANGES ===
  // Only apply if user EXPLICITLY mentions time windows
  // Extract exact times when provided, don't assume 9-5
  
  // Check for explicit time ranges (e.g., "6am to 4pm", "8-6", "10am-7pm")
  const timeRangeMatch = original.match(/(\d{1,2})\s*(am|pm|:00)?\s*[-–to]+\s*(\d{1,2})\s*(am|pm|:00)?/i);
  if (timeRangeMatch) {
    const start = timeRangeMatch[1];
    const startMeridian = timeRangeMatch[2] || '';
    const end = timeRangeMatch[3];
    const endMeridian = timeRangeMatch[4] || '';
    
    // Preserve exact values from user input
    let timeWindow = `${start}${startMeridian} to ${end}${endMeridian}`;
    
    // Only if both meridians missing and range could be ambiguous, note it
    if (!startMeridian && !endMeridian && parseInt(start) < parseInt(end)) {
      // Could be 6am-4pm or 6pm-4am - flag as needing context
      timeWindow = `${start}:00 to ${end}:00 (assumed same meridian)`;
    }
    
    deltas.push({
      field: 'Time window',
      newValue: timeWindow,
      confidence: 'high'
    });
  }
  // Only match "business hours" if user EXPLICITLY says those words
  else if (/\bbusiness\s*hours?\b/i.test(lower)) {
    deltas.push({
      field: 'Time window',
      newValue: 'Business hours', // Don't assume 9-5, let user specify if needed
      confidence: 'high'
    });
  }
  // Match "working hours" - same, don't assume specific times
  else if (/\bworking\s*hours?\b/i.test(lower)) {
    deltas.push({
      field: 'Time window',
      newValue: 'Working hours',
      confidence: 'high'
    });
  }
  
  if (/\b(weekdays?\s*only|monday.?friday|mon.?fri)\b/i.test(lower)) {
    deltas.push({
      field: 'Time window',
      newValue: 'Weekdays only',
      confidence: 'high'
    });
  }
  if (/\b(24.?7|always|any\s*time|around.?the.?clock)\b/i.test(lower)) {
    deltas.push({
      field: 'Time window',
      newValue: '24/7',
      confidence: 'high'
    });
  }
  
  // === THRESHOLD CHANGES ===
  const thresholdMatch = lower.match(/(\d+)\s*(minute|min|hour|hr|h|m|second|sec|s|day|d)s?\b/i);
  if (thresholdMatch && (
    lower.includes('threshold') || lower.includes('slo') || 
    lower.includes('limit') || lower.includes('timeout') ||
    lower.includes('wait') || lower.includes('response') ||
    lower.includes('tier') || lower.includes('max')
  )) {
    const num = thresholdMatch[1];
    const unit = thresholdMatch[2].toLowerCase();
    const unitLabel = unit.startsWith('h') ? 'hour' : 
                      unit.startsWith('d') ? 'day' : 
                      unit.startsWith('s') ? 'second' : 'minute';
    deltas.push({
      field: 'Threshold',
      newValue: `${num} ${unitLabel}${parseInt(num) !== 1 ? 's' : ''}`,
      confidence: 'high'
    });
  }
  
  // === TIER-SPECIFIC THRESHOLDS ===
  const tierMatch = lower.match(/tier\s*([123])[:\s]*(\d+)\s*(m|min|h|hr|hour)?/i);
  if (tierMatch) {
    const tier = tierMatch[1];
    const value = tierMatch[2];
    const unit = tierMatch[3] ? (tierMatch[3].startsWith('h') ? 'h' : 'm') : 'm';
    deltas.push({
      field: `Tier ${tier} threshold`,
      newValue: `${value}${unit}`,
      confidence: 'high'
    });
  }
  
  // === SOURCE CHANGES ===
  const sourceNames = ['Slack', 'Notion', 'Salesforce', 'Gmail', 'Jira', 'Zendesk', 'HubSpot', 'Airtable', 'Asana', 'Linear', 'GitHub', 'Intercom'];
  for (const source of sourceNames) {
    const sourceRegex = new RegExp(`\\b${source}\\b`, 'i');
    if (sourceRegex.test(lower)) {
      const currentSources = loopPlan?.sources.map(s => s.name) || [];
      if (lower.includes('add') || lower.includes('include') || lower.includes('connect')) {
        if (!currentSources.some(s => s.toLowerCase() === source.toLowerCase())) {
          deltas.push({
            field: 'Sources',
            newValue: `+ ${source}`,
            confidence: 'high'
          });
        }
      } else if (lower.includes('remove') || lower.includes('disconnect') || lower.includes('exclude')) {
        if (currentSources.some(s => s.toLowerCase() === source.toLowerCase())) {
          deltas.push({
            field: 'Sources',
            newValue: `- ${source}`,
            confidence: 'high'
          });
        }
      } else if (!currentSources.some(s => s.toLowerCase() === source.toLowerCase())) {
        // Just mentioned, assume add
        deltas.push({
          field: 'Sources',
          newValue: `+ ${source}`,
          confidence: 'medium'
        });
      }
    }
  }
  
  // === OUTPUT CHANGES ===
  if (/\b(add|enable|include|send)\s*(alert|notification)s?\b/i.test(lower)) {
    deltas.push({ field: 'Output', newValue: '+ Alerts enabled', confidence: 'high' });
  }
  if (/\b(remove|disable|turn\s*off|no)\s*(alert|notification)s?\b/i.test(lower)) {
    deltas.push({ field: 'Output', newValue: '- Alerts disabled', confidence: 'high' });
  }
  if (/\b(add|enable|include|send)\s*(email|report)s?\b/i.test(lower)) {
    deltas.push({ field: 'Output', newValue: '+ Email reports enabled', confidence: 'high' });
  }
  if (/\b(remove|disable|turn\s*off|no)\s*(email|report)s?\b/i.test(lower)) {
    deltas.push({ field: 'Output', newValue: '- Email reports disabled', confidence: 'high' });
  }
  if (/\b(slack|notify\s*via\s*slack|post\s*to\s*slack)\b/i.test(lower) && lower.includes('send')) {
    deltas.push({ field: 'Output', newValue: '+ Slack notifications', confidence: 'high' });
  }
  
  // === SCOPE / FILTER CHANGES ===
  if (/\b(tier\s*1\s*only|only\s*tier\s*1|just\s*tier\s*1)\b/i.test(lower)) {
    deltas.push({ field: 'Scope', newValue: 'Tier 1 only', confidence: 'high' });
  }
  if (/\b(all\s*tier|all\s*customer|everyone|everything)\b/i.test(lower)) {
    deltas.push({ field: 'Scope', newValue: 'All tiers', confidence: 'high' });
  }
  if (/\b(vip|enterprise|premium)\s*only\b/i.test(lower)) {
    const match = lower.match(/\b(vip|enterprise|premium)\b/i);
    deltas.push({ field: 'Scope', newValue: `${match![1]} customers only`, confidence: 'high' });
  }
  
  // === CONSTRAINT CHANGES ===
  if (/\b(skip|ignore|exclude|don't\s*include|do\s*not\s*include)\b/i.test(lower)) {
    const skipMatch = lower.match(/\b(?:skip|ignore|exclude|don't\s*include|do\s*not\s*include)\s+(.+?)(?:\.|$)/i);
    if (skipMatch) {
      deltas.push({ field: 'Constraint', newValue: `Skip: ${skipMatch[1]}`, confidence: 'high' });
    }
  }
  
  // === BOOLEAN TOGGLES ===
  if (/\b(turn\s*on|enable)\s+(.+)\b/i.test(lower)) {
    const match = lower.match(/\b(?:turn\s*on|enable)\s+(.+?)(?:\.|$)/i);
    if (match && match[1].length < 40) {
      deltas.push({ field: 'Setting', newValue: `${match[1]} → ON`, confidence: 'medium' });
    }
  }
  if (/\b(turn\s*off|disable)\s+(.+)\b/i.test(lower)) {
    const match = lower.match(/\b(?:turn\s*off|disable)\s+(.+?)(?:\.|$)/i);
    if (match && match[1].length < 40) {
      deltas.push({ field: 'Setting', newValue: `${match[1]} → OFF`, confidence: 'medium' });
    }
  }
  
  return deltas;
}

// =====================================================
// APPLY LOOP PATCH: Commit deltas to Loop state
// This is the single source of truth for Loop updates
// =====================================================
function applyLoopPatch(
  currentPlan: LoopPlan | null,
  deltas: LoopDelta[]
): { updatedPlan: LoopPlan | null; appliedChanges: string[] } {
  if (!currentPlan || deltas.length === 0) {
    return { updatedPlan: currentPlan, appliedChanges: [] };
  }

  const appliedChanges: string[] = [];
  const updatedConfig: LoopPlanConfig = { ...currentPlan.config };
  
  // Initialize collections if not present
  if (!updatedConfig.overrides) updatedConfig.overrides = {};
  if (!updatedConfig.defaults) updatedConfig.defaults = {};

  for (const delta of deltas) {
    const field = delta.field;
    const newValue = delta.newValue;
    
    // === SCHEDULE / TRIGGER ===
    if (field === 'Schedule') {
      updatedConfig.trigger = {
        type: 'scheduled',
        detail: newValue
      };
      // Move from defaults to overrides
      if (updatedConfig.defaults['schedule']) {
        delete updatedConfig.defaults['schedule'];
      }
      updatedConfig.overrides['schedule'] = newValue;
      appliedChanges.push(`Schedule → ${newValue.toLowerCase()}`);
    }
    
    // === TIME WINDOW ===
    else if (field === 'Time window') {
      updatedConfig.timeWindow = {
        enabled: true,
        value: newValue
      };
      // Move from defaults to overrides
      if (updatedConfig.defaults['timeWindow']) {
        delete updatedConfig.defaults['timeWindow'];
      }
      updatedConfig.overrides['timeWindow'] = newValue;
      appliedChanges.push(`Time window → ${newValue}`);
    }
    
    // === THRESHOLD ===
    else if (field === 'Threshold' || field.toLowerCase().includes('threshold')) {
      if (!updatedConfig.thresholds) updatedConfig.thresholds = {};
      // Extract tier if mentioned (e.g., "Tier 1 threshold")
      const tierMatch = field.match(/tier\s*(\d)/i);
      const key = tierMatch ? `tier${tierMatch[1]}` : 'default';
      updatedConfig.thresholds[key] = newValue;
      updatedConfig.overrides[`threshold_${key}`] = newValue;
      appliedChanges.push(`${field} → ${newValue}`);
    }
    
    // === SOURCES ===
    else if (field === 'Sources') {
      // Source changes are handled separately in handleRecalibration
      // but we track them here for consistency
      if (newValue.startsWith('+')) {
        appliedChanges.push(`Source added: ${newValue.replace('+ ', '')}`);
      } else if (newValue.startsWith('-')) {
        appliedChanges.push(`Source removed: ${newValue.replace('- ', '')}`);
      }
    }
    
    // === OUTPUTS ===
    else if (field === 'Output') {
      if (!updatedConfig.outputs) {
        updatedConfig.outputs = { reports: [], alerts: [], destinations: [] };
      }
      if (newValue.includes('Alert')) {
        if (newValue.includes('+') || newValue.includes('enabled')) {
          if (!updatedConfig.outputs.alerts?.includes('enabled')) {
            updatedConfig.outputs.alerts = ['enabled'];
          }
        } else if (newValue.includes('-') || newValue.includes('disabled')) {
          updatedConfig.outputs.alerts = [];
        }
      }
      if (newValue.includes('Email') || newValue.includes('report')) {
        if (newValue.includes('+') || newValue.includes('enabled')) {
          if (!updatedConfig.outputs.reports?.includes('email')) {
            updatedConfig.outputs.reports = [...(updatedConfig.outputs.reports || []), 'email'];
          }
        } else if (newValue.includes('-') || newValue.includes('disabled')) {
          updatedConfig.outputs.reports = updatedConfig.outputs.reports?.filter(r => r !== 'email') || [];
        }
      }
      if (newValue.includes('Slack')) {
        if (!updatedConfig.outputs.destinations?.includes('slack')) {
          updatedConfig.outputs.destinations = [...(updatedConfig.outputs.destinations || []), 'slack'];
        }
      }
      appliedChanges.push(newValue.replace(/^\+ /, '').replace(/^- /, ''));
    }
    
    // === SCOPE ===
    else if (field === 'Scope') {
      updatedConfig.scope = {
        type: 'filtered',
        filters: [newValue]
      };
      updatedConfig.overrides['scope'] = newValue;
      appliedChanges.push(`Scope → ${newValue}`);
    }
    
    // === DELIVERY ===
    else if (field === 'Delivery' || field === 'Setting') {
      if (!updatedConfig.delivery) {
        updatedConfig.delivery = { inApp: true };
      }
      if (newValue.toLowerCase().includes('email')) {
        updatedConfig.delivery.email = newValue.includes('ON') || newValue.includes('enabled');
      }
      if (newValue.toLowerCase().includes('slack')) {
        updatedConfig.delivery.slack = newValue.includes('ON') || newValue.includes('enabled');
      }
      if (newValue.toLowerCase().includes('digest')) {
        const digestMatch = newValue.match(/(daily|weekly|immediate)/i);
        if (digestMatch) {
          updatedConfig.delivery.digest = digestMatch[1].toLowerCase() as 'daily' | 'weekly' | 'immediate';
        }
      }
      appliedChanges.push(newValue);
    }
    
    // === CONSTRAINTS ===
    else if (field === 'Constraint') {
      if (!updatedConfig.constraints) updatedConfig.constraints = [];
      if (!updatedConfig.constraints.includes(newValue)) {
        updatedConfig.constraints.push(newValue);
      }
      appliedChanges.push(newValue);
    }
    
    // === GENERIC FIELD UPDATE ===
    else {
      // Store any other delta as an override
      updatedConfig.overrides[field.toLowerCase().replace(/\s+/g, '_')] = newValue;
      appliedChanges.push(`${field} → ${newValue}`);
    }
  }

  // Return updated plan with new config
  return {
    updatedPlan: {
      ...currentPlan,
      config: updatedConfig
    },
    appliedChanges
  };
}


// Component: Status Bubble (loading state)
function AgentStatusBubble({ label }: { label: string }) {
  return (
    <div className="flex gap-3">
      <div className="w-6 h-6 rounded-full bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
      <div className="bg-white/5 rounded-lg rounded-tl-none p-3 flex items-center gap-2">
        <div className="flex gap-1">
          <div className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-pulse" style={{ animationDelay: '0ms' }} />
          <div className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-pulse" style={{ animationDelay: '150ms' }} />
          <div className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-pulse" style={{ animationDelay: '300ms' }} />
        </div>
        <span className="text-sm text-zinc-400">{label}</span>
      </div>
    </div>
  );
}

// ============================================
// EXECUTION-ORIENTED ASSISTANT COMPONENTS
// ============================================

// Types for execution flow
interface ExecutionStep {
  id: string;
  title: string;
  status: 'pending' | 'running' | 'done' | 'error';
  detail?: string;
}

interface ExecutionPlan {
  understood: string; // 1-3 lines restating intent
  steps: ExecutionStep[];
  defaultsAssumed?: string[];
  outputs?: { name: string; summary?: string }[];
}

// Component: Execution Card (progressive execution UX)
function AgentExecutionCard({ 
  plan, 
  currentStepIndex 
}: { 
  plan: ExecutionPlan; 
  currentStepIndex: number;
}) {
  return (
    <div className="flex gap-3">
      <div className="w-6 h-6 rounded-full bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
      <div className="flex-1 bg-white/5 rounded-xl rounded-tl-none p-4 space-y-4">
        
        {/* What I understood */}
        <div>
          <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mb-1.5 flex items-center gap-1.5">
            <BookOpen size={10} />
            What I understood
          </div>
          <p className="text-sm text-zinc-200 leading-relaxed">{plan.understood}</p>
        </div>
        
        {/* Plan (execution steps) */}
        <div>
          <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mb-2 flex items-center gap-1.5">
            <Zap size={10} />
            Plan
          </div>
          <div className="space-y-1.5">
            {plan.steps.map((step, idx) => {
              const isActive = idx === currentStepIndex;
              const isDone = idx < currentStepIndex || step.status === 'done';
              const isPending = idx > currentStepIndex && step.status === 'pending';
              
              return (
                <div 
                  key={step.id} 
                  className={`flex items-start gap-2.5 py-1.5 px-2 rounded-lg transition-all ${
                    isActive ? 'bg-zinc-600/10 border border-zinc-600/20' : ''
                  }`}
                >
                  {/* Step indicator */}
                  <div className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-medium flex-shrink-0 mt-0.5 ${
                    isDone ? 'bg-green-500/20 text-green-400' :
                    isActive ? 'bg-zinc-600/20 text-zinc-400' :
                    'bg-zinc-800 text-zinc-500'
                  }`}>
                    {isDone ? <Check size={10} /> : idx + 1}
                  </div>
                  
                  {/* Step content */}
                  <div className="flex-1 min-w-0">
                    <div className={`text-sm ${
                      isDone ? 'text-zinc-400' :
                      isActive ? 'text-white' :
                      isPending ? 'text-zinc-500' : 'text-zinc-300'
                    }`}>
                      {step.title}
                    </div>
                    {step.detail && isActive && (
                      <div className="text-xs text-zinc-500 mt-0.5">{step.detail}</div>
                    )}
                  </div>
                  
                  {/* Status indicator */}
                  {isActive && step.status === 'running' && (
                    <div className="flex gap-0.5 mt-1.5">
                      <div className="w-1 h-1 rounded-full bg-zinc-400 animate-pulse" />
                      <div className="w-1 h-1 rounded-full bg-zinc-400 animate-pulse" style={{ animationDelay: '150ms' }} />
                      <div className="w-1 h-1 rounded-full bg-zinc-400 animate-pulse" style={{ animationDelay: '300ms' }} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        
        {/* Defaults assumed (optional) */}
        {plan.defaultsAssumed && plan.defaultsAssumed.length > 0 && (
          <div className="pt-2 border-t border-white/5">
            <div className="text-[10px] text-zinc-600 uppercase tracking-wider font-medium mb-1.5">
              Defaults assumed
            </div>
            <div className="space-y-0.5">
              {plan.defaultsAssumed.map((d, i) => (
                <div key={i} className="text-xs text-zinc-500 flex items-start gap-1.5">
                  <span className="text-zinc-600">•</span>
                  {d}
                </div>
              ))}
            </div>
          </div>
        )}
        
        {/* Outputs produced (shown when execution progresses) */}
        {plan.outputs && plan.outputs.length > 0 && currentStepIndex >= plan.steps.length - 1 && (
          <div className="pt-2 border-t border-white/5">
            <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-semibold mb-2 flex items-center gap-1.5">
              <FileOutput size={10} />
              Outputs produced
            </div>
            <div className="space-y-2">
              {plan.outputs.map((output, i) => (
                <div key={i} className="flex items-start gap-2 px-2.5 py-2 bg-zinc-800/40 border border-zinc-600/15 rounded-lg">
                  <FileOutput size={12} className="text-zinc-400 mt-0.5 flex-shrink-0" />
                  <div>
                    <div className="text-xs font-medium text-zinc-300">{output.name}</div>
                    {output.summary && (
                      <div className="text-xs text-zinc-500 mt-0.5">{output.summary}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Helper: Generate execution plan from user intent
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function generateExecutionPlan(intentText: string, inference: InferenceSummary): ExecutionPlan {
  // Generate a concise "What I understood" from the intent
  const understood = generateUnderstoodStatement(intentText, inference);
  
  // Generate execution steps from inference
  const steps = generateExecutionSteps(inference);
  
  // Generate assumed defaults
  const defaultsAssumed = generateAssumedDefaults(inference);
  
  // Map outputs
  const outputs = inference.outputs.map(o => ({ name: o }));
  
  return {
    understood,
    steps,
    defaultsAssumed,
    outputs
  };
}

// Helper: Generate "What I understood" statement
function generateUnderstoodStatement(intentText: string, inference: InferenceSummary): string {
  const sourceNames = inference.sources.map(s => s.name).join(' and ');
  const hasScheduledTrigger = inference.trigger.type === 'scheduled';
  const hasEventTrigger = inference.trigger.type === 'event';
  
  // Build a clear, confident statement
  let statement = '';
  
  if (inference.readActions.length > 0 && inference.writeActions.length > 0) {
    statement = `Monitor ${sourceNames} and take action when conditions are met.`;
  } else if (inference.readActions.length > 0) {
    statement = `Monitor and analyze data from ${sourceNames}.`;
  } else if (inference.writeActions.length > 0) {
    statement = `Perform automated actions in ${sourceNames}.`;
  } else {
    statement = `Set up an automated workflow involving ${sourceNames || 'your systems'}.`;
  }
  
  // Add trigger context
  if (hasScheduledTrigger && inference.trigger.detail) {
    statement += ` Running ${inference.trigger.detail.toLowerCase()}.`;
  } else if (hasEventTrigger) {
    statement += ' Triggered automatically when events occur.';
  }
  
  // Add output context
  if (inference.outputs.length > 0) {
    statement += ` Will produce ${inference.outputs.join(', ').toLowerCase()}.`;
  }
  
  return statement;
}

// Helper: Generate execution steps
function generateExecutionSteps(inference: InferenceSummary): ExecutionStep[] {
  const steps: ExecutionStep[] = [];
  let stepId = 1;
  
  // Step 1: Connect sources
  if (inference.sources.length > 0) {
    steps.push({
      id: `step-${stepId++}`,
      title: `Connect to ${inference.sources.map(s => s.name).join(', ')}`,
      status: 'pending'
    });
  }
  
  // Step 2: Configure monitoring (if read actions)
  if (inference.readActions.length > 0) {
    steps.push({
      id: `step-${stepId++}`,
      title: inference.readActions[0],
      status: 'pending'
    });
  }
  
  // Step 3: Apply logic/rules
  if (inference.logicSteps.length > 0) {
    steps.push({
      id: `step-${stepId++}`,
      title: `Apply rules: ${inference.logicSteps[0]}`,
      status: 'pending'
    });
  }
  
  // Step 4: Configure actions (if write actions)
  if (inference.writeActions.length > 0) {
    steps.push({
      id: `step-${stepId++}`,
      title: inference.writeActions[0],
      status: 'pending'
    });
  }
  
  // Step 5: Set up outputs
  if (inference.outputs.length > 0) {
    steps.push({
      id: `step-${stepId++}`,
      title: `Generate ${inference.outputs.join(' and ')}`,
      status: 'pending'
    });
  }
  
  // Ensure at least 2 steps
  if (steps.length < 2) {
    steps.push({
      id: `step-${stepId++}`,
      title: 'Configure workflow settings',
      status: 'pending'
    });
    steps.push({
      id: `step-${stepId++}`,
      title: 'Activate monitoring loop',
      status: 'pending'
    });
  }
  
  return steps;
}

// Helper: Generate assumed defaults
function generateAssumedDefaults(inference: InferenceSummary): string[] {
  const defaults: string[] = [];
  
  // Trigger defaults
  if (inference.trigger.type === 'scheduled' && !inference.trigger.detail) {
    defaults.push('Running every 30-40 minutes (adjustable)');
  }
  if (inference.trigger.type === 'tbd') {
    defaults.push('Trigger: Scheduled check every 30 minutes');
  }
  
  // Business hours default (common pattern)
  if (inference.sources.some(s => s.name.toLowerCase().includes('slack') || s.name.toLowerCase().includes('support'))) {
    defaults.push('Business hours: Mon-Fri 9am-6pm (your timezone)');
  }
  
  // Output format defaults
  if (inference.outputs.length > 0) {
    defaults.push('Reports delivered in-app with optional email digest');
  }
  
  return defaults;
}

// Evaluate if we can proceed without questions (execution-first philosophy)
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function canProceedWithoutQuestions(inference: InferenceSummary): { canProceed: boolean; blockers: string[] } {
  const blockers: string[] = [];
  
  // Check Intent: Do we know what "done" looks like?
  const hasIntent = inference.readActions.length > 0 || inference.writeActions.length > 0 || inference.outputs.length > 0;
  if (!hasIntent) {
    blockers.push('intent'); // We don't know what the user wants to accomplish
  }
  
  // Check Sources: Do we know where the work happens?
  const hasSources = inference.sources.length > 0;
  if (!hasSources) {
    blockers.push('sources'); // We don't know which systems to use
  }
  
  // Check Steps/Constraints: Can we execute safely?
  // Most constraints can be assumed with reasonable defaults
  // Only block if there's a true ambiguity that would cause incorrect execution
  
  return {
    canProceed: blockers.length === 0,
    blockers
  };
}

// Component: Inference Card (plan preview)
function AgentInferenceCard({ inference, progress }: { inference: InferenceSummary; progress: number }) {
  const sections = [
    { key: 'sources', label: 'Sources', icon: Database, show: progress >= 1 },
    { key: 'trigger', label: 'Trigger', icon: Clock, show: progress >= 2 },
    { key: 'actions', label: 'Actions', icon: Play, show: progress >= 3 },
    { key: 'logic', label: 'Logic', icon: Cpu, show: progress >= 4 },
    { key: 'outputs', label: 'Outputs', icon: FileOutput, show: progress >= 5 },
  ];
  
  return (
    <div className="flex gap-3">
      <div className="w-6 h-6 rounded-full bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
      <div className="flex-1 bg-white/5 rounded-lg rounded-tl-none p-3 space-y-3">
        <div className="text-xs text-zinc-400 font-medium flex items-center gap-2">
          <BookOpen size={12} />
          What I understood
        </div>
        
        {/* Sources */}
        {sections[0].show && inference.sources.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-medium">Sources</div>
            <div className="flex flex-wrap gap-1.5">
              {inference.sources.map((src, i) => (
                <div key={i} className="flex items-center gap-1.5 px-2 py-1 bg-zinc-800 rounded-md text-xs">
                  <Database size={10} className="text-zinc-400" />
                  <span className="text-zinc-200">{src.name}</span>
                  {src.url && <span className="text-zinc-500 text-[10px]">({src.url})</span>}
                </div>
              ))}
            </div>
          </div>
        )}
        
        {/* Trigger */}
        {sections[1].show && (
          <div className="space-y-1.5">
            <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-medium">Trigger</div>
            <div className="flex items-center gap-1.5 px-2 py-1 bg-zinc-800 rounded-md text-xs w-fit">
              {inference.trigger.type === 'scheduled' && <Clock size={10} className="text-blue-400" />}
              {inference.trigger.type === 'event' && <Zap size={10} className="text-amber-400" />}
              {inference.trigger.type === 'manual' && <Play size={10} className="text-green-400" />}
              {inference.trigger.type === 'tbd' && <Clock size={10} className="text-zinc-500" />}
              <span className="text-zinc-200 capitalize">{inference.trigger.type === 'tbd' ? 'TBD' : inference.trigger.type}</span>
              {inference.trigger.detail && <span className="text-zinc-500">• {inference.trigger.detail}</span>}
            </div>
          </div>
        )}
        
        {/* Actions */}
        {sections[2].show && (inference.readActions.length > 0 || inference.writeActions.length > 0) && (
          <div className="space-y-1.5">
            <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-medium">Actions</div>
            <div className="space-y-1">
              {inference.readActions.map((action, i) => (
                <div key={`r${i}`} className="flex items-start gap-2 text-xs text-zinc-300">
                  <span className="text-emerald-400 text-[10px] font-mono mt-0.5">READ</span>
                  <span>{action}</span>
                </div>
              ))}
              {inference.writeActions.map((action, i) => (
                <div key={`w${i}`} className="flex items-start gap-2 text-xs text-zinc-300">
                  <span className="text-amber-400 text-[10px] font-mono mt-0.5">WRITE</span>
                  <span>{action}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        
        {/* Logic */}
        {sections[3].show && inference.logicSteps.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-medium">Logic</div>
            <div className="space-y-1">
              {inference.logicSteps.map((step, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-zinc-300">
                  <Cpu size={10} className="text-zinc-400 mt-0.5 flex-shrink-0" />
                  <span>{step}</span>
                </div>
              ))}
            </div>
          </div>
        )}
        
        {/* Outputs */}
        {sections[4].show && inference.outputs.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10px] text-zinc-500 uppercase tracking-wider font-medium">Outputs</div>
            <div className="flex flex-wrap gap-1.5">
              {inference.outputs.map((output, i) => (
                <div key={i} className="flex items-center gap-1.5 px-2 py-1 bg-zinc-800/50 border border-zinc-600/20 rounded-md text-xs text-zinc-300">
                  <FileOutput size={10} />
                  {output}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// Component: Questions Card
function AgentQuestionsCard({ questions, onAnswer }: { questions: FollowUpQuestion[]; onAnswer: (questionId: string, answer: string) => void }) {
  return (
    <div className="flex gap-3">
      <div className="w-6 h-6 rounded-full bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
      <div className="flex-1 bg-white/5 rounded-lg rounded-tl-none p-3 space-y-3">
        <div className="text-xs text-zinc-400 font-medium">A few questions before I proceed:</div>
        <div className="space-y-3">
          {questions.map((q) => (
            <div key={q.id} className="space-y-2">
              <div className="text-sm text-zinc-200">{q.question}</div>
              {q.options && (
                <div className="flex flex-wrap gap-1.5">
                  {q.options.map((opt) => (
                    <button
                      key={opt}
                      onClick={() => onAnswer(q.id, opt)}
                      className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 border border-white/10 rounded-md text-xs text-zinc-300 hover:text-white transition-colors"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// Component: Plan Update Card (explicit delta feedback)
function PlanUpdateCard({ diff }: { diff: PlanDiff }) {
  const hasChanges = diff.sourcesAdded.length > 0 || diff.sourcesRemoved.length > 0 || 
    diff.triggerChange || diff.stepsAdded.length > 0 || diff.stepsRemoved.length > 0 || 
    diff.stepsReordered || diff.logicChanges.length > 0;
  
  // No-op: Explicit acknowledgment that nothing changed
  if (!hasChanges) {
    return (
      <div className="flex gap-3">
        <div className="w-6 h-6 rounded-full bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
        <div className="bg-white/5 rounded-lg rounded-tl-none p-2.5">
          <div className="text-xs text-zinc-500">No changes applied.</div>
        </div>
      </div>
    );
  }
  
  // Changes applied: Show explicit confirmation for each delta
  return (
    <div className="flex gap-3">
      <div className="w-6 h-6 rounded-full bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
      <div className="flex-1 bg-white/5 rounded-lg rounded-tl-none p-2.5 space-y-1">
        {/* Trigger changes - most common incremental update */}
        {diff.triggerChange && (
          <div className="flex items-center gap-2 text-xs text-zinc-300">
            <Check size={12} className="text-emerald-500 flex-shrink-0" />
            <span>Schedule updated to {diff.triggerChange.to.toLowerCase()}</span>
          </div>
        )}
        {/* Logic changes (thresholds, filters, etc.) */}
        {diff.logicChanges.map((c, i) => (
          <div key={i} className="flex items-center gap-2 text-xs text-zinc-300">
            <Check size={12} className="text-emerald-500 flex-shrink-0" />
            <span>{c}</span>
          </div>
        ))}
        {/* Source additions */}
        {diff.sourcesAdded.map((s) => (
          <div key={s} className="flex items-center gap-2 text-xs text-zinc-300">
            <Check size={12} className="text-emerald-500 flex-shrink-0" />
            <span>Source added: {s}</span>
          </div>
        ))}
        {/* Source removals */}
        {diff.sourcesRemoved.map((s) => (
          <div key={s} className="flex items-center gap-2 text-xs text-zinc-300">
            <Check size={12} className="text-emerald-500 flex-shrink-0" />
            <span>Source removed: {s}</span>
          </div>
        ))}
        {/* Step additions */}
        {diff.stepsAdded.map((s) => (
          <div key={s} className="flex items-center gap-2 text-xs text-zinc-300">
            <Check size={12} className="text-emerald-500 flex-shrink-0" />
            <span>Step added: {s}</span>
          </div>
        ))}
        {/* Step removals */}
        {diff.stepsRemoved.map((s) => (
          <div key={s} className="flex items-center gap-2 text-xs text-zinc-300">
            <Check size={12} className="text-emerald-500 flex-shrink-0" />
            <span>Step removed: {s}</span>
          </div>
        ))}
        {/* Step reordering */}
        {diff.stepsReordered && (
          <div className="flex items-center gap-2 text-xs text-zinc-300">
            <Check size={12} className="text-emerald-500 flex-shrink-0" />
            <span>Steps reordered</span>
          </div>
        )}
      </div>
    </div>
  );
}

// Saved loop type for dashboard
type SavedLoop = {
  id: string;
  title: string;
  trigger: string;
  sources: string[];
  status: 'deployed' | 'paused' | 'setup_incomplete';
  runCount: number;
  lastRun?: string;
  createdAt: string;
};

// Thread type for multi-thread workspace
type Thread = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
  loopPlan: LoopPlan | null;
  // NEW: Canonical LoopState - SOURCE OF TRUTH
  loopState: LoopState | null;
  executionState: ExecutionState;
  currentSourceIndex: number;
  currentStepIndex: number;
  inference: InferenceSummary | null;
  pendingQuestions: FollowUpQuestion[];
  manualSources: { name: string; url?: string }[];
  isSaved: boolean;
  status: 'draft' | 'saved' | 'running' | 'needs_setup' | 'archived';
  // Deployment state for Loop tab controls
  isDeployed?: boolean;
  isPaused?: boolean;
  // Timestamp when loop was last deployed (for change tracking)
  lastDeployedAt?: string;
};

// Helper to generate thread ID
const generateThreadId = () => `thread_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;

// System welcome message for new threads - guides user to trigger full onboarding pipeline
const WELCOME_MESSAGE: ChatMessage = {
  id: 'system_welcome',
  role: 'assistant',
  type: 'text',
  text: "Describe what you'd like this loop to automate. Include the systems involved (e.g., Slack, Notion, Salesforce), the trigger (scheduled, event-based, or manual), and what outcome you're looking for.",
  status: 'done'
};

// Create a new empty thread
const createEmptyThread = (seedIntent?: string, includeWelcome: boolean = false): Thread => ({
  id: generateThreadId(),
  title: seedIntent ? seedIntent.slice(0, 40) + (seedIntent.length > 40 ? '...' : '') : 'New Loop',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  messages: includeWelcome ? [{ ...WELCOME_MESSAGE, id: generateMessageId() }] : [],
  loopPlan: null,
  loopState: null, // Canonical LoopState - will be compiled from chat
  executionState: 'idle',
  currentSourceIndex: 0,
  currentStepIndex: 0,
  inference: null,
  pendingQuestions: [],
  manualSources: [],
  isSaved: false,
  status: 'draft',
  isDeployed: false,
  isPaused: false
});

export default function LoginPage() {
  const [step, setStep] = useState<'landing' | 'workspace' | 'dashboard'>('landing');
  const [intent, setIntent] = useState("");
  const [placeholderText, setPlaceholderText] = useState("");
  const [isDeletingPhrase, setIsDeletingPhrase] = useState(false);
  const [loopNum, setLoopNum] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false); // Reserved for future dashboard three-dot menu
  
  // Save state machine: idle → saving → saved_confirm → post_save_actions (or error)
  type SaveState = 'idle' | 'saving' | 'saved_confirm' | 'post_save_actions' | 'error';
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  
  // Deploy state - triggers signup if not authenticated
  // ===== DEPLOY STATE =====
  // Auth splash removed - Deploy goes directly to Dashboard during onboarding
  const [isDeploying, setIsDeploying] = useState(false);
  
  // ===== UI MODE: Single source of truth for onboarding vs dashboard =====
  // "onboarding" = first loop creation, chat-only creation surface, no multi-loop UI
  // "dashboard" = post-deployment, full loop management available
  type UIMode = 'onboarding' | 'dashboard';
  const [uiMode, setUIMode] = useState<UIMode>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('perspective_first_loop_deployed') === 'true' ? 'dashboard' : 'onboarding';
    }
    return 'onboarding';
  });
  
  // Derived helpers for cleaner conditionals
  const isOnboardingMode = uiMode === 'onboarding';
  const isDashboardMode = uiMode === 'dashboard';
  
  // Multi-thread state
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  
  // New Loop drafting state (ChatGPT-style: click LOOPS header → blank composer → first message creates loop)
  const [isNewLoopDrafting, setIsNewLoopDrafting] = useState(false);
  const [newLoopComposerValue, setNewLoopComposerValue] = useState('');
  
  // Tasks section state (similar to Loops - click TASKS header to create new task)
  const [isNewTaskDrafting, setIsNewTaskDrafting] = useState(false);
  const [hasTaskBeenSubmitted, setHasTaskBeenSubmitted] = useState(false); // Only show in menu after user submits
  const [isTasksHeaderHovered, setIsTasksHeaderHovered] = useState(false);
  const [taskKebabMenuId, setTaskKebabMenuId] = useState<string | null>(null);
  const taskKebabRef = useRef<HTMLDivElement>(null);
  const [showArchivedTasks, setShowArchivedTasks] = useState(false);
  
  // Task run state
  const [taskRunState, setTaskRunState] = useState<'idle' | 'needs_input' | 'running' | 'completed'>('idle');
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [taskRunInputs, setTaskRunInputs] = useState<Array<{ key: string; label: string; value: string; required: boolean }>>([]); // Reserved for future input prompts
  
  // Dashboard state
  const [savedLoops, setSavedLoops] = useState<SavedLoop[]>([]);
  // Updated: removed 'loops' and 'task-library' from nav since they're now in sidebar sections
  const [dashboardNav, setDashboardNav] = useState<'operations' | 'loop' | 'vault' | 'analytics' | 'configuration' | 'task' | 'billing' | 'team'>('operations');
  // Operations: Agents-only view (Runs/Alerts removed as primary surfaces)
  const [operationsTab, setOperationsTab] = useState<'agents'>('agents'); // Only Agents visible
  
  // Alerts slide-in panel state (replaces Alerts tab)
  const [isAlertsPanelOpen, setIsAlertsPanelOpen] = useState(false);
  
  // Account mode state - tracks temporary account-level navigation
  // When set, shows a mode indicator chip and hides main nav active state
  type AccountMode = 'billing' | 'team' | 'vault' | 'analytics' | 'configuration' | null;
  const [accountMode, setAccountMode] = useState<AccountMode>(null);
  const [previousMainContext, setPreviousMainContext] = useState<'operations' | 'loop'>('operations');
  
  // Helper to enter account mode
  const enterAccountMode = (mode: AccountMode) => {
    // Remember current main context for return
    if (dashboardNav === 'operations' || dashboardNav === 'loop') {
      setPreviousMainContext(dashboardNav);
    }
    setAccountMode(mode);
    // Map mode to dashboardNav for content rendering
    if (mode === 'vault') setDashboardNav('vault');
    else if (mode === 'analytics') setDashboardNav('analytics');
    else if (mode === 'configuration') setDashboardNav('configuration');
    else if (mode === 'billing') setDashboardNav('billing');
    else if (mode === 'team') setDashboardNav('team');
  };
  
  // Helper to exit account mode and return to main context
  const exitAccountMode = () => {
    setAccountMode(null);
    setDashboardNav(previousMainContext);
  };
  const [alertsSubTab, setAlertsSubTab] = useState<'active' | 'history'>('active');
  const [showLoopSavedToast] = useState(false); // Toast shown after deploy
  
  // Detail view states
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null); // Kept for contextual run details access
  
  // ChatGPT-style sidebar state
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [loopKebabMenuId, setLoopKebabMenuId] = useState<string | null>(null); // Which loop's kebab menu is open
  const [renamingLoopId, setRenamingLoopId] = useState<string | null>(null); // Which loop is being renamed
  
  // ============================================================
  // LOOP STATE UI - Accordion expansion tracking
  // ============================================================
  const [expandedStepIds, setExpandedStepIds] = useState<Set<string>>(new Set());
  const [editingStepId, setEditingStepId] = useState<string | null>(null);
  
  // ============================================================
  // RIGHT PANEL - Steps editing (Library tab removed during onboarding)
  // ============================================================
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteConfirmLoopId, setDeleteConfirmLoopId] = useState<string | null>(null); // Delete confirmation
  const [isLoopsHeaderHovered, setIsLoopsHeaderHovered] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const loopKebabRef = useRef<HTMLDivElement>(null);
  
  // Loop refinement notes state (preserved for contextual run details access)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [loopNotes, setLoopNotes] = useState<Record<string, string>>({});
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [stepNotes, setStepNotes] = useState<Record<string, Record<number, string>>>({});
  
  // Sidebar collapse state (persisted)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('perspective_sidebar_collapsed') === 'true';
    }
    return false;
  });
  
  // Persist sidebar collapse state
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('perspective_sidebar_collapsed', String(isSidebarCollapsed));
    }
  }, [isSidebarCollapsed]);
  
  // Close menus on click outside or ESC
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setIsUserMenuOpen(false);
      }
      if (loopKebabRef.current && !loopKebabRef.current.contains(e.target as Node)) {
        setLoopKebabMenuId(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsUserMenuOpen(false);
        setLoopKebabMenuId(null);
        setRenamingLoopId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, []);
  
  // Step inline expansion state
  const [expandedStepId, setExpandedStepId] = useState<number | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [showGuidanceForAction, setShowGuidanceForAction] = useState<number | null>(null); // Reserved for reviewing stuck runs
  
  // ============================================================
  // PROCEDURE EXTRACTION & INLINE VIEW STATE
  // ============================================================
  // Inline expansion of procedure invocation steps (shows procedure details within Loop)
  const [expandedProcedureStepId, setExpandedProcedureStepId] = useState<number | null>(null);
  
  // Focused procedure editor context (side panel or modal for full editing)
  const [focusedProcedureEdit, setFocusedProcedureEdit] = useState<{
    procedureId: string;
    fromLoopId: string;
    fromStepId: number;
  } | null>(null);
  
  // Extraction suggestion state (shown when PAC detects extractable flow)
  const [extractionSuggestion, setExtractionSuggestion] = useState<{
    affectedStepIds: number[];
    reason: string;
    suggestedName: string;
    required: boolean; // true if extraction is strongly recommended (threshold exceeded)
  } | null>(null);
  
  // ============================================================
  // PAC GUARDRAIL STATE
  // ============================================================
  // High-consequence warning (blocks deploy if critical)
  const [consequenceWarning, setConsequenceWarning] = useState<ConsequenceClassification | null>(null);
  
  // Surface requirement alert (prompts for missing surfaces)
  const [surfaceAlert, setSurfaceAlert] = useState<SurfaceRequirement | null>(null);
  
  // Scope shift detection (prompts to branch or create new)
  const [scopeShiftAlert, setScopeShiftAlert] = useState<ScopeShiftResult | null>(null);
  
  // PAC acceptance test results (for debugging - can be triggered via console)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [pacTestResults, setPacTestResults] = useState<ReturnType<typeof runAcceptanceTests> | null>(null);
  
  // ===== EXPLICIT ONBOARDING STATE FLAG =====
  // isOnboarding is TRUE when the user is creating their first loop
  // Alias for backwards compatibility - use isOnboardingMode instead
  const isOnboarding = isOnboardingMode;
  
  // Deprecated: kept for compatibility, maps to same logic
  const isOnboardingFlow = step === 'workspace';
  
  // Loops tab resizable layout state
  const [loopsLayoutWidths, setLoopsLayoutWidths] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(LOOPS_LAYOUT_STORAGE_KEY);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch { /* ignore */ }
      }
    }
    return {
      list: LOOPS_PANEL_CONSTRAINTS.list.default,
      chat: LOOPS_PANEL_CONSTRAINTS.chat.default,
      vm: LOOPS_PANEL_CONSTRAINTS.vm.default
    };
  });
  const [activeGutter, setActiveGutter] = useState<'loop-chat-vm' | 'task-chat-vm' | null>(null);
  const loopsLayoutRef = useRef<HTMLDivElement>(null);
  const loopRightPanelRef = useRef<HTMLDivElement>(null);
  const taskLayoutRef = useRef<HTMLDivElement>(null);
  const taskChatPanelRef = useRef<HTMLDivElement>(null);
  const taskRightPanelRef = useRef<HTMLDivElement>(null);
  const dragStartX = useRef(0);
  const dragStartWidths = useRef({ list: 0, chat: 0, vm: 0 });
  
  // Task layout widths state
  const [taskLayoutWidths, setTaskLayoutWidths] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(TASKS_LAYOUT_STORAGE_KEY);
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch { /* ignore */ }
      }
    }
    return { chat: TASKS_PANEL_CONSTRAINTS.chat.default };
  });
  
  // Title editing state (double-click to edit)
  const [isEditingTaskTitle, setIsEditingTaskTitle] = useState(false);
  const [isEditingLoopTitle, setIsEditingLoopTitle] = useState(false);
  
  // Chat input resizable height state
  const [chatInputHeight, setChatInputHeight] = useState(COMPOSER_DEFAULT_HEIGHT);
  const [isResizingChatInput, setIsResizingChatInput] = useState(false);
  const chatResizeStartY = useRef(0);
  const chatResizeStartHeight = useRef(COMPOSER_DEFAULT_HEIGHT);
  
  // Handle chat input resize drag
  const handleChatResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingChatInput(true);
    chatResizeStartY.current = e.clientY;
    chatResizeStartHeight.current = chatInputHeight;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
  }, [chatInputHeight]);
  
  // Effect for chat input resize drag
  useEffect(() => {
    if (!isResizingChatInput) return;
    
    const handleMouseMove = (e: MouseEvent) => {
      // Dragging up increases height, dragging down decreases
      const delta = chatResizeStartY.current - e.clientY;
      const newHeight = Math.min(
        COMPOSER_MAX_HEIGHT,
        Math.max(COMPOSER_MIN_HEIGHT, chatResizeStartHeight.current + delta)
      );
      setChatInputHeight(newHeight);
    };
    
    const handleMouseUp = () => {
      setIsResizingChatInput(false);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingChatInput]);
  
  // Save Loops layout widths to localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem(LOOPS_LAYOUT_STORAGE_KEY, JSON.stringify(loopsLayoutWidths));
    }
  }, [loopsLayoutWidths]);
  
  // Save Tasks layout widths to localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem(TASKS_LAYOUT_STORAGE_KEY, JSON.stringify(taskLayoutWidths));
    }
  }, [taskLayoutWidths]);
  
  // Reset Loops layout to defaults
  const resetLoopsLayout = useCallback(() => {
    setLoopsLayoutWidths({
      list: LOOPS_PANEL_CONSTRAINTS.list.default,
      chat: LOOPS_PANEL_CONSTRAINTS.chat.default,
      vm: LOOPS_PANEL_CONSTRAINTS.vm.default
    });
  }, []);
  
  // Reset Tasks layout to defaults
  const resetTasksLayout = useCallback(() => {
    setTaskLayoutWidths({ chat: TASKS_PANEL_CONSTRAINTS.chat.default });
  }, []);
  
  // Handle gutter drag start for Loops
  const handleLoopGutterMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setActiveGutter('loop-chat-vm');
    dragStartX.current = e.clientX;
    dragStartWidths.current = { ...loopsLayoutWidths };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, [loopsLayoutWidths]);
  
  // Handle gutter drag start for Tasks
  const handleTaskGutterMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setActiveGutter('task-chat-vm');
    dragStartX.current = e.clientX;
    dragStartWidths.current = { list: 0, chat: taskLayoutWidths.chat, vm: 0 };
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
  }, [taskLayoutWidths]);
  
  // Handle gutter double-click to reset (Loop)
  const handleLoopGutterDoubleClick = useCallback(() => {
    resetLoopsLayout();
  }, [resetLoopsLayout]);
  
  // Handle gutter double-click to reset (Task)
  const handleTaskGutterDoubleClick = useCallback(() => {
    resetTasksLayout();
  }, [resetTasksLayout]);
  
  // Handle mouse move during gutter drag
  useEffect(() => {
    if (!activeGutter) return;
    
    const handleMouseMove = (e: MouseEvent) => {
      const delta = e.clientX - dragStartX.current;
      
      if (activeGutter === 'loop-chat-vm') {
        const newChatWidth = Math.min(
          LOOPS_PANEL_CONSTRAINTS.chat.max,
          Math.max(LOOPS_PANEL_CONSTRAINTS.chat.min, dragStartWidths.current.chat + delta)
        );
        setLoopsLayoutWidths((prev: { list: number; chat: number; vm: number }) => ({ ...prev, chat: newChatWidth }));
      } else if (activeGutter === 'task-chat-vm') {
        const newChatWidth = Math.min(
          TASKS_PANEL_CONSTRAINTS.chat.max,
          Math.max(TASKS_PANEL_CONSTRAINTS.chat.min, dragStartWidths.current.chat + delta)
        );
        setTaskLayoutWidths((prev: { chat: number }) => ({ ...prev, chat: newChatWidth }));
      }
    };
    
    const handleMouseUp = () => {
      setActiveGutter(null);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [activeGutter]);
  
  // Types for Operations
  type Agent = {
    id: string;
    name: string;
    status: 'running' | 'idle' | 'paused' | 'offline';
    lastActivity: string;
    services: string[];
    credentialCount: number;
    tasksCompleted: number;
    recentRuns: string[]; // Run IDs
  };
  
  type RunOutput = {
    id: string;
    type: 'read' | 'write' | 'error';
    description: string;
    timestamp: string;
    data?: string;
  };
  
  type RunStep = {
    id: string;
    title: string;
    system: string;
    status: 'completed' | 'running' | 'pending' | 'failed';
    duration?: string;
  };
  
  type Run = {
    id: string;
    loopTitle: string;
    loopId: string;
    agentId: string;
    trigger: string;
    triggerType: 'scheduled' | 'event' | 'manual';
    startedAt: string;
    endedAt?: string;
    duration?: string;
    status: 'success' | 'running' | 'failed' | 'blocked';
    stepsCompleted: number;
    stepsTotal: number;
    steps: RunStep[];
    outputs: RunOutput[];
    servicesTouched: string[];
  };
  
  // ============================================================
  // ALERT SYSTEM - Minimal, scalable alert classification
  // ============================================================
  // 
  // Design Principles:
  // 1. Alerts represent system states, not features
  // 2. Three classes ONLY: action_required, attention, informational
  // 3. No per-alert colors except red for blocking
  // 4. Allowed actions: Fix, Provide, Add guidance, View details, Dismiss
  // 5. Everything else goes behind "View details"
  // ============================================================
  
  // Alert class - EXACTLY three options, no more
  type AlertClass = 
    | 'action_required'   // Blocking: credentials expired, missing inputs, agent stuck
    | 'attention'         // Non-blocking: needs guidance, ambiguous case, recoverable stall
    | 'informational';    // FYI: SLO breach, reports generated, summaries
  
  // Primary action - strict allowed list
  type AlertPrimaryAction = 'fix' | 'provide' | 'add_guidance' | 'view_details';
  
  // Canonical Alert model - uniform structure for all alerts
  type Alert = {
    id: string;
    class: AlertClass;
    title: string;           // Short system-level title
    description: string;     // One-line explanation
    loopId: string;
    loopName: string;
    stepId?: string;
    stepName?: string;
    createdAt: string;       // ISO string
    primaryAction: AlertPrimaryAction;
    resolved: boolean;
    // Context for View details drawer
    context?: {
      fullDescription?: string;
      lastAttempt?: string;
      logs?: string[];
      requiredFields?: Array<{ key: string; label: string; type: 'text' | 'select'; options?: string[] }>;
    };
  };
  
  // Action label mapping - system-level verbs only
  const ACTION_LABELS: Record<AlertPrimaryAction, string> = {
    fix: 'Fix',
    provide: 'Provide',
    add_guidance: 'Add guidance',
    view_details: 'View details'
  };
  
  // Mock data for Operations
  const [agents, setAgents] = useState<Agent[]>([
    { id: 'agent-1', name: 'Agent Alpha', status: 'running', lastActivity: '2 min ago', services: ['Notion', 'Slack'], credentialCount: 2, tasksCompleted: 47, recentRuns: ['run-1', 'run-2'] },
    { id: 'agent-2', name: 'Agent Beta', status: 'idle', lastActivity: '15 min ago', services: ['Salesforce'], credentialCount: 1, tasksCompleted: 23, recentRuns: ['run-3'] },
  ]);
  
  // Run data preserved for contextual access via alerts (no primary Runs UI)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [runs, _setRuns] = useState<Run[]>([
    { 
      id: 'run-1', 
      loopTitle: 'Slack → Notion Loop', 
      loopId: 'loop-1', 
      agentId: 'agent-1',
      trigger: 'Scheduled (hourly)', 
      triggerType: 'scheduled',
      startedAt: '10:30 AM', 
      endedAt: '10:32 AM',
      duration: '2m 14s',
      status: 'success', 
      stepsCompleted: 4, 
      stepsTotal: 4, 
      steps: [
        { id: 's1', title: 'Connect to Slack', system: 'Slack', status: 'completed', duration: '0.8s' },
        { id: 's2', title: 'Fetch new messages', system: 'Slack', status: 'completed', duration: '1.2s' },
        { id: 's3', title: 'Process & transform', system: 'System', status: 'completed', duration: '0.3s' },
        { id: 's4', title: 'Update Notion database', system: 'Notion', status: 'completed', duration: '0.9s' },
      ],
      outputs: [
        { id: 'o1', type: 'read', description: '3 messages fetched from #support', timestamp: '10:30 AM', data: 'Channel: #support, Count: 3' },
        { id: 'o2', type: 'write', description: '1 record updated in Notion', timestamp: '10:32 AM', data: 'Table: Customer Issues, Row: CUS-4521' },
      ],
      servicesTouched: ['Slack', 'Notion']
    },
    { 
      id: 'run-2', 
      loopTitle: 'Customer Tier Monitor', 
      loopId: 'loop-2', 
      agentId: 'agent-1',
      trigger: 'Manual', 
      triggerType: 'manual',
      startedAt: '9:15 AM', 
      status: 'running', 
      stepsCompleted: 2, 
      stepsTotal: 5, 
      steps: [
        { id: 's1', title: 'Load customer tiers', system: 'Notion', status: 'completed', duration: '1.1s' },
        { id: 's2', title: 'Check response times', system: 'Slack', status: 'completed', duration: '2.3s' },
        { id: 's3', title: 'Calculate SLO breaches', system: 'System', status: 'running' },
        { id: 's4', title: 'Generate report', system: 'System', status: 'pending' },
        { id: 's5', title: 'Post summary to Slack', system: 'Slack', status: 'pending' },
      ],
      outputs: [],
      servicesTouched: ['Notion', 'Slack']
    },
    { 
      id: 'run-3', 
      loopTitle: 'Daily SLO Report', 
      loopId: 'loop-3', 
      agentId: 'agent-2',
      trigger: 'Scheduled (daily)', 
      triggerType: 'scheduled',
      startedAt: 'Yesterday 6:00 PM', 
      endedAt: 'Yesterday 6:02 PM',
      duration: '2m 01s',
      status: 'failed', 
      stepsCompleted: 3, 
      stepsTotal: 4, 
      steps: [
        { id: 's1', title: 'Authenticate Slack', system: 'Slack', status: 'failed' },
        { id: 's2', title: 'Fetch daily metrics', system: 'Slack', status: 'pending' },
        { id: 's3', title: 'Compile report', system: 'System', status: 'pending' },
        { id: 's4', title: 'Send to stakeholders', system: 'Email', status: 'pending' },
      ],
      outputs: [
        { id: 'o1', type: 'error', description: 'Authentication failed', timestamp: 'Yesterday 6:02 PM', data: 'Slack OAuth token expired. Re-authenticate in Vault.' },
      ],
      servicesTouched: ['Slack']
    },
  ]);
  
  const [alerts, setAlerts] = useState<Alert[]>([
    {
      id: 'alert-1',
      class: 'action_required',
      title: 'Credentials expired',
      description: 'Slack OAuth token expired. Loop cannot proceed.',
      loopId: 'loop-3',
      loopName: 'Daily SLO Report',
      stepId: 's1',
      stepName: 'Authenticate Slack',
      createdAt: new Date(Date.now() - 86400000).toISOString(),
      primaryAction: 'fix',
      resolved: false,
      context: {
        fullDescription: 'The OAuth token for Slack has expired. Re-authenticate in Vault to continue running this loop.',
        logs: ['2024-01-15 10:30:00 - Connection attempt failed', '2024-01-15 10:30:01 - OAuth token invalid']
      }
    },
    {
      id: 'alert-2',
      class: 'attention',
      title: 'Agent needs guidance',
      description: 'Ambiguous case encountered. Manual input required.',
      loopId: 'loop-1',
      loopName: 'Customer Tier Monitor',
      stepId: 's3',
      stepName: 'Calculate SLO breaches',
      createdAt: new Date(Date.now() - 3600000).toISOString(),
      primaryAction: 'add_guidance',
      resolved: false,
      context: {
        fullDescription: 'The agent found 3 customers with response times between 55-65 minutes. The SLO threshold is 60 minutes. Should borderline cases be flagged?',
        lastAttempt: '2024-01-15 09:30:00'
      }
    },
    {
      id: 'alert-3',
      class: 'informational',
      title: 'SLO breach detected',
      description: '3 Tier-1 customers exceeded 60m response threshold.',
      loopId: 'loop-1',
      loopName: 'Customer Tier Monitor',
      createdAt: new Date(Date.now() - 7200000).toISOString(),
      primaryAction: 'view_details',
      resolved: false
    },
    {
      id: 'alert-4',
      class: 'action_required',
      title: 'Missing required inputs',
      description: 'Loop cannot proceed without additional configuration.',
      loopId: 'loop-2',
      loopName: 'Zendesk Sync',
      stepId: 's2',
      stepName: 'Categorize tickets',
      createdAt: new Date(Date.now() - 1800000).toISOString(),
      primaryAction: 'provide',
      resolved: false,
      context: {
        requiredFields: [
          { key: 'priority_mapping', label: 'Priority mapping rules', type: 'text' },
          { key: 'default_assignee', label: 'Default assignee', type: 'select', options: ['Team A', 'Team B', 'Unassigned'] }
        ]
      }
    }
  ]);
  
  // ============================================================
  // TASK LIBRARY - Reusable procedures agents can access
  // ============================================================
  // Task types (functions) for grouping
  type TaskType = 'customer-ops' | 'marketing' | 'collection' | 'compliance' | 'admin' | 'other';
  type TaskStatus = 'draft' | 'published' | 'archived';
  
  const [tasks, setTasks] = useState<Array<{
    id: string;
    title: string;
    description: string; // "When to use" - describes when this task should be applied
    type: TaskType;
    systems: string[]; // Systems involved (e.g., ["Zendesk", "Loandisk", "CRM"])
    procedureSteps: Array<{ 
      id: string; 
      title?: string; // Optional title for the step
      instructions: string; 
      urls?: string[]; 
      guidance?: string;
      source?: string; // System URL for this step
      // Step inputs/outputs (surfaced when needed)
      inputs?: StepInput[];
      outputs?: StepOutput[];
    }>;
    escalationRules?: string; // When to alert/stop
    status: TaskStatus;
    createdAt: string;
    updatedAt: string;
    // Analytics (tracked over time)
    totalAttempts: number;
    successfulCompletions: number;
  }>>([]);
  
  // Task Library UI state
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [selectedTaskType, setSelectedTaskType] = useState<TaskType | 'all'>('all'); // Reserved for future filtering
  const [isCreatingTask, setIsCreatingTask] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [expandedTaskStepId, setExpandedTaskStepId] = useState<string | null>(null);
  const [newTaskForm, setNewTaskForm] = useState({
    title: '',
    description: '', // "When to use"
    type: 'customer-ops' as TaskType,
    systems: [] as string[],
    procedureSteps: [] as Array<{ id: string; title?: string; instructions: string; urls?: string[]; guidance?: string; source?: string }>,
    escalationRules: '',
    status: 'draft' as TaskStatus
  });
  
  // Task Chat - PAC-like experience for task creation
  type TaskChatMessage = {
    id: string;
    role: 'user' | 'assistant';
    type: 'text' | 'status' | 'task_plan';
    text?: string;
    status?: 'loading' | 'done';
    taskPlanData?: {
      title: string;
      type: TaskType;
      systems: string[];
      steps: Array<{ instruction: string; source?: string }>;
      isReady: boolean;
    };
  };
  
  const [taskChatMessages, setTaskChatMessages] = useState<TaskChatMessage[]>([]);
  const [taskChatInput, setTaskChatInput] = useState('');
  const taskChatInputRef = useRef<HTMLTextAreaElement>(null);
  
  // ============================================================
  // UNIFIED PROCEDURE STEP SELECTION & MODALS
  // ============================================================
  // Step selection for move/copy to task library
  const [selectedStepIds, setSelectedStepIds] = useState<Set<string>>(new Set());
  const [showMoveToTaskModal, setShowMoveToTaskModal] = useState(false);
  const [showInsertTaskModal, setShowInsertTaskModal] = useState(false);
  
  // Convert tasks to TaskProcedure format for task library modals
  const taskProcedures: TaskProcedure[] = useMemo(() => {
    return tasks.map(t => ({
      id: t.id,
      title: t.title,
      description: t.description,
      category: t.type as TaskCategory,
      steps: t.procedureSteps.map(ps => ({
        id: ps.id,
        title: ps.title || '',
        instruction: ps.instructions,
        system: ps.source ? { url: ps.source } : undefined,
        guidance: ps.guidance ? { text: ps.guidance } : undefined
      })),
      status: t.status as TaskStatus,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
      totalAttempts: t.totalAttempts,
      successfulCompletions: t.successfulCompletions,
      systems: t.systems
    }));
  }, [tasks]);
  
  // Toggle step selection
  const toggleStepSelection = useCallback((stepId: string) => {
    setSelectedStepIds(prev => {
      const next = new Set(prev);
      if (next.has(stepId)) {
        next.delete(stepId);
      } else {
        next.add(stepId);
      }
      return next;
    });
  }, []);
  
  // Clear step selection
  const clearStepSelection = useCallback(() => {
    setSelectedStepIds(new Set());
  }, []);
  
  // Task form prefill data (used when creating task from guidance/alert)
  const [taskFormData, setTaskFormData] = useState<{
    title?: string;
    description?: string;
    type?: TaskType;
    systems?: string[];
    procedureSteps?: Array<{ id: string; title?: string; instructions: string; urls?: string[]; guidance?: string }>;
    escalationRules?: string;
  } | null>(null);
  
  // Effect: When taskFormData is set and we open task creation, prefill the form
  useEffect(() => {
    if (taskFormData && isCreatingTask) {
      setNewTaskForm({
        title: taskFormData.title || '',
        description: taskFormData.description || '',
        type: taskFormData.type || deriveTaskType(taskFormData.title || ''),
        systems: taskFormData.systems || [],
        procedureSteps: taskFormData.procedureSteps || [],
        escalationRules: taskFormData.escalationRules || '',
        status: 'draft' as TaskStatus
      });
      // Clear the prefill data after applying
      setTaskFormData(null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCreatingTask, taskFormData]);
  
  // Effect: When editing a task, populate the form with task data
  useEffect(() => {
    if (editingTaskId) {
      const taskToEdit = tasks.find(t => t.id === editingTaskId);
      if (taskToEdit) {
        setNewTaskForm({
          title: taskToEdit.title,
          description: taskToEdit.description,
          type: taskToEdit.type,
          systems: taskToEdit.systems,
          procedureSteps: taskToEdit.procedureSteps,
          escalationRules: taskToEdit.escalationRules || '',
          status: taskToEdit.status
        });
      }
    }
  }, [editingTaskId, tasks]);

  useEffect(() => {
    if (dashboardNav === 'task' && (isCreatingTask || isNewTaskDrafting || editingTaskId)) {
      requestAnimationFrame(() => {
        const root = taskLayoutRef.current;
        const chat = taskChatPanelRef.current;
        const right = taskRightPanelRef.current;
        const data = {
          mode: isCreatingTask || isNewTaskDrafting ? 'creating' : 'editing',
          hasEditingTaskId: Boolean(editingTaskId),
          stepsCount: newTaskForm.procedureSteps.length,
          rootRect: root ? root.getBoundingClientRect() : null,
          chatRect: chat ? chat.getBoundingClientRect() : null,
          rightRect: right ? right.getBoundingClientRect() : null,
          rightScrollHeight: right?.scrollHeight ?? null,
          rightClientHeight: right?.clientHeight ?? null,
          rightChildren: right?.children?.length ?? null,
          rightLastChildClass: right?.lastElementChild?.className ?? null
        };
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/17d836b0-bd18-443e-bafc-39cae213f49c',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'page.tsx:task_layout_snapshot',message:'task_layout_snapshot',data, timestamp:Date.now(),sessionId:'debug-session',runId:'layout-check',hypothesisId:'H1'})}).catch(()=>{});
        // #endregion
      });
    }
  }, [dashboardNav, isCreatingTask, isNewTaskDrafting, editingTaskId, newTaskForm.procedureSteps.length]);

  useEffect(() => {
    if (dashboardNav === 'task') {
      requestAnimationFrame(() => {
        const data = {
          isCreatingTask,
          isNewTaskDrafting,
          editingTaskId,
          hasLayoutRef: Boolean(taskLayoutRef.current),
          hasChatRef: Boolean(taskChatPanelRef.current),
          hasRightRef: Boolean(taskRightPanelRef.current)
        };
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/17d836b0-bd18-443e-bafc-39cae213f49c',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'page.tsx:task_layout_flags',message:'task_layout_flags',data, timestamp:Date.now(),sessionId:'debug-session',runId:'layout-check',hypothesisId:'H0'})}).catch(()=>{});
        // #endregion
      });
    }
  }, [dashboardNav, isCreatingTask, isNewTaskDrafting, editingTaskId]);
  
  // Helper to auto-derive task type from title
  const deriveTaskType = (title: string): TaskType => {
    const lower = title.toLowerCase();
    if (lower.includes('customer') || lower.includes('support') || lower.includes('ticket') || lower.includes('inquiry')) return 'customer-ops';
    if (lower.includes('marketing') || lower.includes('campaign') || lower.includes('email') || lower.includes('outreach')) return 'marketing';
    if (lower.includes('collect') || lower.includes('payment') || lower.includes('invoice') || lower.includes('overdue')) return 'collection';
    if (lower.includes('compliance') || lower.includes('audit') || lower.includes('policy') || lower.includes('regulation')) return 'compliance';
    if (lower.includes('admin') || lower.includes('setup') || lower.includes('config') || lower.includes('maintenance')) return 'admin';
    return 'other';
  };
  
  // ============================================================
  // TEMPORALITY DETECTION - Loop vs Task invariant
  // ============================================================
  // ============================================================
  // LOOP vs PROCEDURE CLASSIFICATION (using PAC Invariant Spine)
  // ============================================================
  // Loop-level: recurrence + work-spawning (creates multiple executions over time)
  // Procedure-level: wait/retry/poll/timeout (controls progress within one execution)
  //
  // Uses classifyArtifact from pac-invariants.ts for robust detection
  
  const detectLoopLevelTemporality = useCallback((message: string): { isLoop: boolean; cadence?: string; reason?: string; classification?: ClassificationResult } => {
    // Use the PAC Invariant Spine's classifyArtifact for robust detection
    const classification = classifyArtifact(message);
    
    if (classification.type === 'loop') {
      // Extract cadence from evidence
      let cadence = 'recurring';
      const cadenceEvidence = classification.evidence.find(e => e.type === 'explicit-cadence');
      if (cadenceEvidence) {
        cadence = cadenceEvidence.matchedText;
      } else {
        const triggerEvidence = classification.evidence.find(e => e.type === 'standing-trigger');
        if (triggerEvidence) {
          cadence = 'event-triggered';
        }
      }
      
      // Generate user-friendly reason
      let reason = classification.reasoning;
      if (cadenceEvidence?.matchedText) {
        reason = `This runs ${cadenceEvidence.matchedText} — stored as a Loop`;
      } else if (classification.evidence.some(e => e.pattern.includes('continuous'))) {
        reason = 'This runs continuously — stored as a Loop';
      } else if (classification.evidence.some(e => e.type === 'standing-trigger')) {
        reason = 'This is event-triggered — stored as a Loop';
      }
      
      return { isLoop: true, cadence, reason, classification };
    }
    
    return { isLoop: false, classification };
  }, []);
  
  const detectTaskLevelTemporality = useCallback((message: string): boolean => {
    const lowerMsg = message.toLowerCase();
    
    // Task-level: execution control within a single run
    const taskTemporalPatterns = [
      /wait\s+(for\s+)?(\d+|a\s+few)/i,
      /retry\s+(up\s+to\s+)?\d+/i,
      /poll(ing)?\s+(every|until)/i,
      /timeout\s+(after|of)/i,
      /for\s+up\s+to\s+\d+\s*(minutes?|seconds?|hours?)/i,
      /until\s+(condition|it|the|success)/i,
      /delay\s+(of\s+)?\d+/i,
      /pause\s+(for\s+)?\d+/i,
      /sleep\s+\d+/i,
    ];
    
    return taskTemporalPatterns.some(p => p.test(lowerMsg));
  }, []);
  
  // ============================================================
  // STEP INPUTS/OUTPUTS EXTRACTION
  // ============================================================
  // Extracts inputs (needs) and outputs (captures) from step instructions
  // Uses natural language patterns - only surfaces when meaningful
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const extractStepInputsOutputs = useCallback((instruction: string): { 
    inputs: StepInput[]; 
    outputs: StepOutput[];
  } => {
    const inputs: StepInput[] = [];
    const outputs: StepOutput[] = [];
    const lowerInstr = instruction.toLowerCase();
    
    // Input patterns - things the step needs to execute
    // Identifiers (Loan ID, Customer ID, etc.)
    const idPatterns = [
      { pattern: /\b(loan\s*id|loan\s*number|loan\s*#)/i, label: 'Loan ID' },
      { pattern: /\b(customer\s*id|client\s*id|account\s*id)/i, label: 'Customer ID' },
      { pattern: /\b(ticket\s*id|ticket\s*number|case\s*id)/i, label: 'Ticket ID' },
      { pattern: /\b(order\s*id|order\s*number)/i, label: 'Order ID' },
      { pattern: /\b(invoice\s*id|invoice\s*number)/i, label: 'Invoice ID' },
      { pattern: /\b(email\s*address|user\s*email)/i, label: 'Email address' },
    ];
    
    idPatterns.forEach(({ pattern, label }) => {
      if (pattern.test(lowerInstr)) {
        inputs.push({
          id: `input-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          label,
          satisfiability: 'required',
          status: 'satisfied', // Default to satisfied, PAC will mark missing if needed
          source: 'prior-step'
        });
      }
    });
    
    // Composite identifier patterns (Name + DOB for identity matching)
    if (/\b(name\s+and\s+dob|name\s*\+\s*dob|name.*date\s*of\s*birth)/i.test(lowerInstr)) {
      inputs.push({
        id: `input-${Date.now()}-composite`,
        label: 'Identity match',
        satisfiability: 'composite',
        compositeOf: ['Name', 'DOB'],
        status: 'satisfied',
        source: 'prior-step',
        sensitive: true,
        validationNote: 'Used for identity verification'
      });
    }
    
    // Any-of patterns (multiple acceptable identifiers)
    if (/\b(search\s+by|find\s+by|look\s*up\s+using)/i.test(lowerInstr) && 
        (lowerInstr.includes(' or ') || lowerInstr.includes(','))) {
      // Try to extract the alternatives
      const altMatch = instruction.match(/(?:search|find|look\s*up)\s+(?:by|using)\s+([^.]+)/i);
      if (altMatch) {
        const alts = altMatch[1].split(/,|\s+or\s+/i).map(a => a.trim()).filter(a => a.length > 2);
        if (alts.length > 1) {
          inputs.push({
            id: `input-${Date.now()}-anyof`,
            label: alts[0],
            satisfiability: 'any-of',
            alternatives: alts.slice(1),
            status: 'satisfied',
            source: 'prior-step'
          });
        }
      }
    }
    
    // Credential/access patterns (only surface if explicitly mentioned)
    if (/\b(log\s*in|sign\s*in|credentials|authenticate|access)\b/i.test(lowerInstr)) {
      inputs.push({
        id: `input-${Date.now()}-creds`,
        label: 'System access',
        satisfiability: 'required',
        status: 'satisfied', // Vault handles this
        source: 'system'
      });
    }
    
    // Output patterns - things the step produces
    // Data capture patterns
    const capturePatterns = [
      { pattern: /\b(get|retrieve|fetch|pull|read)\s+(the\s+)?(\w+\s+)?(balance|amount|total|sum)/i, label: 'Account balance', purpose: 'data-for-step' as const },
      { pattern: /\b(get|retrieve|fetch|pull)\s+(the\s+)?(customer|client|user)\s+(profile|info|details)/i, label: 'Customer info', purpose: 'data-for-step' as const },
      { pattern: /\b(get|retrieve|fetch)\s+(the\s+)?(next|upcoming)\s+(payment|date)/i, label: 'Payment schedule', purpose: 'data-for-step' as const },
      { pattern: /\b(extract|capture|copy|note)\s+(the\s+)?(\w+)/i, label: 'Extracted data', purpose: 'data-for-step' as const },
    ];
    
    capturePatterns.forEach(({ pattern, label, purpose }) => {
      if (pattern.test(lowerInstr)) {
        outputs.push({
          id: `output-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
          label,
          purpose
        });
      }
    });
    
    // External communication patterns
    if (/\b(send|reply|respond|message|notify|email|slack)/i.test(lowerInstr)) {
      outputs.push({
        id: `output-${Date.now()}-comm`,
        label: 'Response sent',
        purpose: 'external-comm'
      });
    }
    
    // Decision/audit patterns
    if (/\b(decide|determine|evaluate|check\s+if|verify|confirm|approve|reject)/i.test(lowerInstr)) {
      outputs.push({
        id: `output-${Date.now()}-decision`,
        label: 'Decision made',
        purpose: 'decision',
        auditReason: 'Decision point requiring audit trail'
      });
    }
    
    return { inputs, outputs };
  }, []);
  
  // ============================================================
  // PROCEDURE EXTRACTION DETECTION (using PAC Invariant Spine)
  // ============================================================
  // Detects when Loop steps should be extracted into a Procedure
  // Uses configurable thresholds from PAC_CONFIG
  
  const shouldSuggestExtraction = useCallback((steps: LoopTask[], startIdx: number = 0): {
    suggest: boolean;
    required: boolean;
    reason: string;
    affectedStepIds: number[];
    suggestedName: string;
  } => {
    if (!steps || steps.length === 0) {
      return { suggest: false, required: false, reason: '', affectedStepIds: [], suggestedName: '' };
    }
    
    // Use PAC module's configurable extraction analysis
    const stepsForAnalysis = steps.slice(startIdx).map(s => ({
      id: s.id,
      title: s.title,
      desc: s.desc,
      system: s.system,
    }));
    
    const result = analyzeForExtraction(stepsForAnalysis, PAC_CONFIG.extraction);
    
    if (!result.shouldExtract || result.candidates.length === 0) {
      return { suggest: false, required: false, reason: '', affectedStepIds: [], suggestedName: '' };
    }
    
    // Return the first (highest priority) candidate
    const candidate = result.candidates[0];
    return {
      suggest: true,
      required: candidate.required,
      reason: candidate.reason + (candidate.required 
        ? '' 
        : ' — extracting as a procedure makes it reusable and easier to maintain.'),
      affectedStepIds: candidate.stepIds,
      suggestedName: candidate.suggestedName,
    };
  }, []);
  
  // Helper to perform extraction - creates procedure and replaces steps
  // Note: This is defined as a plain function first and wrapped in useCallback later
  // after loopPlan is available, to avoid dependency issues
  const performExtractionFn = (
    currentLoopPlan: LoopPlan | null,
    affectedStepIds: number[], 
    procedureName: string,
    setLoopPlanFn: (updater: LoopPlan | null | ((prev: LoopPlan | null) => LoopPlan | null)) => void,
    setTasksFn: React.Dispatch<React.SetStateAction<Array<{
      id: string;
      title: string;
      description: string;
      type: TaskType;
      systems: string[];
      procedureSteps: Array<{ id: string; title?: string; instructions: string; urls?: string[]; guidance?: string; source?: string; inputs?: StepInput[]; outputs?: StepOutput[] }>;
      escalationRules?: string;
      status: TaskStatus;
      createdAt: string;
      updatedAt: string;
      totalAttempts: number;
      successfulCompletions: number;
    }>>>
  ): string | undefined => {
    if (!currentLoopPlan || affectedStepIds.length === 0) return;
    
    // Get the steps to extract
    const stepsToExtract = currentLoopPlan.steps.filter(s => affectedStepIds.includes(s.id));
    if (stepsToExtract.length === 0) return;
    
    // Create new procedure from extracted steps
    const newProcedureId = `proc-${Date.now()}`;
    const newProcedure = {
      id: newProcedureId,
      title: procedureName,
      description: `Extracted from Loop: handles ${stepsToExtract.length} step${stepsToExtract.length > 1 ? 's' : ''}`,
      type: 'customer-ops' as TaskType,
      systems: [...new Set(stepsToExtract.map(s => s.system).filter(Boolean))],
      procedureSteps: stepsToExtract.map((s, i) => ({
        id: `step-${Date.now()}-${i}`,
        title: s.title || undefined,
        instructions: s.title || s.desc || '',
        source: s.sourceId || undefined
      })),
      status: 'draft' as TaskStatus,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      totalAttempts: 0,
      successfulCompletions: 0
    };
    
    // Add new procedure to tasks
    setTasksFn(prev => [...prev, newProcedure]);
    
    // Replace extracted steps with single procedure invocation step
    const insertIdx = currentLoopPlan.steps.findIndex(s => affectedStepIds.includes(s.id));
    const newStepId = Date.now();
    const procedureInvocationStep: LoopTask = {
      id: newStepId,
      title: '',
      desc: '',
      sourceId: '',
      system: '',
      procedureRef: {
        procedureId: newProcedureId,
        label: procedureName,
        summary: newProcedure.description
      }
    };
    
    setLoopPlanFn(prev => {
      if (!prev) return null;
      const remainingSteps = prev.steps.filter(s => !affectedStepIds.includes(s.id));
      const newSteps = [
        ...remainingSteps.slice(0, insertIdx),
        procedureInvocationStep,
        ...remainingSteps.slice(insertIdx)
      ];
      return { ...prev, steps: newSteps };
    });
    
    return newProcedureId;
  };
  
  // ============================================================
  // TASK CHAT - PAC-like processing for task creation & editing
  // ============================================================
  const processTaskChatMessage = useCallback((message: string) => {
    const generateMsgId = () => `task_msg_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
    const lowerMsg = message.toLowerCase();
    
    // ============================================================
    // SCOPE SHIFT DETECTION: Check if user is changing topics
    // ============================================================
    if (newTaskForm.procedureSteps.length > 0) {
      const existingArtifact = {
        title: newTaskForm.title,
        steps: newTaskForm.procedureSteps.map(s => ({
          content: s.instructions,
          surface: s.source,
        })),
      };
      const shiftResult = detectScopeShift(message, existingArtifact);
      
      if (shiftResult.isShift && shiftResult.recommendation === 'ask') {
        setScopeShiftAlert(shiftResult);
        // Don't block - just show alert, user can dismiss and continue
      }
    }
    
    // ============================================================
    // PROMOTION GUARD: Block explicit "make this a loop" without temporality
    // Uses PAC Invariant Spine functions for robust detection
    // ============================================================
    if (isExplicitLoopRequest(message)) {
      const promotionCheck = canPromoteProcedureToLoop(message, {
        title: newTaskForm.title,
        steps: newTaskForm.procedureSteps,
      });
      
      // If promotion not allowed, show guidance
      if (!promotionCheck.allowed) {
        const userMsg: TaskChatMessage = {
          id: generateMsgId(),
          role: 'user',
          type: 'text',
          text: message
        };
        setTaskChatMessages(prev => [...prev, userMsg]);
        
        // Show guidance message from PAC module
        setTimeout(() => {
          const guidanceMsg: TaskChatMessage = {
            id: generateMsgId(),
            role: 'assistant',
            type: 'text',
            text: promotionCheck.guidanceMessage || `Procedures define *how* to execute a task—the steps and logic.\n\nTo create a Loop, describe *when* it should run:\n\n• **Schedule:** "every morning at 9am", "weekly on Mondays"\n• **Trigger:** "when a new ticket arrives", "when a customer signs up"\n• **Continuous:** "continuously monitor for new emails"\n\nOnce you add timing, I'll automatically create a Loop for you.`
          };
          setTaskChatMessages(prev => [...prev, guidanceMsg]);
        }, 300);
        
        return; // Exit - blocked promotion, provided guidance
      }
      // If there IS temporality, fall through to auto-promotion below
    }
    
    // ============================================================
    // AUTO-PROMOTION: Detect loop-level temporality in Task context
    // ============================================================
    const loopDetection = detectLoopLevelTemporality(message);
    const hasTaskTemporality = detectTaskLevelTemporality(message);
    
    // If loop-level temporality detected (and not just task-level), auto-promote to Loop
    if (loopDetection.isLoop && !hasTaskTemporality) {
      // Add user message first
      const userMsg: TaskChatMessage = {
        id: generateMsgId(),
        role: 'user',
        type: 'text',
        text: message
      };
      setTaskChatMessages(prev => [...prev, userMsg]);
      
      // Create the Loop from this task description
      const generateLoopTitle = (msg: string): string => {
        const cleaned = msg.replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ').trim();
        const truncated = cleaned.length > 50 ? cleaned.slice(0, 50).split(' ').slice(0, -1).join(' ') : cleaned;
        return truncated.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ') || 'New Loop';
      };
      
      const title = generateLoopTitle(message);
      const threadId = `thread_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      const newThread: Thread = {
        id: threadId,
        title,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: [{
          id: `msg_${Date.now()}`,
          role: 'user',
          type: 'text',
          text: message
        }],
        loopPlan: null,
        loopState: null,
        executionState: 'idle',
        currentSourceIndex: 0,
        currentStepIndex: 0,
        inference: null,
        pendingQuestions: [],
        manualSources: [],
        isSaved: false,
        status: 'draft'
      };
      
      // Add the new loop
      setThreads(prev => [newThread, ...prev]);
      
      // Show subtle promotion indicator
      setTimeout(() => {
        const promotionMsg: TaskChatMessage = {
          id: generateMsgId(),
          role: 'assistant',
          type: 'text',
          text: `🔄 ${loopDetection.reason}\n\nI've created a Loop for this. Switching you there now...`
        };
        setTaskChatMessages(prev => [...prev, promotionMsg]);
        
        // After a brief moment, switch to the new loop
        setTimeout(() => {
          setIsNewTaskDrafting(false);
          setIsCreatingTask(false);
          setActiveThreadId(threadId);
          setDashboardNav('loop');
          // Reset task form
          setNewTaskForm({
            title: '',
            description: '',
            type: 'customer-ops',
            systems: [],
            procedureSteps: [],
            escalationRules: '',
            status: 'draft'
          });
          setTaskChatMessages([]);
        }, 1200);
      }, 400);
      
      return; // Exit early - we've promoted to Loop
    }
    
    // Mark task as submitted so it appears in menu
    setHasTaskBeenSubmitted(true);
    
    // Add user message
    const userMsg: TaskChatMessage = {
      id: generateMsgId(),
      role: 'user',
      type: 'text',
      text: message
    };
    
    // Add thinking message
    const thinkingMsg: TaskChatMessage = {
      id: generateMsgId(),
      role: 'assistant',
      type: 'status',
      text: 'Updating procedure...',
      status: 'loading'
    };
    
    setTaskChatMessages(prev => [...prev, userMsg, thinkingMsg]);
    
    // Detect intent: is user adding, replacing, or just providing info?
    const isAddingSteps = /add(ing)?\s+(a\s+)?step|another\s+step|also\s+need|then\s+(also\s+)?/i.test(lowerMsg);
    const isReplacingSteps = /replace|change\s+step|update\s+step|instead\s+of/i.test(lowerMsg);
    const isChangingTitle = /rename|change\s+(the\s+)?title|call\s+it|name\s+it/i.test(lowerMsg);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const _isAddingSystem = /use\s+|system\s+is|on\s+\w+\.com|\.io|\.app/i.test(lowerMsg);
    
    // Process the message to extract task info
    setTimeout(() => {
      // Extract systems/sources from message
      const systemPatterns = [
        /(?:on|in|from|to|using|system\s+is)\s+(\w+\.(?:com|io|app|co))/gi,
        /(?:zendesk|salesforce|notion|slack|hubspot|freshdesk|intercom|stripe|loandisk|crm)/gi,
        /https?:\/\/[^\s]+/gi
      ];
      const extractedSystems: string[] = [];
      for (const pattern of systemPatterns) {
        const matches = message.match(pattern);
        if (matches) {
          matches.forEach(m => {
            const cleaned = m.replace(/^(on|in|from|to|using|system\s+is)\s+/i, '').trim();
            if (cleaned && !extractedSystems.includes(cleaned)) {
              extractedSystems.push(cleaned);
            }
          });
        }
      }
      
      // Extract steps from numbered lists or action verbs
      const extractedSteps: Array<{ instruction: string; source?: string }> = [];
      
      // Try numbered list first
      const numberedMatches = [...message.matchAll(/\d+\.\s*([^.\n]+)/g)];
      if (numberedMatches.length > 0) {
        numberedMatches.forEach(match => {
          const instruction = match[1].trim();
          if (instruction.length > 5) {
            extractedSteps.push({ instruction });
          }
        });
      }
      
      // Try bullet points
      if (extractedSteps.length === 0) {
        const bulletMatches = [...message.matchAll(/[-•*]\s*([^.\n]+)/g)];
        bulletMatches.forEach(match => {
          const instruction = match[1].trim();
          if (instruction.length > 5) {
            extractedSteps.push({ instruction });
          }
        });
      }
      
      // If still no steps, and message seems like step descriptions, break into sentences
      if (extractedSteps.length === 0 && (isAddingSteps || newTaskForm.procedureSteps.length === 0)) {
        const sentences = message.split(/[.!?]+/).filter(s => s.trim().length > 15);
        sentences.forEach((sentence, idx) => {
          if (idx < 5) { // Max 5 steps
            const cleaned = sentence.trim();
            // Skip meta-sentences like "I need you to..."
            if (!cleaned.match(/^(i\s+need|can\s+you|please|the\s+task)/i)) {
              extractedSteps.push({ instruction: cleaned });
            }
          }
        });
      }
      
      // Determine extracted type if not already set
      const extractedType = deriveTaskType(message);
      
      // Build response parts
      const updates: string[] = [];
      
      // Update the form intelligently based on intent
      setNewTaskForm(prev => {
        const newForm = { ...prev };
        
        // Handle title: only set if empty or explicitly changing
        if (isChangingTitle || !prev.title) {
          // Try to extract a concise title
          const titleMatch = message.match(/(?:call\s+it|name\s+it|title[:\s]+)["']?([^"'\n.]+)["']?/i);
          if (titleMatch) {
            newForm.title = titleMatch[1].trim();
            updates.push(`✏️ Title updated`);
          } else if (!prev.title) {
            // Use first part of message as title
            const shortTitle = message.slice(0, 80).split(/[.!?\n]/)[0].trim();
            newForm.title = shortTitle + (shortTitle.length < message.length ? '...' : '');
            updates.push(`📋 Procedure created`);
          }
        }
        
        // Handle type
        if (extractedType !== 'other' && (prev.type === 'other' || prev.type === 'customer-ops')) {
          newForm.type = extractedType;
          updates.push(`🏷️ Category: ${extractedType.replace('-', ' ')}`);
        }
        
        // Handle systems: always add new ones
        if (extractedSystems.length > 0) {
          const newSystems = extractedSystems.filter(s => !prev.systems.includes(s));
          if (newSystems.length > 0) {
            newForm.systems = [...prev.systems, ...newSystems];
            updates.push(`🔗 Added system${newSystems.length > 1 ? 's' : ''}: ${newSystems.join(', ')}`);
          }
        }
        
        // Handle steps: add or replace based on intent
        if (extractedSteps.length > 0) {
          if (isReplacingSteps || prev.procedureSteps.length === 0) {
            // Replace all steps
            newForm.procedureSteps = extractedSteps.map((s, i) => ({
              id: `step-${Date.now()}-${i}`,
              instructions: s.instruction,
              guidance: '',
              source: s.source
            }));
            updates.push(`📝 ${extractedSteps.length} step${extractedSteps.length > 1 ? 's' : ''} defined`);
          } else if (isAddingSteps) {
            // Add to existing steps
            const newSteps = extractedSteps.map((s, i) => ({
              id: `step-${Date.now()}-${i}`,
              instructions: s.instruction,
              guidance: '',
              source: s.source
            }));
            newForm.procedureSteps = [...prev.procedureSteps, ...newSteps];
            updates.push(`➕ Added ${extractedSteps.length} step${extractedSteps.length > 1 ? 's' : ''}`);
          } else {
            // Default: replace if this looks like a full task description
            newForm.procedureSteps = extractedSteps.map((s, i) => ({
              id: `step-${Date.now()}-${i}`,
              instructions: s.instruction,
              guidance: '',
              source: s.source
            }));
            updates.push(`📝 ${extractedSteps.length} step${extractedSteps.length > 1 ? 's' : ''} identified`);
          }
        }
        
        return newForm;
      });
      
      // Build response message
      let responseText = '';
      
      if (updates.length > 0) {
        responseText = updates.join('\n');
      }
      
      // Determine what's still needed
      const needsMoreSteps = extractedSteps.length === 0 && newTaskForm.procedureSteps.length === 0;
      const needsSystem = extractedSystems.length === 0 && newTaskForm.systems.length === 0;
      
      // Add contextual follow-up
      if (needsMoreSteps && needsSystem) {
        responseText += '\n\n---\n\nCan you walk me through the **steps** to complete this procedure, and what **system** (like Zendesk, your CRM, etc.) the agent will work in?';
      } else if (needsMoreSteps) {
        responseText += '\n\n---\n\nWhat are the **specific steps** an agent should follow? You can list them or describe them naturally.';
      } else if (needsSystem) {
        responseText += '\n\n---\n\nWhat **system or URL** will the agent use?';
      } else if (updates.length > 0) {
        responseText += '\n\n✅ Procedure updated. Keep chatting to refine, or save when ready.';
      } else {
        responseText += 'Got it. What would you like to change? You can add steps, update systems, or refine the description.';
      }
      
      // Remove thinking message and add response
      setTaskChatMessages(prev => {
        const filtered = prev.filter(m => m.type !== 'status');
        const responseMsg: TaskChatMessage = {
          id: generateMsgId(),
          role: 'assistant',
          type: 'text',
          text: responseText
        };
        return [...filtered, responseMsg];
      });
      
      // Add task plan card if we have meaningful content
      const hasContent = (extractedSteps.length > 0 || newTaskForm.procedureSteps.length > 0) && 
                         (extractedSystems.length > 0 || newTaskForm.systems.length > 0);
      if (hasContent) {
        setTimeout(() => {
          const finalSteps = extractedSteps.length > 0 ? extractedSteps : 
            newTaskForm.procedureSteps.map(s => ({ instruction: s.instructions }));
          const finalSystems = extractedSystems.length > 0 ? extractedSystems : newTaskForm.systems;
          
          const planCard: TaskChatMessage = {
            id: generateMsgId(),
            role: 'assistant',
            type: 'task_plan',
            taskPlanData: {
              title: newTaskForm.title || message.slice(0, 60),
              type: extractedType !== 'other' ? extractedType : newTaskForm.type,
              systems: finalSystems,
              steps: finalSteps,
              isReady: finalSteps.length > 0 && finalSystems.length > 0
            }
          };
          setTaskChatMessages(prev => [...prev, planCard]);
        }, 300);
      }
    }, 800);
  }, []);
  
  // Reset task chat when starting new task
  const resetTaskChat = useCallback(() => {
    // NO helper message in chat - guidance belongs in placeholder text only
    // PAC should NEVER post a message before user's first input
    setTaskChatMessages([]);
    setTaskChatInput('');
  }, []);
  
  // Initialize task chat when entering new task mode
  useEffect(() => {
    if (isNewTaskDrafting && taskChatMessages.length === 0) {
      resetTaskChat();
    }
  }, [isNewTaskDrafting, taskChatMessages.length, resetTaskChat]);
  
  // NOTE: playbooks/tasks removed from Loop Builder during onboarding
  // Task Library is accessed via dashboard nav only (post-deploy)
  
  // ============================================================
  // GUIDELINES (formerly Policies) - GLOBAL
  // ============================================================
  const [guidelinesConfig, setGuidelinesConfig] = useState<GuidelinesConfig>({
    guidelines: [],
    lastUpdated: new Date().toISOString()
  });
  const [isGuidelinesDrawerOpen, setIsGuidelinesDrawerOpen] = useState(false);
  
  // Guidance drawer state
  const [guidanceDrawerAlert, setGuidanceDrawerAlert] = useState<Alert | null>(null);
  const [guidanceText, setGuidanceText] = useState('');
  // Guidance scope - simplified to 'step' by default, advanced options may be added later
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [guidanceScope, setGuidanceScope] = useState<'step' | 'source' | 'loop'>('step');
  
  // Missing input drawer state
  const [inputsDrawerAlert, setInputsDrawerAlert] = useState<Alert | null>(null);
  const [inputValues, setInputValues] = useState<Record<string, string>>({});
  
  // Sensitive Mode state
  // Feature flag for Sensitive Mode - will be enabled after enterprise unlock
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [isSensitiveModeEnabled] = useState(false);
  const [showSensitiveModeModal, setShowSensitiveModeModal] = useState(false);
  const [sensitiveModeStep, setSensitiveModeStep] = useState<'intro' | 'contact' | 'success'>('intro');
  const [showSensitiveModeLearnMore, setShowSensitiveModeLearnMore] = useState(false);
  const [sensitiveContactForm, setSensitiveContactForm] = useState({
    email: '',
    company: '',
    useCase: '',
    systems: ''
  });
  
  // Advanced section (contains Danger Zone) - collapsed by default
  const [isAdvancedExpanded, setIsAdvancedExpanded] = useState(false);
  
  // Delete workspace modal state
  const [showDeleteWorkspaceModal, setShowDeleteWorkspaceModal] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState('');
  const [isDeletingWorkspace, setIsDeletingWorkspace] = useState(false);
  const deleteInputRef = useRef<HTMLInputElement>(null);
  
  // Analytics stubs for Sensitive Mode
  const trackSensitiveModeEvent = (event: string, data?: Record<string, unknown>) => {
    console.log('[Analytics]', event, data);
    // TODO: Connect to analytics service
  };
  
  // Get active thread helper
  const activeThread = useMemo(() => 
    threads.find(t => t.id === activeThreadId) || null
  , [threads, activeThreadId]);
  
  // Derived state from active thread (for backwards compatibility)
  const chatMessages = activeThread?.messages || [];
  const loopPlan = activeThread?.loopPlan || null;
  const loopState = activeThread?.loopState || null; // Canonical LoopState - SOURCE OF TRUTH
  const executionState = activeThread?.executionState || 'idle';
  const currentSourceIndex = activeThread?.currentSourceIndex || 0;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const currentStepIndex = activeThread?.currentStepIndex || 0;
  const currentInference = activeThread?.inference || null;
  const pendingQuestions = activeThread?.pendingQuestions || [];
  const manualSources = activeThread?.manualSources || [];
  const isSaved = activeThread?.isSaved || false;

  useEffect(() => {
    if (dashboardNav === 'loop' && activeThreadId && !isNewLoopDrafting) {
      requestAnimationFrame(() => {
        const root = loopsLayoutRef.current;
        const right = loopRightPanelRef.current;
        const data = {
          hasActiveThreadId: Boolean(activeThreadId),
          stepsCount: loopPlan?.steps?.length ?? 0,
          rootRect: root ? root.getBoundingClientRect() : null,
          rightRect: right ? right.getBoundingClientRect() : null,
          rightScrollHeight: right?.scrollHeight ?? null,
          rightClientHeight: right?.clientHeight ?? null,
          rightChildren: right?.children?.length ?? null,
          rightLastChildClass: right?.lastElementChild?.className ?? null
        };
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/17d836b0-bd18-443e-bafc-39cae213f49c',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'page.tsx:loop_layout_snapshot',message:'loop_layout_snapshot',data, timestamp:Date.now(),sessionId:'debug-session',runId:'layout-check',hypothesisId:'H2'})}).catch(()=>{});
        // #endregion
      });
    }
  }, [dashboardNav, activeThreadId, isNewLoopDrafting, loopPlan?.steps?.length]);
  
  // Toggle step inline expansion (kept for potential future use)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const toggleStepExpansion = useCallback((stepId: number) => {
    setExpandedStepId(prev => prev === stepId ? null : stepId);
    setShowGuidanceForAction(null); // Reset guidance visibility when switching steps
  }, []);

  const chatEndRef = useRef<HTMLDivElement>(null);

  // Resizable sidebar state
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT_WIDTH);
  const [isResizing, setIsResizing] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  
  // Textarea auto-resize ref
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachMenuRef = useRef<HTMLDivElement>(null);
  const TEXTAREA_MAX_HEIGHT = 240;

  // Attach menu state
  const [isAttachMenuOpen, setIsAttachMenuOpen] = useState(false);
  
  // Composer state (Lovable-style auto-grow)
  const [composerValue, setComposerValue] = useState('');
  const composerRef = useRef<HTMLTextAreaElement>(null);
  useAutosizeTextarea(composerRef, composerValue, COMPOSER_MAX_HEIGHT);
  
  // Add source popover state
  const [isAddSourceOpen, setIsAddSourceOpen] = useState(false);
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [urlValidationError, setUrlValidationError] = useState<string | null>(null);
  const addSourceRef = useRef<HTMLDivElement>(null);
  
  // URL validation helper - validates format without requiring protocol
  const validateUrl = useCallback((url: string): { isValid: boolean; error: string | null } => {
    if (!url.trim()) {
      // Empty URL is valid (optional field)
      return { isValid: true, error: null };
    }
    
    const trimmedUrl = url.trim();
    
    // Remove protocol if present for validation
    const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '');
    
    // Check for at least one dot separating domain segments
    if (!urlWithoutProtocol.includes('.')) {
      return { isValid: false, error: 'Enter a valid URL (e.g. app.notion.so)' };
    }
    
    // Check it doesn't start or end with a dot
    if (urlWithoutProtocol.startsWith('.') || urlWithoutProtocol.split('/')[0].endsWith('.')) {
      return { isValid: false, error: 'Enter a valid URL (e.g. app.notion.so)' };
    }
    
    // Check for valid URL characters (basic check)
    const validUrlPattern = /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)+([\/\w\-._~:?#[\]@!$&'()*+,;=%]*)?$/;
    if (!validUrlPattern.test(urlWithoutProtocol)) {
      return { isValid: false, error: 'Enter a valid URL (e.g. app.notion.so)' };
    }
    
    return { isValid: true, error: null };
  }, []);
  
  // Validate URL on change
  const handleUrlChange = useCallback((url: string) => {
    setNewSourceUrl(url);
    const { error } = validateUrl(url);
    setUrlValidationError(error);
  }, [validateUrl]);
  
  // Check if source can be added (name required, URL valid if provided)
  const canAddSource = useMemo(() => {
    if (!newSourceName.trim()) return false;
    const { isValid } = validateUrl(newSourceUrl);
    return isValid;
  }, [newSourceName, newSourceUrl, validateUrl]);
  
  // Step description prompt state (after adding source)
  const [pendingSourceForStep, setPendingSourceForStep] = useState<{ name: string; id: string } | null>(null);
  const [sourceStepDescription, setSourceStepDescription] = useState('');
  
  // Thread management helpers
  // Note: We use a ref to avoid stale closure issues with activeThreadId
  const activeThreadIdRef = useRef<string | null>(null);
  activeThreadIdRef.current = activeThreadId;
  
  const updateActiveThread = useCallback((updates: Partial<Thread> | ((prev: Thread) => Partial<Thread>)) => {
    const currentActiveId = activeThreadIdRef.current;
    if (!currentActiveId) return;
    setThreads(prev => prev.map(t => {
      if (t.id !== currentActiveId) return t;
      const patchData = typeof updates === 'function' ? updates(t) : updates;
      return { ...t, ...patchData, updatedAt: new Date().toISOString() };
    }));
  }, []);
  
  // ===== THREAD MANAGEMENT FUNCTIONS WITH HARD ONBOARDING GATES =====
  // During onboarding (isOnboardingMode === true), these functions are BLOCKED
  // EXCEPT: createNewThread is allowed ONCE to create the initial onboarding loop
  
  const createNewThread = useCallback((seedIntent?: string, includeWelcome: boolean = false, _isInitialOnboardingThread: boolean = false) => {
    // ===== HARD ONBOARDING GATE =====
    // Block thread creation during onboarding UNLESS it's the initial loop creation
    if (isOnboardingMode && threads.length > 0 && !_isInitialOnboardingThread) {
      console.warn('[HARD GATE] createNewThread blocked - only one loop allowed during onboarding');
      return threads[0]; // Return existing thread, don't create new
    }
    
    const newThread = createEmptyThread(seedIntent, includeWelcome);
    setThreads(prev => [newThread, ...prev]);
    setActiveThreadId(newThread.id);
    return newThread;
  }, [isOnboardingMode, threads]);
  
  const switchThread = useCallback((threadId: string) => {
    // ===== HARD ONBOARDING GATE =====
    // During onboarding, switching loops is NOT ALLOWED
    if (isOnboardingMode) {
      console.warn('[HARD GATE] switchThread blocked - single loop mode during onboarding');
        return;
      }
    setActiveThreadId(threadId);
  }, [isOnboardingMode]);
  
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const duplicateThread = useCallback((threadId: string) => {
    // ===== HARD ONBOARDING GATE =====
    // During onboarding, duplicating loops is NOT ALLOWED
    if (isOnboardingMode) {
      console.warn('[HARD GATE] duplicateThread blocked - no loop duplication during onboarding');
      return;
    }
    
    const thread = threads.find(t => t.id === threadId);
    if (!thread) return;
    
    const duplicated: Thread = {
      ...thread,
      id: generateThreadId(),
      title: `${thread.title} (copy)`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      isSaved: false,
      status: 'draft'
    };
    
    setThreads(prev => [duplicated, ...prev]);
    setActiveThreadId(duplicated.id);
  }, [threads, isOnboardingMode]);
  
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const deleteThread = useCallback((threadId: string) => {
    // ===== HARD ONBOARDING GATE =====
    // During onboarding, deleting loops is NOT ALLOWED
    if (isOnboardingMode) {
      console.warn('[HARD GATE] deleteThread blocked - no loop deletion during onboarding');
      return;
    }
    
    setThreads(prev => {
      const remaining = prev.filter(t => t.id !== threadId);
      
      // If deleting active thread, switch to most recent or create new
      if (threadId === activeThreadId) {
        if (remaining.length > 0) {
          setActiveThreadId(remaining[0].id);
        } else {
          const newThread = createEmptyThread();
          return [newThread];
        }
      }
      
      return remaining;
    });
    
    // Handle edge case where we deleted active and need new thread
    if (threads.length === 1 && threadId === activeThreadId) {
      const newThread = createEmptyThread();
      setThreads([newThread]);
      setActiveThreadId(newThread.id);
    }
  }, [activeThreadId, threads.length, isOnboardingMode]);
  
  // Setters that update active thread (for backwards compatibility with existing code)
  const setChatMessages = useCallback((updater: ChatMessage[] | ((prev: ChatMessage[]) => ChatMessage[])) => {
    updateActiveThread(prev => ({
      messages: typeof updater === 'function' ? updater(prev.messages) : updater
    }));
  }, [updateActiveThread]);
  
  const setLoopPlan = useCallback((updater: LoopPlan | null | ((prev: LoopPlan | null) => LoopPlan | null)) => {
    updateActiveThread(prev => {
      const newPlan = typeof updater === 'function' ? updater(prev.loopPlan) : updater;
      return {
        loopPlan: newPlan,
        title: newPlan?.title || prev.title,
        status: prev.isSaved ? 'saved' : (newPlan ? 'draft' : 'draft')
      };
    });
  }, [updateActiveThread]);
  
  // Wrapper for performExtraction with current state
  const performExtraction = useCallback((affectedStepIds: number[], procedureName: string) => {
    const result = performExtractionFn(loopPlan, affectedStepIds, procedureName, setLoopPlan, setTasks);
    setExtractionSuggestion(null);
    return result;
  }, [loopPlan, setLoopPlan, setTasks]);
  
  // Effect: Check for extraction opportunities when steps change
  useEffect(() => {
    if (!loopPlan?.steps || loopPlan.steps.length < 3) {
      // Not enough steps to suggest extraction
      if (extractionSuggestion) setExtractionSuggestion(null);
      return;
    }
    
    // Only check if we don't already have a suggestion
    if (extractionSuggestion) return;
    
    // Run extraction detection
    const detection = shouldSuggestExtraction(loopPlan.steps as LoopTask[]);
    
    if (detection.suggest && detection.affectedStepIds.length >= 2) {
      setExtractionSuggestion({
        affectedStepIds: detection.affectedStepIds,
        reason: detection.reason,
        suggestedName: detection.suggestedName,
        required: detection.required
      });
    }
  }, [loopPlan?.steps, shouldSuggestExtraction, extractionSuggestion]);
  
  // ============================================================
  // LOOP STATE MANAGEMENT (SOURCE OF TRUTH)
  // ============================================================
  
  // Set the canonical LoopState
  const setLoopState = useCallback((updater: LoopState | null | ((prev: LoopState | null) => LoopState | null)) => {
    updateActiveThread(prev => {
      const newState = typeof updater === 'function' ? updater(prev.loopState) : updater;
      // Re-validate on every update
      if (newState) {
        const validation = validateLoopState(newState);
        newState.isValid = validation.isValid;
        newState.validationErrors = validation.errors;
        newState.surfaceCount = new Set(newState.steps.map(s => s.surface)).size;
      }
      return {
        loopState: newState,
        title: newState?.title || prev.title
      };
    });
  }, [updateActiveThread]);
  
  // ============================================================
  // MOVE/COPY STEPS TO TASK LIBRARY HANDLERS
  // ============================================================
  
  // Handle move steps to task library
  const handleMoveStepsToTask = useCallback((taskTitle: string, category: TaskCategory, replaceWithRef: boolean) => {
    if (!loopState || selectedStepIds.size === 0) return;
    
    // Get selected steps in order
    const selectedSteps = loopState.steps
      .filter(s => selectedStepIds.has(s.id))
      .map(s => ({
        id: generateStepId(),
        title: s.title || '',
        instruction: s.actions?.[0]?.instruction || s.intent || '',
        system: s.actions?.[0]?.instruction?.includes('http') ? { url: s.actions[0].instruction } : undefined,
        guidance: s.guidance ? { text: typeof s.guidance === 'string' ? s.guidance : '' } : undefined
      }));
    
    // Create new task
    const newTask = {
      id: `task_${Date.now()}`,
      title: taskTitle,
      description: '',
      type: category,
      systems: [] as string[],
      procedureSteps: selectedSteps.map(ps => ({
        id: ps.id,
        title: ps.title,
        instructions: ps.instruction,
        guidance: ps.guidance?.text,
        source: ps.system?.url
      })),
      status: 'draft' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      totalAttempts: 0,
      successfulCompletions: 0
    };
    
    setTasks(prev => [...prev, newTask]);
    
    if (replaceWithRef) {
      // Remove selected steps from the loop
      setLoopState(prev => {
        if (!prev) return prev;
        const remainingSteps = prev.steps.filter(s => !selectedStepIds.has(s.id));
        return { ...prev, steps: remainingSteps };
      });
    }
    
    clearStepSelection();
    setShowMoveToTaskModal(false);
  }, [loopState, selectedStepIds, setLoopState, clearStepSelection]);
  
  // Handle copy steps to task library
  const handleCopyStepsToTask = useCallback((taskTitle: string, category: TaskCategory) => {
    if (!loopState || selectedStepIds.size === 0) return;
    
    // Get selected steps in order
    const selectedSteps = loopState.steps
      .filter(s => selectedStepIds.has(s.id))
      .map(s => ({
        id: generateStepId(),
        title: s.title || '',
        instruction: s.actions?.[0]?.instruction || s.intent || '',
        system: s.actions?.[0]?.instruction?.includes('http') ? { url: s.actions[0].instruction } : undefined,
        guidance: s.guidance ? { text: typeof s.guidance === 'string' ? s.guidance : '' } : undefined
      }));
    
    // Create new task (steps remain in loop)
    const newTask = {
      id: `task_${Date.now()}`,
      title: taskTitle,
      description: '',
      type: category,
      systems: [] as string[],
      procedureSteps: selectedSteps.map(ps => ({
        id: ps.id,
        title: ps.title,
        instructions: ps.instruction,
        guidance: ps.guidance?.text,
        source: ps.system?.url
      })),
      status: 'draft' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      totalAttempts: 0,
      successfulCompletions: 0
    };
    
    setTasks(prev => [...prev, newTask]);
    clearStepSelection();
    setShowMoveToTaskModal(false);
  }, [loopState, selectedStepIds, clearStepSelection]);
  
  // Handle insert task into loop
  const handleInsertTask = useCallback((taskId: string) => {
    const task = tasks.find(t => t.id === taskId);
    if (!task || !loopState) return;
    
    // For now, insert task steps directly into loop
    // Later, this could be a TaskRefStep that references the task
    const newSteps: CanonicalStep[] = task.procedureSteps.map(ps => ({
      id: generateStepId(),
      title: ps.title || ps.instructions.slice(0, 50),
      surface: 'Browser' as LoopSurface,
      intent: ps.instructions,
      actions: [{
        id: generateStepId(),
        title: ps.title || 'Action',
        instruction: ps.instructions,
        type: 'navigate' as const
      }],
      guidance: ps.guidance ? { text: ps.guidance } : undefined
    }));
    
    setLoopState(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        steps: [...prev.steps, ...newSteps]
      };
    });
    
    setShowInsertTaskModal(false);
  }, [tasks, loopState, setLoopState]);
  
  // Toggle step expansion in accordion UI
  const toggleStepExpanded = useCallback((stepId: string) => {
    setExpandedStepIds(prev => {
      const next = new Set(prev);
      if (next.has(stepId)) {
        next.delete(stepId);
      } else {
        next.add(stepId);
      }
      return next;
    });
  }, []);
  
  // Update a step title (direct edit)
  const updateStepTitle = useCallback((stepId: string, newTitle: string) => {
    setLoopState(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        steps: prev.steps.map(s => s.id === stepId ? { ...s, title: newTitle } : s)
      };
    });
    setEditingStepId(null);
  }, [setLoopState]);
  
  // Update an action instruction (direct edit)
  const updateActionInstruction = useCallback((stepId: string, actionId: string, newInstruction: string) => {
    setLoopState(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        steps: prev.steps.map(s => 
          s.id === stepId 
            ? { ...s, actions: s.actions.map(a => a.id === actionId ? { ...a, instruction: newInstruction } : a) }
            : s
        )
      };
    });
    setEditingActionId(null);
  }, [setLoopState]);
  
  // Reorder steps (drag) - for future drag/drop functionality
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const reorderSteps = useCallback((fromIndex: number, toIndex: number) => {
    setLoopState(prev => {
      if (!prev) return prev;
      const steps = [...prev.steps];
      const [removed] = steps.splice(fromIndex, 1);
      steps.splice(toIndex, 0, removed);
      return { ...prev, steps };
    });
  }, [setLoopState]);
  
  // Reorder actions within a step - for future drag/drop functionality
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const reorderActions = useCallback((stepId: string, fromIndex: number, toIndex: number) => {
    setLoopState(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        steps: prev.steps.map(s => {
          if (s.id !== stepId) return s;
          const actions = [...s.actions];
          const [removed] = actions.splice(fromIndex, 1);
          actions.splice(toIndex, 0, removed);
          return { ...s, actions };
        })
      };
    });
  }, [setLoopState]);
  
  const setExecutionState = useCallback((state: ExecutionState) => {
    updateActiveThread(prev => ({
      executionState: state,
      status: state === 'running' ? 'running' : prev.status
    }));
  }, [updateActiveThread]);
  
  const setCurrentSourceIndex = useCallback((index: number) => {
    updateActiveThread({ currentSourceIndex: index });
  }, [updateActiveThread]);
  
  const setCurrentStepIndex = useCallback((index: number) => {
    updateActiveThread({ currentStepIndex: index });
  }, [updateActiveThread]);
  
  const setCurrentInference = useCallback((inference: InferenceSummary | null) => {
    updateActiveThread({ inference });
  }, [updateActiveThread]);
  
  const setPendingQuestions = useCallback((questions: FollowUpQuestion[]) => {
    updateActiveThread({ pendingQuestions: questions });
  }, [updateActiveThread]);
  
  const setManualSources = useCallback((updater: { name: string; url?: string }[] | ((prev: { name: string; url?: string }[]) => { name: string; url?: string }[])) => {
    updateActiveThread(prev => ({
      manualSources: typeof updater === 'function' ? updater(prev.manualSources) : updater
    }));
  }, [updateActiveThread]);
  
  const setIsSaved = useCallback((saved: boolean) => {
    updateActiveThread(prev => ({
      isSaved: saved,
      status: saved ? 'saved' : prev.status
    }));
  }, [updateActiveThread]);
  

  // Auto-resize textarea on content change
  const handleTextareaChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setIntent(e.target.value);
    
    const textarea = textareaRef.current;
    if (textarea) {
      // Reset height to auto to get accurate scrollHeight
      textarea.style.height = 'auto';
      // Set to scrollHeight, capped at max
      const newHeight = Math.min(textarea.scrollHeight, TEXTAREA_MAX_HEIGHT);
      textarea.style.height = `${newHeight}px`;
    }
  }, []);

  // Handle keyboard: Enter submits, Shift+Enter adds newline
  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (intent.trim() || placeholderText.trim()) {
        startOnboarding();
      }
    }
    // Shift+Enter allows default behavior (newline)
  };

  // Close attach menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (attachMenuRef.current && !attachMenuRef.current.contains(e.target as Node)) {
        setIsAttachMenuOpen(false);
      }
    };
    
    if (isAttachMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isAttachMenuOpen]);

  // Close add source popover when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (addSourceRef.current && !addSourceRef.current.contains(e.target as Node)) {
        setIsAddSourceOpen(false);
        setNewSourceName('');
        setNewSourceUrl('');
        setUrlValidationError(null);
        setPendingSourceForStep(null);
        setSourceStepDescription('');
      }
    };
    
    if (isAddSourceOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isAddSourceOpen]);

  // Handle adding a manual source - Step 1: Add source, then prompt for step description
  const handleAddManualSource = useCallback(() => {
    if (!newSourceName.trim()) return;
    
    const newSource = {
      name: newSourceName.trim(),
      url: newSourceUrl.trim() || undefined
    };
    
    // Generate source ID
    const sourceId = `s${Date.now()}`;
    
    setManualSources(prev => {
      // Dedupe by name
      if (prev.some(s => s.name.toLowerCase() === newSource.name.toLowerCase())) {
        return prev;
      }
      return [...prev, newSource];
    });
    
    // Also update loopPlan if it exists (add source but not step yet)
    if (loopPlan) {
      const sourceExists = loopPlan.sources.some(
        s => s.name.toLowerCase() === newSource.name.toLowerCase()
      );
      
      if (!sourceExists) {
        const newLoopSource: LoopSource = {
          id: sourceId,
          name: newSource.name,
          type: 'integration',
          status: 'pending',
          config: newSource.url ? { url: newSource.url } : {}
        };
        
        setLoopPlan({
          ...loopPlan,
          sources: [...loopPlan.sources, newLoopSource]
          // Don't add step yet - wait for user to describe it
        });
      }
    }
    
    // Transition to step description prompt
    setPendingSourceForStep({ name: newSource.name, id: sourceId });
    setSourceStepDescription('');
    
    // Reset source form fields (but keep popover open for step prompt)
    setNewSourceName('');
    setNewSourceUrl('');
    setUrlValidationError(null);
  }, [newSourceName, newSourceUrl, loopPlan]);

  // Handle submitting the step description for a newly added source
  const handleSourceStepSubmit = useCallback(() => {
    if (!pendingSourceForStep || !loopPlan) {
      // Close without adding step if no description or no loop plan
      setPendingSourceForStep(null);
      setSourceStepDescription('');
      setIsAddSourceOpen(false);
        return;
      }
    
    const stepText = sourceStepDescription.trim();
    
    if (stepText) {
      // Create a new step based on user's description
      const newStep: LoopStep = {
        id: loopPlan.steps.length + 1,
        title: stepText.length > 50 ? stepText.substring(0, 47) + '...' : stepText,
        desc: stepText,
        sourceId: pendingSourceForStep.id,
        system: pendingSourceForStep.name
      };
      
      // Insert step before logic/system steps
      const logicIndex = loopPlan.steps.findIndex(s => s.system === 'Logic');
      const updatedSteps = logicIndex >= 0
        ? [...loopPlan.steps.slice(0, logicIndex), newStep, ...loopPlan.steps.slice(logicIndex)]
        : [...loopPlan.steps, newStep];
      
      setLoopPlan({
        ...loopPlan,
        steps: updatedSteps
      });
    }
    // If no description provided, source is added but marked as unused (no step)
    
    // Reset and close
    setPendingSourceForStep(null);
    setSourceStepDescription('');
    setIsAddSourceOpen(false);
  }, [pendingSourceForStep, sourceStepDescription, loopPlan]);

  // Handle skipping the step description
  const handleSkipStepDescription = useCallback(() => {
    // Source is already added, just close without creating step
    setPendingSourceForStep(null);
    setSourceStepDescription('');
    setIsAddSourceOpen(false);
  }, []);

  // Attach menu handlers (no-op for now)
  const handleAttachOption = (option: string) => {
    console.log('Attach option selected:', option);
    setIsAttachMenuOpen(false);
  };

  // Derived: Active source from loop plan
  const activeSource = useMemo(() => {
    if (!loopPlan || currentSourceIndex >= loopPlan.sources.length) return null;
    return loopPlan.sources[currentSourceIndex];
  }, [loopPlan, currentSourceIndex]);

  // Derived: Active source config
  const activeSourceConfig = useMemo(() => {
    if (!activeSource) return SOURCE_REGISTRY['System'];
    return SOURCE_REGISTRY[activeSource.name] || SOURCE_REGISTRY['System'];
  }, [activeSource]);

  // Derived: Is auth required for current source
  const isAuthRequired = useMemo(() => {
    return activeSource?.status === 'auth_required';
  }, [activeSource]);

  // Derived: VM URL from active source
  const vmUrl = useMemo(() => {
    if (!activeSource) return 'agent.init';
    return activeSourceConfig.domain;
  }, [activeSource, activeSourceConfig]);

  // Load sidebar width from localStorage on mount
  useEffect(() => {
    const savedWidth = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (savedWidth) {
      const width = parseInt(savedWidth, 10);
      if (width >= SIDEBAR_MIN_WIDTH && width <= SIDEBAR_MAX_WIDTH) {
        setSidebarWidth(width);
      }
    }
  }, []);

  // Save sidebar width to localStorage
  const saveSidebarWidth = useCallback((width: number) => {
    localStorage.setItem(SIDEBAR_STORAGE_KEY, width.toString());
  }, []);

  // Handle resize start
  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
  }, []);

  // Handle resize move
  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (e: MouseEvent) => {
      const newWidth = Math.min(
        SIDEBAR_MAX_WIDTH,
        Math.max(SIDEBAR_MIN_WIDTH, e.clientX)
      );
      setSidebarWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
      saveSidebarWidth(sidebarWidth);
    };

    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    return () => {
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
  }, [isResizing, sidebarWidth, saveSidebarWidth]);

  // Typewriter Effect
  useEffect(() => {
    if (step !== 'landing') return;
    const phrases = [
      "Create a customer operations agent",
      "Create a cross-system monitoring agent",
      "Design an autonomous operations workflow"
    ];
    let timer: NodeJS.Timeout;
    const currentPhrase = phrases[loopNum % phrases.length];

    if (isDeletingPhrase) {
      timer = setTimeout(() => {
        setPlaceholderText(currentPhrase.substring(0, placeholderText.length - 1));
      }, 30);
      } else {
      timer = setTimeout(() => {
        setPlaceholderText(currentPhrase.substring(0, placeholderText.length + 1));
      }, 70);
    }

    if (!isDeletingPhrase && placeholderText === currentPhrase) {
      clearTimeout(timer);
      timer = setTimeout(() => setIsDeletingPhrase(true), 2000); 
    } else if (isDeletingPhrase && placeholderText === '') {
      setIsDeletingPhrase(false);
      setLoopNum(loopNum + 1);
    }
    return () => clearTimeout(timer);
  }, [placeholderText, isDeletingPhrase, loopNum, step]);

  // Execution simulation: Boot and navigate to first source
  useEffect(() => {
    if (step !== 'workspace' || executionState !== 'booting' || !loopPlan) return;
    
    const timers: NodeJS.Timeout[] = [];
    
    // After boot, start with first source and require auth
    timers.push(setTimeout(() => {
      setCurrentSourceIndex(0);
      setCurrentStepIndex(0);
      
      // Set first source to auth_required
      setLoopPlan(prev => {
        if (!prev) return null;
        return {
          ...prev,
          sources: prev.sources.map((s, i) => 
            i === 0 ? { ...s, status: 'auth_required' as const } : s
          )
        };
      });
      
      setExecutionState('auth_wait');
    }, 2000));

    return () => timers.forEach(clearTimeout);
  }, [step, executionState, loopPlan]);

  // Chat scroll state - track if user has manually scrolled up
  const [userHasScrolledUp, setUserHasScrolledUp] = useState(false);
  const chatContainerRef = useRef<HTMLDivElement>(null);
  const lastMessageCountRef = useRef(0);
  
  // Handle scroll events to detect manual scroll
  const handleChatScroll = useCallback(() => {
    const container = chatContainerRef.current;
    if (!container) return;
    
    const isAtBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 50;
    setUserHasScrolledUp(!isAtBottom);
  }, []);
  
  // Auto-scroll to latest assistant response when new messages arrive
  useEffect(() => {
    // Only auto-scroll if user hasn't manually scrolled up
    if (userHasScrolledUp && chatMessages.length === lastMessageCountRef.current) {
        return;
      }
    
    // If new message arrived, reset manual scroll flag and scroll
    if (chatMessages.length > lastMessageCountRef.current) {
      lastMessageCountRef.current = chatMessages.length;
      
      // Find the last assistant message element and scroll to it
      const container = chatContainerRef.current;
      if (container) {
        // Scroll to bottom (most recent) with smooth behavior
        setTimeout(() => {
          container.scrollTop = container.scrollHeight;
        }, 100);
      }
    }
  }, [chatMessages, userHasScrolledUp]);

  // Initialize loop from inference and start execution
  const initializeAndStartExecution = useCallback((inference: InferenceSummary) => {
    // Merge inference sources with manual sources
    const allSourceNames = new Set<string>();
    const allSources: { name: string; url?: string }[] = [];
    
    inference.sources.forEach(src => {
      if (!allSourceNames.has(src.name.toLowerCase())) {
        allSourceNames.add(src.name.toLowerCase());
        allSources.push(src);
      }
    });
    
    manualSources.forEach(src => {
      if (!allSourceNames.has(src.name.toLowerCase())) {
        allSourceNames.add(src.name.toLowerCase());
        allSources.push(src);
      }
    });
    
    const initialSources: LoopSource[] = allSources.map((src, i) => {
      const config: Record<string, string> = {};
      if (src.url) {
        config.url = src.url;
      }
      return {
        id: `s${i + 1}`,
        name: src.name,
        type: 'integration',
        status: 'pending' as const,
        config
      };
    });
    
    // Generate title based on sources
    let title = 'Custom Loop';
    if (initialSources.length > 0) {
      title = `${initialSources.map(s => s.name).join(' → ')} Loop`;
    }
    
    // Generate steps from the inference-derived sources
    const steps: LoopStep[] = [];
    let stepId = 1;
    
    initialSources.forEach((src) => {
      const mapping = SOURCE_STEP_MAPPING[src.name];
      if (mapping) {
        steps.push({
          id: stepId++,
          title: mapping.title,
          desc: mapping.desc,
          sourceId: src.id,
          system: src.name
        });
      } else {
        steps.push({
          id: stepId++,
          title: `Access ${src.name}`,
          desc: `Connect and retrieve data from ${src.name}`,
          sourceId: src.id,
          system: src.name
        });
      }
    });
    
    // Add logic and output steps if we have sources
    if (initialSources.length > 0) {
      steps.push({
        id: stepId++,
        title: 'Apply Rules',
        desc: 'Process data through defined logic and thresholds',
        sourceId: 'logic',
        system: 'Logic'
      });
      
      steps.push({
        id: stepId++,
        title: 'Generate Output',
        desc: 'Produce results and reports',
        sourceId: 'system',
        system: 'System'
      });
    }
    
    // Build initial config from inference
    const initialConfig: LoopPlanConfig = {
      trigger: inference.trigger ? {
        type: inference.trigger.type as 'scheduled' | 'event' | 'manual' | 'tbd',
        detail: inference.trigger.detail
      } : { type: 'scheduled', detail: 'Scheduled' },
      timeWindow: { enabled: false },
      thresholds: {},
      scope: { type: 'all' },
      outputs: {
        reports: inference.outputs?.filter(o => o.toLowerCase().includes('report')) || [],
        alerts: inference.outputs?.filter(o => o.toLowerCase().includes('alert')) ? ['enabled'] : [],
        destinations: []
      },
      delivery: { inApp: true },
      defaults: {
        // Track what values were assumed vs explicitly set
        schedule: inference.trigger?.detail || 'Scheduled',
        timeWindow: 'None (runs anytime)',
        scope: 'All items'
      },
      overrides: {}
    };
    
    const plan: LoopPlan = {
      title: title || 'New Loop',
      sources: initialSources,
      steps: steps.length > 0 ? steps : [
        { id: 1, title: 'Configure Sources', desc: 'Add systems to connect', sourceId: 'setup', system: 'Setup' }
      ],
      config: initialConfig
    };
    
    setLoopPlan(plan);
    
    // ============================================================
    // ALSO COMPILE CANONICAL LOOPSTATE (SOURCE OF TRUTH)
    // ============================================================
    // Convert inference to canonical LoopState with Steps + Actions
    const conversationHistory = chatMessages
      .filter(m => m.role === 'user' && m.text)
      .map(m => m.text || '');
    
    const userContext = conversationHistory.join(' ');
    
    // Build canonical steps with actions
    const canonicalSteps: CanonicalStep[] = initialSources.map((src) => {
      const surface = (src.name as LoopSurface) || 'System';
      const stepTitle = getStepTitleForSurface(surface, userContext);
      const intent = getStepIntentForSurface(surface, userContext);
      
      return {
        id: generateStepId(),
        title: stepTitle,
        surface,
        intent,
        actions: generateActionsForStep(surface, intent, userContext),
        isExpanded: false
      };
    });
    
    // Add Logic step if we have sources
    if (canonicalSteps.length > 0 && canonicalSteps.length === 1) {
      // Need at least 2 steps - add Logic
      canonicalSteps.push({
        id: generateStepId(),
        title: 'Evaluate and decide',
        surface: 'Logic',
        intent: 'Make the right decision based on context',
        actions: [{
          id: generateActionId(),
          title: 'Apply decision rules',
          instruction: 'Evaluate the collected data and determine appropriate action',
          outputs: ['decision']
        }],
        isExpanded: false
      });
    }
    
    // Detect cadence from context
    const { cadence, schedule } = detectCadenceFromText(userContext);
    
    const loopState: LoopState = {
      id: generateLoopId(),
      title: title || 'New Loop',
      goal: userContext.slice(0, 200),
      status: 'draft',
      cadence,
      schedule,
      steps: canonicalSteps,
      surfaceCount: new Set(canonicalSteps.map(s => s.surface)).size,
      isValid: false,
      validationErrors: []
    };
    
    // Validate and update
    const validation = validateLoopState(loopState);
    loopState.isValid = validation.isValid;
    loopState.validationErrors = validation.errors;
    
    setLoopState(loopState);
    
    // Only start execution if we have sources
    if (initialSources.length > 0) {
      setExecutionState('booting');
    } else {
      setExecutionState('idle');
    }
  }, [manualSources, chatMessages, setLoopState]);

  // ============================================================
  // CONVERSATION WORKING SET (CWS) - Single Source of Truth
  // ============================================================
  const [cws, setCws] = useState<ConversationWorkingSet>(createEmptyCWS);
  const [pacCurrentPlan, setPacCurrentPlan] = useState<PACReasoningResult | null>(null);
  const [pacLockedUntil, setPacLockedUntil] = useState<number | null>(null);
  
  // Process message with PAC (Perspective AI Chat) - Simple, Conversational
  const processFirstMessage = useCallback((taskDescription: string) => {
    // ============================================================
    // PAC: SIMPLE, CONVERSATIONAL APPROACH
    // 1. Reason through the message visibly
    // 2. Extract: goal, steps, schedule, sources
    // 3. Ask confirmatory or clarifying questions
    // 4. Be professional with progressive patience
    // ============================================================
    
    // Check if locked out due to abuse
    if (pacLockedUntil && Date.now() < pacLockedUntil) {
      const remainingSeconds = Math.ceil((pacLockedUntil - Date.now()) / 1000);
      const lockedMsg: ChatMessage = {
        id: generateMessageId(),
        role: 'assistant',
        type: 'text',
        text: `You are locked out for ${remainingSeconds} more seconds due to previous behavior.`
      };
      setChatMessages(prev => [...prev, { id: generateMessageId(), role: 'user', type: 'text', text: taskDescription }, lockedMsg]);
      return;
    }
    
    // ============================================================
    // QUICK INTENT DETECTION: "add a step" type requests
    // Ask user to describe the step instead of doing nothing
    // ============================================================
    const addStepPattern = /^(add|create|insert|new)\s*(a\s*)?(step|action|task)/i;
    if (addStepPattern.test(taskDescription.trim())) {
      const userMsg: ChatMessage = {
        id: generateMessageId(),
        role: 'user',
        type: 'text',
        text: taskDescription
      };
      const promptMsg: ChatMessage = {
        id: generateMessageId(),
        role: 'assistant',
        type: 'text',
        text: "Sure, I can add a step. Can you describe what this step should do? For example: \"Check Slack for new messages\" or \"Update the Notion database with the result.\""
      };
      setChatMessages(prev => [...prev, userMsg, promptMsg]);
      return;
    }
    
    // 1. Add user message
    const userMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'user',
      type: 'text',
      text: taskDescription
    };
    
    // 2. Add "thinking" status while PAC reasons
    const thinkingMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'assistant',
      type: 'status',
      text: 'Let me think through this...',
      status: 'loading'
    };
    
    setChatMessages(prev => [...prev, userMsg, thinkingMsg]);
    
    // 3. PAC reasons through the message
    setTimeout(() => {
      // Build conversation history for context
      const conversationHistory = chatMessages
        .filter(m => m.text)
        .map(m => ({ role: m.role as 'user' | 'assistant', text: m.text || '' }));
      
      // Extract reasoning from message
      const reasoning = pacExtractReasoning(taskDescription, conversationHistory, pacCurrentPlan);
      
      // ============================================================
      // CWS: CONVERSATION WORKING SET - Single Source of Truth
      // ============================================================
      
      // Check for repair response (user answering a URL question)
      const lastUrlSourceName = getLastAskedUrlSource(cws);
      let response: PACResponse;
      let updatedCws = cws;
      
      // ============================================================
      // OPPORTUNITY: Is user refining or starting fresh?
      // ============================================================
      const scopeCheck = pacDetectScopeChange(pacCurrentPlan, reasoning);
      
      if (scopeCheck.shouldAsk && scopeCheck.reason) {
        response = {
          type: 'scope_change_ask',
          reasoning: [],
          message: scopeCheck.reason,
          plan: reasoning
        };
      } else if (lastUrlSourceName) {
        // Check if user just responded to a URL question with a domain-like string
        const domainMatch = taskDescription.match(/\b([a-zA-Z0-9-]+\.)+[a-zA-Z]{2,}\b/);
        if (domainMatch) {
          // Use repair response for better UX
          const result = generateRepairResponse(lastUrlSourceName, domainMatch[0], reasoning, cws);
          response = result.response;
          updatedCws = result.updatedCws;
        } else {
          // Normal response generation using CWS
          const result = pacGenerateResponseWithCws(reasoning, cws, taskDescription);
          response = result.response;
          updatedCws = result.updatedCws;
        }
      } else {
        // Normal response generation using CWS
        const result = pacGenerateResponseWithCws(reasoning, cws, taskDescription);
        response = result.response;
        updatedCws = result.updatedCws;
      }
      
      // ============================================================
      // UPDATE CWS: Track progress
      // ============================================================
      const urlsWereAdded = reasoning.sources.some(s => 
        s.url && !s.needsUrl && 
        pacCurrentPlan?.sources.some(ps => ps.name === s.name && ps.needsUrl)
      );
      
      const sourcesChanged = reasoning.sources.length !== (pacCurrentPlan?.sources.length || 0) ||
        reasoning.sources.some(s => !pacCurrentPlan?.sources.some(ps => ps.name === s.name));
      
      const stepsChanged = reasoning.steps.length !== (pacCurrentPlan?.steps.length || 0);
      
      const madeProgress = reasoning.confidence !== 'none' && 
        (sourcesChanged || stepsChanged || urlsWereAdded);
      
      // Update CWS with progress tracking
      setCws({
        ...updatedCws,
        turnsWithoutProgress: madeProgress ? 0 : updatedCws.turnsWithoutProgress + 1,
        lastWarningLevel: response.type === 'progressive_push' 
          ? (updatedCws.lastWarningLevel === 'gentle' ? 'direct' : updatedCws.lastWarningLevel === 'direct' ? 'firm' : 'gentle')
          : updatedCws.lastWarningLevel
      });
      
      // Store the current plan (this is the source of truth for the UI)
      setPacCurrentPlan(reasoning);
      
      // Handle abuse lockout
      if (response.type === 'abuse_warning') {
        const lockoutDuration = 5 * 60 * 1000; // 5 minutes
        setPacLockedUntil(Date.now() + lockoutDuration);
      }
      
      // ============================================================
      // PROGRESSIVE REASONING DISPLAY
      // Show reasoning steps one by one with delays
      // ============================================================
      
      const allReasoningSteps = response.reasoning || [];
      const progressiveMsgId = generateMessageId();
      
      // Initial message with first reasoning step (if any)
      const buildProgressiveText = (stepIndex: number): string => {
        let text = '';
        
        // Show scope change detection
        if (scopeCheck.isNewScope && !scopeCheck.shouldAsk) {
          text += `**Starting fresh** - I detected you're describing a different workflow.\n\n`;
        }
        
        // Show reasoning steps up to current index with streaming effect
        if (allReasoningSteps.length > 0) {
          const shownSteps = allReasoningSteps.slice(0, stepIndex + 1);
          text += shownSteps.join('\n\n');
          
          // Add typing indicator if more steps coming
          if (stepIndex < allReasoningSteps.length - 1) {
            text += '\n\n⋯';
          } else {
            text += '\n\n---\n\n';
          }
        }
        
        // Only add main response after all reasoning shown
        if (stepIndex >= allReasoningSteps.length - 1 || allReasoningSteps.length === 0) {
          text += response.message;
          
          // Add follow-up questions
          if (response.followUpQuestions && response.followUpQuestions.length > 0) {
            text += '\n\n';
            response.followUpQuestions.forEach((q, i) => {
              text += `${i + 1}. ${q}\n`;
            });
          }
        }
        
        return text;
      };
      
      // Replace thinking message with first step
      setChatMessages(prev => {
        const filtered = prev.filter(m => m.type !== 'status');
        const responseMsg: ChatMessage = {
          id: progressiveMsgId,
          role: 'assistant',
          type: 'text',
          text: buildProgressiveText(0)
        };
        return [...filtered, responseMsg];
      });
      
      // Progressively reveal more reasoning steps
      if (allReasoningSteps.length > 1) {
        const revealNextStep = (index: number) => {
          if (index >= allReasoningSteps.length) return;
          
          setTimeout(() => {
            setChatMessages(prev => prev.map(m => 
              m.id === progressiveMsgId 
                ? { ...m, text: buildProgressiveText(index) }
                : m
            ));
            revealNextStep(index + 1);
          }, 400); // 400ms between each reasoning step
        };
        
        revealNextStep(1);
      }
      
      // After all reasoning shown, add Loop Plan card if ready
      const finalDelay = Math.max(400, allReasoningSteps.length * 400);
      setTimeout(() => {
        // Add Loop Plan card if we have enough info
        if ((response.type === 'plan_ready' || reasoning.confidence === 'medium' || reasoning.confidence === 'high') && reasoning.sources.length > 0) {
          const planCardMsg: ChatMessage = {
            id: generateMessageId(),
            role: 'assistant',
            type: 'loop_plan',
            loopPlanData: {
              goal: reasoning.goal || 'Define loop goal',
              schedule: reasoning.schedule.detail || reasoning.schedule.type || 'Not set',
              sources: reasoning.sources.map(s => ({
                name: s.name,
                url: s.url,
                connected: !s.needsUrl && !!s.url
              })),
              steps: reasoning.steps.map((s, i) => ({
                id: i + 1,
                description: s.description,
                system: s.system
              })),
              confidence: reasoning.confidence,
              isReady: reasoning.confidence === 'high' && reasoning.sources.every(s => !s.needsUrl)
            }
          };
          setChatMessages(prev => [...prev, planCardMsg]);
        }
      }, finalDelay);
      
      // If we have enough info, also initialize the loop plan in the background
      if (reasoning.confidence === 'high' || reasoning.confidence === 'medium') {
        // Build inference object for backwards compatibility
        // Map PAC schedule types to legacy trigger types
        const triggerTypeMap: Record<string, 'scheduled' | 'event' | 'manual' | 'tbd'> = {
          'continuous': 'scheduled', // continuous maps to scheduled with real-time detail
          'scheduled': 'scheduled',
          'event': 'event',
          'unknown': 'tbd'
        };
        const inference: InferenceSummary = {
          sources: reasoning.sources.map(s => ({ name: s.name, url: s.url })),
          trigger: { 
            type: triggerTypeMap[reasoning.schedule.type] || 'tbd',
            detail: reasoning.schedule.detail || (reasoning.schedule.type === 'continuous' ? 'Real-time' : undefined)
          },
          readActions: reasoning.steps.filter(s => s.description.match(/check|read|get|fetch|monitor/i)).map(s => s.description),
          writeActions: reasoning.steps.filter(s => s.description.match(/send|post|update|write|notify/i)).map(s => s.description),
          logicSteps: ['Process according to rules'],
          outputs: ['Execution result']
        };
        setCurrentInference(inference);
        
        // Initialize loop in background if ready
        if (reasoning.confidence === 'high') {
          setTimeout(() => {
            initializeAndStartExecution(inference);
          }, 300);
        }
      }
      
    }, 600); // Slightly faster response for conversational feel
    
  }, [chatMessages, pacCurrentPlan, cws, pacLockedUntil, initializeAndStartExecution]);

  // Handle question answer
  const handleQuestionAnswer = useCallback((questionId: string, answer: string) => {
    // Add user response
    const userMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'user',
      type: 'text',
      text: answer
    };
    setChatMessages(prev => [...prev, userMsg]);
    
    // Remove answered question
    const remainingQuestions = pendingQuestions.filter(q => q.id !== questionId);
    setPendingQuestions(remainingQuestions);
    
    // Update inference based on answer
    if (currentInference) {
      const updatedInference = { ...currentInference };
      
      if (questionId === 'q_source' && !updatedInference.sources.some(s => s.name === answer)) {
        updatedInference.sources.push({ name: answer });
      }
      if (questionId === 'q_channels') {
        updatedInference.readActions = updatedInference.readActions.map(a => 
          a.includes('Slack') ? `Monitor ${answer} for unanswered messages` : a
        );
      }
      
      setCurrentInference(updatedInference);
      
      // If no more questions, proceed
      if (remainingQuestions.length === 0) {
        // Show plan update
        const updateMsg: ChatMessage = {
          id: generateMessageId(),
          role: 'assistant',
          type: 'plan_update',
          planDiff: {
            sourcesAdded: [],
            sourcesRemoved: [],
            stepsAdded: [],
            stepsRemoved: [],
            stepsReordered: false,
            logicChanges: []
          }
        };
        setChatMessages(prev => {
          // Remove questions card
          return [...prev.filter(m => m.type !== 'questions'), updateMsg];
        });
        
        // Start execution
        setTimeout(() => {
          initializeAndStartExecution(updatedInference);
        }, 500);
      }
    }
  }, [pendingQuestions, currentInference, initializeAndStartExecution]);

  // Handle subsequent messages - PAC CONVERSATIONAL APPROACH
  // Every message is treated as a refinement/clarification to the current loop
  const handleRecalibration = useCallback((newMessage: string) => {
    // ============================================================
    // PAC: All subsequent messages are clarifications to the loop
    // Re-run the reasoning with the new context
    // ============================================================
    processFirstMessage(newMessage);
  }, [processFirstMessage]);

  // Legacy recalibration handler for backwards compatibility (unused)
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleRecalibrationLegacy = useCallback((newMessage: string) => {
    // This is the old complex delta detection logic, preserved for reference
    // The new PAC system handles all messages through processFirstMessage
    
    // 1. Classify intent (legacy)
    const msgIntent = classifyMessageIntent(newMessage, !!loopPlan);
    
    // 2. Add user message
    const userMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'user',
      type: 'text',
      text: newMessage
    };
    
    // 3. Handle based on intent
    if (msgIntent === 'QUESTION') {
      setChatMessages(prev => [...prev, userMsg]);
      setTimeout(() => {
        const responseMsg: ChatMessage = {
          id: generateMessageId(),
          role: 'assistant',
          type: 'text',
          text: 'I can help clarify that. What specifically would you like to know about the loop configuration?'
        };
        setChatMessages(prev => [...prev, responseMsg]);
      }, 400);
      return;
    }
    
    if (msgIntent === 'RUN') {
      setChatMessages(prev => [...prev, userMsg]);
      setTimeout(() => {
        const responseMsg: ChatMessage = {
          id: generateMessageId(),
          role: 'assistant',
          type: 'text',
          text: '✓ Starting execution...'
        };
        setChatMessages(prev => [...prev, responseMsg]);
        setExecutionState('running');
      }, 400);
      return;
    }
    
    // EDIT or CREATE intent - detect deltas
    const statusMsg: ChatMessage = {
      id: generateMessageId(),
      role: 'assistant',
      type: 'status',
      text: 'Analyzing...',
      status: 'loading'
    };
    
    setChatMessages(prev => [...prev, userMsg, statusMsg]);
    
    // 4. Detect deltas using the comprehensive detector
    setTimeout(() => {
      const deltas = detectDeltas(newMessage, currentInference, loopPlan);
      
      // Also run full inference to catch any new sources/actions
      const allMessages = [...chatMessages, userMsg];
      const inferred = inferLoopFromConversation([...allMessages, userMsg], manualSources);
      
      // Convert to InferenceSummary format
      const newInference: InferenceSummary = {
        sources: inferred.sources.map(s => ({ name: s.name, url: s.url })),
        trigger: inferred.trigger,
        readActions: inferred.actions.filter(a => a.mode === 'READ').map(a => a.text),
        writeActions: inferred.actions.filter(a => a.mode === 'WRITE').map(a => a.text),
        logicSteps: inferred.logic,
        outputs: inferred.outputs
      };
      
      // =====================================================
      // APPLY LOOP PATCH: Commit deltas to Loop state
      // This ensures the Loop preview reflects all changes
      // =====================================================
      const { updatedPlan, appliedChanges } = applyLoopPatch(loopPlan, deltas);
      
      // Build diff from applied changes + source inference
      const diff: PlanDiff = {
        sourcesAdded: [],
        sourcesRemoved: [],
        stepsAdded: [],
        stepsRemoved: [],
        stepsReordered: false,
        logicChanges: []
      };
      
      // Add applied changes to logicChanges for display
      for (const change of appliedChanges) {
        if (change.startsWith('Source added:')) {
          diff.sourcesAdded.push(change.replace('Source added: ', ''));
        } else if (change.startsWith('Source removed:')) {
          diff.sourcesRemoved.push(change.replace('Source removed: ', ''));
        } else if (change.startsWith('Schedule →')) {
          const scheduleValue = change.replace('Schedule → ', '');
          diff.triggerChange = { 
            from: loopPlan?.config?.trigger?.detail || 'Scheduled', 
            to: scheduleValue 
          };
        } else {
          diff.logicChanges.push(change);
        }
      }
      
      // Catch source changes from inference that weren't in deltas
      const oldSources = loopPlan?.sources.map(s => s.name) || [];
      const newSourceNames = newInference.sources.map(s => s.name);
      const inferredAdded = newSourceNames.filter(s => !oldSources.includes(s) && !diff.sourcesAdded.includes(s));
      const inferredRemoved = oldSources.filter(s => !newSourceNames.includes(s) && !diff.sourcesRemoved.includes(s));
      diff.sourcesAdded.push(...inferredAdded);
      diff.sourcesRemoved.push(...inferredRemoved);
      
      // Update inference state
      setCurrentInference(newInference);
      
      // Update loopPlan with BOTH config changes AND source changes
      let finalPlan = updatedPlan;
      
      if (finalPlan && (diff.sourcesAdded.length > 0 || diff.sourcesRemoved.length > 0)) {
        const updatedSources = inferred.sources.map((s, i) => {
          const existingSource = finalPlan!.sources.find(os => os.name === s.name);
          return {
            id: existingSource?.id || `src-${i + 1}`,
            name: s.name,
            url: s.url,
            status: existingSource?.status || 'pending' as const,
            type: existingSource?.type || s.name.toLowerCase() as LoopSource['type'],
            config: existingSource?.config || {}
          };
        });
        
        finalPlan = {
          ...finalPlan,
          sources: updatedSources,
          title: inferred.sources.length > 0 
            ? `${inferred.sources.map(s => s.name).join(' → ')} Loop`
            : finalPlan.title
        };
      }
      
      // Commit the final updated plan to state
      if (finalPlan) {
        setLoopPlan(finalPlan);
      }
      
      // Replace status with plan update message
      setChatMessages(prev => {
        const filtered = prev.filter(m => m.type !== 'status');
        const updateMsg: ChatMessage = {
          id: generateMessageId(),
          role: 'assistant',
          type: 'plan_update',
          planDiff: diff
        };
        return [...filtered, updateMsg];
      });
      
      // Check if we have actual changes
      const hasDeltas = appliedChanges.length > 0 || diff.sourcesAdded.length > 0 || diff.logicChanges.length > 0 || diff.triggerChange;
      const hasSources = (loopPlan?.sources.length || 0) > 0 || inferred.sources.length > 0;
      
      // Only ask questions if:
      // 1. No deltas were detected AND
      // 2. No sources exist AND
      // 3. The inference itself has blocking questions
      if (!hasDeltas && !hasSources && inferred.questions && inferred.questions.length > 0) {
        setTimeout(() => {
          const questionsMsg: ChatMessage = {
            id: generateMessageId(),
            role: 'assistant',
            type: 'questions',
            questions: inferred.questions.slice(0, 2)
          };
          setChatMessages(prev => [...prev, questionsMsg]);
          setPendingQuestions(inferred.questions.slice(0, 2));
        }, 500);
      }
    }, 600);
  }, [loopPlan, currentInference, chatMessages, manualSources]);

  // Handle auth completion for current source
  const handleAuthComplete = useCallback(() => {
    if (!loopPlan || !activeSource) return;
    
    // Mark current source as connected
    const updatedSources = loopPlan.sources.map((s, i) => 
      i === currentSourceIndex ? { ...s, status: 'connected' as const } : s
    );
    
    // Find next pending source
    const nextSourceIndex = updatedSources.findIndex(
      (s, i) => i > currentSourceIndex && s.status === 'pending'
    );
    
    if (nextSourceIndex !== -1) {
      // Move to next source, set it to auth_required
      updatedSources[nextSourceIndex] = { 
        ...updatedSources[nextSourceIndex], 
        status: 'auth_required' as const 
      };
      
      setLoopPlan({ ...loopPlan, sources: updatedSources });
      
      // Advance step to match new source
      const nextStepIndex = loopPlan.steps.findIndex(
        step => step.sourceId === updatedSources[nextSourceIndex].id
      );
      
      setTimeout(() => {
        setCurrentSourceIndex(nextSourceIndex);
        if (nextStepIndex !== -1) {
          setCurrentStepIndex(nextStepIndex);
        }
      }, 1500);
      
      } else {
      // All sources connected, enter running state
      setLoopPlan({ ...loopPlan, sources: updatedSources });
      setExecutionState('running');
      
      // Progress through remaining steps
      const logicStepIndex = loopPlan.steps.findIndex(s => s.system === 'Logic');
      const systemStepIndex = loopPlan.steps.findIndex(s => s.system === 'System');
      
      setTimeout(() => {
        if (logicStepIndex !== -1) setCurrentStepIndex(logicStepIndex);
      }, 1500);
      
      setTimeout(() => {
        if (systemStepIndex !== -1) setCurrentStepIndex(systemStepIndex);
      }, 3000);
      
      setTimeout(() => {
        setExecutionState('completed');
      }, 4500);
    }
  }, [loopPlan, activeSource, currentSourceIndex]);

  const startOnboarding = useCallback(() => {
    if (!intent.trim() && !placeholderText.trim()) return;
    setIsLoading(true);
    
    const taskDescription = intent.trim() || placeholderText.trim();
    
    setTimeout(() => {
      // Create new thread when entering workspace from landing
      createNewThread(taskDescription);
      setStep('workspace');
      setIsLoading(false);
      
      // Process first message in the new thread context
      // We need to do this after a tick so the thread state is set
      setTimeout(() => {
        processFirstMessage(taskDescription);
      }, 50);
    }, 400); 
  }, [intent, placeholderText, processFirstMessage, createNewThread]);

  // Save the loop and persist to savedLoops
  // NOTE: Currently unused during onboarding (Deploy calls performDeployment directly)
  // May be used post-onboarding for save-without-deploy functionality
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const _handleSaveLoop = useCallback(() => {
    if (!loopPlan) return;
    if (saveState === 'saving') return; // Prevent double-click
    
    // ===== STATE: SAVING =====
    setSaveState('saving');
    setSaveError(null);
    setHeaderMenuOpen(false);
    
    // Simulate API call with minimum 400ms duration
    const saveStartTime = Date.now();
    const MIN_SAVE_DURATION = 400;
    
    // Perform the actual save
    const performSave = () => {
      try {
        // Check if setup is complete (all sources connected)
        const allConnected = loopPlan.sources.every(s => s.status === 'connected');
        
        // Create saved loop from current plan
        const newLoop: SavedLoop = {
          id: `loop_${Date.now()}`,
          title: loopPlan.title,
          trigger: currentInference?.trigger.type === 'scheduled' 
            ? `Scheduled • ${currentInference?.trigger.detail || 'Custom'}` 
            : currentInference?.trigger.type === 'event'
              ? `Event • ${currentInference?.trigger.detail || 'On trigger'}`
              : 'Manual',
          sources: loopPlan.sources.map(s => s.name),
          status: allConnected ? 'deployed' : 'setup_incomplete',
          runCount: 0,
          createdAt: new Date().toISOString()
        };
        
        // Add to saved loops
        setSavedLoops(prev => [newLoop, ...prev]);
        
        // Mark thread as saved
        setIsSaved(true);
        
        // Calculate remaining time to meet minimum duration
        const elapsed = Date.now() - saveStartTime;
        const remainingDelay = Math.max(0, MIN_SAVE_DURATION - elapsed);
        
        // ===== STATE: SAVED_CONFIRM =====
        setTimeout(() => {
          setSaveState('saved_confirm');
          
          // Hold confirmation for 1000ms, then reveal next actions
          setTimeout(() => {
            // ===== STATE: POST_SAVE_ACTIONS =====
            setSaveState('post_save_actions');
          }, 1000);
        }, remainingDelay);
        
    } catch {
        // ===== STATE: ERROR =====
        setSaveState('error');
        setSaveError('Failed to save loop. Please try again.');
      }
    };
    
    // Execute save (simulated async)
    setTimeout(performSave, 100);
    
  }, [loopPlan, currentInference, saveState]);

  // ===== DEPLOY FLOW =====
  // performDeployment() is the single entry point for deployment
  // It handles everything: marking deployed, exiting onboarding, navigating to dashboard
  
  const performDeployment = useCallback(() => {
    setIsDeploying(true);
    
    // Simulate deployment (activate schedule, enable autonomous execution)
    setTimeout(() => {
      setIsDeploying(false);
      
      // Mark the thread as deployed with timestamp
      updateActiveThread({ 
        isDeployed: true, 
        isPaused: false,
        lastDeployedAt: new Date().toISOString()
      });
      
      // ===== EXIT ONBOARDING: Transition to dashboard mode =====
      // This is the ONLY place where uiMode transitions from onboarding to dashboard
      if (uiMode === 'onboarding') {
        setUIMode('dashboard');
        if (typeof window !== 'undefined') {
          localStorage.setItem('perspective_first_loop_deployed', 'true');
        }
      }
      
      // Navigate to Operations to see the deployed loop
      setStep('dashboard');
      setDashboardNav('operations');
      setOperationsTab('agents');
    }, 800);
  }, [uiMode, updateActiveThread]);
  
  // handleDeployLoop - wrapper for deployment with PAC guardrail checks
  const handleDeployLoop = useCallback(() => {
    // ===== PAC GUARDRAIL CHECKS =====
    // 1. Check for high-consequence actions that need confirmation
    // 2. Check for missing surfaces
    
    if (loopPlan?.steps) {
      // Aggregate all step content for consequence analysis
      const allStepContent = loopPlan.steps
        .map(s => `${s.title || ''} ${s.desc || ''}`)
        .join(' ');
      
      const consequence = classifyConsequence(allStepContent);
      
      // If high consequence and requires confirmation, show warning
      if (consequence.requiresConfirmation && !consequenceWarning) {
        setConsequenceWarning(consequence);
        return; // Don't deploy yet - wait for user confirmation
      }
      
      // Check surface requirement for loops
      const stepsForSurfaceCheck = loopPlan.steps.map(s => ({
        surface: s.system || s.sourceId,
        content: s.title || s.desc || '',
      }));
      const surfaceCheck = checkSurfaceRequirement(stepsForSurfaceCheck, loopPlan.title || '');
      
      if (surfaceCheck.required && !surfaceAlert) {
        setSurfaceAlert(surfaceCheck);
        // Don't block - just show the alert, user can still deploy
      }
    }
    
    // Clear any warnings and proceed with deployment
    setConsequenceWarning(null);
    setSurfaceAlert(null);
    
    // ===== CRITICAL: NO INTERIM AUTH SPLASH =====
    // Deploy → Dashboard is ONE-WAY during onboarding
    performDeployment();
  }, [performDeployment, loopPlan, consequenceWarning, surfaceAlert]);

  const handleCreateNewLoop = useCallback(() => {
    // ===== HARD ONBOARDING GATE =====
    // During onboarding, loop creation is BLOCKED entirely
    // This function MUST NOT execute any creation logic when isOnboarding === true
    if (isOnboarding) {
      console.warn('[HARD GATE] handleCreateNewLoop blocked - onboarding mode');
      return; // Exit immediately - no loop creation during onboarding
    }
    
    // POST-ONBOARDING ONLY: Create new thread - NO welcome message, PAC responds only to user input
    createNewThread(undefined, false);
    setIntent("");
    setHeaderMenuOpen(false);
    
    if (step !== 'workspace') {
      setStep('workspace');
    }
  }, [step, createNewThread, isOnboarding]);

  // Get icon for a source/system
  const getSourceIcon = (name: string) => {
    const config = SOURCE_REGISTRY[name];
    if (config) {
      const Icon = config.icon;
      return <Icon size={12} />;
    }
    return <Globe size={12} />;
  };

  const getSourceLabelFromUrl = (url: string) => {
    try {
      const normalized = url.startsWith('http') ? url : `https://${url}`;
      const host = new URL(normalized).hostname.replace('www.', '');
      return host.split('.')[0];
    } catch {
      return url;
    }
  };

  // === WORKSPACE LOADER COPY ===
  // Simple, constant, calm messaging - no rotation, no progress narration
  const LOADER_COPY = 'Preparing agent…';

  // Landing Screen
  if (step === 'landing') {
  return (
      <div className="min-h-screen bg-[#050508] text-white flex flex-col font-sans selection:bg-zinc-600/30 overflow-hidden relative">
        
        {/* Subtle background gradients */}
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-blue-600/10 blur-[120px] rounded-full pointer-events-none" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[50%] h-[50%] bg-indigo-900/10 blur-[150px] rounded-full pointer-events-none" />
        <div className="absolute top-[20%] right-[10%] w-[30%] h-[30%] bg-purple-600/5 blur-[100px] rounded-full pointer-events-none" />
        
        {/* Grid texture overlay */}
        <div 
          className="absolute inset-0 z-0 opacity-[0.02] pointer-events-none" 
          style={{ backgroundImage: 'radial-gradient(circle, #fff 1px, transparent 1px)', backgroundSize: '40px 40px' }} 
        />
        
        <header className="px-8 py-6 flex items-center justify-between relative z-10">
          <div className="flex items-center">
            <img 
              src="/perspective-logo.svg" 
              alt="Perspective by Deck" 
              className="h-7"
            />
          </div>
        </header>

        <main className="flex-1 flex flex-col items-center justify-center px-4 max-w-5xl mx-auto w-full text-center relative z-10">
          
          {/* Badge - calm, confident pill */}
          {/* Main Tagline */}
          <motion.h1 
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.8, delay: 0.1 }}
            className="text-5xl md:text-7xl lg:text-8xl leading-[1.05] mb-6 tracking-tight bg-clip-text text-transparent bg-gradient-to-b from-white to-gray-400" 
            style={{ fontFamily: 'var(--font-cormorant-garamond), Georgia, serif' }}
          >
            Autonomous Internet<br />Operations
          </motion.h1>
          
          {/* Description */}
          <motion.p 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 0.3 }}
            className="text-lg md:text-xl text-gray-500 max-w-2xl font-light leading-relaxed mb-12"
          >
            Agents that take responsibility for work across systems.
          </motion.p>
          
          {/* Input Text Box */}
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.5 }}
            className="w-full max-w-2xl"
          >
            <div className="relative bg-[#0d0d12] border border-white/10 rounded-2xl p-4 transition-all duration-300 focus-within:border-blue-500/50 focus-within:ring-4 focus-within:ring-blue-500/10">
              <textarea
                ref={textareaRef}
                value={intent}
                onChange={handleTextareaChange}
                onKeyDown={handleTextareaKeyDown}
                placeholder="What do you want to delegate?"
                rows={1}
                className="w-full bg-transparent border-none outline-none text-lg text-gray-200 font-light placeholder:text-gray-600 resize-none leading-relaxed"
                style={{ minHeight: '28px', maxHeight: `${TEXTAREA_MAX_HEIGHT}px` }}
                autoFocus
              />
              
              <div className="flex items-center justify-between mt-4 pt-4 border-t border-white/5">
                {/* Attach button */}
                <div className="relative" ref={attachMenuRef}>
                  <button
                    onClick={() => setIsAttachMenuOpen(!isAttachMenuOpen)}
                    className="p-2 text-gray-500 hover:text-white transition-colors rounded-lg hover:bg-white/5"
                  >
                    <Paperclip size={20} />
                  </button>
                  
                  {isAttachMenuOpen && (
                    <div className="absolute bottom-full left-0 mb-2 w-48 bg-[#1c1c1e] border border-white/10 rounded-xl shadow-xl py-1.5 z-50">
                      <button 
                        onClick={() => handleAttachOption('upload_file')}
                        className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:text-white hover:bg-white/5 flex items-center gap-3 transition-colors"
                      >
                        <Upload size={16} className="text-zinc-500" />
                        Upload file
                      </button>
                      <button 
                        onClick={() => handleAttachOption('upload_photo')}
                        className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:text-white hover:bg-white/5 flex items-center gap-3 transition-colors"
                      >
                        <Image size={16} className="text-zinc-500" />
                        Upload photo
                      </button>
                      <button 
                        onClick={() => handleAttachOption('screenshot')}
                        className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:text-white hover:bg-white/5 flex items-center gap-3 transition-colors"
                      >
                        <Monitor size={16} className="text-zinc-500" />
                        Take screenshot
                      </button>
                      <button 
                        onClick={() => handleAttachOption('take_photo')}
                        className="w-full text-left px-3 py-2 text-sm text-zinc-300 hover:text-white hover:bg-white/5 flex items-center gap-3 transition-colors"
                      >
                        <Camera size={16} className="text-zinc-500" />
                        Take photo
                      </button>
                    </div>
                  )}
                </div>
                
                {/* Send button */}
                <button
                  onClick={startOnboarding}
                  disabled={!intent && !placeholderText}
                  className={`p-2.5 rounded-full transition-all duration-300 ${
                    intent || placeholderText 
                      ? 'bg-white text-black scale-100 hover:bg-gray-200' 
                      : 'bg-white/10 text-gray-500 scale-95 opacity-50 cursor-not-allowed'
                  }`}
                >
                  {isLoading ? (
                    <Loader2 className="animate-spin" size={20} />
                  ) : (
                    <ArrowRight size={20} />
                  )}
                </button>
              </div>
            </div>
          </motion.div>

          {/* Compatibility Section */}
          <CompatibilitySection />
        </main>
      </div>
    );
  }

  // Workspace (Execution First)
  if (step === 'workspace') {
    // Show loading state only if we have no chat messages AND no loopPlan
    // (i.e., we're actively waiting for initial analysis to complete)
    // If we have messages (like welcome message), show the workspace immediately
    const isActivelyLoading = !loopPlan && chatMessages.length === 0;
    
    if (isActivelyLoading) {
      return (
        <div className="h-screen bg-[#0a0a0a] text-white flex items-center justify-center font-sans">
          <div className="flex flex-col items-center gap-4">
            <Loader2 className="animate-spin text-zinc-400/70" size={28} />
            <p className="text-zinc-400 text-sm">{LOADER_COPY}</p>
          </div>
        </div>
      );
    }
    
    return (
      <div className="h-screen bg-[#0a0a0a] text-white flex overflow-hidden font-sans">
        
        {/* Left Sidebar: Thread List + Chat Interface (Resizable) */}
        <aside 
          ref={sidebarRef}
          className="flex flex-col bg-[#0f0f11] flex-shrink-0 z-20 relative"
          style={{ width: sidebarWidth }}
        >
          {/* Logo - Global brand anchor */}
          <div className="px-4 py-4 border-b border-white/[0.04]">
            <img 
              src="/perspective-logo.svg" 
              alt="Perspective by Deck" 
              className="h-5"
            />
          </div>
          
          {/* ============================================================ */}
          {/* WORKSPACE SIDEBAR: ALWAYS single-loop onboarding mode       */}
          {/* The workspace IS onboarding - no multi-loop UI ever here    */}
          {/* ============================================================ */}
          
          {/* Single loop indicator - NO "Loop Chats", NO "+ New", NO list */}
          {activeThreadId ? (
            threads.filter(t => t.id === activeThreadId).map(thread => (
              <div key={thread.id} className="p-3 border-b border-white/5">
                <div className="flex items-center gap-2.5 px-2 py-2 rounded-lg bg-white/[0.04]">
                  <div className="w-1.5 h-1.5 rounded-full bg-zinc-500 flex-shrink-0" />
                  <span className="text-sm text-white font-medium truncate flex-1">
                    {thread.title || 'New Loop'}
                  </span>
                </div>
              </div>
            ))
          ) : (
            <div className="p-3 border-b border-white/5">
              <div className="flex items-center gap-2.5 px-2 py-2 rounded-lg bg-white/[0.04]">
                <div className="w-1.5 h-1.5 rounded-full bg-zinc-600 flex-shrink-0" />
                <span className="text-sm text-zinc-500 font-medium truncate flex-1">New Loop</span>
              </div>
            </div>
          )}
          
          {/* Chat Messages */}
          <div 
            ref={chatContainerRef}
            onScroll={handleChatScroll}
            className="flex-1 overflow-y-auto p-4 space-y-4"
          >
            {chatMessages.map((msg) => {
              // Status bubble (loading)
              if (msg.type === 'status' && msg.status === 'loading') {
                return <AgentStatusBubble key={msg.id} label={msg.text || 'Processing...'} />;
              }
              
              // Execution card (new execution-oriented flow)
              if (msg.type === 'execution' && msg.executionPlan) {
                return (
                  <AgentExecutionCard 
                    key={msg.id} 
                    plan={msg.executionPlan} 
                    currentStepIndex={msg.executionStepIndex ?? 0} 
                  />
                );
              }
              
              // Inference card (legacy)
              if (msg.type === 'inference' && msg.inference) {
                return <AgentInferenceCard key={msg.id} inference={msg.inference} progress={5} />;
              }
              
              // Questions card
              if (msg.type === 'questions' && msg.questions) {
                return <AgentQuestionsCard key={msg.id} questions={msg.questions} onAnswer={handleQuestionAnswer} />;
              }
              
              // Plan update card
              if (msg.type === 'plan_update' && msg.planDiff) {
                return <PlanUpdateCard key={msg.id} diff={msg.planDiff} />;
              }
              
              // Loop Plan card - simplified, synced with loopState
              // This card is a quick summary in chat; Workflow Steps panel is the source of truth
              if (msg.type === 'loop_plan' && msg.loopPlanData) {
                const plan = msg.loopPlanData;
                // Use loopState if available for accurate step count
                const actualStepCount = loopState?.steps.length ?? plan.steps.length;
                const actualActionCount = loopState?.steps.reduce((sum, s) => sum + s.actions.length, 0) ?? 0;
                
                return (
                  <div key={msg.id} className="flex gap-3">
                    <div className="w-6 h-6 rounded-full bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
                    <div className="flex-1 max-w-[90%]">
                      <div className="bg-zinc-800/40 border border-zinc-700/30 rounded-xl overflow-hidden">
                        {/* Compact header */}
                        <div className="px-4 py-2.5 flex items-center justify-between">
                          <span className="text-xs font-medium text-zinc-300">Loop understood</span>
                          <span className="text-[10px] text-zinc-500">
                            {actualStepCount} step{actualStepCount !== 1 ? 's' : ''} • {plan.sources.length} system{plan.sources.length !== 1 ? 's' : ''}
                          </span>
                        </div>
                        
                        {/* Content - just the essentials */}
                        <div className="px-4 pb-4 space-y-3">
                          {/* Goal - the what */}
                          <div>
                            <p className="text-sm text-white">{plan.goal}</p>
                          </div>
                          
                          {/* Timing - explicit or implied */}
                          <div className="flex items-center gap-2 text-xs">
                            <Clock size={12} className="text-zinc-500" />
                            <span className="text-zinc-400">{plan.schedule}</span>
                          </div>
                          
                          {/* Systems involved */}
                          <div className="flex flex-wrap gap-1.5">
                            {plan.sources.map((src, i) => (
                              <div 
                                key={i}
                                className="flex items-center gap-1.5 px-2 py-1 rounded bg-zinc-700/30 border border-zinc-600/30 text-[11px] text-zinc-300"
                              >
                                {src.name}
                                {src.url && <Check size={10} className="text-emerald-400" />}
                              </div>
                            ))}
                          </div>
                          
                          {/* Pointer to the steps panel */}
                          {actualStepCount > 0 && actualActionCount > 0 && (
                            <p className="text-[10px] text-zinc-500 pt-1">
                              → {actualActionCount} action{actualActionCount !== 1 ? 's' : ''} ready in workflow panel
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }
              
              // Regular text message
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="flex gap-3 flex-row-reverse">
                    <div className="w-6 h-6 rounded-full bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">U</div>
                    <div className="text-sm p-3 rounded-lg bg-zinc-700/20 border border-zinc-600/20 rounded-tr-none max-w-[85%]">
                      {msg.text}
              </div>
                  </div>
                );
              }
              
              // Assistant text message
              return (
                <div key={msg.id} className="flex gap-3">
                  <div className="w-6 h-6 rounded-full bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
                  <div className="text-sm p-3 rounded-lg bg-white/5 rounded-tl-none text-zinc-300 max-w-[85%]">
                    {msg.text}
                  </div>
                </div>
              );
            })}
            <div ref={chatEndRef} />
          </div>
          {/* Lovable-style Composer */}
          <div className="flex-shrink-0 p-3 border-t border-white/[0.06] bg-[#0f0f11]">
            <form 
              onSubmit={(e) => {
                e.preventDefault();
                const text = composerValue.trim();
                if (!text) return;
                
                // Check if this is the first real user message (no loopPlan yet = fresh thread)
                if (!loopPlan) {
                  processFirstMessage(text);
                } else {
                  handleRecalibration(text);
                }
                
                // Reset composer
                setComposerValue('');
                if (composerRef.current) {
                  composerRef.current.style.height = `${COMPOSER_MIN_HEIGHT}px`;
                }
              }} 
              className="relative"
            >
                <div className="flex items-end gap-2 bg-[#1a1a1c] rounded-xl border border-white/[0.08] focus-within:border-zinc-600/50 focus-within:shadow-[0_0_0_2px_rgba(99,102,241,0.1)] transition-all duration-200">
                <textarea 
                  ref={composerRef}
                  name="chatInput"
                  value={composerValue}
                  onChange={(e) => setComposerValue(e.target.value)}
                  rows={1}
                  className="flex-1 bg-transparent px-4 py-3 text-sm text-white placeholder-zinc-500 outline-none resize-none scrollbar-thin scrollbar-thumb-zinc-700 scrollbar-track-transparent"
          style={{
                    minHeight: `${COMPOSER_MIN_HEIGHT}px`,
                    maxHeight: `${COMPOSER_MAX_HEIGHT}px`
                  }}
                  placeholder={loopState ? "Describe changes to the loop..." : loopPlan ? "Refine the loop..." : "Describe what this loop should do..."}
                  onKeyDown={(e) => {
                    // Enter submits, Shift+Enter inserts newline
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      e.currentTarget.form?.requestSubmit();
                    }
                  }}
                />
                <button 
                  type="submit" 
                  disabled={!composerValue.trim()}
                  className={`m-1.5 p-2.5 rounded-lg transition-all duration-200 flex-shrink-0 ${
                    composerValue.trim() 
                      ? 'bg-zinc-700 hover:bg-zinc-600 text-white shadow-lg shadow-black/20' 
                      : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                  }`}
                >
                  <Send size={16} />
                </button>
              </div>
            </form>
      </div>

          {/* Resize Handle */}
          <div
            onMouseDown={handleResizeStart}
            className={`absolute top-0 right-0 w-1 h-full cursor-col-resize z-30 transition-colors duration-150 group
              ${isResizing 
                ? 'bg-zinc-600/60' 
                : 'bg-white/5 hover:bg-zinc-600/40'
              }
            `}
          >
            <div className="absolute top-0 -left-1 w-3 h-full" />
          </div>
        </aside>

        {/* Main Workspace Area */}
        <div className="flex-1 flex flex-col relative min-w-0 bg-[#0a0a0a]">
          
          {/* Top Right Floating Controls - Progressive Save UX */}
          <div className="absolute top-4 right-6 z-50 flex items-center gap-2">
            {/* Save State Machine UI */}
            {isOnboardingFlow && (
              <>
                {/* STATE: IDLE - Show Deploy Loop button */}
                {/* CRITICAL: Deploy calls performDeployment() directly → Dashboard */}
                {/* NO interim steps, NO auth splash, NO save-first flow */}
                {saveState === 'idle' && !isSaved && (
                  <button
                    onClick={() => {
                      // ===== DIRECT DEPLOYMENT =====
                      // performDeployment() handles everything:
                      // 1. Sets isDeploying state
                      // 2. Marks thread as deployed
                      // 3. Sets uiMode to 'dashboard' (exits onboarding)
                      // 4. Navigates to Operations
                      performDeployment();
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 bg-white text-black hover:bg-zinc-200 rounded-lg text-xs font-bold transition-all duration-200 shadow-xl shadow-white/10"
                  >
                    <Zap size={14}/> Deploy Loop
                  </button>
                )}
                
                {/* STATE: DEPLOYING - Show loading state */}
                {saveState === 'saving' && (
                  <button
                    disabled
                    className="flex items-center gap-2 px-4 py-2 bg-zinc-700 text-zinc-300 rounded-lg text-xs font-bold cursor-wait shadow-xl"
                  >
                    <div className="w-3 h-3 border-2 border-zinc-500 border-t-white rounded-full animate-spin" />
                    Deploying…
                  </button>
                )}
                
                {/* STATE: SAVED_CONFIRM - Show success confirmation */}
                {saveState === 'saved_confirm' && (
                  <div className="flex items-center gap-1.5 px-4 py-2 bg-green-600 text-white rounded-lg text-xs font-bold shadow-xl shadow-green-500/20 animate-in fade-in zoom-in-95 duration-200">
                    <Check size={14}/>
                    Loop deployed
                  </div>
                )}
                
                {/* STATE: ERROR - Show error with retry */}
                {saveState === 'error' && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-red-400">{saveError || 'Save failed'}</span>
                    <button
                      onClick={() => {
                        setSaveState('idle');
                        setSaveError(null);
                      }}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs font-medium transition-colors"
                    >
                      Retry
                    </button>
                  </div>
                )}
                
                {/* STATE: POST_SAVE_ACTIONS - Only shown AFTER onboarding (multi-loop context) */}
                {/* During onboarding, we skip this state entirely and auto-deploy */}
                {saveState === 'post_save_actions' && !isOnboarding && (
                  <>
                    {/* Secondary CTA - Start new loop */}
                    <button
                      onClick={handleCreateNewLoop}
                      className="hidden sm:inline-flex items-center px-3 py-2 text-zinc-400 hover:text-white bg-transparent rounded-md text-xs font-medium transition-colors animate-in fade-in slide-in-from-right-2 duration-300"
                      style={{ animationDelay: '150ms', animationFillMode: 'backwards' }}
                    >
                      Start new loop
                    </button>
                    {/* Primary CTA - Deploy Loop (triggers signup if not authenticated) */}
                    <button 
                      onClick={handleDeployLoop}
                      disabled={isDeploying}
                      className="flex items-center gap-1.5 px-4 py-2 bg-gradient-to-r from-orange-500 to-teal-500 hover:from-orange-400 hover:to-teal-400 text-white rounded-lg text-xs font-bold transition-all shadow-xl shadow-black/20 animate-in fade-in slide-in-from-right-2 duration-300 disabled:opacity-50"
                    >
                      {isDeploying ? (
                        <>
                          <Loader2 size={14} className="animate-spin" /> Deploying...
                        </>
                      ) : (
                        <>
                          Deploy Loop <Zap size={14}/>
                        </>
                      )}
                    </button>
                  </>
                )}
              </>
            )}

            {/* ===== THREE-DOT MENU: NEVER EXISTS IN WORKSPACE (ONBOARDING) ===== */}
            {/* The workspace IS onboarding - this menu is always removed here */}
            {/* It will only appear in the dashboard view after deployment */}
          </div>

          {/* Scrollable Right Panel */}
          <div className="flex-1 overflow-y-auto">
             
            <div className="max-w-4xl mx-auto pt-8 pb-20 px-6">
                 
              {/* Source Flow Indicator - Only shows detected/added sources */}
              <div className="mb-4 flex items-center gap-2 flex-wrap">
                {!loopPlan || loopPlan.sources.length === 0 ? (
                  <div className="text-xs text-zinc-500 italic">No sources detected yet</div>
                ) : (
                  loopPlan.sources.map((src, index) => (
                    <div key={src.id} className="flex items-center gap-2">
                      <div className={`flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs transition-colors ${
                        src.status === 'connected' 
                          ? 'bg-green-900/10 border-green-900/20 text-green-400' 
                          : src.status === 'auth_required'
                            ? 'bg-zinc-800 border-zinc-700 text-white shadow-sm'
                            : 'bg-zinc-900/50 border-white/5 text-zinc-500'
                      }`}>
                        {getSourceIcon(src.name)}
                        {src.name}
                        {src.status === 'connected' && <CheckCircle size={10} />}
                        {src.status === 'auth_required' && <div className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse"/>}
                        {src.status === 'pending' && <div className="w-1.5 h-1.5 rounded-full bg-zinc-700"/>}
          </div>
                      {(index < loopPlan.sources.length - 1) && <ArrowRight size={12} className="text-zinc-700"/>}
                    </div>
                  ))
                )}
                {loopPlan && loopPlan.sources.length > 0 && <ArrowRight size={12} className="text-zinc-700"/>}

                {/* Add another source - Popover */}
                <div className="relative" ref={addSourceRef}>
            <button
                    onClick={() => setIsAddSourceOpen(!isAddSourceOpen)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-dashed border-white/10 text-xs text-zinc-600 hover:text-zinc-400 hover:border-white/20 transition-colors"
                  >
                    <PlusCircle size={12}/> Add another source
                  </button>
                  
                  {isAddSourceOpen && (
                    <div className="absolute top-full left-0 mt-2 w-80 bg-[#1c1c1e] border border-white/10 rounded-xl shadow-2xl z-50 animate-in fade-in zoom-in-95 overflow-hidden">
                      
                      {/* Phase 1: Add Source Form */}
                      {!pendingSourceForStep && (
                        <div className="p-4 space-y-3">
            <div>
                            <label className="text-[10px] text-zinc-500 uppercase tracking-wider font-medium block mb-1.5">
                              Source Name *
              </label>
                <input
                              type="text"
                              value={newSourceName}
                              onChange={(e) => setNewSourceName(e.target.value)}
                              placeholder="e.g., Salesforce, Gmail..."
                              className="w-full bg-black/50 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-600 focus:ring-1 focus:ring-zinc-500/30 outline-none"
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && canAddSource) {
                                  handleAddManualSource();
                                }
          }}
        />
      </div>
                          <div>
                            <label className="text-[10px] text-zinc-500 uppercase tracking-wider font-medium block mb-1.5">
                              URL (optional)
                            </label>
                            <input
                              type="text"
                              value={newSourceUrl}
                              onChange={(e) => handleUrlChange(e.target.value)}
                              placeholder="e.g., app.salesforce.com/..."
                              className={`w-full bg-black/50 border rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 focus:ring-1 outline-none transition-colors ${
                                urlValidationError 
                                  ? 'border-red-500/50 focus:border-red-500/70 focus:ring-red-500/30' 
                                  : 'border-white/10 focus:border-zinc-600 focus:ring-zinc-500/30'
                              }`}
                            />
                            {urlValidationError && (
                              <p className="text-[10px] text-red-400 mt-1.5">{urlValidationError}</p>
                            )}
            </div>
                          <div className="flex gap-2 pt-1">
                            <button
                              onClick={handleAddManualSource}
                              disabled={!canAddSource}
                              className="flex-1 px-4 py-2 bg-zinc-700 hover:bg-zinc-600 disabled:bg-zinc-800 disabled:text-zinc-600 text-white text-sm font-medium rounded-lg transition-colors"
                            >
                              Add source
                            </button>
                            <button
                              onClick={() => {
                                setIsAddSourceOpen(false);
                                setNewSourceName('');
                                setNewSourceUrl('');
                                setUrlValidationError(null);
                              }}
                              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-sm font-medium rounded-lg transition-colors"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                      
                      {/* Phase 2: Describe Step for Source */}
                      {pendingSourceForStep && (
                        <div className="animate-in slide-in-from-right-2 fade-in">
                          {/* Success header */}
                          <div className="px-4 py-3 bg-green-500/10 border-b border-green-500/20 flex items-center gap-2">
                            <div className="w-5 h-5 rounded-full bg-green-500/20 flex items-center justify-center">
                              <Check size={12} className="text-green-400" />
                            </div>
                            <span className="text-sm text-green-400 font-medium">
                              {pendingSourceForStep.name} added
                            </span>
                          </div>
                          
                          {/* Step description form */}
                          <div className="p-4 space-y-3">
            <div>
                              <label className="text-xs text-zinc-300 font-medium block mb-2">
                                What should the agent do with this source?
              </label>
                              <p className="text-[11px] text-zinc-500 mb-3">
                                Describe the step (e.g., read data, monitor events, extract fields, write updates)
                              </p>
                              <textarea
                                value={sourceStepDescription}
                                onChange={(e) => setSourceStepDescription(e.target.value)}
                                placeholder={`e.g., "Read customer tier from ${pendingSourceForStep.name}" or "Monitor for new messages"`}
                                rows={3}
                                className="w-full bg-black/50 border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-zinc-600 focus:ring-1 focus:ring-zinc-500/30 outline-none resize-none"
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSourceStepSubmit();
                                  }
                                }}
                              />
                            </div>
                            
                            <div className="flex gap-2">
                <button
                                onClick={handleSourceStepSubmit}
                                className="flex-1 px-4 py-2 bg-zinc-700 hover:bg-zinc-600 text-white text-sm font-medium rounded-lg transition-colors"
                              >
                                {sourceStepDescription.trim() ? 'Describe step' : 'Done'}
                              </button>
                              <button
                                onClick={handleSkipStepDescription}
                                className="px-4 py-2 text-zinc-500 hover:text-zinc-300 text-sm font-medium transition-colors"
                              >
                                Skip
                              </button>
                            </div>
                            
                            <p className="text-[10px] text-zinc-600 text-center">
                              You can add steps later from the chat
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
          </div>

              {/* VM Preview (Primary Focus) - URL derived from active source */}
              <div className="w-full bg-[#0a0a0a] rounded-xl border border-white/10 shadow-2xl relative overflow-hidden mb-8">
                    
                {/* VM Chrome - URL bar shows active source domain */}
                <div className="h-10 bg-[#1c1c1e] flex items-center px-4 gap-4 border-b border-white/5">
                  <div className="flex gap-1.5">
                    <div className="w-2.5 h-2.5 rounded-full bg-zinc-700"/>
                    <div className="w-2.5 h-2.5 rounded-full bg-zinc-700"/>
                    <div className="w-2.5 h-2.5 rounded-full bg-zinc-700"/>
                  </div>
                  <div className="flex-1 flex justify-center">
                    <div className="flex items-center gap-2 text-xs text-zinc-500 font-mono bg-[#111] px-3 py-0.5 rounded border border-white/5">
                      {activeSource ? <Lock size={10}/> : <Bot size={10}/>}
                      {activeSource ? vmUrl : 'agent.init'}
                    </div>
                  </div>
                  <div className="w-10"></div>
                </div>

                {/* Inline Auth Helper - tied to active source */}
                {isAuthRequired && activeSource && (
                  <div className="w-full bg-amber-900/20 border-b border-amber-500/20 py-2 text-center transition-all">
                    <span className="text-xs text-amber-200/90 font-medium flex items-center justify-center gap-2">
                      <Lock size={12} />
                      Sign in to {activeSource.name} to let the agent continue.
                    </span>
        </div>
                )}

                {/* VM Viewport */}
                <div className="aspect-[16/9] w-full bg-white relative overflow-hidden">
                  {executionState === 'booting' && (
                    <div className="absolute inset-0 bg-black/80 backdrop-blur-sm z-50 flex flex-col items-center justify-center text-white">
                      <Loader2 className="animate-spin mb-4 text-zinc-400/70" size={28} />
                      <div className="text-sm text-zinc-400">
                        {LOADER_COPY}
                      </div>
                    </div>
                  )}
                  
                  {/* Idle / Awaiting Instructions State - shown when no loopPlan or no sources */}
                  {(!loopPlan || !activeSource) && executionState !== 'booting' && (
                    <div className="absolute inset-0 bg-[#0a0a0a] z-40 flex items-center justify-center">
                      <div className="flex items-center gap-2 px-3 py-1.5 bg-zinc-800/50 border border-zinc-700/50 rounded-full">
                        <div className="w-1.5 h-1.5 rounded-full bg-zinc-500" />
                        <span className="text-xs text-zinc-400">Awaiting instructions</span>
                      </div>
                    </div>
                  )}

                  {/* Slack Content */}
                  {activeSource?.name === 'Slack' && (
                    <div className="w-full h-full bg-[#1a1d21] text-zinc-300 font-sans relative flex flex-col">
                      {isAuthRequired ? (
                        <div className="w-full h-full bg-white flex flex-col items-center justify-center p-8 text-black">
                          <div className="mb-6"><Hash size={48} className="text-[#4A154B]"/></div>
                          <h1 className="text-3xl font-bold mb-2 tracking-tight">Sign in to Slack</h1>
                          <p className="text-zinc-500 mb-8 text-sm">We suggest using the <strong>email address you use at work.</strong></p>
                          <div className="w-full max-w-sm space-y-3">
                            <input className="w-full border border-gray-300 rounded p-3 text-sm" placeholder="name@work-email.com" />
                            <button onClick={handleAuthComplete} className="w-full py-3 bg-[#4A154B] text-white rounded font-bold hover:bg-[#3f1140] transition-colors shadow-lg">
                              Sign In with Email
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-1 h-full">
                          <div className="w-48 border-r border-zinc-700 h-full flex flex-col pt-4 pr-4 pl-4 bg-[#19171D]">
                            <div className="font-bold text-white mb-4">Workspace</div>
                            <div className="space-y-1">
                              <div className="px-2 py-1 bg-[#1164A3] text-white rounded text-sm"># deck_acme</div>
                              <div className="px-2 py-1 text-zinc-400 text-sm"># deck_globex</div>
                              <div className="px-2 py-1 text-zinc-400 text-sm"># general</div>
                            </div>
                          </div>
                          <div className="flex-1 flex flex-col">
                            <div className="border-b border-zinc-700 p-4 font-bold text-white bg-white/5"># deck_acme</div>
                            <div className="p-6 space-y-6 relative">
                              <div className="flex gap-3">
                                <div className="w-9 h-9 rounded bg-zinc-600"/>
                                <div>
                                  <div className="flex gap-2 items-baseline"><span className="font-bold text-white">Alice (Acme)</span><span className="text-[10px] text-zinc-500">10:42 AM</span></div>
                                  <p className="text-sm text-zinc-300">Hey, having trouble with the API key provisioning.</p>
                                </div>
                              </div>
                              {executionState === 'running' && (
                                <div className="absolute left-[200px] top-[80px] transition-all duration-[3000ms] ease-in-out">
                                  <MousePointer size={24} className="text-black fill-zinc-400" />
                                  <div className="ml-4 bg-zinc-700 text-white text-[10px] px-2 py-1 rounded-full whitespace-nowrap shadow-lg">Reading message...</div>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Notion Content */}
                  {activeSource?.name === 'Notion' && (
                    <div className="w-full h-full bg-white text-black p-0 font-sans relative flex flex-col">
                      {isAuthRequired ? (
                        <div className="w-full h-full flex flex-col items-center justify-center p-8">
                          <div className="mb-6"><Database size={48} className="text-black"/></div>
                          <h1 className="text-3xl font-bold mb-6 tracking-tight">Log in</h1>
                          <div className="w-full max-w-sm space-y-3">
                            <button onClick={handleAuthComplete} className="w-full py-2.5 border border-gray-300 rounded flex items-center justify-center gap-2 font-medium hover:bg-gray-50 transition-colors text-sm">
                              <div className="w-4 h-4 bg-blue-500 rounded-full"></div> Continue with Google
                </button>
                            <button onClick={handleAuthComplete} className="w-full py-2.5 border border-gray-300 rounded flex items-center justify-center gap-2 font-medium hover:bg-gray-50 transition-colors text-sm">
                              <div className="w-4 h-4 bg-black rounded-full"></div> Continue with Apple
                            </button>
                            <div className="relative my-4">
                              <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-gray-200"></div></div>
                              <div className="relative flex justify-center text-xs"><span className="px-2 bg-white text-gray-500">Or</span></div>
              </div>
                            <div className="space-y-1">
                              <label className="text-xs text-gray-500 font-medium">Email</label>
                              <input className="w-full border border-gray-300 rounded p-2 text-sm" placeholder="Enter your email..." />
            </div>
                            <button onClick={handleAuthComplete} className="w-full py-2.5 bg-[#ea4e43] text-white rounded font-medium hover:bg-[#d93f35] transition-colors shadow-sm">
                              Continue with email
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="p-12 relative h-full">
                          {executionState === 'running' && (
                            <div className="absolute right-[100px] top-[150px] transition-all duration-[3000ms] ease-in-out">
                              <MousePointer size={24} className="text-black fill-zinc-400" />
                              <div className="ml-4 bg-zinc-700 text-white text-[10px] px-2 py-1 rounded-full whitespace-nowrap shadow-lg">Extracting Tier...</div>
                            </div>
                          )}
                          <h1 className="text-4xl font-bold mb-8">Customer Tiers</h1>
                          <table className="w-full text-left text-sm border-collapse">
                            <thead>
                              <tr className="border-b-2 border-gray-100 text-gray-500">
                                <th className="py-3">Customer</th>
                                <th className="py-3">Tier</th>
                                <th className="py-3">SLA</th>
                              </tr>
                            </thead>
                            <tbody>
                              <tr className="border-b border-gray-100 bg-blue-50">
                                <td className="py-3 font-medium">Acme Corp</td>
                                <td className="py-3"><span className="bg-zinc-200 text-zinc-800 px-2 py-0.5 rounded-full text-xs font-bold">Tier 1</span></td>
                                <td className="py-3 font-mono">30m</td>
                              </tr>
                              <tr className="border-b border-gray-100">
                                <td className="py-3 font-medium">Globex</td>
                                <td className="py-3"><span className="bg-gray-100 text-gray-800 px-2 py-0.5 rounded-full text-xs font-bold">Standard</span></td>
                                <td className="py-3 font-mono">4h</td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Generic fallback for other sources or system states */}
                  {(!activeSource || (activeSource.name !== 'Slack' && activeSource.name !== 'Notion')) && (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-zinc-950 text-zinc-500 font-mono text-xs">
                      {executionState === 'running' || executionState === 'completed' ? (
                        <>
                          <Cpu className="mb-4 text-zinc-400" size={32} />
                          <div className="text-sm font-medium text-white mb-2">Processing Logic</div>
                          <div className="text-zinc-500">Evaluating SLO thresholds...</div>
                        </>
                      ) : (
                        <>
                          <Loader2 className="animate-spin mb-4 text-zinc-400" size={24} />
                          <div>Initializing System...</div>
                        </>
                      )}
                    </div>
                  )}
                </div>
            </div>

              {/* ============================================================
                   LOOP ATTRIBUTES - Schedule only (sources shown above VM)
                   ============================================================ */}
              {(loopState || loopPlan || currentInference) && (
                <div className="mb-4 p-3 bg-zinc-900/30 rounded-xl border border-zinc-800/50">
                  <div className="flex items-center gap-2">
                    <Clock size={14} className="text-zinc-500" />
                    <span className="text-xs text-zinc-400">
                      {loopState?.cadence === 'continuous' ? 'Continuous' :
                       loopState?.cadence === 'scheduled' ? (loopState?.schedule || 'Scheduled') :
                       loopState?.cadence === 'event' ? 'Event-triggered' :
                       currentInference?.trigger?.type === 'scheduled' ? currentInference?.trigger?.detail || 'Scheduled' :
                       currentInference?.trigger?.type === 'event' ? 'Event-triggered' :
                       currentInference?.trigger?.type === 'manual' ? 'Manual' :
                       'Schedule not set'}
                    </span>
                  </div>
                </div>
              )}

              {/* ============================================================
                   STEPS PANEL - The sequence the agent will execute
                   During onboarding: NO Library/Task tab - keep focus on Loop
                   Source of truth: loopState (canonical LoopState)
                   ============================================================ */}
              <div className="mb-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-white">Steps</h2>
                    {loopState && loopState.steps.length > 0 && (
                      <p className="text-xs text-zinc-500 mt-1">
                        {loopState.steps.length} step{loopState.steps.length !== 1 ? 's' : ''} across {loopState.surfaceCount} system{loopState.surfaceCount !== 1 ? 's' : ''}
                      </p>
                    )}
                  </div>
                  
                  {/* Step actions - shown when steps exist and NOT in onboarding */}
                  {!isOnboarding && loopState && loopState.steps.length > 0 && (
                    <div className="flex items-center gap-2">
                      {selectedStepIds.size > 0 ? (
                        <>
                          <span className="text-xs text-zinc-500">{selectedStepIds.size} selected</span>
                          <button
                            onClick={() => setShowMoveToTaskModal(true)}
                            className="px-2 py-1 text-xs text-purple-400 hover:bg-purple-500/10 rounded transition-colors"
                          >
                            Move to Task Library
                          </button>
                          <button
                            onClick={clearStepSelection}
                            className="px-2 py-1 text-xs text-zinc-500 hover:text-white transition-colors"
                          >
                            Clear
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => setShowInsertTaskModal(true)}
                          className="flex items-center gap-1 px-2 py-1 text-xs text-zinc-500 hover:text-purple-400 hover:bg-purple-500/10 rounded transition-colors"
                        >
                          <BookOpen size={12} /> Insert Task
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
              
              {/* Steps list - always visible during onboarding */}
              {(
              <div className="space-y-3">
                
                {/* Validation errors - strict messaging for single-system attempts */}
                {loopState && !loopState.isValid && loopState.validationErrors.length > 0 && (
                  <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-500/20 mb-4">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center flex-shrink-0">
                        <AlertTriangle size={16} className="text-amber-500" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-amber-400 mb-1">Loop requirements not met</p>
                        <div className="text-xs text-amber-400/80 space-y-0.5">
                          {loopState.validationErrors.map((err, i) => (
                            <p key={i}>• {err}</p>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                
                {/* Render from loopState (canonical) if available, else fallback to loopPlan */}
                {loopState ? loopState.steps.map((step, i) => (
                  <div 
                    key={step.id} 
                    className={`rounded-xl border bg-[#111113] overflow-hidden transition-colors ${
                      selectedStepIds.has(step.id) 
                        ? 'border-purple-500/30 bg-purple-500/5' 
                        : 'border-white/[0.06]'
                    }`}
                  >
                    {/* Step Row - Collapsed */}
                    <button
                      onClick={() => toggleStepExpanded(step.id)}
                      className="w-full flex items-center gap-4 p-4 hover:bg-zinc-800/30 transition-colors text-left"
                    >
                      {/* Selection checkbox - shown when NOT in onboarding */}
                      {!isOnboarding && (
                        <input
                          type="checkbox"
                          checked={selectedStepIds.has(step.id)}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleStepSelection(step.id)}
                          className="w-4 h-4 rounded border-zinc-600 bg-zinc-800 text-purple-500 focus:ring-purple-500/20 cursor-pointer"
                        />
                      )}
                      
                      {/* Step number */}
                      <div className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold border bg-zinc-800 border-zinc-700 text-zinc-400">
                        {i + 1}
                      </div>

                      {/* Step title + surface badge */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-3">
                          {editingStepId === step.id ? (
                            <input
                              type="text"
                              defaultValue={step.title}
                              autoFocus
                              onClick={(e) => e.stopPropagation()}
                              onBlur={(e) => updateStepTitle(step.id, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  updateStepTitle(step.id, e.currentTarget.value);
                                } else if (e.key === 'Escape') {
                                  setEditingStepId(null);
                                }
                              }}
                              className="bg-zinc-800 border border-zinc-600 rounded px-2 py-0.5 text-sm text-white focus:outline-none focus:border-zinc-500"
                            />
                          ) : (
                            <h3 
                              className="text-sm font-medium text-white truncate cursor-text"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingStepId(step.id);
                              }}
                            >
                              {step.title}
                            </h3>
                          )}
                          
                          {/* Surface badge */}
                          <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] border flex-shrink-0 ${
                            step.surface === 'Slack' ? 'bg-[#4A154B]/10 border-[#4A154B]/20 text-[#E01E5A]' : 
                            step.surface === 'Notion' ? 'bg-zinc-100/5 border-zinc-100/10 text-zinc-300' :
                            step.surface === 'Zendesk' ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' :
                            'bg-zinc-600/10 border-zinc-600/20 text-zinc-400'
                          }`}>
                            {getSourceIcon(step.surface)}
                            {step.surface}
              </div>
                        </div>
                        
                        {/* Action count + intent preview */}
                        <p className="text-xs text-zinc-500 mt-1 truncate">
                          {step.actions.length} action{step.actions.length !== 1 ? 's' : ''} • {step.intent}
                        </p>
                      </div>
                      
                      {/* Expand indicator */}
                      <ChevronRight 
                        size={16} 
                        className={`text-zinc-500 transition-transform ${expandedStepIds.has(step.id) ? 'rotate-90' : ''}`}
                      />
                    </button>
                    
                    {/* Expanded: Actions list */}
                    <AnimatePresence>
                      {expandedStepIds.has(step.id) && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.2 }}
                          className="overflow-hidden"
                        >
                          <div className="px-4 pb-4 border-t border-white/[0.04]">
                            {/* Intent */}
                            <p className="text-xs text-zinc-400 py-3 italic">
                              Goal: {step.intent}
                            </p>
                            
                            {/* Actions */}
                            <div className="space-y-2">
                              {step.actions.map((action, actionIdx) => (
                                <div 
                                  key={action.id}
                                  className="flex items-start gap-3 p-3 rounded-lg bg-zinc-800/30 border border-white/[0.04] group"
                                >
                                  {/* Action number */}
                                  <div className="w-5 h-5 rounded flex items-center justify-center text-[9px] font-medium bg-zinc-700/50 text-zinc-400 mt-0.5">
                                    {actionIdx + 1}
                                  </div>
                                  
                                  {/* Action content */}
                                  <div className="flex-1 min-w-0">
                                    <p className="text-xs font-medium text-zinc-200 mb-1">{action.title}</p>
                                    
                                    {editingActionId === action.id ? (
                                      <textarea
                                        defaultValue={action.instruction}
                                        autoFocus
                                        rows={2}
                                        onClick={(e) => e.stopPropagation()}
                                        onBlur={(e) => updateActionInstruction(step.id, action.id, e.target.value)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault();
                                            updateActionInstruction(step.id, action.id, e.currentTarget.value);
                                          } else if (e.key === 'Escape') {
                                            setEditingActionId(null);
                                          }
                                        }}
                                        className="w-full bg-zinc-800 border border-zinc-600 rounded px-2 py-1 text-xs text-white focus:outline-none focus:border-zinc-500 resize-none"
                                      />
                                    ) : (
                                      <p 
                                        className="text-xs text-zinc-500 cursor-text hover:text-zinc-400 transition-colors"
                                        onClick={() => setEditingActionId(action.id)}
                                      >
                                        {action.instruction}
                                      </p>
                                    )}
                                    
                                    {/* Inputs/Outputs if present */}
                                    {(action.inputs?.length || action.outputs?.length) && (
                                      <div className="flex items-center gap-3 mt-2">
                                        {action.inputs?.length && (
                                          <span className="text-[9px] text-zinc-600">
                                            in: {action.inputs.join(', ')}
                                          </span>
                                        )}
                                        {action.outputs?.length && (
                                          <span className="text-[9px] text-emerald-600">
                                            out: {action.outputs.join(', ')}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  
                                  {/* Kebab menu for guidance (hidden by default) */}
            <button
                                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-zinc-700 rounded transition-all"
                                    title="Add guidance"
                                  >
                                    <MoreHorizontal size={12} className="text-zinc-500" />
                                  </button>
                                </div>
                              ))}
                            </div>
                            
                            {/* Step-level guidance (collapsed by default) */}
                            {step.guidance?.text && (
                              <div className="mt-3 p-2 rounded bg-zinc-800/30 border border-zinc-700">
                                <p className="text-[10px] text-zinc-500 uppercase font-medium mb-1">Guidance</p>
                                <p className="text-xs text-zinc-400">{step.guidance.text}</p>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )) : loopPlan ? loopPlan.steps.map((loopStep, i) => (
                  /* Fallback: Legacy loopPlan rendering */
                  <div key={loopStep.id} className="flex items-start gap-4 p-4 rounded-xl border bg-[#111113] border-white/[0.06]">
                    <div className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold border bg-zinc-800 border-zinc-700 text-zinc-400 mt-0.5">
                      {i + 1}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-3 mb-1">
                        <h3 className="text-sm font-medium text-white">{loopStep.title}</h3>
                        <div className={`flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[10px] border ${
                          loopStep.system === 'Slack' ? 'bg-[#4A154B]/10 border-[#4A154B]/20 text-[#E01E5A]' : 
                          loopStep.system === 'Notion' ? 'bg-zinc-100/5 border-zinc-100/10 text-zinc-300' :
                          'bg-zinc-600/10 border-zinc-600/20 text-zinc-400'
                        }`}>
                          {getSourceIcon(loopStep.system)}
                          {loopStep.system}
                        </div>
                      </div>
                      <p className="text-xs text-zinc-500 leading-relaxed">{loopStep.desc}</p>
                    </div>
                  </div>
                )) : (
                  <div className="text-xs text-zinc-500 italic p-4 border border-dashed border-white/10 rounded-xl text-center">
                    Describe your loop intent to generate execution steps
                  </div>
                )}
              </div>
              )}
              
              {/* NOTE: Library/Task tab REMOVED from onboarding
                   Tasks are accessed via Task Library in the Dashboard (post-deploy).
                   During onboarding, focus is purely on Loop definition via chat + steps. */}
            </div>
        </div>

      </div>
      
      {/* ===== SIGNUP SPLASH REMOVED =====
          Auth is handled inline if needed in the future.
          Deploy → Dashboard is direct, one-way during onboarding.
          No interim screens. */}
    </div>
  );
  }

  // Dashboard View
  if (step === 'dashboard') {
    // Full sidebar navigation - removed 'loops' since they're now in the sidebar list
    // Primary navigation - only Operations (dynamic content)
    // Tasks are now in a sidebar section like Loops
    const navItems = [
      { id: 'operations' as const, label: 'Operations', icon: Activity },
    ];
    
    // Contextual labels for operations (runs/alerts removed as primary surfaces)
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const operationsSubtabLabels: Record<string, string> = {
      agents: 'Active workers'
    };
    
    // Helper to auto-save task draft when navigating away
    const autoSaveTaskDraft = () => {
      // Skip if already published (task was already saved) or no title
      if ((isCreatingTask || isNewTaskDrafting) && newTaskForm.title && newTaskForm.status !== 'published') {
        const taskData = {
          id: `task-${Date.now()}`,
          title: newTaskForm.title.trim(),
          description: newTaskForm.description.trim(),
          type: newTaskForm.type,
          systems: newTaskForm.systems,
          procedureSteps: newTaskForm.procedureSteps.filter(s => s.instructions.trim()),
          escalationRules: newTaskForm.escalationRules.trim() || undefined,
          status: 'draft' as TaskStatus,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          totalAttempts: 0,
          successfulCompletions: 0,
        };
        setTasks(prev => [...prev, taskData]);
        // Reset the form
        setIsCreatingTask(false);
        setIsNewTaskDrafting(false);
        setNewTaskForm({
          title: '',
          description: '',
          type: 'customer-ops',
          systems: [],
          procedureSteps: [],
          escalationRules: '',
          status: 'draft'
        });
        setTaskChatMessages([]);
      }
    };
    
    // Helper to select a loop from the sidebar
    const selectLoop = (threadId: string) => {
      autoSaveTaskDraft(); // Save task draft if any
      setAccountMode(null); // Exit account mode
      switchThread(threadId);
      setDashboardNav('loop');
      setLoopKebabMenuId(null);
      setIsNewLoopDrafting(false); // Exit new loop drafting mode
      setNewLoopComposerValue('');
    };
    
    // Helper to enter "new loop" drafting mode (ChatGPT-style)
    // Clicking LOOPS header brings user to a blank composer; first message creates the loop
    const enterNewLoopMode = () => {
      autoSaveTaskDraft(); // Save task draft if any
      setAccountMode(null); // Exit account mode
      setIsNewLoopDrafting(true);
      setNewLoopComposerValue('');
      setActiveThreadId(null); // Deselect any existing loop
      setDashboardNav('loop');
      setIsNewTaskDrafting(false); // Exit task drafting mode
    };
    
    // Helper to enter "new task" drafting mode
    // Clicking TASKS header opens task creation
    const enterNewTaskMode = () => {
      // Auto-save current draft if it has content (like Loops do)
      autoSaveTaskDraft();
      
      setAccountMode(null);
      setIsNewTaskDrafting(true);
      setIsCreatingTask(true);
      setEditingTaskId(null);
      setHasTaskBeenSubmitted(false); // Reset - task won't show in menu until user submits
      setNewTaskForm({
        title: '',
        description: '',
        type: 'customer-ops',
        systems: [],
        procedureSteps: [],
        escalationRules: '',
        status: 'draft'
      });
      // Clear chat for new task - each task gets its own chat
      setTaskChatMessages([]);
      setDashboardNav('task');
      setIsNewLoopDrafting(false); // Exit loop drafting mode
    };
    
    // Helper to select a task
    const selectTask = (taskId: string) => {
      setAccountMode(null);
      setIsNewTaskDrafting(false);
      setEditingTaskId(taskId);
      setIsCreatingTask(false);
      setDashboardNav('task');
      setTaskKebabMenuId(null);
      
      // Load task data into form for unified editing UI
      const task = tasks.find(t => t.id === taskId);
      if (task) {
        setNewTaskForm({
          title: task.title,
          description: task.description || '',
          type: task.type,
          systems: task.systems,
          procedureSteps: task.procedureSteps,
          escalationRules: task.escalationRules || '',
          status: task.status
        });
        // Reset chat for editing - NO helper message, PAC responds only to user input
        setTaskChatMessages([]);
      }
    };
    
    // Helper to delete a task (only for tasks that were never run)
    const deleteTask = (taskId: string) => {
      const task = tasks.find(t => t.id === taskId);
      // Only allow deletion if task was never run
      if (task && task.totalAttempts === 0) {
        setTasks(prev => prev.filter(t => t.id !== taskId));
        if (editingTaskId === taskId) {
          setEditingTaskId(null);
          setIsNewTaskDrafting(true);
        }
      }
      setTaskKebabMenuId(null);
    };
    
    // Helper to archive a task (for tasks that have been run)
    const archiveTask = (taskId: string) => {
      setTasks(prev => prev.map(t => 
        t.id === taskId ? { ...t, status: 'archived' as TaskStatus, updatedAt: new Date().toISOString() } : t
      ));
      if (editingTaskId === taskId) {
        setEditingTaskId(null);
        setIsNewTaskDrafting(true);
      }
      setTaskKebabMenuId(null);
    };
    
    // Helper to unarchive a task (restore from archive)
    const unarchiveTask = (taskId: string) => {
      setTasks(prev => prev.map(t => 
        t.id === taskId ? { ...t, status: 'published' as TaskStatus, updatedAt: new Date().toISOString() } : t
      ));
      setTaskKebabMenuId(null);
    };
    
    // Helper to generate a loop title from the first message (ChatGPT-style)
    const generateLoopTitle = (message: string): string => {
      // Take first clause up to ~40 chars, strip punctuation, Title Case
      const cleaned = message
        .replace(/[^\w\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const truncated = cleaned.length > 40 
        ? cleaned.slice(0, 40).split(' ').slice(0, -1).join(' ')
        : cleaned;
      // Title case
      return truncated
        .split(' ')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
        .join(' ') || 'New Loop';
    };
    
    // Helper to create loop from first message (ChatGPT-style flow)
    const createLoopFromFirstMessage = (message: string) => {
      if (!message.trim()) return;
      
      const title = generateLoopTitle(message);
      const threadId = `thread_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
      
      const newThread: Thread = {
        id: threadId,
        title,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: [
          {
            id: `msg_${Date.now()}`,
            role: 'user',
            type: 'text',
            text: message
          }
        ],
        loopPlan: null,
        loopState: null, // Will be compiled from chat
        executionState: 'idle',
        currentSourceIndex: 0,
        currentStepIndex: 0,
        inference: null,
        pendingQuestions: [],
        manualSources: [],
        isSaved: false,
        status: 'draft'
      };
      
      // Add to threads list (at top)
      setThreads(prev => [newThread, ...prev]);
      
      // Exit drafting mode and select the new loop
      setIsNewLoopDrafting(false);
      setNewLoopComposerValue('');
      setActiveThreadId(threadId);
      setDashboardNav('loop');
    };
    
    // Helper to start renaming a loop
    const startRenameLoop = (threadId: string, currentTitle: string) => {
      setRenamingLoopId(threadId);
      setRenameValue(currentTitle || 'New Loop');
      setLoopKebabMenuId(null);
    };
    
    // Helper to confirm rename
    const confirmRename = () => {
      if (renamingLoopId && renameValue.trim()) {
        setThreads(prev => prev.map(t => 
          t.id === renamingLoopId ? { ...t, title: renameValue.trim() } : t
        ));
      }
      setRenamingLoopId(null);
      setRenameValue('');
    };
    
    // Helper to delete a loop
    const deleteLoop = (threadId: string) => {
      setThreads(prev => prev.filter(t => t.id !== threadId));
      if (activeThreadId === threadId) {
        // Select another thread or go to operations
        const remaining = threads.filter(t => t.id !== threadId);
        if (remaining.length > 0) {
          selectLoop(remaining[0].id);
        } else {
          setDashboardNav('operations');
        }
      }
      setDeleteConfirmLoopId(null);
    };
    
    // Helper to archive a loop (for now just marks as archived)
    const archiveLoop = (threadId: string) => {
      setThreads(prev => prev.map(t => 
        t.id === threadId ? { ...t, status: 'archived' as const } : t
      ));
      setLoopKebabMenuId(null);
    };

    return (
      <div className="h-screen bg-[#09090b] text-white flex overflow-hidden font-sans">
        {/* Sidebar - ChatGPT-style with Loops list */}
        <aside className={`bg-[#0c0c0e] border-r border-white/[0.06] flex flex-col transition-all duration-200 ${
          isSidebarCollapsed ? 'w-16' : 'w-64'
        }`}>
          {/* Logo + Collapse button */}
          <div className={`py-4 flex items-center ${isSidebarCollapsed ? 'px-3 justify-center' : 'px-5 justify-between'}`}>
            {!isSidebarCollapsed && (
              <img 
                src="/perspective-logo.svg" 
                alt="Perspective by Deck" 
                className="h-6"
              />
            )}
            <button
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              className="p-2 hover:bg-white/[0.06] rounded-lg transition-colors"
              title={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {isSidebarCollapsed ? (
                <ChevronRight size={16} className="text-zinc-500" />
              ) : (
                <ChevronLeft size={16} className="text-zinc-500" />
              )}
            </button>
          </div>
          
          {/* Top Navigation */}
          <nav className={`py-2 ${isSidebarCollapsed ? 'px-2' : 'px-3'}`}>
            <ul className="space-y-0.5">
              {navItems.map(item => {
                const Icon = item.icon;
                // Don't show active state when in account mode
                const isActive = !accountMode && dashboardNav === item.id;
                return (
                  <li key={item.id}>
                    <button
                      onClick={() => {
                        // Auto-save task draft when navigating away
                        autoSaveTaskDraft();
                        // Exit account mode when clicking main nav
                        setAccountMode(null);
                        setDashboardNav(item.id);
                        setSelectedAgentId(null);
                        setSelectedRunId(null);
                      }}
                      className={`w-full flex items-center rounded-lg text-sm font-medium transition-all duration-150 ${
                        isSidebarCollapsed 
                          ? 'justify-center p-2.5' 
                          : 'gap-3 px-3 py-2'
                      } ${
                        isActive 
                          ? 'bg-white/[0.08] text-white' 
                          : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                      }`}
                      title={isSidebarCollapsed ? item.label : undefined}
                    >
                      <Icon size={16} strokeWidth={1.5} />
                      {!isSidebarCollapsed && item.label}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
          
          {/* ============================================================ */}
          {/* ONBOARDING SIDEBAR: Single loop only, NO multi-loop UI      */}
          {/* This entire section is NOT RENDERED when appMode === 'normal' */}
          {/* ============================================================ */}
          {!isSidebarCollapsed && isOnboardingMode && (
            <div className="flex-1 flex flex-col min-h-0 border-t border-white/[0.04] mt-2 px-2 pt-2">
              {/* Single active loop - contextual only, NOT navigational */}
              {/* No header, no "+ New", no list, no kebab menu */}
              {activeThreadId ? (
                threads.filter(t => t.id === activeThreadId).map(thread => (
                  <div 
                    key={thread.id}
                    className="px-3 py-2.5 rounded-lg bg-white/[0.06] flex items-center gap-2"
                  >
                    {/* Status dot */}
                    <div className="w-1.5 h-1.5 rounded-full bg-zinc-500 flex-shrink-0" />
                    {/* Loop name - auto-generated from first prompt */}
                    <span className="text-sm text-white font-medium truncate flex-1">
                      {thread.title || 'New Loop'}
                    </span>
                  </div>
                ))
              ) : (
                /* No active thread yet - show neutral placeholder */
                <div className="px-3 py-2.5 rounded-lg bg-white/[0.04] flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-zinc-600 flex-shrink-0" />
                  <span className="text-sm text-zinc-500 font-medium truncate flex-1">New Loop</span>
                </div>
              )}
            </div>
          )}
          
          {/* ============================================================ */}
          {/* NORMAL MODE SIDEBAR: Full multi-loop management             */}
          {/* This entire section is NOT RENDERED when appMode === 'onboarding' */}
          {/* ============================================================ */}
          {!isSidebarCollapsed && isDashboardMode && (
            <div className="flex-1 flex flex-col min-h-0 border-t border-white/[0.04] mt-2">
              {/* Loops Header - ChatGPT-style: click to start new loop */}
              <div 
                className={`group/loops-header mx-2 px-2 py-2 flex items-center justify-between rounded-lg transition-all duration-150 cursor-pointer hover:bg-white/[0.04] ${
                  isLoopsHeaderHovered || isNewLoopDrafting ? 'bg-white/[0.04]' : ''
                }`}
                onMouseEnter={() => setIsLoopsHeaderHovered(true)}
                onMouseLeave={() => setIsLoopsHeaderHovered(false)}
                onClick={() => enterNewLoopMode()}
              >
                <div className="flex items-center gap-1.5">
                  <span className={`text-[10px] font-semibold uppercase tracking-wider transition-colors duration-150 ${
                    isLoopsHeaderHovered || isNewLoopDrafting ? 'text-zinc-400' : 'text-zinc-500'
                  }`}>Loops</span>
                  {/* Info tooltip - hidden by default, visible on header hover or focus */}
                  <div 
                    className="opacity-0 group-hover/loops-header:opacity-70 hover:!opacity-100 focus-within:!opacity-100 transition-opacity duration-150"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <InfoTooltip
                      title="What's a Loop?"
                      body="A Loop assigns responsibility to an agent. It defines when the agent should run and the overall flow to follow."
                      iconClassName="text-zinc-500 hover:text-zinc-400"
                    />
                  </div>
                </div>
                {/* Show + on hover */}
                {isLoopsHeaderHovered && (
                  <Plus size={12} className="text-zinc-500" />
                )}
              </div>
              
              {/* Loops List */}
              <div className="flex-1 overflow-y-auto px-2 space-y-0.5">
                {threads.filter(t => t.status !== 'archived').length === 0 ? (
                  <div className="text-center py-6 px-3">
                    <p className="text-zinc-600 text-xs mb-2">No loops yet</p>
                    <p className="text-xs text-zinc-500">
                      Click LOOPS above to create one
                    </p>
                  </div>
                ) : (
                  (() => {
                    const visibleThreads = threads.filter(t => t.status !== 'archived');
                    return visibleThreads.map((thread, idx) => {
                      const isCurrentLoop = thread.id === activeThreadId;
                      // Open menu downward if near top (first 2 items), upward otherwise
                      const openMenuDownward = idx < 2;
                      
                      return (
                      <div key={thread.id} className="relative group">
                        {/* Rename mode */}
                        {renamingLoopId === thread.id ? (
                          <div className="flex items-center gap-1 px-2 py-1.5">
                            <input
                              type="text"
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onBlur={confirmRename}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') confirmRename();
                                if (e.key === 'Escape') { setRenamingLoopId(null); setRenameValue(''); }
                              }}
                              className="flex-1 bg-zinc-800 border border-zinc-600 rounded px-2 py-1 text-sm text-white outline-none"
                              autoFocus
                            />
                          </div>
                        ) : (
                          <div
                            onClick={() => selectLoop(thread.id)}
                            className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex items-center gap-2 cursor-pointer ${
                              isCurrentLoop && dashboardNav === 'loop'
                                ? 'bg-white/[0.08]'
                                : 'hover:bg-white/[0.04]'
                            }`}
                          >
                            {/* Status dot - green = deployed, gray = paused/draft */}
                            <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                              thread.isDeployed && !thread.isPaused ? 'bg-emerald-400' : 'bg-zinc-500'
                            }`} />
                            {/* Loop name */}
                            <span className={`text-sm truncate flex-1 ${
                              isCurrentLoop && dashboardNav === 'loop'
                                ? 'text-white font-medium' 
                                : 'text-zinc-400 group-hover:text-zinc-200'
                            }`}>
                              {thread.title || 'New Loop'}
                            </span>
                            {/* Kebab menu button */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setLoopKebabMenuId(loopKebabMenuId === thread.id ? null : thread.id);
                              }}
                              className={`p-1 rounded hover:bg-white/[0.1] transition-all ${
                                loopKebabMenuId === thread.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                              }`}
                            >
                              <MoreHorizontal size={14} className="text-zinc-500" />
                            </button>
                          </div>
                        )}
                        
                        {/* Kebab Dropdown Menu - position based on item location */}
                        {loopKebabMenuId === thread.id && (
                          <div 
                            ref={loopKebabRef}
                            className={`absolute right-2 w-36 bg-[#1c1c1e] border border-white/10 rounded-lg shadow-xl z-50 py-1 overflow-hidden ${
                              openMenuDownward ? 'top-full mt-1' : 'bottom-full mb-1'
                            }`}
                          >
                            <button
                              onClick={() => startRenameLoop(thread.id, thread.title)}
                              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-zinc-300 hover:bg-white/[0.06] transition-colors"
                            >
                              <Pencil size={12} /> Rename
                            </button>
                            <button
                              onClick={() => archiveLoop(thread.id)}
                              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-zinc-300 hover:bg-white/[0.06] transition-colors"
                            >
                              <Archive size={12} /> Archive
                            </button>
                            <button
                              onClick={() => { setDeleteConfirmLoopId(thread.id); setLoopKebabMenuId(null); }}
                              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:bg-red-500/10 transition-colors"
                            >
                              <Trash size={12} /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    );
                    });
                  })()
                )}
              </div>
              
              {/* ============================================================ */}
              {/* TASKS SECTION - Similar UX to Loops                          */}
              {/* Click header to create new task, list shows existing tasks   */}
              {/* ============================================================ */}
              
              {/* Tasks Header - Click to create new task */}
              <div 
                className={`group/tasks-header mx-2 px-2 py-1.5 flex items-center justify-between rounded-lg transition-all duration-150 cursor-pointer hover:bg-white/[0.04] ${
                  isTasksHeaderHovered || isNewTaskDrafting ? 'bg-white/[0.04]' : ''
                }`}
                onMouseEnter={() => setIsTasksHeaderHovered(true)}
                onMouseLeave={() => setIsTasksHeaderHovered(false)}
                onClick={() => enterNewTaskMode()}
              >
                <div className="flex items-center gap-1.5">
                  <span className={`text-[10px] font-semibold uppercase tracking-wider transition-colors duration-150 ${
                    isTasksHeaderHovered || isNewTaskDrafting ? 'text-zinc-400' : 'text-zinc-500'
                  }`}>Procedures</span>
                  {/* Info tooltip - hidden by default, visible on header hover or focus */}
                  <div 
                    className="opacity-0 group-hover/tasks-header:opacity-70 hover:!opacity-100 focus-within:!opacity-100 transition-opacity duration-150"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <InfoTooltip
                      title="What's a Procedure?"
                      body="Procedures are reusable execution flows available to your agent. They add depth the agent can draw from when more detailed action is needed."
                      iconClassName="text-zinc-500 hover:text-zinc-400"
                    />
                  </div>
                </div>
                {/* Show + on hover */}
                {isTasksHeaderHovered && (
                  <Plus size={12} className="text-zinc-500" />
                )}
              </div>
              
              {/* Tasks List - Active tasks only */}
              <div className="px-2 space-y-px max-h-[300px] overflow-y-auto">
                  {/* Show current draft task only after user has submitted - same as Loop behavior */}
                  {(isCreatingTask || isNewTaskDrafting) && hasTaskBeenSubmitted && newTaskForm.title && (
                    <div className="relative group">
                      <div
                        className="w-full text-left px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-2 cursor-pointer bg-white/[0.08]"
                      >
                        {/* Draft status dot - gray for draft */}
                        <div className="w-1.5 h-1.5 rounded-full flex-shrink-0 bg-zinc-500" />
                        {/* Task title */}
                        <span className="text-sm truncate flex-1 text-white font-medium">
                          {newTaskForm.title || 'New Procedure'}
                        </span>
                      </div>
                    </div>
                  )}
                  {tasks.filter(t => t.status !== 'archived').map((task, idx) => {
                      const isCurrentTask = task.id === editingTaskId && dashboardNav === 'task';
                      // Open menu downward if near top (first 2 items), upward otherwise
                      const openMenuDownward = idx < 2;
                      
                      return (
                        <div key={task.id} className="relative group">
                          <div
                            onClick={() => selectTask(task.id)}
                            className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-2 cursor-pointer ${
                              isCurrentTask
                                ? 'bg-white/[0.08]'
                                : 'hover:bg-white/[0.04]'
                            }`}
                          >
                            {/* Status dot - blue = published, gray = draft */}
                            <div className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                              task.status === 'published' ? 'bg-blue-400' : 'bg-zinc-500'
                            }`} />
                            {/* Task title */}
                            <span className={`text-sm truncate flex-1 ${
                              isCurrentTask
                                ? 'text-white font-medium' 
                                : 'text-zinc-400 group-hover:text-zinc-200'
                            }`}>
                              {task.title || 'New Procedure'}
                            </span>
                            {/* Kebab menu button */}
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setTaskKebabMenuId(taskKebabMenuId === task.id ? null : task.id);
                              }}
                              className={`p-1 rounded hover:bg-white/[0.1] transition-all ${
                                taskKebabMenuId === task.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                              }`}
                            >
                              <MoreHorizontal size={14} className="text-zinc-500" />
                            </button>
                          </div>
                          
                          {/* Kebab Dropdown Menu - position based on item location */}
                          {taskKebabMenuId === task.id && (
                            <div 
                              ref={taskKebabRef}
                              className={`absolute right-2 w-32 bg-[#1c1c1e] border border-white/10 rounded-lg shadow-xl z-50 py-1 overflow-hidden ${
                                openMenuDownward ? 'top-full mt-1' : 'bottom-full mb-1'
                              }`}
                            >
                              {/* Show Archive if task was run, Delete if never run */}
                              {task.totalAttempts > 0 ? (
                                <button
                                  onClick={() => archiveTask(task.id)}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-zinc-400 hover:bg-white/[0.05] transition-colors"
                                >
                                  <Archive size={12} /> Archive
                                </button>
                              ) : (
                                <button
                                  onClick={() => deleteTask(task.id)}
                                  className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-400 hover:bg-red-500/10 transition-colors"
                                >
                                  <Trash size={12} /> Delete
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
                
                {/* Archived Tasks Section */}
                {tasks.filter(t => t.status === 'archived').length > 0 && (
                  <div className="px-2 mt-2">
                    <button
                      onClick={() => setShowArchivedTasks(!showArchivedTasks)}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-zinc-500 hover:text-zinc-400 hover:bg-white/[0.02] rounded-lg transition-colors"
                    >
                      <Archive size={12} />
                      <span>Archive ({tasks.filter(t => t.status === 'archived').length})</span>
                      <ChevronRight size={12} className={`ml-auto transition-transform ${showArchivedTasks ? 'rotate-90' : ''}`} />
                    </button>
                    
                    {/* Archived Tasks List */}
                    {showArchivedTasks && (
                      <div className="mt-1 space-y-px max-h-[200px] overflow-y-auto">
                        {tasks.filter(t => t.status === 'archived').map(task => (
                          <div key={task.id} className="relative group">
                            <div
                              onClick={() => selectTask(task.id)}
                              className="w-full text-left px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-2 cursor-pointer hover:bg-white/[0.04]"
                            >
                              {/* Archived indicator */}
                              <div className="w-1.5 h-1.5 rounded-full flex-shrink-0 bg-zinc-700" />
                              {/* Task title */}
                              <span className="text-sm truncate flex-1 text-zinc-500 group-hover:text-zinc-400">
                                {task.title || 'Archived Procedure'}
                              </span>
                              {/* Restore button */}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  unarchiveTask(task.id);
                                }}
                                className="p-1 rounded hover:bg-white/[0.1] transition-all opacity-0 group-hover:opacity-100"
                                title="Restore task"
                              >
                                <RotateCcw size={12} className="text-zinc-500" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
            </div>
          )}
          
          {/* Collapsed state: show icons for loops and tasks (ONLY in normal mode) */}
          {isSidebarCollapsed && isDashboardMode && (
            <div className="flex-1 flex flex-col items-center py-2 border-t border-white/[0.04] mt-2 gap-1">
              <button
                onClick={() => enterNewLoopMode()}
                className={`p-2.5 rounded-lg transition-colors ${
                  dashboardNav === 'loop' || isNewLoopDrafting
                    ? 'bg-white/[0.08] text-white' 
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                }`}
                title="New Loop"
              >
                <Zap size={16} strokeWidth={1.5} />
              </button>
              <button
                onClick={() => enterNewTaskMode()}
                className={`p-2.5 rounded-lg transition-colors ${
                  dashboardNav === 'task' || isNewTaskDrafting
                    ? 'bg-white/[0.08] text-white' 
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                }`}
                title="New Procedure"
              >
                <BookOpen size={16} strokeWidth={1.5} />
              </button>
            </div>
          )}
          
          {/* Spacer during onboarding to push user menu to bottom */}
          {isOnboardingMode && <div className="flex-1" />}
          
          {/* Bottom Section - User Menu */}
          <div className="border-t border-white/[0.06] relative" ref={userMenuRef}>
            {/* Account Mode Indicator Chip - shows when in account-level section */}
            {accountMode && !isSidebarCollapsed && (
              <button
                onClick={exitAccountMode}
                className="w-full flex items-center gap-2 px-3 py-2 text-[11px] text-zinc-500 hover:text-zinc-400 transition-colors group"
              >
                <X size={12} className="opacity-0 group-hover:opacity-100 transition-opacity" />
                <span className="capitalize">{accountMode}</span>
              </button>
            )}
            
            <button
              onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
              className={`w-full flex items-center gap-3 p-3 hover:bg-white/[0.04] transition-colors ${
                isSidebarCollapsed ? 'justify-center' : ''
              }`}
            >
              <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center flex-shrink-0">
                <User size={14} className="text-zinc-400" />
              </div>
              {!isSidebarCollapsed && (
                <span className="text-sm text-zinc-300 truncate flex-1 text-left">User</span>
              )}
            </button>
            
            {/* User Menu Popover */}
            {isUserMenuOpen && !isSidebarCollapsed && (
              <div className="absolute bottom-full left-2 right-2 mb-2 bg-[#1c1c1e] border border-white/10 rounded-lg shadow-xl z-50 py-1 overflow-hidden">
                {/* Account / Org settings */}
                <button
                  onClick={() => { setIsUserMenuOpen(false); enterAccountMode('billing'); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.06] transition-colors"
                >
                  <CreditCard size={14} /> Billing
                </button>
                <button
                  onClick={() => { setIsUserMenuOpen(false); enterAccountMode('team'); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.06] transition-colors"
                >
                  <Users2 size={14} /> Team
                </button>
                
                <div className="border-t border-white/[0.06] my-1" />
                
                {/* System-level settings */}
                <button
                  onClick={() => { setIsUserMenuOpen(false); enterAccountMode('vault'); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.06] transition-colors"
                >
                  <Lock size={14} /> Vault
                </button>
                <button
                  onClick={() => { setIsUserMenuOpen(false); enterAccountMode('analytics'); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.06] transition-colors"
                >
                  <BarChart3 size={14} /> Analytics
                </button>
                <button
                  onClick={() => { setIsUserMenuOpen(false); enterAccountMode('configuration'); }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.06] transition-colors"
                >
                  <Settings size={14} /> Configuration
                </button>
                
                <div className="border-t border-white/[0.06] my-1" />
                
                {/* Sign out */}
                <button
                  onClick={() => { setIsUserMenuOpen(false); /* sign out */ }}
                  className="w-full flex items-center gap-3 px-3 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.06] transition-colors"
                >
                  <LogOut size={14} /> Sign out
                </button>
              </div>
            )}
          </div>
        </aside>
        
        {/* Delete Confirmation Dialog */}
        {deleteConfirmLoopId && (
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50"
            onClick={() => setDeleteConfirmLoopId(null)}
          >
            <div 
              className="bg-[#1c1c1e] border border-white/10 rounded-xl p-5 w-full max-w-xs shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="text-white font-medium mb-2">Delete loop?</h3>
              <p className="text-zinc-400 text-sm mb-4">This action cannot be undone.</p>
              <div className="flex gap-2 justify-end">
                <button
                  onClick={() => setDeleteConfirmLoopId(null)}
                  className="px-3 py-1.5 text-sm text-zinc-300 hover:bg-white/[0.06] rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={() => deleteLoop(deleteConfirmLoopId)}
                  className="px-3 py-1.5 text-sm text-white bg-red-600 hover:bg-red-500 rounded-lg transition-colors"
                >
                  Delete
                </button>
              </div>
            </div>
          </div>
        )}
        
        {/* ===== SENSITIVE MODE MODAL ===== */}
        {showSensitiveModeModal && (
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowSensitiveModeModal(false);
                setSensitiveModeStep('intro');
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setShowSensitiveModeModal(false);
                setSensitiveModeStep('intro');
              }
            }}
          >
            <div className="bg-[#111113] border border-white/[0.08] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
              {/* Step: Intro */}
              {sensitiveModeStep === 'intro' && (
                <>
                  {/* Header */}
                  <div className="p-6 border-b border-white/[0.06]">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="w-10 h-10 rounded-xl bg-zinc-600/10 flex items-center justify-center">
                        <Shield size={20} className="text-zinc-400" />
                      </div>
                      <div>
                        <h2 className="text-lg font-semibold text-white">Sensitive Mode</h2>
                        <p className="text-xs text-zinc-500">Advanced controls for enterprise</p>
                      </div>
                    </div>
                  </div>
                  
                  {/* Content */}
                  <div className="p-6 space-y-6">
                    {/* What it's for */}
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider mb-2">What it&apos;s for</h3>
                      <p className="text-sm text-zinc-300 leading-relaxed">
                        Sensitive Mode adds explicit policies, step-by-step controls, and audit logs for regulated or high-stakes workflows. Perfect for teams that need oversight, compliance, and accountability.
                      </p>
                    </div>
                    
                    {/* What you get */}
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider mb-3">What you get</h3>
                      <ul className="space-y-2.5">
                        {[
                          { icon: Users, text: 'Role-based permissions (who can run/edit/approve)' },
                          { icon: ShieldCheck, text: 'Hard constraints (read-only vs write, allowed systems)' },
                          { icon: Eye, text: 'Approval gates (human-in-the-loop before risky actions)' },
                          { icon: History, text: 'Replayable audit logs + evidence (screenshots, timeline)' },
                          { icon: Bell, text: 'Alert rules & escalation policies' },
                          { icon: Link2, text: 'Custom connectors / private sources' },
                        ].map((item, idx) => (
                          <li key={idx} className="flex items-start gap-3">
                            <item.icon size={16} className="text-zinc-400 mt-0.5 flex-shrink-0" />
                            <span className="text-sm text-zinc-300">{item.text}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    
                    {/* Best for */}
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-400 uppercase tracking-wider mb-3">Best for</h3>
                      <div className="flex flex-wrap gap-2">
                        {['Finance ops', 'Security incident response', 'Customer escalations', 'Compliance workflows'].map(tag => (
                          <span key={tag} className="px-3 py-1.5 bg-white/[0.04] border border-white/[0.06] rounded-lg text-xs text-zinc-300">
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  
                  {/* Footer */}
                  <div className="p-6 border-t border-white/[0.06] flex items-center justify-end gap-3">
                    <button
                      onClick={() => {
                        setShowSensitiveModeModal(false);
                        setSensitiveModeStep('intro');
                      }}
                      className="px-4 py-2.5 text-sm text-zinc-400 hover:text-white transition-colors"
                    >
                      Not now
                    </button>
                    <button
                      onClick={() => {
                        trackSensitiveModeEvent('sensitive_mode_request_setup_clicked');
                        setSensitiveModeStep('contact');
                      }}
                      className="px-5 py-2.5 bg-zinc-700 hover:bg-zinc-600 text-white rounded-xl text-sm font-semibold transition-colors"
                    >
                      Request custom setup
                    </button>
                  </div>
                </>
              )}
              
              {/* Step: Contact Form */}
              {sensitiveModeStep === 'contact' && (
                <>
                  {/* Header */}
                  <div className="p-6 border-b border-white/[0.06]">
                    <div className="flex items-center gap-3 mb-2">
                      <div className="w-10 h-10 rounded-xl bg-zinc-600/10 flex items-center justify-center">
                        <Building2 size={20} className="text-zinc-400" />
                      </div>
                      <div>
                        <h2 className="text-lg font-semibold text-white">Get Sensitive Mode for your team</h2>
                        <p className="text-xs text-zinc-500">We&apos;ll help you set policies, approvals, and integrations quickly.</p>
                      </div>
                    </div>
          </div>

          {/* Form */}
                  <form 
                    onSubmit={(e) => {
                      e.preventDefault();
                      trackSensitiveModeEvent('sensitive_mode_request_submitted', sensitiveContactForm);
                      setSensitiveModeStep('success');
                    }}
                    className="p-6 space-y-4"
                  >
                    {/* Email */}
            <div>
                      <label className="block text-xs font-medium text-zinc-400 mb-1.5">Work email *</label>
              <div className="relative">
                        <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600" />
                <input
                  type="email"
                  required
                          value={sensitiveContactForm.email}
                          onChange={(e) => setSensitiveContactForm(prev => ({ ...prev, email: e.target.value }))}
                          placeholder="you@company.com"
                          className="w-full bg-white/[0.02] border border-white/[0.08] rounded-xl pl-10 pr-4 py-3 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-600/50 transition-colors"
                />
              </div>
            </div>

                    {/* Company */}
            <div>
                      <label className="block text-xs font-medium text-zinc-400 mb-1.5">Company</label>
              <div className="relative">
                        <Building2 size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600" />
                <input
                          type="text"
                          value={sensitiveContactForm.company}
                          onChange={(e) => setSensitiveContactForm(prev => ({ ...prev, company: e.target.value }))}
                          placeholder="Acme Inc."
                          className="w-full bg-white/[0.02] border border-white/[0.08] rounded-xl pl-10 pr-4 py-3 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-600/50 transition-colors"
                        />
                      </div>
                    </div>
                    
                    {/* Use case */}
                    <div>
                      <label className="block text-xs font-medium text-zinc-400 mb-1.5">What are you trying to automate?</label>
                      <textarea
                        value={sensitiveContactForm.useCase}
                        onChange={(e) => setSensitiveContactForm(prev => ({ ...prev, useCase: e.target.value }))}
                        placeholder="e.g., Automate compliance checks across customer data systems..."
                        rows={3}
                        className="w-full bg-white/[0.02] border border-white/[0.08] rounded-xl px-4 py-3 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-600/50 transition-colors resize-none"
                      />
                    </div>
                    
                    {/* Systems */}
                    <div>
                      <label className="block text-xs font-medium text-zinc-400 mb-1.5">Systems involved</label>
                      <input
                        type="text"
                        value={sensitiveContactForm.systems}
                        onChange={(e) => setSensitiveContactForm(prev => ({ ...prev, systems: e.target.value }))}
                        placeholder="e.g., Salesforce, Slack, internal databases..."
                        className="w-full bg-white/[0.02] border border-white/[0.08] rounded-xl px-4 py-3 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-600/50 transition-colors"
                      />
                    </div>
                  </form>
                  
                  {/* Footer */}
                  <div className="p-6 border-t border-white/[0.06] flex items-center justify-between">
                <button
                      onClick={() => setSensitiveModeStep('intro')}
                      className="px-4 py-2.5 text-sm text-zinc-400 hover:text-white transition-colors"
                    >
                      ← Back
            </button>
                    <button
                      onClick={() => {
                        if (sensitiveContactForm.email) {
                          trackSensitiveModeEvent('sensitive_mode_request_submitted', sensitiveContactForm);
                          setSensitiveModeStep('success');
                        }
                      }}
                      disabled={!sensitiveContactForm.email}
                      className="px-5 py-2.5 bg-zinc-700 hover:bg-zinc-600 disabled:bg-zinc-700 disabled:cursor-not-allowed text-white rounded-xl text-sm font-semibold transition-colors"
                    >
                      Submit request
                    </button>
                  </div>
                </>
              )}
              
              {/* Step: Success */}
              {sensitiveModeStep === 'success' && (
                <div className="p-8 text-center">
                  <div className="w-16 h-16 rounded-2xl bg-green-500/10 flex items-center justify-center mx-auto mb-4">
                    <CheckCircle size={32} className="text-green-400" />
                  </div>
                  <h2 className="text-xl font-semibold text-white mb-2">Request received!</h2>
                  <p className="text-sm text-zinc-400 mb-6">We&apos;ll reach out soon to help you configure Sensitive Mode for your team.</p>
            <button
                    onClick={() => {
                      setShowSensitiveModeModal(false);
                      setSensitiveModeStep('intro');
                      setSensitiveContactForm({ email: '', company: '', useCase: '', systems: '' });
                    }}
                    className="px-6 py-2.5 bg-white/[0.06] hover:bg-white/[0.1] text-white rounded-xl text-sm font-medium transition-colors"
                  >
                    Done
                </button>
              </div>
              )}
            </div>
          </div>
        )}
        
        {/* ===== SENSITIVE MODE LEARN MORE PANEL ===== */}
        {showSensitiveModeLearnMore && (
          <div 
            className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-end z-50"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowSensitiveModeLearnMore(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setShowSensitiveModeLearnMore(false);
              }
            }}
          >
            <div className="bg-[#111113] border-l border-white/[0.08] w-full max-w-md h-full shadow-2xl overflow-y-auto">
              {/* Header */}
              <div className="sticky top-0 bg-[#111113] p-6 border-b border-white/[0.06] flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-zinc-600/10 flex items-center justify-center">
                    <Shield size={20} className="text-zinc-400" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-white">Sensitive Mode</h2>
                    <p className="text-xs text-zinc-500">Advanced controls for high-stakes workflows</p>
                  </div>
                </div>
                <button
                  onClick={() => setShowSensitiveModeLearnMore(false)}
                  className="p-2 hover:bg-white/[0.06] rounded-lg transition-colors"
                >
                  <X size={16} className="text-zinc-400" />
                </button>
            </div>

              {/* Content */}
              <div className="p-6 space-y-6">
                {/* Description */}
                <p className="text-sm text-zinc-300 leading-relaxed">
                  Sensitive Mode is an enterprise-grade control layer that adds policies, permissions, and audit trails to your agent workflows. It&apos;s designed for teams handling regulated, sensitive, or high-stakes operations.
                </p>
                
                {/* Includes */}
                <div>
                  <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-3">Includes</h3>
                  <ul className="space-y-2">
                    {[
                      'Role-based permissions',
                      'Hard constraints & guardrails',
                      'Human-in-the-loop approvals',
                      'Full audit logs with screenshots',
                      'Custom alert & escalation rules',
                      'Private source connectors',
                    ].map((item, idx) => (
                      <li key={idx} className="flex items-center gap-2 text-sm text-zinc-400">
                        <Check size={14} className="text-zinc-400" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
                
                {/* When to use */}
                <div>
                  <h3 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-3">When to use</h3>
                  <ul className="space-y-2 text-sm text-zinc-400">
                    <li>• Workflows touching financial data or PII</li>
                    <li>• Operations requiring manager approval</li>
                    <li>• Compliance-sensitive automations</li>
                  </ul>
                </div>
              </div>
              
              {/* Footer */}
              <div className="sticky bottom-0 bg-[#111113] p-6 border-t border-white/[0.06] flex items-center gap-3">
                <button
                  onClick={() => setShowSensitiveModeLearnMore(false)}
                  className="flex-1 px-4 py-2.5 text-sm text-zinc-400 hover:text-white border border-white/[0.08] hover:border-white/[0.15] rounded-xl transition-colors"
                >
                  Close
                </button>
                <button
                  onClick={() => {
                    setShowSensitiveModeLearnMore(false);
                    trackSensitiveModeEvent('sensitive_mode_request_setup_clicked');
                    setSensitiveModeStep('intro');
                    setShowSensitiveModeModal(true);
                    trackSensitiveModeEvent('sensitive_mode_modal_viewed');
                  }}
                  className="flex-1 px-4 py-2.5 bg-zinc-700 hover:bg-zinc-600 text-white rounded-xl text-sm font-semibold transition-colors"
                >
                  Request custom setup
                </button>
              </div>
            </div>
              </div>
            )}

        {/* Main content */}
        <main className="flex-1 overflow-y-auto bg-[#09090b]">
          {/* ===== OPERATIONS ===== */}
          {dashboardNav === 'operations' && (
            <div className="p-10 max-w-7xl">
              {/* Header - Large title with alert indicator */}
              <div className="flex items-start justify-between mb-10">
                <div>
                  <h1 className="text-3xl font-semibold tracking-tight mb-2">Operations</h1>
                  <p className="text-sm text-zinc-500">Active agents and system health.</p>
                </div>
                
                {/* Alert Bell Indicator - replaces Alerts tab */}
            <button
                  onClick={() => setIsAlertsPanelOpen(true)}
                  className="relative p-3 rounded-xl bg-[#18181b] hover:bg-[#27272a] border border-zinc-800 transition-colors group"
                  title="View alerts"
                >
                  <Bell size={18} className={alerts.filter(a => !a.resolved).length > 0 ? 'text-white' : 'text-zinc-500 group-hover:text-zinc-400'} />
                  {alerts.filter(a => !a.resolved).length > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] flex items-center justify-center px-1 bg-zinc-600 text-white text-[10px] font-bold rounded-full border border-zinc-500">
                      {alerts.filter(a => !a.resolved).length}
              </span>
                  )}
            </button>
              </div>
              
              {/* === AGENTS TAB - VM Cards Grid === */}
              {operationsTab === 'agents' && (
                <div className="flex gap-6">
                  {/* Main Grid */}
                  <div className={`flex-1 transition-all duration-300 ${selectedAgentId ? 'max-w-[60%]' : ''}`}>
                    {/* VM Cards Grid */}
                    <div className={`grid gap-6 ${selectedAgentId ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 lg:grid-cols-2 xl:grid-cols-3'}`}>
                      {agents.map((agent, idx) => (
                        <div 
                          key={agent.id}
                          onClick={() => setSelectedAgentId(agent.id)}
                          className={`bg-[#111113] border rounded-xl overflow-hidden transition-colors cursor-pointer ${
                            selectedAgentId === agent.id 
                              ? 'border-zinc-600 bg-[#141416]' 
                              : 'border-zinc-800 hover:border-zinc-700'
                          }`}
                        >
                          {/* Card Header */}
                          <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06]">
                            <div className="flex items-center gap-3">
                              <span className="text-xs text-zinc-500 font-mono">Agent {idx + 1}</span>
                              <span className="text-zinc-600">/</span>
                              <span className="text-sm font-medium text-white">{agent.name}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <div className={`w-1.5 h-1.5 rounded-full ${
                                agent.status === 'running' ? 'bg-emerald-500' :
                                agent.status === 'idle' ? 'bg-zinc-500' :
                                'bg-amber-500'
                              }`} />
                              <span className="text-xs text-zinc-400 capitalize">
                                {agent.status}
              </span>
                            </div>
          </div>

                          {/* VM Preview Area */}
                          <div className="aspect-video bg-zinc-900 relative flex items-center justify-center">
                            <div className="text-center">
                              <Bot size={40} className="mx-auto text-zinc-700 mb-2" />
                              <p className="text-xs text-zinc-600">VM preview</p>
                            </div>
                          </div>
                          
                          {/* Info Row */}
                          <div className="flex items-center justify-between px-4 py-3 border-t border-white/[0.06] bg-[#0e0e10]">
                            <div className="flex items-center gap-4 text-xs text-zinc-500">
                              <span>{agent.tasksCompleted} tasks</span>
                              <span>{agent.services.length} services</span>
                              <span>{agent.credentialCount} creds</span>
                            </div>
                            <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
            <button
                                onClick={() => {
                                  setAgents(prev => prev.map(a => 
                                    a.id === agent.id 
                                      ? { ...a, status: a.status === 'running' ? 'paused' : 'running' } 
                                      : a
                                  ));
                                }}
                                className="p-2 hover:bg-white/[0.06] rounded-lg transition-colors" 
                                aria-label="Pause/Resume agent"
                              >
                                {agent.status === 'running' ? <Pause size={14} className="text-zinc-500" /> : <Play size={14} className="text-zinc-500" />}
            </button>
                              <button className="p-2 hover:bg-white/[0.06] rounded-lg transition-colors" aria-label="Agent settings">
                                <Settings size={14} className="text-zinc-500" />
                              </button>
                              <button 
                                onClick={() => {
                                  setAgents(prev => prev.filter(a => a.id !== agent.id));
                                  if (selectedAgentId === agent.id) setSelectedAgentId(null);
                                }}
                                className="p-2 hover:bg-white/[0.06] rounded-lg transition-colors" 
                                aria-label="Delete agent"
                              >
                                <Trash2 size={14} className="text-zinc-500 hover:text-red-400" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                      
                      {/* Add Agent Card */}
                      <div 
                        onClick={() => {
                          const newAgent: Agent = {
                            id: `agent-${Date.now()}`,
                            name: `Agent ${agents.length + 1}`,
                            status: 'idle',
                            lastActivity: 'Just now',
                            services: [],
                            credentialCount: 0,
                            tasksCompleted: 0,
                            recentRuns: []
                          };
                          setAgents(prev => [...prev, newAgent]);
                        }}
                        className="bg-transparent border border-dashed border-zinc-800 rounded-xl flex flex-col items-center justify-center min-h-[280px] hover:border-zinc-600 hover:bg-zinc-900/50 transition-colors cursor-pointer group"
                      >
                        <div className="w-10 h-10 rounded-lg bg-zinc-800/50 group-hover:bg-zinc-800 flex items-center justify-center mb-3 transition-colors">
                          <Plus size={20} className="text-zinc-500 group-hover:text-zinc-400 transition-colors" />
                        </div>
                        <span className="text-sm text-zinc-500 group-hover:text-zinc-400 transition-colors">Add Agent</span>
                      </div>
                    </div>
          </div>

                  {/* Agent Detail Drawer */}
                  {selectedAgentId && (() => {
                    const agent = agents.find(a => a.id === selectedAgentId);
                    if (!agent) return null;
                    const agentRuns = runs.filter(r => r.agentId === agent.id);
                    
                    return (
                      <div className="w-[400px] bg-[#111113] border border-zinc-800 rounded-xl overflow-hidden flex flex-col">
                        {/* Drawer Header */}
                        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.06]">
                          <div>
                            <h3 className="text-base font-semibold text-white">{agent.name}</h3>
                            <p className="text-xs text-zinc-500 mt-0.5">Last activity: {agent.lastActivity}</p>
                          </div>
            <button
                            onClick={() => setSelectedAgentId(null)}
                            className="p-2 hover:bg-white/[0.06] rounded-lg transition-colors"
                          >
                            <X size={16} className="text-zinc-400" />
                          </button>
                        </div>
                        
                        {/* VM Preview */}
                        <div className="aspect-video bg-gradient-to-br from-zinc-900 to-zinc-950 relative flex items-center justify-center border-b border-white/[0.06]">
                          <div className="text-center">
                            <Bot size={48} className="mx-auto text-zinc-700 mb-3" />
                            <p className="text-xs text-zinc-600">Live VM preview</p>
                          </div>
                          <button className="absolute bottom-3 right-3 flex items-center gap-1.5 px-3 py-1.5 bg-white/[0.06] hover:bg-white/[0.1] rounded-lg text-xs text-zinc-300 transition-colors">
                            <ExternalLink size={12} /> Open VM
                          </button>
                        </div>
                        
                        {/* Details */}
                        <div className="flex-1 overflow-y-auto p-5 space-y-5">
                          {/* Status & Actions */}
                          <div className="flex items-center gap-2">
                            <span className={`flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium bg-zinc-800/50 ${
                              agent.status === 'running' ? 'text-emerald-400' :
                              agent.status === 'idle' ? 'text-zinc-400' :
                              'text-amber-400'
                            }`}>
                              <div className={`w-1.5 h-1.5 rounded-full ${
                                agent.status === 'running' ? 'bg-emerald-500' :
                                agent.status === 'idle' ? 'bg-zinc-500' :
                                'bg-amber-500'
                              }`} />
                              {agent.status.charAt(0).toUpperCase() + agent.status.slice(1)}
              </span>
                            <button 
                              onClick={() => {
                                setAgents(prev => prev.map(a => 
                                  a.id === agent.id 
                                    ? { ...a, status: a.status === 'running' ? 'paused' : 'running' } 
                                    : a
                                ));
                              }}
                              className="px-4 py-2.5 bg-white/[0.06] hover:bg-white/[0.1] rounded-xl text-sm text-white transition-colors"
                            >
                              {agent.status === 'running' ? 'Pause' : 'Resume'}
            </button>
                          </div>
                          
                          {/* Connected Services */}
                          <div>
                            <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-3">Connected Services</h4>
                            {agent.services.length === 0 ? (
                              <p className="text-sm text-zinc-600">No services connected</p>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                {agent.services.map(service => (
                                  <span key={service} className="flex items-center gap-1.5 px-3 py-1.5 bg-white/[0.04] border border-white/[0.06] rounded-lg text-xs text-zinc-300">
                                    {getSourceIcon(service)}
                                    {service}
                                  </span>
                                ))}
                              </div>
                            )}
          </div>

                          {/* Credentials */}
                          <div>
                            <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-3">Credentials Used</h4>
                            <p className="text-sm text-zinc-400">{agent.credentialCount} credential{agent.credentialCount !== 1 ? 's' : ''} from Vault</p>
                          </div>
                          
                          {/* Recent Activity - read-only, no navigation to Runs */}
                          <div>
                            <h4 className="text-xs font-semibold text-zinc-500 uppercase tracking-wider mb-3">Recent Activity</h4>
                            {agentRuns.length === 0 ? (
                              <p className="text-sm text-zinc-600">No recent activity</p>
                            ) : (
                              <div className="space-y-2">
                                {agentRuns.slice(0, 3).map(run => (
                                  <div 
                                    key={run.id}
                                    className="flex items-center justify-between p-3 bg-white/[0.02] rounded-xl"
                                  >
                                    <div>
                                      <p className="text-sm text-white">{run.loopTitle}</p>
                                      <p className="text-xs text-zinc-500">{run.startedAt}</p>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <div className={`w-1.5 h-1.5 rounded-full ${
                                        run.status === 'success' ? 'bg-emerald-500' :
                                        run.status === 'running' ? 'bg-blue-500' :
                                        'bg-red-500'
                                      }`} />
                                      <span className="text-[10px] text-zinc-500">{run.status}</span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

            </div>
          )}
          
          {/* ===== NEW LOOP - Minimal composer ===== */}
          {dashboardNav === 'loop' && isNewLoopDrafting && !activeThreadId && (
            <div className="flex-1 flex flex-col bg-[#0a0a0b] px-6 pt-16">
              <div className="w-full max-w-2xl mx-auto">
                {/* Header - tight spacing */}
                <h1 className="text-xl font-semibold text-white mb-1">New Loop</h1>
                <p className="text-sm text-zinc-500 mb-4">Describe what this loop should do</p>
                
                {/* Composer - hero element */}
                <div className="bg-[#121214] border border-white/10 rounded-xl p-4">
                  <textarea
                    value={newLoopComposerValue}
                    onChange={(e) => {
                      setNewLoopComposerValue(e.target.value);
                      // Auto-resize textarea
                      e.target.style.height = 'auto';
                      e.target.style.height = `${Math.min(e.target.scrollHeight, 300)}px`;
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && newLoopComposerValue.trim()) {
                        e.preventDefault();
                        createLoopFromFirstMessage(newLoopComposerValue);
                      }
                    }}
                    placeholder="e.g., Monitor customer support tickets and escalate urgent issues..."
                    className="w-full bg-transparent border-none outline-none text-base text-white placeholder:text-zinc-500/60 resize-none leading-relaxed"
                    style={{ minHeight: '72px', maxHeight: '300px' }}
                    autoFocus
                  />
                  <div className="flex justify-end mt-3 pt-3 border-t border-white/[0.06]">
                    <button
                      onClick={() => {
                        if (newLoopComposerValue.trim()) {
                          createLoopFromFirstMessage(newLoopComposerValue);
                        }
                      }}
                      disabled={!newLoopComposerValue.trim()}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                        newLoopComposerValue.trim()
                          ? 'bg-white/10 text-white hover:bg-white/15'
                          : 'bg-white/5 text-zinc-600 cursor-not-allowed'
                      }`}
                    >
                      Create <ArrowRight size={14} />
            </button>
                  </div>
                </div>
              </div>
            </div>
          )}
          
          {/* ===== LOOP - Selected Loop Authoring ===== */}
          {dashboardNav === 'loop' && activeThreadId && !isNewLoopDrafting && (
            <div 
              ref={loopsLayoutRef}
              className="h-full w-full"
              style={{ 
                display: 'grid',
                gridTemplateColumns: `${loopsLayoutWidths.chat}px ${GUTTER_SIZE}px 1fr`
              }}
            >
              {/* MAIN - Loop Refinement Chat (Clean, ChatGPT-style) */}
              <div className="flex flex-col bg-[#0a0a0b] overflow-hidden" style={{ minWidth: LOOPS_PANEL_CONSTRAINTS.chat.min }}>
                {/* Loop Header - Minimal, title only - double-click to edit */}
                <div className="p-4 border-b border-white/[0.06]">
                  {isEditingLoopTitle ? (
                    <input
                      autoFocus
                      value={activeThread?.title || ''}
                      onChange={(e) => updateActiveThread({ title: e.target.value || 'New Loop' })}
                      onBlur={() => setIsEditingLoopTitle(false)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === 'Escape') {
                          setIsEditingLoopTitle(false);
                        }
                      }}
                      placeholder="New Loop"
                      className="w-full bg-transparent text-sm font-semibold text-white placeholder:text-zinc-500 outline-none"
                    />
                  ) : (
                    <h2 
                      onDoubleClick={() => setIsEditingLoopTitle(true)}
                      className="text-sm font-semibold text-white cursor-pointer hover:text-zinc-300 transition-colors"
                      title="Double-click to edit"
                    >
                      {activeThread?.title || 'New Loop'}
                    </h2>
                  )}
                </div>

                {/* Chat Messages - Full height, clean */}
                <div 
                  ref={chatContainerRef}
                  onScroll={handleChatScroll}
                  className="flex-1 overflow-y-auto p-4 space-y-4"
                >
                  {chatMessages.length === 0 ? (
                    <div className="flex gap-3">
                      <div className="w-7 h-7 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
                      <div className="text-sm p-3 rounded-xl bg-white/[0.03] rounded-tl-none text-zinc-400 max-w-[80%]">
                        What would you like this loop to do? Describe your goal and I&apos;ll create tasks for you.
                      </div>
                    </div>
                  ) : (
                    chatMessages.map((msg) => {
                      if (msg.type === 'status' && msg.status === 'loading') {
                        return <AgentStatusBubble key={msg.id} label={msg.text || 'Processing...'} />;
                      }
                      if (msg.type === 'plan_update' && msg.planDiff) {
                        // Show a compact task confirmation instead of full plan card
                        const hasAdded = msg.planDiff.stepsAdded?.length > 0 || msg.planDiff.sourcesAdded?.length > 0;
                        return (
                          <div key={msg.id} className="flex gap-3">
                            <div className="w-7 h-7 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
                            <div className="text-sm p-3 rounded-xl bg-white/[0.03] rounded-tl-none text-zinc-300 max-w-[80%]">
                              <div className="flex items-center gap-2 text-green-400 text-xs mb-1">
                                <Check size={12} />
                                <span>{hasAdded ? 'Procedure created' : 'Loop updated'}</span>
                              </div>
                              {msg.planDiff.stepsAdded?.map((item: string, i: number) => (
                                <p key={`step-${i}`} className="text-zinc-400 text-xs">{item}</p>
                              ))}
                              {msg.planDiff.logicChanges?.map((item: string, i: number) => (
                                <p key={`change-${i}`} className="text-zinc-400 text-xs">{item}</p>
                              ))}
                            </div>
                          </div>
                        );
                      }
                      if (msg.role === 'user') {
                        return (
                          <div key={msg.id} className="flex gap-3 flex-row-reverse">
                            <div className="w-7 h-7 rounded-lg bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">U</div>
                            <div className="text-sm p-3 rounded-xl bg-zinc-700/20 border border-zinc-700/30 rounded-tr-none max-w-[80%]">{msg.text}</div>
                          </div>
                        );
                      }
                      return (
                        <div key={msg.id} className="flex gap-3">
                          <div className="w-7 h-7 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
                          <div className="text-sm p-3 rounded-xl bg-white/[0.03] rounded-tl-none text-zinc-300 max-w-[80%]">{msg.text}</div>
                        </div>
                      );
                    })
                  )}
                  <div ref={chatEndRef} />
                </div>
                  
                {/* Composer - Fixed at bottom with resize handle */}
                <div className="flex-shrink-0 border-t border-white/[0.06]">
                  {/* Resize handle */}
                  <div 
                    className={`h-2 flex items-center justify-center cursor-row-resize group transition-colors ${
                      isResizingChatInput ? 'bg-zinc-600/30' : 'hover:bg-white/[0.04]'
                    }`}
                    onMouseDown={handleChatResizeMouseDown}
                  >
                    <div className={`w-8 h-0.5 rounded-full transition-all ${
                      isResizingChatInput ? 'bg-zinc-500' : 'bg-white/[0.1] group-hover:bg-white/[0.2]'
                    }`} />
                  </div>
                  <div className="p-3 pt-1">
                    <form 
                      onSubmit={(e) => {
                        e.preventDefault();
                        const text = composerValue.trim();
                        if (!text) return;
                        if (!loopPlan) {
                          processFirstMessage(text);
                        } else {
                          handleRecalibration(text);
                        }
                        setComposerValue('');
                      }}
                    >
                      <div className="flex items-end gap-2 bg-[#111113] rounded-xl border border-white/[0.08] focus-within:border-zinc-600/50 transition-all">
                        <button type="button" onClick={() => setIsAttachMenuOpen(!isAttachMenuOpen)} className="m-1.5 p-2 hover:bg-white/[0.06] rounded-lg transition-colors flex-shrink-0">
                          <Paperclip size={14} className="text-zinc-500" />
                        </button>
                        <textarea 
                          ref={composerRef}
                          value={composerValue}
                          onChange={(e) => setComposerValue(e.target.value)}
                          rows={1}
                          className="flex-1 bg-transparent py-2.5 pr-2 text-sm text-white placeholder-zinc-500 outline-none resize-none"
                          style={{ height: `${chatInputHeight}px`, minHeight: `${COMPOSER_MIN_HEIGHT}px`, maxHeight: `${COMPOSER_MAX_HEIGHT}px` }}
                          placeholder="Refine the loop or describe changes..."
                          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); }}}
                        />
                        <button type="submit" disabled={!composerValue.trim()} className={`m-1.5 p-2 rounded-lg transition-all flex-shrink-0 ${composerValue.trim() ? 'bg-zinc-700 hover:bg-zinc-600 text-white' : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'}`}>
                          <Send size={12} />
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
          </div>

              {/* Gutter - Resizable divider */}
              <div 
                className={`flex items-center justify-center cursor-col-resize group transition-colors ${
                  activeGutter === 'loop-chat-vm' ? 'bg-zinc-600/30' : 'bg-white/[0.02] hover:bg-white/[0.06]'
                }`}
                onMouseDown={handleLoopGutterMouseDown}
                onDoubleClick={handleLoopGutterDoubleClick}
              >
                <div className={`w-1 h-12 rounded-full transition-all ${
                  activeGutter === 'loop-chat-vm' ? 'bg-zinc-600' : 'bg-white/[0.1] group-hover:bg-white/[0.2] group-hover:h-16'
                }`} />
          </div>

              {/* RIGHT - Steps panel - Always visible */}
              <div ref={loopRightPanelRef} className="flex flex-col bg-[#09090b] overflow-hidden" style={{ minWidth: LOOPS_PANEL_CONSTRAINTS.vm.min }}>
                  {/* Panel Content */}
                  <div className="flex-1 overflow-y-auto">
                      <div>
                        {/* Loop Temporality - When this loop runs */}
                        <div className="p-4 border-b border-white/[0.04]">
                          {/* Deploy/Pause controls + Status */}
                          <div className="flex items-center justify-between mb-4">
                            <div className="flex items-center gap-2">
                              {activeThread?.isDeployed && (
                                <span className={`text-[10px] px-2 py-1 rounded-full ${
                                  activeThread.isPaused 
                                    ? 'bg-zinc-800 text-zinc-400 border border-zinc-700' 
                                    : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                }`}>
                                  {activeThread.isPaused ? 'Paused' : 'Active'}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              {/* High-Consequence Warning - PAC Guardrail */}
                              {consequenceWarning && consequenceWarning.requiresConfirmation && (
                                <div className="flex items-center gap-2">
                                  <span className="text-[9px] text-amber-400 bg-amber-500/10 px-2 py-1 rounded">
                                    ⚠️ Review required
                                  </span>
                                </div>
                              )}
                              {activeThread && !activeThread.isDeployed && (
                                <button
                                  onClick={handleDeployLoop}
                                  disabled={isDeploying || !loopPlan?.steps?.length}
                                  className="flex items-center gap-1.5 px-3 py-1.5 bg-white text-black hover:bg-zinc-200 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg text-xs font-bold transition-colors"
                                >
                                  {isDeploying ? (
                                    <><Loader2 size={12} className="animate-spin" /> Deploying...</>
                                  ) : consequenceWarning?.requiresConfirmation ? (
                                    <><AlertTriangle size={12} /> Confirm Deploy</>
                                  ) : (
                                    <><Zap size={12} /> Deploy</>
                                  )}
                                </button>
                              )}
                              {activeThread?.isDeployed && !activeThread.isPaused && (
                                <button 
                                  onClick={() => updateActiveThread({ isPaused: true })}
                                  className="flex items-center gap-1 px-2 py-1 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50 rounded text-[10px] transition-colors"
                                >
                                  <Pause size={10} /> Pause
                                </button>
                              )}
                              {activeThread?.isDeployed && activeThread.isPaused && (
                                <button 
                                  onClick={() => updateActiveThread({ isPaused: false })}
                                  className="flex items-center gap-1 px-2 py-1 text-emerald-500 hover:text-emerald-400 hover:bg-emerald-500/10 rounded text-[10px] transition-colors"
                                >
                                  <Play size={10} /> Resume
                                </button>
                              )}
                            </div>
                          </div>
                          
                          {/* Temporal Behavior */}
                          <div className="space-y-3">
                            {/* Activation Mode */}
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] text-zinc-500 uppercase tracking-wider">When</span>
                              <div className="flex items-center gap-1.5">
                                {(() => {
                                  const cadence = loopState?.cadence || currentInference?.trigger?.type || 'manual';
                                  const detail = loopState?.schedule || currentInference?.trigger?.detail;
                                  
                                  if (cadence === 'continuous') {
                                    return (
                                      <span className="flex items-center gap-1.5 px-2 py-1 bg-emerald-500/10 text-emerald-400 rounded-md text-[10px]">
                                        <Activity size={10} /> Continuous
                                      </span>
                                    );
                                  }
                                  if (cadence === 'scheduled') {
                                    return (
                                      <span className="flex items-center gap-1.5 px-2 py-1 bg-blue-500/10 text-blue-400 rounded-md text-[10px]">
                                        <Clock size={10} /> {detail || 'Scheduled'}
                                      </span>
                                    );
                                  }
                                  if (cadence === 'event') {
                                    return (
                                      <span className="flex items-center gap-1.5 px-2 py-1 bg-amber-500/10 text-amber-400 rounded-md text-[10px]">
                                        <Zap size={10} /> {detail || 'Event-driven'}
                                      </span>
                                    );
                                  }
                                  return (
                                    <span className="flex items-center gap-1.5 px-2 py-1 bg-zinc-800 text-zinc-400 rounded-md text-[10px]">
                                      <Clock size={10} /> Not set
                                    </span>
                                  );
                                })()}
                              </div>
                            </div>
                            
                            {/* Active Window (if applicable) */}
                            {loopPlan?.config?.timeWindow?.enabled && (
                              <div className="flex items-center justify-between">
                                <span className="text-[10px] text-zinc-500 uppercase tracking-wider">Active</span>
                                <span className="text-[10px] text-zinc-400">
                                  {loopPlan.config.timeWindow.startHour || '9'}:00 - {loopPlan.config.timeWindow.endHour || '17'}:00
                                  {loopPlan.config.timeWindow.timezone && ` (${loopPlan.config.timeWindow.timezone})`}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                        
                        {/* Steps Header */}
                        <div className="px-4 pt-4 pb-2">
                          <div className="flex items-center justify-between">
                            <div>
                              <h4 className="text-sm font-semibold text-white">Steps</h4>
                              <span className="text-[10px] text-zinc-600">
                                {loopPlan?.steps?.length || 0} step{(loopPlan?.steps?.length || 0) !== 1 ? 's' : ''}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* High-Consequence Warning Banner - PAC Guardrail */}
                        {consequenceWarning && consequenceWarning.requiresConfirmation && (
                          <div className="mx-4 mb-2 p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg">
                            <div className="flex items-start gap-3">
                              <AlertTriangle size={16} className="text-amber-400 flex-shrink-0 mt-0.5" />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm text-white mb-1">Review before deploying</p>
                                <p className="text-xs text-zinc-400 mb-2">
                                  This Loop contains high-consequence actions:
                                </p>
                                <ul className="text-xs text-amber-300/80 space-y-0.5 mb-2">
                                  {consequenceWarning.reasons.map((reason, i) => (
                                    <li key={i}>• {reason}</li>
                                  ))}
                                </ul>
                                <p className="text-[10px] text-zinc-500">
                                  Click Deploy again to confirm.
                                </p>
                              </div>
                              <button
                                onClick={() => setConsequenceWarning(null)}
                                className="p-1 text-zinc-500 hover:text-zinc-400"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          </div>
                        )}
                        
                        {/* Surface Requirement Alert - PAC Guardrail */}
                        {surfaceAlert && surfaceAlert.required && (
                          <div className="mx-4 mb-2 p-3 bg-blue-500/10 border border-blue-500/20 rounded-lg">
                            <div className="flex items-start gap-3">
                              <Globe size={16} className="text-blue-400 flex-shrink-0 mt-0.5" />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm text-white mb-1">{surfaceAlert.message}</p>
                                {surfaceAlert.suggestedSurfaces && surfaceAlert.suggestedSurfaces.length > 0 && (
                                  <p className="text-xs text-zinc-400">
                                    Detected: {surfaceAlert.suggestedSurfaces.join(', ')}
                                  </p>
                                )}
                              </div>
                              <button
                                onClick={() => setSurfaceAlert(null)}
                                className="p-1 text-zinc-500 hover:text-zinc-400"
                              >
                                <X size={14} />
                              </button>
                            </div>
                          </div>
                        )}
                        
                        {/* Extraction Suggestion Banner */}
                        {extractionSuggestion && extractionSuggestion.affectedStepIds.length > 0 && (
                          <div className="mx-4 mb-2 p-3 bg-purple-500/10 border border-purple-500/20 rounded-lg">
                            <div className="flex items-start gap-3">
                              <BookOpen size={16} className="text-purple-400 flex-shrink-0 mt-0.5" />
                              <div className="flex-1 min-w-0">
                                <p className="text-sm text-white mb-1">{extractionSuggestion.reason}</p>
                                <p className="text-xs text-zinc-400">
                                  {extractionSuggestion.required 
                                    ? 'Extraction recommended for manageability.'
                                    : 'Want to extract it as a reusable procedure?'}
                                </p>
                              </div>
                              <div className="flex items-center gap-2 flex-shrink-0">
                                <button
                                  onClick={() => {
                                    performExtraction(extractionSuggestion.affectedStepIds, extractionSuggestion.suggestedName);
                                  }}
                                  className="px-3 py-1.5 bg-purple-500/20 text-purple-300 hover:bg-purple-500/30 rounded-lg text-xs font-medium transition-colors"
                                >
                                  Extract
                                </button>
                                {!extractionSuggestion.required && (
                                  <button
                                    onClick={() => setExtractionSuggestion(null)}
                                    className="px-3 py-1.5 text-zinc-500 hover:text-zinc-400 rounded-lg text-xs transition-colors"
                                  >
                                    Keep inline
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        )}
                        
                        {/* Steps List - Simplified, no fold by default */}
                        <div className="p-4 space-y-2">
                          {loopPlan?.steps && loopPlan.steps.length > 0 ? (
                            <>
                              {loopPlan.steps.map((step, idx) => {
                                const stepWithExtras = step as LoopTask;
                                const isEditing = editingStepId === String(step.id);
                                const lineCount = (step.title || '').split('\n').length;
                                const isLongContent = lineCount > 6;
                                const isCollapsed = isLongContent && expandedStepId !== step.id;
                                const isProcedureStep = !!stepWithExtras.procedureRef;
                                const isProcedureExpanded = expandedProcedureStepId === step.id;
                                
                                // Get referenced procedure details if this is a procedure invocation step
                                const referencedProcedure = isProcedureStep 
                                  ? tasks.find(t => t.id === stepWithExtras.procedureRef?.procedureId)
                                  : null;
                                
                                return (
                                  <div 
                                    key={step.id}
                                    data-step-id={step.id}
                                    draggable={!isEditing && !isProcedureExpanded}
                                    onDragStart={(e) => {
                                      if (isEditing || isProcedureExpanded) return;
                                      e.dataTransfer.setData('stepId', String(step.id));
                                      e.dataTransfer.effectAllowed = 'move';
                                    }}
                                    onDragOver={(e) => {
                                      e.preventDefault();
                                      e.dataTransfer.dropEffect = 'move';
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      const draggedId = Number(e.dataTransfer.getData('stepId'));
                                      if (draggedId === step.id) return;
                                      
                                      setLoopPlan(prev => {
                                        if (!prev) return null;
                                        const steps = [...prev.steps];
                                        const draggedIndex = steps.findIndex(s => s.id === draggedId);
                                        const targetIndex = steps.findIndex(s => s.id === step.id);
                                        if (draggedIndex === -1 || targetIndex === -1) return prev;
                                        
                                        const [draggedStep] = steps.splice(draggedIndex, 1);
                                        steps.splice(targetIndex, 0, draggedStep);
                                        return { ...prev, steps };
                                      });
                                    }}
                                    className={`group rounded-lg border transition-all ${
                                      isEditing 
                                        ? 'border-white/[0.15] bg-[#111113]' 
                                        : isProcedureStep
                                          ? 'border-purple-500/20 bg-purple-500/[0.03] hover:border-purple-500/30 hover:bg-purple-500/[0.06]'
                                          : 'border-transparent hover:border-white/[0.06] hover:bg-[#111113]/50'
                                    } ${!isEditing && !isProcedureExpanded ? 'cursor-grab active:cursor-grabbing' : ''}`}
                                  >
                                    <div className="p-3">
                                      {/* PROCEDURE INVOCATION STEP - distinct visual treatment */}
                                      {isProcedureStep ? (
                                        <div>
                                          {/* Step row: number + procedure info + expand toggle */}
                                          <div className="flex items-start gap-3">
                                            {/* Step number with procedure icon */}
                                            <div className="w-5 h-5 rounded bg-purple-500/20 flex items-center justify-center text-purple-400 text-[10px] font-semibold flex-shrink-0 mt-0.5">
                                              {idx + 1}
                                            </div>
                                            
                                            {/* Procedure info */}
                                            <div className="flex-1 min-w-0">
                                              <div className="flex items-center gap-2 mb-1">
                                                <BookOpen size={12} className="text-purple-400 flex-shrink-0" />
                                                <span className="text-sm font-medium text-white">
                                                  {stepWithExtras.procedureRef?.label || referencedProcedure?.title || 'Procedure'}
                                                </span>
                                                <span className="text-[9px] px-1.5 py-0.5 bg-purple-500/20 text-purple-400 rounded">
                                                  Procedure
                                                </span>
                                                {/* Change indicator - shows when procedure modified since last deploy */}
                                                {activeThread?.lastDeployedAt && referencedProcedure && 
                                                  new Date(referencedProcedure.updatedAt) > new Date(activeThread.lastDeployedAt) && (
                                                  <span 
                                                    className="relative flex h-2 w-2" 
                                                    title="Modified since last deploy"
                                                  >
                                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                                                    <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-400"></span>
                                                  </span>
                                                )}
                                              </div>
                                              {(stepWithExtras.procedureRef?.summary || referencedProcedure?.description) && (
                                                <p className="text-xs text-zinc-500 line-clamp-2">
                                                  {stepWithExtras.procedureRef?.summary || referencedProcedure?.description}
                                                </p>
                                              )}
                                            </div>
                                            
                                            {/* Expand/collapse toggle + Edit button */}
                                            <div className="flex items-center gap-1 flex-shrink-0">
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  setExpandedProcedureStepId(isProcedureExpanded ? null : step.id);
                                                }}
                                                className="p-1.5 text-zinc-500 hover:text-purple-400 hover:bg-purple-500/10 rounded transition-colors"
                                                title={isProcedureExpanded ? 'Collapse' : 'Expand procedure'}
                                              >
                                                <ChevronDown size={14} className={`transition-transform ${isProcedureExpanded ? 'rotate-180' : ''}`} />
                                              </button>
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  if (stepWithExtras.procedureRef?.procedureId && activeThreadId) {
                                                    setFocusedProcedureEdit({
                                                      procedureId: stepWithExtras.procedureRef.procedureId,
                                                      fromLoopId: activeThreadId,
                                                      fromStepId: step.id
                                                    });
                                                  }
                                                }}
                                                className="p-1.5 text-zinc-500 hover:text-purple-400 hover:bg-purple-500/10 rounded transition-colors opacity-0 group-hover:opacity-100"
                                                title="Edit procedure"
                                              >
                                                <Edit3 size={12} />
                                              </button>
                                              {/* Delete button */}
                                              <button
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  setLoopPlan(prev => {
                                                    if (!prev) return null;
                                                    return { ...prev, steps: prev.steps.filter(s => s.id !== step.id) };
                                                  });
                                                }}
                                                className="p-1 text-zinc-700 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all"
                                              >
                                                <X size={12} />
                                              </button>
                                            </div>
                                          </div>
                                          
                                          {/* Inline expanded procedure view */}
                                          {isProcedureExpanded && referencedProcedure && (
                                            <div className="mt-3 ml-8 pl-3 border-l-2 border-purple-500/30">
                                              <div className="mb-2 flex items-center justify-between">
                                                <span className="text-[10px] text-zinc-500 uppercase tracking-wide">Procedure steps</span>
                                                <button
                                                  onClick={() => {
                                                    if (stepWithExtras.procedureRef?.procedureId && activeThreadId) {
                                                      setFocusedProcedureEdit({
                                                        procedureId: stepWithExtras.procedureRef.procedureId,
                                                        fromLoopId: activeThreadId,
                                                        fromStepId: step.id
                                                      });
                                                    }
                                                  }}
                                                  className="text-[10px] text-purple-400 hover:text-purple-300 flex items-center gap-1"
                                                >
                                                  <Edit3 size={10} /> Edit procedure
                                                </button>
                                              </div>
                                              {referencedProcedure.procedureSteps.length > 0 ? (
                                                <div className="space-y-1.5">
                                                  {referencedProcedure.procedureSteps.map((procStep, procIdx) => (
                                                    <div key={procStep.id} className="flex items-start gap-2 p-2 bg-zinc-900/50 rounded">
                                                      <span className="text-[9px] text-zinc-600 font-medium mt-0.5">{procIdx + 1}.</span>
                                                      <div className="flex-1 min-w-0">
                                                        <p className="text-xs text-zinc-400 line-clamp-2">{procStep.instructions}</p>
                                                        {procStep.source && (
                                                          <span className="text-[9px] text-zinc-600 mt-0.5 block">{procStep.source}</span>
                                                        )}
                                                      </div>
                                                    </div>
                                                  ))}
                                                </div>
                                              ) : (
                                                <p className="text-xs text-zinc-600 italic">No steps defined</p>
                                              )}
                                            </div>
                                          )}
                                        </div>
                                      ) : (
                                      /* REGULAR STEP - existing rendering */
                                      <div className="flex items-start gap-3">
                                        {/* Step number */}
                                        <div className="w-5 h-5 rounded bg-zinc-800/80 flex items-center justify-center text-zinc-500 text-[10px] font-semibold flex-shrink-0 mt-0.5">
                                          {idx + 1}
                                        </div>
                                        
                                        {/* Step content - single text area, auto-expands up to 6 lines */}
                                        <div className="flex-1 min-w-0">
                                          {/* Step badges - temporal qualifier + emits event + inputs/outputs (only shown when relevant) */}
                                          {!isEditing && (stepWithExtras.temporalQualifier || stepWithExtras.emitsEvent || stepWithExtras.inputs?.length || stepWithExtras.outputs?.length) && (
                                            <div className="flex flex-wrap items-center gap-1.5 mb-2">
                                              {stepWithExtras.temporalQualifier && (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-blue-500/10 text-blue-400 rounded text-[9px]">
                                                  <Clock size={8} />
                                                  {stepWithExtras.temporalQualifier === 'delayed' && 'Delayed'}
                                                  {stepWithExtras.temporalQualifier === 'end-of-day' && 'End of day'}
                                                  {stepWithExtras.temporalQualifier === 'aggregated' && 'Aggregated'}
                                                  {stepWithExtras.temporalQualifier === 'batched' && 'Batched'}
                                                </span>
                                              )}
                                              {stepWithExtras.emitsEvent && (
                                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-amber-500/10 text-amber-400 rounded text-[9px]">
                                                  <Zap size={8} /> Emits: {stepWithExtras.emitsEvent}
                                                </span>
                                              )}
                                              {/* Needs chip (inputs) - natural language, expandable */}
                                              {stepWithExtras.inputs && stepWithExtras.inputs.length > 0 && (
                                                <div className="relative group/needs">
                                                  <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] cursor-default ${
                                                    stepWithExtras.inputs.some(i => i.status === 'missing' || i.status === 'invalid')
                                                      ? 'bg-red-500/10 text-red-400'
                                                      : stepWithExtras.inputs.some(i => i.status === 'ambiguous')
                                                        ? 'bg-yellow-500/10 text-yellow-400'
                                                        : 'bg-zinc-700/50 text-zinc-400'
                                                  }`}>
                                                    <span className="opacity-60">Needs:</span> {stepWithExtras.inputs.slice(0, 2).map(i => i.label).join(', ')}
                                                    {stepWithExtras.inputs.length > 2 && <span className="opacity-60">+{stepWithExtras.inputs.length - 2}</span>}
                                                  </span>
                                                  {/* Expanded tooltip on hover */}
                                                  <div className="absolute left-0 top-full mt-1 w-64 p-2 bg-zinc-900 border border-zinc-700 rounded-lg shadow-xl opacity-0 group-hover/needs:opacity-100 transition-opacity z-20 pointer-events-none group-hover/needs:pointer-events-auto">
                                                    <div className="text-[10px] text-zinc-400 mb-1.5">Required inputs:</div>
                                                    <div className="space-y-1.5">
                                                      {stepWithExtras.inputs.map((input, ii) => (
                                                        <div key={ii} className="flex items-start gap-1.5">
                                                          <span className={`text-[9px] px-1 py-0.5 rounded ${
                                                            input.status === 'missing' ? 'bg-red-500/20 text-red-400' :
                                                            input.status === 'invalid' ? 'bg-red-500/20 text-red-400' :
                                                            input.status === 'ambiguous' ? 'bg-yellow-500/20 text-yellow-400' :
                                                            'bg-emerald-500/20 text-emerald-400'
                                                          }`}>
                                                            {input.status === 'missing' ? '?' : input.status === 'invalid' ? '!' : input.status === 'ambiguous' ? '~' : '✓'}
                                                          </span>
                                                          <div className="flex-1">
                                                            <span className="text-[10px] text-zinc-300">{input.label}</span>
                                                            {input.satisfiability === 'any-of' && input.alternatives && (
                                                              <span className="text-[9px] text-zinc-500 ml-1">(or: {input.alternatives.join(', ')})</span>
                                                            )}
                                                            {input.satisfiability === 'composite' && input.compositeOf && (
                                                              <span className="text-[9px] text-zinc-500 ml-1">(requires: {input.compositeOf.join(' + ')})</span>
                                                            )}
                                                            {input.validationNote && (
                                                              <div className="text-[9px] text-zinc-500 italic">{input.validationNote}</div>
                                                            )}
                                                          </div>
                                                        </div>
                                                      ))}
                                                    </div>
                                                  </div>
                                                </div>
                                              )}
                                              {/* Captures chip (outputs) - natural language, expandable */}
                                              {stepWithExtras.outputs && stepWithExtras.outputs.length > 0 && (
                                                <div className="relative group/captures">
                                                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-500/10 text-emerald-400 rounded text-[9px] cursor-default">
                                                    <span className="opacity-60">Captures:</span> {stepWithExtras.outputs.slice(0, 2).map(o => o.label).join(', ')}
                                                    {stepWithExtras.outputs.length > 2 && <span className="opacity-60">+{stepWithExtras.outputs.length - 2}</span>}
                                                  </span>
                                                  {/* Expanded tooltip on hover */}
                                                  <div className="absolute left-0 top-full mt-1 w-64 p-2 bg-zinc-900 border border-zinc-700 rounded-lg shadow-xl opacity-0 group-hover/captures:opacity-100 transition-opacity z-20 pointer-events-none group-hover/captures:pointer-events-auto">
                                                    <div className="text-[10px] text-zinc-400 mb-1.5">Step outputs:</div>
                                                    <div className="space-y-1.5">
                                                      {stepWithExtras.outputs.map((output, oi) => (
                                                        <div key={oi} className="flex items-start gap-1.5">
                                                          <span className={`text-[9px] px-1 py-0.5 rounded ${
                                                            output.purpose === 'external-comm' ? 'bg-blue-500/20 text-blue-400' :
                                                            output.purpose === 'audit' ? 'bg-purple-500/20 text-purple-400' :
                                                            output.purpose === 'decision' ? 'bg-amber-500/20 text-amber-400' :
                                                            'bg-zinc-700 text-zinc-400'
                                                          }`}>
                                                            {output.purpose === 'external-comm' ? '→' : output.purpose === 'audit' ? '◉' : output.purpose === 'decision' ? '?' : '↓'}
                                                          </span>
                                                          <div className="flex-1">
                                                            <span className="text-[10px] text-zinc-300">{output.label}</span>
                                                            {output.consumedBy && (
                                                              <span className="text-[9px] text-zinc-500 ml-1">→ used by step</span>
                                                            )}
                                                            {output.auditReason && (
                                                              <div className="text-[9px] text-zinc-500 italic">{output.auditReason}</div>
                                                            )}
                                                          </div>
                                                        </div>
                                                      ))}
                                                    </div>
                                                  </div>
                                                </div>
                                              )}
                                            </div>
                                          )}
                                          {isEditing ? (
                                          <div className="space-y-2">
                                            <textarea
                                              autoFocus
                                              value={step.title || ''}
                                              onChange={(e) => {
                                                // Limit to max 1 blank line (2 consecutive newlines)
                                                const value = e.target.value.replace(/\n{3,}/g, '\n\n');
                                                setLoopPlan(prev => {
                                                  if (!prev) return null;
                                                  return {
                                                    ...prev,
                                                    steps: prev.steps.map(s =>
                                                      s.id === step.id ? { ...s, title: value } : s
                                                    )
                                                  };
                                                });
                                              }}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter' && !e.shiftKey) {
                                                  e.preventDefault();
                                                  // Move to URL field
                                                  const urlInput = e.currentTarget.parentElement?.querySelector('input[type="text"]') as HTMLInputElement;
                                                  if (urlInput) urlInput.focus();
                                                }
                                                if (e.key === 'Escape') {
                                                  setEditingStepId(null);
                                                }
                                              }}
                                              onBlur={(e) => {
                                                // Don't clean up if moving to URL input within same step
                                                const relatedTarget = e.relatedTarget as HTMLElement;
                                                if (relatedTarget?.closest?.('[data-step-id]')?.getAttribute('data-step-id') === String(step.id)) {
                  return;
                }
                                                // Clean up empty step
                                                if (!(step.title || '').trim()) {
                                                  setLoopPlan(prev => {
                                                    if (!prev) return null;
                                                    return { ...prev, steps: prev.steps.filter(s => s.id !== step.id) };
                                                  });
                                                }
                                                setEditingStepId(null);
                                              }}
                                              placeholder="Step description..."
                                              className="w-full bg-transparent text-sm text-white placeholder-zinc-600 outline-none resize-none leading-relaxed"
                                              style={{ 
                                                minHeight: '1.5rem',
                                                maxHeight: '9rem', // ~6 lines
                                                height: `${Math.min(6, Math.max(1, lineCount)) * 1.5}rem`
                                              }}
                                            />
                                          <div className="flex items-center gap-2">
                                            <Globe size={12} className="text-zinc-600 flex-shrink-0" />
                                            <input
                                              type="text"
                                              value={stepWithExtras.sourceId || ''}
                                              onChange={(e) => {
                                                const value = e.target.value;
                                                setLoopPlan(prev => {
                                                  if (!prev) return null;
                                                  return {
                                                    ...prev,
                                                    steps: prev.steps.map(s =>
                                                      s.id === step.id 
                                                        ? { 
                                                            ...s, 
                                                            sourceId: value, 
                                                            system: value ? getSourceLabelFromUrl(value) : '' 
                                                          } 
                                                        : s
                                                    )
                                                  };
                                                });
                                              }}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                  e.preventDefault();
                                                  // Only proceed if step has text
                                                  if (!(step.title || '').trim()) {
                                                    return;
                                                  }
                                                  // Move to next step or create new one
                                                  const steps = loopPlan?.steps || [];
                                                  const nextIdx = idx + 1;
                                                  if (nextIdx < steps.length) {
                                                    setEditingStepId(String(steps[nextIdx].id));
                                                  } else {
                                                    const newStepId = Date.now();
                                                    setLoopPlan(prev => {
                                                      if (!prev) return null;
                                                      return {
                                                        ...prev,
                                                        steps: [...prev.steps, { id: newStepId, title: '', system: '', desc: '', sourceId: '' }]
                                                      };
                                                    });
                                                    setEditingStepId(String(newStepId));
                                                  }
                                                }
                                                if (e.key === 'Escape') {
                                                  setEditingStepId(null);
                                                }
                                              }}
                                              onBlur={(e) => {
                                                // Don't clean up if moving within same step
                                                const relatedTarget = e.relatedTarget as HTMLElement;
                                                if (relatedTarget?.closest?.('[data-step-id]')?.getAttribute('data-step-id') === String(step.id)) {
                                                  return;
                                                }
                                                // Clean up empty step
                                                if (!(step.title || '').trim()) {
                                                  setLoopPlan(prev => {
                                                    if (!prev) return null;
                                                    return { ...prev, steps: prev.steps.filter(s => s.id !== step.id) };
                                                  });
                                                }
                                                setEditingStepId(null);
                                              }}
                                              placeholder="Source URL (optional)"
                                              className="flex-1 bg-zinc-900/50 border border-white/[0.06] rounded-lg px-3 py-2 text-xs text-zinc-300 placeholder-zinc-600 outline-none"
                                            />
                                          </div>
                                          </div>
                                          ) : step.title ? (
                                            <p 
                                              onClick={() => setEditingStepId(String(step.id))}
                                              className={`text-sm text-white leading-relaxed cursor-text whitespace-pre-wrap ${
                                                isCollapsed ? 'line-clamp-6' : ''
                                              }`}
                                            >
                                              {step.title}
                                            </p>
                                          ) : (
                                            /* Empty step - just clickable area, no italic text */
                                            <div 
                                              onClick={() => setEditingStepId(String(step.id))}
                                              className="h-6 cursor-text"
                                            />
                                          )}
                                          
                                          {/* Show more for long content */}
                                          {isLongContent && !isEditing && (
                                            <button
                                              onClick={() => setExpandedStepId(isCollapsed ? step.id : null)}
                                              className="mt-1 text-[10px] text-zinc-500 hover:text-zinc-400 transition-colors"
                                            >
                                              {isCollapsed ? 'Show more...' : 'Show less'}
                                            </button>
                                          )}
                                        </div>
                                        
                                        {/* Source badge - hover to see URL */}
                                        {step.system && step.system !== 'Manual' && (
                                          <div className="relative group/source flex-shrink-0">
                                            <span className="text-[10px] text-zinc-500 bg-zinc-800/60 px-2 py-1 rounded cursor-default">
                                              {step.system}
                                            </span>
                                            {/* URL tooltip on hover */}
                                            {stepWithExtras.sourceId && (
                                              <div className="absolute right-0 top-full mt-1 px-2 py-1 bg-zinc-900 border border-zinc-700 rounded text-[10px] text-zinc-400 whitespace-nowrap opacity-0 group-hover/source:opacity-100 transition-opacity z-10">
                                                {stepWithExtras.sourceId}
                                              </div>
                                            )}
                                          </div>
                                        )}
                                        
                                        {/* Delete button - only on hover */}
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setLoopPlan(prev => {
                                              if (!prev) return null;
                                              return { ...prev, steps: prev.steps.filter(s => s.id !== step.id) };
                                            });
                                          }}
                                          className="p-1 text-zinc-700 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all flex-shrink-0"
                                        >
                                          <X size={12} />
                                        </button>
                                      </div>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                              
                              {/* Add step - subtle at bottom */}
                              <button
                                onClick={() => {
                                  const newStepId = Date.now();
                                  setLoopPlan(prev => {
                                    if (!prev) return null;
                                    return {
                                      ...prev,
                                      steps: [...prev.steps, { id: newStepId, title: '', desc: '', sourceId: '', system: '', taskSteps: [] } as LoopTask]
                                    };
                                  });
                                  setEditingStepId(String(newStepId));
                                }}
                                className="w-full py-2 text-[10px] text-zinc-600 hover:text-zinc-400 border border-dashed border-zinc-800/50 hover:border-zinc-700 rounded-lg transition-colors flex items-center justify-center gap-1"
                              >
                                <Plus size={10} />
                                Add step
                              </button>
                            </>
                          ) : (
                            <div className="text-center py-8">
                              <p className="text-zinc-600 text-xs mb-3">Steps will appear here as you describe them in chat</p>
                              <button
                                onClick={() => {
                                  const newStepId = Date.now();
                                  setLoopPlan(prev => {
                                    if (!prev) return null;
                                    return { ...prev, steps: [{ id: newStepId, title: '', desc: '', sourceId: '', system: '', taskSteps: [] } as LoopTask] };
                                  });
                                  setEditingStepId(String(newStepId));
                                }}
                                className="text-[10px] text-zinc-500 hover:text-zinc-400 transition-colors"
                              >
                                or add manually
                              </button>
                            </div>
                          )}
                        </div>
                        
                        {/* Sources sequence - derived from steps */}
                        {(() => {
                          const derived = (loopPlan?.steps || [])
                            .map((s) => {
                              const stepAny = s as LoopTask;
                              const url = stepAny.sourceId || '';
                              const label = s.system || (url ? getSourceLabelFromUrl(url) : '');
                              if (!label) return null;
                              return { label, url };
                            })
                            .filter(Boolean) as Array<{ label: string; url: string }>;
                          const unique = Array.from(
                            new Map(derived.map(d => [`${d.label}-${d.url}`, d])).values()
                          );
                          if (unique.length === 0) return null;
                          return (
                            <div className="px-4 pb-4">
                              <div className="flex items-center gap-2 flex-wrap">
                                {unique.map((source, idx) => (
                                  <React.Fragment key={`${source.label}-${idx}`}>
                                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-800/50 border border-zinc-700/50 rounded-lg text-xs text-zinc-300">
                                      {getSourceIcon(source.label)}
                                      <span>{source.label}</span>
                                    </div>
                                    {idx < unique.length - 1 && (
                                      <ArrowRight size={12} className="text-zinc-700" />
                                    )}
                                  </React.Fragment>
                                ))}
                              </div>
                            </div>
                          );
                        })()}

                        {/* Live view - Always visible, shows agent status based on deployment state */}
                        <div className="border-t border-white/[0.06]">
                          <div className="p-3 flex items-center gap-2 text-zinc-500">
                            <Bot size={12} />
                            <span className="text-[10px] font-medium uppercase tracking-wider">Live view</span>
                          </div>
                          
                          <div className="px-4 pb-4">
                            {/* Mini VM Window */}
                            <div className="bg-[#111113] rounded-lg border border-white/[0.06] overflow-hidden relative">
                              <div className="h-6 bg-[#0c0c0e] flex items-center px-2 gap-2 border-b border-white/[0.06]">
                                <div className="flex gap-1">
                                  <div className={`w-1.5 h-1.5 rounded-full ${
                                    activeThread?.isDeployed && !activeThread?.isPaused 
                                      ? 'bg-emerald-500' 
                                      : 'bg-zinc-700'
                                  }`}/>
                                  <div className="w-1.5 h-1.5 rounded-full bg-zinc-700"/>
                                  <div className="w-1.5 h-1.5 rounded-full bg-zinc-700"/>
                                </div>
                                <span className="text-[9px] text-zinc-600 font-mono flex-1 text-center">
                                  {loopPlan?.sources?.[0]?.name?.toLowerCase() || 'agent'}.workspace
                                </span>
                              </div>
                              <div className="h-24 flex items-center justify-center bg-zinc-900/50 relative">
                                {/* Status based on deployment state */}
                                {!activeThread?.isDeployed && (
                                  <div className="text-center">
                                    <span className="text-[10px] text-zinc-600 block">Deploy to start</span>
                                  </div>
                                )}
                                {activeThread?.isDeployed && activeThread?.isPaused && (
                                  <div className="absolute inset-0 bg-amber-500/5 flex items-center justify-center">
                                    <div className="text-center">
                                      <Pause size={16} className="text-amber-400/50 mx-auto mb-1" />
                                      <span className="text-[10px] text-amber-400/70">Paused</span>
                                    </div>
                                  </div>
                                )}
                                {activeThread?.isDeployed && !activeThread?.isPaused && (
                                  <div className="text-center">
                                    <div className="flex items-center gap-1.5 text-emerald-400/70">
                                      <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                                      <span className="text-[10px]">Awaiting work</span>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                  </div>
              </div>
            </div>
          )}
          
          {/* ===== VAULT ===== */}
          {dashboardNav === 'vault' && (
            <div className="p-10 max-w-6xl">
              {/* Header */}
              <div className="mb-10">
                <h1 className="text-3xl font-semibold tracking-tight mb-2">Vault</h1>
                <p className="text-sm text-zinc-500">Securely manage sources, credentials, and authentication for your agents.</p>
              </div>
              
              {/* Two Column Layout */}
              <div className="grid grid-cols-5 gap-6">
                {/* Left Column - Sources (3/5) */}
                <div className="col-span-3 space-y-6">
                  {/* Sources Section */}
                  <div className="bg-[#111113] border border-white/[0.06] rounded-2xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-white/[0.04] flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-semibold text-white">Sources</h3>
                        <p className="text-xs text-zinc-500 mt-0.5">Web applications and services your agents access</p>
                      </div>
                      <button className="flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-white bg-white/[0.06] hover:bg-white/[0.1] rounded-lg transition-colors">
                        <Plus size={12} /> Add Source
                      </button>
                    </div>
                    
                    {/* Sources List */}
                    <div className="divide-y divide-white/[0.04]">
                      {/* Source Item - Salesforce */}
                      <div className="p-4 hover:bg-white/[0.02] transition-colors">
                        <div className="flex items-start gap-4">
                          {/* Source Icon */}
                          <div className="w-10 h-10 rounded-xl bg-[#00A1E0]/10 flex items-center justify-center flex-shrink-0">
                            <span className="text-[#00A1E0] text-xs font-bold">SF</span>
                          </div>
                          {/* Source Info */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <h4 className="text-sm font-medium text-white">Salesforce</h4>
                              <span className="px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/10 text-emerald-400 rounded">Connected</span>
                            </div>
                            <p className="text-xs text-zinc-500 truncate mb-2">https://acme.my.salesforce.com</p>
                            {/* Credentials for this source */}
                            <div className="flex flex-wrap gap-2">
                              <div className="flex items-center gap-1.5 px-2 py-1 bg-zinc-800/50 rounded-md">
                                <User size={10} className="text-zinc-500" />
                                <span className="text-[11px] text-zinc-400">ops@acme.com</span>
                              </div>
                              <div className="flex items-center gap-1.5 px-2 py-1 bg-zinc-800/50 rounded-md">
                                <User size={10} className="text-zinc-500" />
                                <span className="text-[11px] text-zinc-400">admin@acme.com</span>
                              </div>
                              <button className="flex items-center gap-1 px-2 py-1 text-[11px] text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50 rounded-md transition-colors">
                                <Plus size={10} /> Add
                              </button>
                            </div>
                          </div>
                          {/* Actions */}
                          <button className="p-1.5 hover:bg-white/[0.06] rounded-lg transition-colors">
                            <MoreHorizontal size={14} className="text-zinc-500" />
                          </button>
                        </div>
                      </div>
                      
                      {/* Source Item - Notion */}
                      <div className="p-4 hover:bg-white/[0.02] transition-colors">
                        <div className="flex items-start gap-4">
                          <div className="w-10 h-10 rounded-xl bg-white/[0.08] flex items-center justify-center flex-shrink-0">
                            <span className="text-white text-xs font-bold">N</span>
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <h4 className="text-sm font-medium text-white">Notion</h4>
                              <span className="px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/10 text-emerald-400 rounded">Connected</span>
                            </div>
                            <p className="text-xs text-zinc-500 truncate mb-2">https://notion.so/acme-workspace</p>
                            <div className="flex flex-wrap gap-2">
                              <div className="flex items-center gap-1.5 px-2 py-1 bg-zinc-800/50 rounded-md">
                                <User size={10} className="text-zinc-500" />
                                <span className="text-[11px] text-zinc-400">team@acme.com</span>
                              </div>
                              <button className="flex items-center gap-1 px-2 py-1 text-[11px] text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50 rounded-md transition-colors">
                                <Plus size={10} /> Add
                              </button>
                            </div>
                          </div>
                          <button className="p-1.5 hover:bg-white/[0.06] rounded-lg transition-colors">
                            <MoreHorizontal size={14} className="text-zinc-500" />
                          </button>
                        </div>
                      </div>
                      
                      {/* Source Item - Slack */}
                      <div className="p-4 hover:bg-white/[0.02] transition-colors">
                        <div className="flex items-start gap-4">
                          <div className="w-10 h-10 rounded-xl bg-[#4A154B]/20 flex items-center justify-center flex-shrink-0">
                            <span className="text-[#E01E5A] text-xs font-bold">S</span>
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <h4 className="text-sm font-medium text-white">Slack</h4>
                              <span className="px-1.5 py-0.5 text-[9px] font-medium bg-amber-500/10 text-amber-400 rounded">MFA Required</span>
                            </div>
                            <p className="text-xs text-zinc-500 truncate mb-2">https://acme.slack.com</p>
                            <div className="flex flex-wrap gap-2">
                              <div className="flex items-center gap-1.5 px-2 py-1 bg-zinc-800/50 rounded-md">
                                <User size={10} className="text-zinc-500" />
                                <span className="text-[11px] text-zinc-400">bot@acme.com</span>
                                <span className="text-[9px] text-amber-400 ml-1">MFA</span>
                              </div>
                              <button className="flex items-center gap-1 px-2 py-1 text-[11px] text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50 rounded-md transition-colors">
                                <Plus size={10} /> Add
                              </button>
                            </div>
                          </div>
                          <button className="p-1.5 hover:bg-white/[0.06] rounded-lg transition-colors">
                            <MoreHorizontal size={14} className="text-zinc-500" />
                          </button>
                        </div>
                      </div>
                      
                      {/* Source Item - Internal CRM (Custom) */}
                      <div className="p-4 hover:bg-white/[0.02] transition-colors">
                        <div className="flex items-start gap-4">
                          <div className="w-10 h-10 rounded-xl bg-zinc-700/30 flex items-center justify-center flex-shrink-0">
                            <Globe size={16} className="text-zinc-400" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1">
                              <h4 className="text-sm font-medium text-white">Internal CRM</h4>
                              <span className="px-1.5 py-0.5 text-[9px] font-medium bg-zinc-500/20 text-zinc-400 rounded">Custom</span>
                            </div>
                            <p className="text-xs text-zinc-500 truncate mb-2">https://crm.internal.acme.com</p>
                            <div className="flex flex-wrap gap-2">
                              <div className="flex items-center gap-1.5 px-2 py-1 bg-zinc-800/50 rounded-md">
                                <User size={10} className="text-zinc-500" />
                                <span className="text-[11px] text-zinc-400">service-account</span>
                              </div>
                              <button className="flex items-center gap-1 px-2 py-1 text-[11px] text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50 rounded-md transition-colors">
                                <Plus size={10} /> Add
                              </button>
                            </div>
                          </div>
                          <button className="p-1.5 hover:bg-white/[0.06] rounded-lg transition-colors">
                            <MoreHorizontal size={14} className="text-zinc-500" />
                          </button>
                        </div>
                      </div>
                    </div>
                    
                    {/* Add Source CTA */}
                    <div className="p-4 border-t border-white/[0.04]">
                      <button className="w-full flex items-center justify-center gap-2 py-3 border border-dashed border-white/[0.08] rounded-xl text-sm text-zinc-500 hover:text-zinc-300 hover:border-white/[0.15] hover:bg-white/[0.02] transition-all">
                        <Plus size={14} />
                        Add another source
                      </button>
                    </div>
                  </div>
                </div>
                
                {/* Right Column - Credentials & MFA (2/5) */}
                <div className="col-span-2 space-y-6">
                  {/* All Credentials Section */}
                  <div className="bg-[#111113] border border-white/[0.06] rounded-2xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-white/[0.04]">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-white">All Credentials</h3>
                        <span className="text-xs text-zinc-500">5 total</span>
                      </div>
                    </div>
                    
                    <div className="p-4 space-y-2 max-h-[280px] overflow-y-auto">
                      {/* Credential Row */}
                      {[
                        { email: 'ops@acme.com', source: 'Salesforce', hasPassword: true, hasMfa: false },
                        { email: 'admin@acme.com', source: 'Salesforce', hasPassword: true, hasMfa: false },
                        { email: 'team@acme.com', source: 'Notion', hasPassword: true, hasMfa: false },
                        { email: 'bot@acme.com', source: 'Slack', hasPassword: true, hasMfa: true },
                        { email: 'service-account', source: 'Internal CRM', hasPassword: true, hasMfa: false },
                      ].map((cred, idx) => (
                        <div key={idx} className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-white/[0.03] transition-colors group">
                          <div className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center flex-shrink-0">
                            <User size={14} className="text-zinc-500" />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-white truncate">{cred.email}</p>
                            <p className="text-[10px] text-zinc-600">{cred.source}</p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {cred.hasPassword && (
                              <div className="w-5 h-5 rounded bg-zinc-800 flex items-center justify-center" title="Password stored">
                                <Lock size={10} className="text-zinc-500" />
                              </div>
                            )}
                            {cred.hasMfa && (
                              <div className="w-5 h-5 rounded bg-amber-500/10 flex items-center justify-center" title="MFA enabled">
                                <Shield size={10} className="text-amber-400" />
                              </div>
                            )}
                          </div>
                          <button className="p-1 opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] rounded transition-all">
                            <MoreHorizontal size={12} className="text-zinc-500" />
                          </button>
                        </div>
                      ))}
                    </div>
                    
                    <div className="p-4 border-t border-white/[0.04]">
                      <button className="w-full flex items-center justify-center gap-2 py-2.5 text-xs font-medium text-zinc-400 hover:text-white hover:bg-white/[0.04] rounded-lg transition-colors">
                        <Plus size={12} /> Add Credential
                      </button>
                    </div>
                  </div>
                  
                  {/* Advanced Auth / MFA Section */}
                  <div className="bg-[#111113] border border-white/[0.06] rounded-2xl overflow-hidden">
                    <div className="px-6 py-4 border-b border-white/[0.04]">
                      <div className="flex items-center gap-2">
                        <Shield size={14} className="text-amber-400" />
                        <h3 className="text-sm font-semibold text-white">Advanced Auth</h3>
                      </div>
                      <p className="text-xs text-zinc-500 mt-1">Configure MFA and password manager integrations</p>
                    </div>
                    
                    <div className="p-4 space-y-4">
                      {/* Password Manager Integration */}
                      <div className="p-4 bg-white/[0.02] border border-white/[0.04] rounded-xl">
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 rounded-lg bg-[#175DDC]/10 flex items-center justify-center flex-shrink-0">
                            <Lock size={16} className="text-[#175DDC]" />
                          </div>
                          <div className="flex-1">
                            <div className="flex items-center justify-between mb-1">
                              <h4 className="text-sm font-medium text-white">Password Manager</h4>
                              <span className="px-1.5 py-0.5 text-[9px] font-medium bg-zinc-500/20 text-zinc-400 rounded">Not Connected</span>
                            </div>
                            <p className="text-xs text-zinc-500 mb-3">Sync credentials from 1Password, Bitwarden, or LastPass</p>
                            <button className="px-3 py-1.5 text-xs font-medium text-white bg-white/[0.06] hover:bg-white/[0.1] rounded-lg transition-colors">
                              Connect
                            </button>
                          </div>
                        </div>
                      </div>
                      
                      {/* MFA Delegation */}
                      <div className="p-4 bg-white/[0.02] border border-white/[0.04] rounded-xl">
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 rounded-lg bg-amber-500/10 flex items-center justify-center flex-shrink-0">
                            <Smartphone size={16} className="text-amber-400" />
                          </div>
                          <div className="flex-1">
                            <div className="flex items-center justify-between mb-1">
                              <h4 className="text-sm font-medium text-white">MFA Delegation</h4>
                              <span className="px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/10 text-emerald-400 rounded">1 Active</span>
                            </div>
                            <p className="text-xs text-zinc-500 mb-3">Let Perspective handle MFA codes for selected credentials</p>
                            
                            {/* Active MFA Delegates */}
                            <div className="space-y-2 mb-3">
                              <div className="flex items-center justify-between p-2 bg-zinc-800/50 rounded-lg">
                                <div className="flex items-center gap-2">
                                  <div className="w-5 h-5 rounded bg-amber-500/10 flex items-center justify-center">
                                    <Key size={10} className="text-amber-400" />
                                  </div>
                                  <span className="text-xs text-zinc-300">bot@acme.com → Slack</span>
                                </div>
                                <span className="text-[10px] text-emerald-400">TOTP</span>
                              </div>
                            </div>
                            
                            <button className="px-3 py-1.5 text-xs font-medium text-white bg-white/[0.06] hover:bg-white/[0.1] rounded-lg transition-colors">
                              Add MFA Secret
                            </button>
                          </div>
                        </div>
                      </div>
                      
                      {/* SSO / SAML */}
                      <div className="p-4 bg-white/[0.02] border border-white/[0.04] rounded-xl">
                        <div className="flex items-start gap-3">
                          <div className="w-9 h-9 rounded-lg bg-purple-500/10 flex items-center justify-center flex-shrink-0">
                            <Users size={16} className="text-purple-400" />
                          </div>
                          <div className="flex-1">
                            <div className="flex items-center justify-between mb-1">
                              <h4 className="text-sm font-medium text-white">SSO / SAML</h4>
                              <span className="px-1.5 py-0.5 text-[9px] font-medium bg-zinc-500/20 text-zinc-400 rounded">Enterprise</span>
                            </div>
                            <p className="text-xs text-zinc-500 mb-3">Configure enterprise single sign-on for agent access</p>
                            <button className="px-3 py-1.5 text-xs font-medium text-zinc-400 border border-zinc-700 hover:border-zinc-600 hover:text-white rounded-lg transition-colors">
                              Contact Sales
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  
                  {/* Security Info */}
                  <div className="bg-zinc-900/50 border border-white/[0.04] rounded-xl p-4">
                    <div className="flex items-start gap-3">
                      <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center flex-shrink-0">
                        <ShieldCheck size={14} className="text-emerald-400" />
                      </div>
                      <div>
                        <p className="text-xs font-medium text-zinc-300 mb-1">End-to-end encrypted</p>
                        <p className="text-[11px] text-zinc-500 leading-relaxed">
                          All credentials are encrypted at rest using AES-256. Perspective never stores plain-text passwords.
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
          
          {/* ===== ANALYTICS ===== */}
          {dashboardNav === 'analytics' && (
            <div className="p-10 max-w-6xl">
              {/* Header */}
              <div className="flex items-center justify-between mb-8">
                <div>
                  <h1 className="text-3xl font-semibold tracking-tight mb-2">Analytics</h1>
                  <p className="text-sm text-zinc-500">Track your agent performance and task metrics.</p>
                </div>
                <button className="flex items-center gap-2 px-4 py-2 text-sm text-zinc-400 hover:text-white border border-white/[0.06] hover:border-white/[0.1] rounded-lg transition-colors">
                  <RotateCcw size={14} /> Refresh
                </button>
              </div>
              
              {/* Top Stats Row */}
              <div className="grid grid-cols-4 gap-4 mb-6">
                {/* Total Tasks */}
                <div className="bg-[#111113] border border-white/[0.06] rounded-xl p-5">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs text-zinc-500">Total Procedures</span>
                    <Activity size={14} className="text-zinc-600" />
                  </div>
                  <p className="text-3xl font-semibold text-white mb-2">{agents.reduce((sum, a) => sum + a.tasksCompleted, 0)}</p>
                  <p className="text-xs">
                    <span className="text-zinc-500">{agents.reduce((sum, a) => sum + a.tasksCompleted, 0)} completed</span>
                    <span className="text-zinc-600 mx-1.5">•</span>
                    <span className="text-zinc-500">0 failed</span>
                  </p>
                </div>
                
                {/* Success Rate */}
                <div className="bg-[#111113] border border-white/[0.06] rounded-xl p-5">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs text-zinc-500">Success Rate</span>
                    <CheckCircle size={14} className="text-zinc-600" />
                  </div>
                  <p className="text-3xl font-semibold text-white mb-2">100%</p>
                  <div className="h-1 bg-zinc-800 rounded-full overflow-hidden">
                    <div className="h-full bg-zinc-500 rounded-full" style={{ width: '100%' }} />
                  </div>
                </div>
                
                {/* Avg Duration */}
                <div className="bg-[#111113] border border-white/[0.06] rounded-xl p-5">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs text-zinc-500">Avg. Duration</span>
                    <Clock size={14} className="text-zinc-600" />
                  </div>
                  <p className="text-3xl font-semibold text-white mb-2">&lt; 1s</p>
                  <p className="text-xs text-zinc-500">Per completed task</p>
                </div>
                
                {/* Active Agents */}
                <div className="bg-[#111113] border border-white/[0.06] rounded-xl p-5">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs text-zinc-500">Active Agents</span>
                    <Bot size={14} className="text-zinc-600" />
                  </div>
                  <p className="text-3xl font-semibold text-white mb-2">
                    {agents.filter(a => a.status === 'running').length}
                    <span className="text-lg text-zinc-600 font-normal"> / {agents.length}</span>
                  </p>
                  <p className="text-xs text-zinc-500">Currently running tasks</p>
                </div>
              </div>
              
              {/* Middle Row - 3 Columns */}
              <div className="grid grid-cols-3 gap-4 mb-6">
                {/* Task Status */}
                <div className="bg-[#111113] border border-white/[0.06] rounded-xl p-5">
                  <h3 className="text-sm font-medium text-white mb-4">Procedure Status</h3>
                  <div className="space-y-3">
                    {[
                      { label: 'Completed', count: agents.reduce((sum, a) => sum + a.tasksCompleted, 0), color: 'bg-zinc-400' },
                      { label: 'Running', count: agents.filter(a => a.status === 'running').length, color: 'bg-zinc-500' },
                      { label: 'Pending', count: 0, color: 'bg-zinc-600' },
                      { label: 'Needs Help', count: 0, color: 'bg-zinc-600' },
                      { label: 'Failed', count: 0, color: 'bg-zinc-700' },
                      { label: 'Cancelled', count: 0, color: 'bg-zinc-800' },
                    ].map((item) => (
                      <div key={item.label} className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <div className={`w-2 h-2 rounded-full ${item.color}`} />
                          <span className="text-sm text-zinc-400">{item.label}</span>
                        </div>
                        <span className="text-sm text-zinc-300 font-medium">{item.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
                
                {/* Model Usage */}
                <div className="bg-[#111113] border border-white/[0.06] rounded-xl p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <Settings size={14} className="text-zinc-500" />
                    <h3 className="text-sm font-medium text-white">Model Usage</h3>
                  </div>
                  <div className="flex items-center justify-center h-[140px]">
                    <p className="text-sm text-zinc-600">No model data available</p>
                  </div>
                </div>
                
                {/* Intervention Rate */}
                <div className="bg-[#111113] border border-white/[0.06] rounded-xl p-5">
                  <div className="flex items-center gap-2 mb-4">
                    <AlertTriangle size={14} className="text-zinc-500" />
                    <h3 className="text-sm font-medium text-white">Intervention Rate</h3>
                  </div>
                  <div className="flex flex-col items-center justify-center">
                    {/* Donut Chart */}
                    <div className="relative w-24 h-24 mb-3">
                      <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                        <circle cx="18" cy="18" r="14" fill="none" stroke="#27272a" strokeWidth="4" />
                        <circle cx="18" cy="18" r="14" fill="none" stroke="#3f3f46" strokeWidth="4" strokeDasharray="0 100" />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-xl font-semibold text-white">0%</span>
                        <span className="text-[10px] text-zinc-600">need help</span>
                      </div>
                    </div>
                    <p className="text-xs text-zinc-500">0 of 0 tasks required intervention</p>
                  </div>
                </div>
              </div>
              
              {/* Bottom Row - Activity Chart */}
              <div className="bg-[#111113] border border-white/[0.06] rounded-xl p-5">
                <h3 className="text-sm font-medium text-white mb-6">Procedures Over Last 7 Days</h3>
                <div className="h-48 flex items-end justify-between gap-3 px-2">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day, i) => {
                    const heights = [0, 0, 0, 0, 0, 0, 0]; // All zero for empty state
                    return (
                      <div key={day} className="flex-1 flex flex-col items-center">
                        <div 
                          className="w-full bg-zinc-800/50 rounded-t transition-all hover:bg-zinc-700/50"
                          style={{ height: heights[i] > 0 ? `${heights[i]}%` : '4px' }}
                        />
                        <span className="text-[10px] text-zinc-600 mt-3">{day}</span>
                      </div>
                    );
                  })}
                </div>
                
                {/* Empty state overlay */}
                <div className="flex items-center justify-center py-4 border-t border-white/[0.04] mt-6">
                  <p className="text-xs text-zinc-600">No task activity in the last 7 days</p>
                </div>
              </div>
            </div>
          )}
          
          {/* ===== TASK VIEW ===== */}
          {/* Like Loop Builder: Start with minimal composer, reveal form when task has content */}
          {dashboardNav === 'task' && (
            <div className="h-full w-full flex">
              {/* If creating new task */}
              {(isCreatingTask || isNewTaskDrafting) ? (
                <>
                  {/* ===== INITIAL COMPOSER (when no content yet) ===== */}
                  {!(newTaskForm.title || newTaskForm.procedureSteps.length > 0) ? (
                    <div className="flex-1 flex flex-col bg-[#0a0a0b] px-6 pt-16">
                      <div className="w-full max-w-2xl mx-auto">
                        {/* Header - matches Loop style */}
                        <h1 className="text-xl font-semibold text-white mb-1">New Procedure</h1>
                        <p className="text-sm text-zinc-500 mb-4">Describe what this procedure should accomplish</p>
                        
                        {/* Composer - hero element, matches Loop style */}
                        <div className="bg-[#121214] border border-white/10 rounded-xl p-4">
                          <textarea
                            ref={taskChatInputRef}
                            value={taskChatInput}
                            onChange={(e) => {
                              setTaskChatInput(e.target.value);
                              // Auto-resize textarea
                              e.target.style.height = 'auto';
                              e.target.style.height = `${Math.min(e.target.scrollHeight, 300)}px`;
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey && taskChatInput.trim()) {
                                e.preventDefault();
                                processTaskChatMessage(taskChatInput.trim());
                                setTaskChatInput('');
                              }
                            }}
                            placeholder="e.g., When a customer asks about their payment schedule, look up their account and respond with the next 3 payment dates..."
                            className="w-full bg-transparent border-none outline-none text-base text-white placeholder:text-zinc-500/60 resize-none leading-relaxed"
                            style={{ minHeight: '72px', maxHeight: '300px' }}
                            autoFocus
                          />
                          <div className="flex justify-end mt-3 pt-3 border-t border-white/[0.06]">
                            <button
                              onClick={() => {
                                if (taskChatInput.trim()) {
                                  processTaskChatMessage(taskChatInput.trim());
                                  setTaskChatInput('');
                                }
                              }}
                              disabled={!taskChatInput.trim()}
                              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                                taskChatInput.trim()
                                  ? 'bg-white/10 text-white hover:bg-white/15'
                                  : 'bg-white/5 text-zinc-600 cursor-not-allowed'
                              }`}
                            >
                              Create <ArrowRight size={14} />
            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                  /* ===== SPLIT PANEL (when task has content) - Matches Loop exactly ===== */
                  <div 
                    ref={taskLayoutRef}
                    className="h-full w-full"
                    style={{ 
                      display: 'grid',
                      gridTemplateColumns: `${taskLayoutWidths.chat}px ${GUTTER_SIZE}px 1fr`
                    }}
                  >
                    {/* Chat Panel (Left) - Matches Loop style exactly */}
                    <div ref={taskChatPanelRef} className="flex flex-col bg-[#0a0a0b] overflow-hidden" style={{ minWidth: TASKS_PANEL_CONSTRAINTS.chat.min }}>
                      {/* Task Header - minimal, like Loop - double-click to edit */}
                      <div className="p-4 border-b border-white/[0.06]">
                        {isEditingTaskTitle ? (
                          <input
                            autoFocus
                            value={newTaskForm.title}
                            onChange={(e) => {
                              const nextTitle = e.target.value;
                              setNewTaskForm(prev => ({ ...prev, title: nextTitle }));
                              if (editingTaskId) {
                                setTasks(prev => prev.map(t => 
                                  t.id === editingTaskId ? { ...t, title: nextTitle, updatedAt: new Date().toISOString() } : t
                                ));
                              }
                            }}
                            onBlur={() => setIsEditingTaskTitle(false)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === 'Escape') {
                                setIsEditingTaskTitle(false);
                              }
                            }}
                            placeholder="New Procedure"
                            className="w-full bg-transparent text-sm font-semibold text-white placeholder:text-zinc-500 outline-none"
                          />
                        ) : (
                          <h2 
                            onDoubleClick={() => setIsEditingTaskTitle(true)}
                            className="text-sm font-semibold text-white cursor-pointer hover:text-zinc-300 transition-colors"
                            title="Double-click to edit"
                          >
                            {newTaskForm.title || 'New Procedure'}
                          </h2>
                        )}
                      </div>
                      
                      {/* Chat Messages - Loop style */}
                      <div className="flex-1 overflow-y-auto p-4 space-y-4">
                        {taskChatMessages.length === 0 ? (
                          <div className="flex gap-3">
                            <div className="w-7 h-7 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
                            <div className="text-sm p-3 rounded-xl bg-white/[0.03] rounded-tl-none text-zinc-400 max-w-[80%]">
                              What should this procedure accomplish? Describe the steps and I&apos;ll structure it.
                            </div>
                          </div>
                        ) : (
                          <>
                            {/* Scope Shift Alert - PAC Guardrail */}
                            {scopeShiftAlert && scopeShiftAlert.isShift && (
                              <div className="mx-4 mb-4 p-3 bg-blue-500/10 border border-blue-500/20 rounded-lg">
                                <div className="flex items-start gap-3">
                                  <AlertCircle size={16} className="text-blue-400 flex-shrink-0 mt-0.5" />
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm text-white mb-1">{scopeShiftAlert.message}</p>
                                    <div className="flex items-center gap-2 mt-2">
                                      <button
                                        onClick={() => setScopeShiftAlert(null)}
                                        className="text-xs text-blue-400 hover:text-blue-300"
                                      >
                                        Continue here
                                      </button>
                                      <span className="text-zinc-600">|</span>
                                      <button
                                        onClick={() => {
                                          setScopeShiftAlert(null);
                                          // TODO: Implement create new artifact flow
                                        }}
                                        className="text-xs text-zinc-400 hover:text-zinc-300"
                                      >
                                        Start new procedure
                                      </button>
                                    </div>
                                  </div>
                                  <button
                                    onClick={() => setScopeShiftAlert(null)}
                                    className="p-1 text-zinc-500 hover:text-zinc-400"
                                  >
                                    <X size={14} />
                                  </button>
                                </div>
                              </div>
                            )}
                            {taskChatMessages.map((msg) => {
                            if (msg.type === 'status') {
                              return (
                                <div key={msg.id} className="flex items-center gap-2 text-zinc-500 text-sm">
                                  <div className="w-4 h-4 border-2 border-zinc-600 border-t-transparent rounded-full animate-spin" />
                                  {msg.text}
                                </div>
                              );
                            }
                            if (msg.type === 'task_plan' && msg.taskPlanData) {
                              return (
                                <div key={msg.id} className="flex gap-3">
                                  <div className="w-7 h-7 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
                                  <div className="text-sm p-3 rounded-xl bg-white/[0.03] rounded-tl-none text-zinc-300 max-w-[80%]">
                                    <div className="flex items-center gap-2 text-green-400 text-xs mb-1">
                                      <Check size={12} />
                                      <span>Procedure updated</span>
                                    </div>
                                    {msg.taskPlanData.systems.length > 0 && (
                                      <p className="text-zinc-400 text-xs">{msg.taskPlanData.systems.join(', ')}</p>
                                    )}
                                    <p className="text-zinc-400 text-xs">{msg.taskPlanData.steps.length} steps identified</p>
                                  </div>
                                </div>
                              );
                            }
                            if (msg.role === 'user') {
                              return (
                                <div key={msg.id} className="flex gap-3 flex-row-reverse">
                                  <div className="w-7 h-7 rounded-lg bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">U</div>
                                  <div className="text-sm p-3 rounded-xl bg-zinc-700/20 border border-zinc-700/30 rounded-tr-none max-w-[80%]">{msg.text}</div>
                                </div>
                              );
                            }
                            return (
                              <div key={msg.id} className="flex gap-3">
                                <div className="w-7 h-7 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
                                <div className="text-sm p-3 rounded-xl bg-white/[0.03] rounded-tl-none text-zinc-300 max-w-[80%]">{msg.text}</div>
                              </div>
                            );
                          })}
                          </>
                        )}
                      </div>
                      
                      {/* Chat Input - with resize handle */}
                      <div className="flex-shrink-0 border-t border-white/[0.06]">
                        {/* Resize handle */}
                        <div 
                          className={`h-2 flex items-center justify-center cursor-row-resize group transition-colors ${
                            isResizingChatInput ? 'bg-zinc-600/30' : 'hover:bg-white/[0.04]'
                          }`}
                          onMouseDown={handleChatResizeMouseDown}
                        >
                          <div className={`w-8 h-0.5 rounded-full transition-all ${
                            isResizingChatInput ? 'bg-zinc-500' : 'bg-white/[0.1] group-hover:bg-white/[0.2]'
                          }`} />
                        </div>
                        <div className="p-3 pt-1">
                          <div className="flex items-end gap-2 bg-[#111113] rounded-xl border border-white/[0.08] focus-within:border-zinc-600/50 transition-all">
                            <button type="button" className="m-1.5 p-2 hover:bg-white/[0.06] rounded-lg transition-colors flex-shrink-0">
                              <Paperclip size={14} className="text-zinc-500" />
                            </button>
                            <textarea 
                              value={taskChatInput}
                              onChange={(e) => setTaskChatInput(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  if (taskChatInput.trim()) {
                                    processTaskChatMessage(taskChatInput.trim());
                                    setTaskChatInput('');
                                  }
                                }
                              }}
                              rows={1}
                              className="flex-1 bg-transparent py-2.5 pr-2 text-sm text-white placeholder-zinc-500 outline-none resize-none"
                              style={{ height: `${chatInputHeight}px`, minHeight: `${COMPOSER_MIN_HEIGHT}px`, maxHeight: `${COMPOSER_MAX_HEIGHT}px` }}
                              placeholder="Add steps, change systems, refine details..."
                            />
                            <button
                              onClick={() => {
                                if (taskChatInput.trim()) {
                                  processTaskChatMessage(taskChatInput.trim());
                                  setTaskChatInput('');
                                }
                              }}
                              disabled={!taskChatInput.trim()} 
                              className={`m-1.5 p-2 rounded-lg transition-all flex-shrink-0 ${taskChatInput.trim() ? 'bg-zinc-700 hover:bg-zinc-600 text-white' : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'}`}
                            >
                              <Send size={12} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                    
                    {/* Gutter - Resizable divider */}
                    <div 
                      className={`flex items-center justify-center cursor-col-resize group transition-colors ${
                        activeGutter === 'task-chat-vm' ? 'bg-zinc-600/30' : 'bg-white/[0.02] hover:bg-white/[0.06]'
                      }`}
                      onMouseDown={handleTaskGutterMouseDown}
                      onDoubleClick={handleTaskGutterDoubleClick}
                    >
                      <div className={`w-1 h-12 rounded-full transition-all ${
                        activeGutter === 'task-chat-vm' ? 'bg-zinc-600' : 'bg-white/[0.1] group-hover:bg-white/[0.2] group-hover:h-16'
                      }`} />
                    </div>
                    
                    {/* ===== STEPS PANEL (Right) - Matches Loop UI exactly ===== */}
                    <div ref={taskRightPanelRef} className="flex flex-col bg-[#09090b] overflow-hidden" style={{ minWidth: TASKS_PANEL_CONSTRAINTS.right.min }}>
                      {/* Panel Content */}
                      <div className="flex-1 overflow-y-auto">
                        {/* Task Publish Control - matches Loop's Deploy pattern */}
                        <div className="p-4 border-b border-white/[0.04]">
                          <div className="flex items-center justify-end gap-2">
                            {/* Publish button (when not published) */}
                            {newTaskForm.status !== 'published' && (
                              <button
                                onClick={() => {
                                  if (!newTaskForm.title.trim()) return;
                                  // Auto-save as published
                                  const taskData = {
                                    id: `task-${Date.now()}`,
                                    title: newTaskForm.title.trim(),
                                    description: newTaskForm.description.trim(),
                                    type: newTaskForm.type,
                                    systems: newTaskForm.systems,
                                    procedureSteps: newTaskForm.procedureSteps.filter(s => s.instructions.trim() || s.title?.trim()),
                                    escalationRules: newTaskForm.escalationRules?.trim() || undefined,
                                    status: 'published' as TaskStatus,
                                    createdAt: new Date().toISOString(),
                                    updatedAt: new Date().toISOString(),
                                    totalAttempts: 0,
                                    successfulCompletions: 0,
                                  };
                                  setTasks(prev => [...prev, taskData]);
                                  // Set status to published AND reset creation flags to prevent duplicate auto-save
                                  setNewTaskForm(prev => ({ ...prev, status: 'published' }));
                                  setIsCreatingTask(false);
                                  setIsNewTaskDrafting(false);
                                }}
                                disabled={!newTaskForm.title.trim()}
                                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                                  newTaskForm.title.trim()
                                    ? 'bg-white text-black hover:bg-zinc-200'
                                    : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'
                                }`}
                              >
                                <Zap size={12} /> Publish
                              </button>
                            )}
                            {/* Unpublish button (when published) */}
                            {newTaskForm.status === 'published' && (
                              <button 
                                onClick={() => setNewTaskForm(prev => ({ ...prev, status: 'draft' }))}
                                className="flex items-center gap-1 px-2 py-1 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50 rounded text-[10px] transition-colors"
                              >
                                <Pause size={10} /> Unpublish
                              </button>
                            )}
                            {/* Status badge */}
                            <span className={`text-[10px] px-2 py-1 rounded-full ${
                              newTaskForm.status === 'published' 
                                ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' 
                                : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                            }`}>
                              {newTaskForm.status === 'published' ? 'Published' : 'Draft'}
                            </span>
                          </div>
                        </div>
                        
                        {/* Steps Header - matches Loop exactly */}
                        <div className="px-4 pt-4 pb-2">
                          <div className="flex items-center justify-between">
                            <div>
                              <h4 className="text-sm font-semibold text-white">Steps</h4>
                              <span className="text-[10px] text-zinc-600">
                                {newTaskForm.procedureSteps.length} step{newTaskForm.procedureSteps.length !== 1 ? 's' : ''}
                              </span>
                            </div>
                          </div>
                        </div>
                        
                        {/* Steps List - Simplified like Loop */}
                        <div className="p-4 pt-0 space-y-2">
                          {newTaskForm.procedureSteps.length > 0 ? (
                            <>
                              {newTaskForm.procedureSteps.map((step, idx) => {
                                const isEditing = editingStepId === step.id;
                                const lineCount = (step.title || step.instructions || '').split('\n').length;
                                const isLongContent = lineCount > 6;
                                const isCollapsed = isLongContent && expandedTaskStepId !== step.id;
                                
                                return (
                                  <div 
                                    key={step.id}
                                    data-step-id={step.id}
                                    draggable={!isEditing}
                                    onDragStart={(e) => {
                                      if (isEditing) return;
                                      e.dataTransfer.setData('taskStepId', step.id);
                                      e.dataTransfer.effectAllowed = 'move';
                                    }}
                                    onDragOver={(e) => {
                                      e.preventDefault();
                                      e.dataTransfer.dropEffect = 'move';
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      const draggedId = e.dataTransfer.getData('taskStepId');
                                      if (draggedId === step.id) return;
                                      
                                      setNewTaskForm(prev => {
                                        const steps = [...prev.procedureSteps];
                                        const draggedIndex = steps.findIndex(s => s.id === draggedId);
                                        const targetIndex = steps.findIndex(s => s.id === step.id);
                                        if (draggedIndex === -1 || targetIndex === -1) return prev;
                                        
                                        const [draggedStep] = steps.splice(draggedIndex, 1);
                                        steps.splice(targetIndex, 0, draggedStep);
                                        return { ...prev, procedureSteps: steps };
                });
              }}
                                    className={`group rounded-lg border transition-all ${
                                      isEditing 
                                        ? 'border-white/[0.15] bg-[#111113]' 
                                        : 'border-transparent hover:border-white/[0.06] hover:bg-[#111113]/50'
                                    } ${!isEditing ? 'cursor-grab active:cursor-grabbing' : ''}`}
                                  >
                                    <div className="p-3">
                                      <div className="flex items-start gap-3">
                                        {/* Step number */}
                                        <div className="w-5 h-5 rounded bg-zinc-800/80 flex items-center justify-center text-zinc-500 text-[10px] font-semibold flex-shrink-0 mt-0.5">
                                          {idx + 1}
                                        </div>
                                        
                                        {/* Step content */}
                                        <div className="flex-1 min-w-0">
                                          {isEditing ? (
                                            <div className="space-y-2">
                                              <textarea
                                                autoFocus
                                                value={step.title || step.instructions || ''}
                                                onChange={(e) => {
                                                  // Limit to max 1 blank line (2 consecutive newlines)
                                                  const value = e.target.value.replace(/\n{3,}/g, '\n\n');
                                                  const updated = [...newTaskForm.procedureSteps];
                                                  updated[idx] = { ...updated[idx], title: value, instructions: value };
                                                  setNewTaskForm(prev => ({ ...prev, procedureSteps: updated }));
                                                }}
                                                onKeyDown={(e) => {
                                                  if (e.key === 'Enter' && !e.shiftKey) {
                                                    e.preventDefault();
                                                    // Move to URL field
                                                    const urlInput = e.currentTarget.parentElement?.querySelector('input[type="text"]') as HTMLInputElement;
                                                    if (urlInput) urlInput.focus();
                                                  }
                                                  if (e.key === 'Escape') {
                                                    setEditingStepId(null);
                                                  }
                                                }}
                                                onBlur={(e) => {
                                                  // Don't clean up if moving to URL input within same step
                                                  const relatedTarget = e.relatedTarget as HTMLElement;
                                                  if (relatedTarget?.closest?.('[data-step-id]')?.getAttribute('data-step-id') === step.id) {
                  return;
                }
                                                  // Clean up empty step
                                                  if (!(step.title || step.instructions || '').trim()) {
                                                    setNewTaskForm(prev => ({
                                                      ...prev,
                                                      procedureSteps: prev.procedureSteps.filter((_, i) => i !== idx)
                                                    }));
                                                  }
                                                  setEditingStepId(null);
                                                }}
                                                placeholder="Step description..."
                                                className="w-full bg-transparent text-sm text-white placeholder-zinc-600 outline-none resize-none leading-relaxed"
                                                style={{ 
                                                  minHeight: '1.5rem',
                                                  maxHeight: '9rem',
                                                  height: `${Math.min(6, Math.max(1, lineCount)) * 1.5}rem`
                                                }}
                                              />
                                              <div className="flex items-center gap-2">
                                                <Globe size={12} className="text-zinc-600 flex-shrink-0" />
                                                <input
                                                  type="text"
                                                  value={step.source || ''}
                                                  onChange={(e) => {
                                                    const updated = [...newTaskForm.procedureSteps];
                                                    updated[idx] = { ...updated[idx], source: e.target.value };
                                                    setNewTaskForm(prev => ({ ...prev, procedureSteps: updated }));
                                                  }}
                                                  onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                      e.preventDefault();
                                                      // Only proceed if step has text
                                                      if (!(step.title || step.instructions || '').trim()) {
                                                        return;
                                                      }
                                                      // Move to next step or create new one
                                                      const steps = newTaskForm.procedureSteps;
                                                      const nextIdx = idx + 1;
                                                      if (nextIdx < steps.length) {
                                                        setEditingStepId(steps[nextIdx].id);
                                                      } else {
                                                        const newId = `step-${Date.now()}`;
                                                        setNewTaskForm(prev => ({
                                                          ...prev,
                                                          procedureSteps: [...prev.procedureSteps, { id: newId, title: '', instructions: '', guidance: '', source: '' }]
                                                        }));
                                                        setEditingStepId(newId);
                                                      }
                                                    }
                                                    if (e.key === 'Escape') {
                                                      setEditingStepId(null);
                                                    }
                                                  }}
                                                  onBlur={(e) => {
                                                    // Don't clean up if moving within same step
                                                    const relatedTarget = e.relatedTarget as HTMLElement;
                                                    if (relatedTarget?.closest?.('[data-step-id]')?.getAttribute('data-step-id') === step.id) {
                                                      return;
                                                    }
                                                    // Clean up empty step
                                                    if (!(step.title || step.instructions || '').trim()) {
                                                      setNewTaskForm(prev => ({
                                                        ...prev,
                                                        procedureSteps: prev.procedureSteps.filter((_, i) => i !== idx)
                                                      }));
                                                    }
                                                    setEditingStepId(null);
                                                  }}
                                                  placeholder="Source URL (optional)"
                                                  className="flex-1 bg-zinc-900/50 border border-white/[0.06] rounded-lg px-3 py-2 text-xs text-zinc-300 placeholder-zinc-600 outline-none"
                                                />
                                              </div>
                                            </div>
                                          ) : (step.title || step.instructions) ? (
                                            <p 
                                              onClick={() => setEditingStepId(step.id)}
                                              className={`text-sm text-white leading-relaxed cursor-text whitespace-pre-wrap ${
                                                isCollapsed ? 'line-clamp-6' : ''
                                              }`}
                                            >
                                              {step.title || step.instructions}
                                            </p>
                                          ) : (
                                            <div 
                                              onClick={() => setEditingStepId(step.id)}
                                              className="h-6 cursor-text"
                                            />
                                          )}
                                          
                                          {isLongContent && !isEditing && (
                                            <button
                                              onClick={() => setExpandedTaskStepId(isCollapsed ? step.id : null)}
                                              className="mt-1 text-[10px] text-zinc-500 hover:text-zinc-400 transition-colors"
                                            >
                                              {isCollapsed ? 'Show more...' : 'Show less'}
            </button>
                                          )}
          </div>

                                        {/* Source badge */}
                                        {step.source && (
                                          <div className="relative group/source flex-shrink-0">
                                            <span className="text-[10px] text-zinc-500 bg-zinc-800/60 px-2 py-1 rounded cursor-default">
                                              {getSourceLabelFromUrl(step.source)}
                                            </span>
                                            <div className="absolute right-0 top-full mt-1 px-2 py-1 bg-zinc-900 border border-zinc-700 rounded text-[10px] text-zinc-400 whitespace-nowrap opacity-0 group-hover/source:opacity-100 transition-opacity z-10">
                                              {step.source}
                                            </div>
                                          </div>
                                        )}
                                        
                                        {/* Delete button */}
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setNewTaskForm(prev => ({
                                              ...prev,
                                              procedureSteps: prev.procedureSteps.filter((_, i) => i !== idx)
                                            }));
                                          }}
                                          className="p-1 text-zinc-700 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all flex-shrink-0"
                                        >
                                          <X size={12} />
                                        </button>
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                              
                              {/* Add step - subtle at bottom */}
                              <button
                                onClick={() => {
                                  const newId = `step-${Date.now()}`;
                                  setNewTaskForm(prev => ({
                                    ...prev,
                                    procedureSteps: [...prev.procedureSteps, { id: newId, title: '', instructions: '', guidance: '', source: '' }]
                                  }));
                                  setEditingStepId(newId);
                                }}
                                className="w-full py-2 text-[10px] text-zinc-600 hover:text-zinc-400 border border-dashed border-zinc-800/50 hover:border-zinc-700 rounded-lg transition-colors flex items-center justify-center gap-1"
                              >
                                <Plus size={10} />
                                Add step
                              </button>
                            </>
                          ) : (
                            <div className="text-center py-8">
                              <p className="text-zinc-600 text-xs mb-3">Steps will appear here as you describe them in chat</p>
                              <button
                                onClick={() => {
                                  const newId = `step-${Date.now()}`;
                                  setNewTaskForm(prev => ({
                                    ...prev,
                                    procedureSteps: [{ id: newId, title: '', instructions: '', guidance: '', source: '' }]
                                  }));
                                  setEditingStepId(newId);
                                }}
                                className="text-[10px] text-zinc-500 hover:text-zinc-400 transition-colors"
                              >
                                or add manually
                              </button>
                            </div>
                          )}
                        </div>
                        
                        {/* Sources sequence - derived from steps */}
                        {(() => {
                          const derived = newTaskForm.procedureSteps
                            .map((step) => {
                              if (!step.source) return null;
                              const label = getSourceLabelFromUrl(step.source);
                              return { label, url: step.source };
                            })
                            .filter(Boolean) as Array<{ label: string; url: string }>;
                          const unique = Array.from(
                            new Map(derived.map(d => [`${d.label}-${d.url}`, d])).values()
                          );
                          if (unique.length === 0) return null;
                          return (
                            <div className="px-4 pb-4">
                              <div className="flex items-center gap-2 flex-wrap">
                                {unique.map((source, idx) => (
                                  <React.Fragment key={`${source.label}-${idx}`}>
                                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-800/50 border border-zinc-700/50 rounded-lg text-xs text-zinc-300">
                                      {getSourceIcon(source.label)}
                                      <span>{source.label}</span>
                                    </div>
                                    {idx < unique.length - 1 && (
                                      <ArrowRight size={12} className="text-zinc-700" />
                                    )}
                                  </React.Fragment>
                                ))}
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                      
                      {/* VM Preview - like Loop */}
                      <div className="border-t border-white/[0.04] p-4">
                        <div className="flex items-center gap-2 mb-3">
                          <Monitor size={14} className="text-zinc-500" />
                          <span className="text-xs font-medium text-zinc-400 uppercase tracking-wider">Live View</span>
                        </div>
                        <div className="rounded-lg bg-[#111113] border border-zinc-800 overflow-hidden aspect-video flex flex-col">
                          <div className="flex items-center gap-1.5 px-3 py-2 bg-zinc-900/50 border-b border-zinc-800">
                            <div className="w-2.5 h-2.5 rounded-full bg-red-500/80" />
                            <div className="w-2.5 h-2.5 rounded-full bg-yellow-500/80" />
                            <div className="w-2.5 h-2.5 rounded-full bg-green-500/80" />
                            <span className="ml-2 text-[10px] text-zinc-600">agent.workspace</span>
                          </div>
                          <div className="flex-1 flex flex-col items-center justify-center p-4">
                            <p className="text-xs text-zinc-600 mb-3">Run procedure to see live view</p>
                            <button
                              onClick={() => {/* Run procedure logic */}}
                              className="px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-white text-xs rounded-lg transition-colors"
                            >
                              Run Procedure
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                  )}
                </>
              ) : editingTaskId ? (
                /* Editing existing task - Matches Loop UI exactly */
                <div 
                  ref={taskLayoutRef}
                  className="h-full w-full"
                  style={{ 
                    display: 'grid',
                    gridTemplateColumns: `${taskLayoutWidths.chat}px ${GUTTER_SIZE}px 1fr`
                  }}
                >
                  {/* Chat Panel (Left) - Matches Loop style exactly */}
                  <div ref={taskChatPanelRef} className="flex flex-col bg-[#0a0a0b] overflow-hidden" style={{ minWidth: TASKS_PANEL_CONSTRAINTS.chat.min }}>
                    {/* Task Header - minimal, like Loop - double-click to edit */}
                    <div className="p-4 border-b border-white/[0.06]">
                      {isEditingTaskTitle ? (
                        <input
                          autoFocus
                          value={newTaskForm.title}
                          onChange={(e) => {
                            const nextTitle = e.target.value;
                            setNewTaskForm(prev => ({ ...prev, title: nextTitle }));
                            if (editingTaskId) {
                              setTasks(prev => prev.map(t => 
                                t.id === editingTaskId ? { ...t, title: nextTitle, updatedAt: new Date().toISOString() } : t
                              ));
                            }
                          }}
                          onBlur={() => setIsEditingTaskTitle(false)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === 'Escape') {
                              setIsEditingTaskTitle(false);
                            }
                          }}
                          placeholder="Untitled Task"
                          className="w-full bg-transparent text-sm font-semibold text-white placeholder:text-zinc-500 outline-none"
                        />
                      ) : (
                        <h2 
                          onDoubleClick={() => setIsEditingTaskTitle(true)}
                          className="text-sm font-semibold text-white cursor-pointer hover:text-zinc-300 transition-colors"
                          title="Double-click to edit"
                        >
                          {newTaskForm.title || 'Untitled Task'}
                        </h2>
                      )}
                    </div>
                    
                    {/* Chat Messages - Loop style */}
                    <div className="flex-1 overflow-y-auto p-4 space-y-4">
                      {taskChatMessages.length === 0 ? (
                        <div className="flex gap-3">
                          <div className="w-7 h-7 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
                          <div className="text-sm p-3 rounded-xl bg-white/[0.03] rounded-tl-none text-zinc-400 max-w-[80%]">
                            What would you like to change about this procedure?
                          </div>
                        </div>
                      ) : (
                        taskChatMessages.map((msg) => {
                          if (msg.type === 'status') {
                            return (
                              <div key={msg.id} className="flex items-center gap-2 text-zinc-500 text-sm">
                                <div className="w-4 h-4 border-2 border-zinc-600 border-t-transparent rounded-full animate-spin" />
                                {msg.text}
                              </div>
                            );
                          }
                          if (msg.role === 'user') {
                            return (
                              <div key={msg.id} className="flex gap-3 flex-row-reverse">
                                <div className="w-7 h-7 rounded-lg bg-zinc-700 flex items-center justify-center text-[10px] flex-shrink-0">U</div>
                                <div className="text-sm p-3 rounded-xl bg-zinc-700/20 border border-zinc-700/30 rounded-tr-none max-w-[80%]">{msg.text}</div>
                              </div>
                            );
                          }
                          return (
                            <div key={msg.id} className="flex gap-3">
                              <div className="w-7 h-7 rounded-lg bg-zinc-800 flex items-center justify-center text-[10px] flex-shrink-0">P</div>
                              <div className="text-sm p-3 rounded-xl bg-white/[0.03] rounded-tl-none text-zinc-300 max-w-[80%]">{msg.text}</div>
                            </div>
                          );
                        })
                      )}
                    </div>
                    
                    {/* Chat Input - with resize handle */}
                    <div className="flex-shrink-0 border-t border-white/[0.06]">
                      {/* Resize handle */}
                      <div 
                        className={`h-2 flex items-center justify-center cursor-row-resize group transition-colors ${
                          isResizingChatInput ? 'bg-zinc-600/30' : 'hover:bg-white/[0.04]'
                        }`}
                        onMouseDown={handleChatResizeMouseDown}
                      >
                        <div className={`w-8 h-0.5 rounded-full transition-all ${
                          isResizingChatInput ? 'bg-zinc-500' : 'bg-white/[0.1] group-hover:bg-white/[0.2]'
                        }`} />
                      </div>
                      <div className="p-3 pt-1">
                        <div className="flex items-end gap-2 bg-[#111113] rounded-xl border border-white/[0.08] focus-within:border-zinc-600/50 transition-all">
                          <button type="button" className="m-1.5 p-2 hover:bg-white/[0.06] rounded-lg transition-colors flex-shrink-0">
                            <Paperclip size={14} className="text-zinc-500" />
                          </button>
                          <textarea 
                            value={taskChatInput}
                            onChange={(e) => setTaskChatInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                if (taskChatInput.trim()) {
                                  processTaskChatMessage(taskChatInput.trim());
                                  setTaskChatInput('');
                                }
                              }
                            }}
                            rows={1}
                            className="flex-1 bg-transparent py-2.5 pr-2 text-sm text-white placeholder-zinc-500 outline-none resize-none"
                            style={{ height: `${chatInputHeight}px`, minHeight: `${COMPOSER_MIN_HEIGHT}px`, maxHeight: `${COMPOSER_MAX_HEIGHT}px` }}
                            placeholder="Refine the procedure or describe changes..."
                          />
                          <button 
                            onClick={() => {
                              if (taskChatInput.trim()) {
                                processTaskChatMessage(taskChatInput.trim());
                                setTaskChatInput('');
                              }
                            }}
                            disabled={!taskChatInput.trim()} 
                            className={`m-1.5 p-2 rounded-lg transition-all flex-shrink-0 ${taskChatInput.trim() ? 'bg-zinc-700 hover:bg-zinc-600 text-white' : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'}`}
                          >
                            <Send size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                  
                  {/* Gutter - Resizable divider */}
                  <div 
                    className={`flex items-center justify-center cursor-col-resize group transition-colors ${
                      activeGutter === 'task-chat-vm' ? 'bg-zinc-600/30' : 'bg-white/[0.02] hover:bg-white/[0.06]'
                    }`}
                    onMouseDown={handleTaskGutterMouseDown}
                    onDoubleClick={handleTaskGutterDoubleClick}
                  >
                    <div className={`w-1 h-12 rounded-full transition-all ${
                      activeGutter === 'task-chat-vm' ? 'bg-zinc-600' : 'bg-white/[0.1] group-hover:bg-white/[0.2] group-hover:h-16'
                    }`} />
                  </div>
                  
                  {/* ===== STEPS PANEL (Right) - Matches Loop UI exactly ===== */}
                  <div ref={taskRightPanelRef} className="flex flex-col bg-[#09090b] overflow-hidden" style={{ minWidth: TASKS_PANEL_CONSTRAINTS.right.min }}>
                    {/* Panel Content */}
                    <div className="flex-1 overflow-y-auto">
                      {/* Task Publish Control - matches Loop's Deploy pattern */}
                      <div className="p-4 border-b border-white/[0.04]">
                        <div className="flex items-center justify-end gap-2">
                          {/* Publish button (when not published) */}
                          {newTaskForm.status !== 'published' && (
                            <button
                              onClick={() => {
                                setNewTaskForm(prev => ({ ...prev, status: 'published' }));
                                setTasks(prev => prev.map(t => 
                                  t.id === editingTaskId ? { ...t, status: 'published' as TaskStatus, updatedAt: new Date().toISOString() } : t
                                ));
                              }}
                              disabled={!newTaskForm.title.trim()}
                              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                                newTaskForm.title.trim()
                                  ? 'bg-white text-black hover:bg-zinc-200'
                                  : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'
                              }`}
                            >
                              <Zap size={12} /> Publish
                            </button>
                          )}
                          {/* Unpublish button (when published) */}
                          {newTaskForm.status === 'published' && (
                            <button 
                              onClick={() => {
                                setNewTaskForm(prev => ({ ...prev, status: 'draft' }));
                                setTasks(prev => prev.map(t => 
                                  t.id === editingTaskId ? { ...t, status: 'draft' as TaskStatus, updatedAt: new Date().toISOString() } : t
                                ));
                              }}
                              className="flex items-center gap-1 px-2 py-1 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50 rounded text-[10px] transition-colors"
                            >
                              <Pause size={10} /> Unpublish
                            </button>
                          )}
                          {/* Status badge */}
                          <span className={`text-[10px] px-2 py-1 rounded-full ${
                            newTaskForm.status === 'published' 
                              ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' 
                              : 'bg-zinc-800 text-zinc-400 border border-zinc-700'
                          }`}>
                            {newTaskForm.status === 'published' ? 'Published' : 'Draft'}
                          </span>
                        </div>
                      </div>
                      
                      {/* Steps Header - matches Loop exactly */}
                      <div className="px-4 pt-4 pb-2">
                        <div className="flex items-center justify-between">
                          <div>
                            <h4 className="text-sm font-semibold text-white">Steps</h4>
                            <span className="text-[10px] text-zinc-600">
                              {newTaskForm.procedureSteps.length} step{newTaskForm.procedureSteps.length !== 1 ? 's' : ''}
                            </span>
                          </div>
                        </div>
                      </div>
                      
                      {/* Steps List - Simplified like Loop */}
                      <div className="p-4 pt-0 space-y-2">
                        {newTaskForm.procedureSteps.length > 0 ? (
                          <>
                            {newTaskForm.procedureSteps.map((step, idx) => {
                              const isEditing = editingStepId === step.id;
                              const lineCount = (step.title || step.instructions || '').split('\n').length;
                              const isLongContent = lineCount > 6;
                              const isCollapsed = isLongContent && expandedTaskStepId !== step.id;
                              
                              return (
                                <div 
                                  key={step.id}
                                  data-step-id={step.id}
                                  draggable={!isEditing}
                                  onDragStart={(e) => {
                                    if (isEditing) return;
                                    e.dataTransfer.setData('taskStepId', step.id);
                                    e.dataTransfer.effectAllowed = 'move';
                                  }}
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    e.dataTransfer.dropEffect = 'move';
                                  }}
                                  onDrop={(e) => {
                                    e.preventDefault();
                                    const draggedId = e.dataTransfer.getData('taskStepId');
                                    if (draggedId === step.id) return;
                                    
                                    setNewTaskForm(prev => {
                                      const steps = [...prev.procedureSteps];
                                      const draggedIndex = steps.findIndex(s => s.id === draggedId);
                                      const targetIndex = steps.findIndex(s => s.id === step.id);
                                      if (draggedIndex === -1 || targetIndex === -1) return prev;
                                      
                                      const [draggedStep] = steps.splice(draggedIndex, 1);
                                      steps.splice(targetIndex, 0, draggedStep);
                                      return { ...prev, procedureSteps: steps };
                });
              }}
                                  className={`group rounded-lg border transition-all ${
                                    isEditing 
                                      ? 'border-white/[0.15] bg-[#111113]' 
                                      : 'border-transparent hover:border-white/[0.06] hover:bg-[#111113]/50'
                                  } ${!isEditing ? 'cursor-grab active:cursor-grabbing' : ''}`}
                                >
                                  <div className="p-3">
                                    <div className="flex items-start gap-3">
                                      {/* Step number */}
                                      <div className="w-5 h-5 rounded bg-zinc-800/80 flex items-center justify-center text-zinc-500 text-[10px] font-semibold flex-shrink-0 mt-0.5">
                                        {idx + 1}
                                      </div>
                                      
                                      {/* Step content */}
                                      <div className="flex-1 min-w-0">
                                        {isEditing ? (
                                          <div className="space-y-2">
                                            <textarea
                                              autoFocus
                                              value={step.title || step.instructions || ''}
                                              onChange={(e) => {
                                                // Limit to max 1 blank line (2 consecutive newlines)
                                                const value = e.target.value.replace(/\n{3,}/g, '\n\n');
                                                const updated = [...newTaskForm.procedureSteps];
                                                updated[idx] = { ...updated[idx], title: value, instructions: value };
                                                setNewTaskForm(prev => ({ ...prev, procedureSteps: updated }));
                                              }}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter' && !e.shiftKey) {
                                                  e.preventDefault();
                                                  // Move to URL field
                                                  const urlInput = e.currentTarget.parentElement?.querySelector('input[type="text"]') as HTMLInputElement;
                                                  if (urlInput) urlInput.focus();
                                                }
                                                if (e.key === 'Escape') {
                                                  setEditingStepId(null);
                                                }
                                              }}
                                              onBlur={(e) => {
                                                // Don't clean up if moving to URL input within same step
                                                const relatedTarget = e.relatedTarget as HTMLElement;
                                                if (relatedTarget?.closest?.('[data-step-id]')?.getAttribute('data-step-id') === step.id) {
                                                  return;
                                                }
                                                // Clean up empty step
                                                if (!(step.title || step.instructions || '').trim()) {
                                                  setNewTaskForm(prev => ({
                                                    ...prev,
                                                    procedureSteps: prev.procedureSteps.filter((_, i) => i !== idx)
                                                  }));
                                                }
                                                setEditingStepId(null);
                                              }}
                                              placeholder="Step description..."
                                              className="w-full bg-transparent text-sm text-white placeholder-zinc-600 outline-none resize-none leading-relaxed"
                                              style={{ 
                                                minHeight: '1.5rem',
                                                maxHeight: '9rem',
                                                height: `${Math.min(6, Math.max(1, lineCount)) * 1.5}rem`
                                              }}
                                            />
                                          <div className="flex items-center gap-2">
                                            <Globe size={12} className="text-zinc-600 flex-shrink-0" />
                                            <input
                                              type="text"
                                              value={step.source || ''}
                                              onChange={(e) => {
                                                const updated = [...newTaskForm.procedureSteps];
                                                updated[idx] = { ...updated[idx], source: e.target.value };
                                                setNewTaskForm(prev => ({ ...prev, procedureSteps: updated }));
                                              }}
                                              onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                  e.preventDefault();
                                                  // Only proceed if step has text
                                                  if (!(step.title || step.instructions || '').trim()) {
                                                    return;
                                                  }
                                                  // Move to next step or create new one
                                                  const steps = newTaskForm.procedureSteps;
                                                  const nextIdx = idx + 1;
                                                  if (nextIdx < steps.length) {
                                                    setEditingStepId(steps[nextIdx].id);
                                                  } else {
                                                    const newId = `step-${Date.now()}`;
                                                    setNewTaskForm(prev => ({
                                                      ...prev,
                                                      procedureSteps: [...prev.procedureSteps, { id: newId, title: '', instructions: '', guidance: '', source: '' }]
                                                    }));
                                                    setEditingStepId(newId);
                                                  }
                                                }
                                                if (e.key === 'Escape') {
                                                  setEditingStepId(null);
                                                }
                                              }}
                                              onBlur={(e) => {
                                                // Don't clean up if moving within same step
                                                const relatedTarget = e.relatedTarget as HTMLElement;
                                                if (relatedTarget?.closest?.('[data-step-id]')?.getAttribute('data-step-id') === step.id) {
                                                  return;
                                                }
                                                // Clean up empty step
                                                if (!(step.title || step.instructions || '').trim()) {
                                                  setNewTaskForm(prev => ({
                                                    ...prev,
                                                    procedureSteps: prev.procedureSteps.filter((_, i) => i !== idx)
                                                  }));
                                                }
                                                setEditingStepId(null);
                                              }}
                                              placeholder="Source URL (optional)"
                                              className="flex-1 bg-zinc-900/50 border border-white/[0.06] rounded-lg px-3 py-2 text-xs text-zinc-300 placeholder-zinc-600 outline-none"
                                            />
                                          </div>
                                          </div>
                                        ) : (step.title || step.instructions) ? (
                                          <p 
                                            onClick={() => setEditingStepId(step.id)}
                                            className={`text-sm text-white leading-relaxed cursor-text whitespace-pre-wrap ${
                                              isCollapsed ? 'line-clamp-6' : ''
                                            }`}
                                          >
                                            {step.title || step.instructions}
                                          </p>
                                        ) : (
                                          <div 
                                            onClick={() => setEditingStepId(step.id)}
                                            className="h-6 cursor-text"
                                          />
                                        )}
                                        
                                        {isLongContent && !isEditing && (
                                          <button
                                            onClick={() => setExpandedTaskStepId(isCollapsed ? step.id : null)}
                                            className="mt-1 text-[10px] text-zinc-500 hover:text-zinc-400 transition-colors"
                                          >
                                            {isCollapsed ? 'Show more...' : 'Show less'}
            </button>
                                        )}
          </div>

                                      {/* Source badge */}
                                      {step.source && (
                                        <div className="relative group/source flex-shrink-0">
                                          <span className="text-[10px] text-zinc-500 bg-zinc-800/60 px-2 py-1 rounded cursor-default">
                                            {getSourceLabelFromUrl(step.source)}
                                          </span>
                                          <div className="absolute right-0 top-full mt-1 px-2 py-1 bg-zinc-900 border border-zinc-700 rounded text-[10px] text-zinc-400 whitespace-nowrap opacity-0 group-hover/source:opacity-100 transition-opacity z-10">
                                            {step.source}
                                          </div>
                                        </div>
                                      )}
                                      
                                      {/* Delete button */}
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setNewTaskForm(prev => ({
                                            ...prev,
                                            procedureSteps: prev.procedureSteps.filter((_, i) => i !== idx)
                                          }));
                                        }}
                                        className="p-1 text-zinc-700 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all flex-shrink-0"
                                      >
                                        <X size={12} />
                                      </button>
        </div>
      </div>
    </div>
  );
                            })}
                            
                            {/* Add step - subtle at bottom */}
                            <button
                              onClick={() => {
                                const newId = `step-${Date.now()}`;
                                setNewTaskForm(prev => ({
                                  ...prev,
                                  procedureSteps: [...prev.procedureSteps, { id: newId, title: '', instructions: '', guidance: '', source: '' }]
                                }));
                                setEditingStepId(newId);
                              }}
                              className="w-full py-2 text-[10px] text-zinc-600 hover:text-zinc-400 border border-dashed border-zinc-800/50 hover:border-zinc-700 rounded-lg transition-colors flex items-center justify-center gap-1"
                            >
                              <Plus size={10} />
                              Add step
                            </button>
                          </>
                        ) : (
                          <div className="text-center py-8">
                            <p className="text-zinc-600 text-xs mb-3">Steps will appear here as you describe them in chat</p>
                            <button
                              onClick={() => {
                                const newId = `step-${Date.now()}`;
                                setNewTaskForm(prev => ({
                                  ...prev,
                                  procedureSteps: [{ id: newId, title: '', instructions: '', guidance: '', source: '' }]
                                }));
                                setEditingStepId(newId);
                              }}
                              className="text-[10px] text-zinc-500 hover:text-zinc-400 transition-colors"
                            >
                              or add manually
                            </button>
                          </div>
                        )}
                      </div>
                      
                      {/* Sources sequence - derived from steps */}
                      {(() => {
                        const derived = newTaskForm.procedureSteps
                          .map((step) => {
                            if (!step.source) return null;
                            const label = getSourceLabelFromUrl(step.source);
                            return { label, url: step.source };
                          })
                          .filter(Boolean) as Array<{ label: string; url: string }>;
                        const unique = Array.from(
                          new Map(derived.map(d => [`${d.label}-${d.url}`, d])).values()
                        );
                        if (unique.length === 0) return null;
                        return (
                          <div className="px-4 pb-4">
                            <div className="flex items-center gap-2 flex-wrap">
                              {unique.map((source, idx) => (
                                <React.Fragment key={`${source.label}-${idx}`}>
                                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-zinc-800/50 border border-zinc-700/50 rounded-lg text-xs text-zinc-300">
                                    {getSourceIcon(source.label)}
                                    <span>{source.label}</span>
                                  </div>
                                  {idx < unique.length - 1 && (
                                    <ArrowRight size={12} className="text-zinc-700" />
                                  )}
                                </React.Fragment>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                    
                    {/* VM Preview - like Loop */}
                    <div className="border-t border-white/[0.04] p-4">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <Monitor size={14} className="text-zinc-500" />
                          <span className="text-xs font-medium text-zinc-400 uppercase tracking-wider">Live View</span>
                        </div>
                        <button
                          onClick={() => {
                            setTaskRunState('running');
                            setTimeout(() => setTaskRunState('completed'), 3000);
                          }}
                          disabled={newTaskForm.procedureSteps.length === 0}
                          className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors flex items-center gap-1.5 ${
                            newTaskForm.procedureSteps.length > 0
                              ? 'bg-zinc-800 hover:bg-zinc-700 text-white'
                              : 'bg-zinc-900 text-zinc-700 cursor-not-allowed'
                          }`}
                        >
                          <Play size={12} /> Run Procedure
                        </button>
                      </div>
                      <div className="rounded-lg bg-[#111113] border border-zinc-800 overflow-hidden aspect-video flex flex-col">
                        <div className="flex items-center gap-1.5 px-3 py-2 bg-zinc-900/50 border-b border-zinc-800">
                          <div className="w-2.5 h-2.5 rounded-full bg-red-500/80" />
                          <div className="w-2.5 h-2.5 rounded-full bg-yellow-500/80" />
                          <div className="w-2.5 h-2.5 rounded-full bg-green-500/80" />
                          <span className="ml-2 text-[10px] text-zinc-600">agent.workspace</span>
                        </div>
                        <div className="flex-1 flex items-center justify-center">
                          {taskRunState === 'idle' && (
                            <p className="text-zinc-600 text-xs">Run procedure to see live view</p>
                          )}
                          {taskRunState === 'running' && (
                            <div className="text-center">
                              <Loader2 size={20} className="mx-auto text-blue-400 animate-spin mb-2" />
                              <p className="text-xs text-zinc-400">Running...</p>
                            </div>
                          )}
                          {taskRunState === 'completed' && (
                            <div className="text-center">
                              <CheckCircle size={20} className="mx-auto text-emerald-400 mb-2" />
                              <p className="text-xs text-zinc-400">Completed</p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                /* No task selected - minimal placeholder */
                <div className="flex-1 flex items-center justify-center">
                  <div className="text-center">
                    <p className="text-sm text-zinc-600">Select a procedure or create a new one</p>
                  </div>
                </div>
              )}
            </div>
          )}
          
          {/* ===== CONFIGURATION ===== */}
          {dashboardNav === 'configuration' && (
            <div className="p-10 max-w-5xl">
              {/* Header */}
              <div className="mb-10">
                <h1 className="text-3xl font-semibold tracking-tight mb-2">Configuration</h1>
                <p className="text-sm text-zinc-500">Set up guidelines and rules that guide your agents across all loops and tasks.</p>
              </div>
              
              {/* Guidelines - Primary Section */}
              <div className="mb-8">
                {/* Section Header */}
                <div className="flex items-center justify-between mb-6">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/[0.04] flex items-center justify-center">
                      <BookOpen size={18} className="text-zinc-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-white">Guidelines</h2>
                      <p className="text-xs text-zinc-500">Knowledge and rules that guide agent behavior globally</p>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      const now = new Date().toISOString();
                      const newGuideline: Guideline = {
                        id: `guideline_${Date.now()}`,
                        title: '',
                        category: 'other',
                        content: '',
                        attachments: [],
                        isActive: true,
                        createdAt: now,
                        updatedAt: now
                      };
                      setGuidelinesConfig(prev => ({
                        ...prev,
                        guidelines: [...prev.guidelines, newGuideline],
                        lastUpdated: now
                      }));
                    }}
                    className="flex items-center gap-2 px-4 py-2 bg-white/[0.06] hover:bg-white/[0.1] text-white text-sm font-medium rounded-lg transition-colors"
                  >
                    <Plus size={14} /> Add Guideline
                  </button>
                </div>
                
                {/* Category Quick Filters */}
                <div className="flex items-center gap-2 mb-6 pb-6 border-b border-white/[0.04]">
                  <span className="text-xs text-zinc-500 mr-2">Filter:</span>
                  {[
                    { id: 'all', label: 'All', color: 'bg-zinc-700/50 text-zinc-300' },
                    { id: 'policies', label: 'Policies & Procedures', color: 'bg-zinc-700/50 text-zinc-400' },
                    { id: 'tone', label: 'Communication', color: 'bg-zinc-700/50 text-zinc-400' },
                    { id: 'business', label: 'Business Rules', color: 'bg-zinc-700/50 text-zinc-400' },
                    { id: 'escalation', label: 'Escalation', color: 'bg-zinc-700/50 text-zinc-400' },
                  ].map(cat => (
                    <button
                      key={cat.id}
                      className={`px-3 py-1.5 text-xs rounded-lg transition-colors ${cat.color} hover:bg-zinc-600/50`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                
                {/* Guidelines List or Empty State */}
                {guidelinesConfig.guidelines.length === 0 ? (
                  <div className="bg-[#111113] border border-white/[0.06] rounded-2xl p-8">
                    <div className="text-center max-w-md mx-auto">
                      <div className="w-16 h-16 rounded-2xl bg-white/[0.03] flex items-center justify-center mx-auto mb-4">
                        <BookOpen size={28} className="text-zinc-600" />
                      </div>
                      <h3 className="text-lg font-medium text-white mb-2">No guidelines yet</h3>
                      <p className="text-sm text-zinc-500 mb-6">
                        Guidelines help your agents understand your business context, policies, and communication style.
                      </p>
                      
                      {/* Example Use Cases */}
                      <div className="grid grid-cols-2 gap-3 text-left mb-6">
                        <div className="p-3 bg-white/[0.02] border border-white/[0.04] rounded-xl">
                          <div className="flex items-center gap-2 mb-1.5">
                            <FileText size={12} className="text-zinc-500" />
                            <span className="text-xs font-medium text-zinc-300">Policies & Procedures</span>
                          </div>
                          <p className="text-[11px] text-zinc-500">Loan policies, approval criteria, rate tables, compliance rules</p>
                        </div>
                        <div className="p-3 bg-white/[0.02] border border-white/[0.04] rounded-xl">
                          <div className="flex items-center gap-2 mb-1.5">
                            <MessageSquare size={12} className="text-zinc-500" />
                            <span className="text-xs font-medium text-zinc-300">Communication Style</span>
                          </div>
                          <p className="text-[11px] text-zinc-500">Tone of voice, messaging templates, brand guidelines</p>
                        </div>
                        <div className="p-3 bg-white/[0.02] border border-white/[0.04] rounded-xl">
                          <div className="flex items-center gap-2 mb-1.5">
                            <DollarSign size={12} className="text-zinc-500" />
                            <span className="text-xs font-medium text-zinc-300">Business Rules</span>
                          </div>
                          <p className="text-[11px] text-zinc-500">Pricing logic, discounts, eligibility criteria, calculations</p>
                        </div>
                        <div className="p-3 bg-white/[0.02] border border-white/[0.04] rounded-xl">
                          <div className="flex items-center gap-2 mb-1.5">
                            <AlertTriangle size={12} className="text-zinc-500" />
                            <span className="text-xs font-medium text-zinc-300">Escalation Protocols</span>
                          </div>
                          <p className="text-[11px] text-zinc-500">When to involve humans, exception handling, approval chains</p>
                        </div>
                      </div>
                      
                      <button
                        onClick={() => {
                          const now = new Date().toISOString();
                          const newGuideline: Guideline = {
                            id: `guideline_${Date.now()}`,
                            title: '',
                            category: 'other',
                            content: '',
                            attachments: [],
                            isActive: true,
                            createdAt: now,
                            updatedAt: now
                          };
                          setGuidelinesConfig(prev => ({
                            ...prev,
                            guidelines: [...prev.guidelines, newGuideline],
                            lastUpdated: now
                          }));
                        }}
                        className="flex items-center gap-2 px-5 py-2.5 bg-white/[0.06] hover:bg-white/[0.1] text-white text-sm font-medium rounded-lg transition-colors mx-auto"
                      >
                        <Plus size={14} /> Create Your First Guideline
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {guidelinesConfig.guidelines.map((guideline) => (
                      <div 
                        key={guideline.id}
                        className="bg-[#111113] border border-white/[0.06] rounded-xl overflow-hidden"
                      >
                        {/* Guideline Header */}
                        <div className="flex items-center justify-between px-5 py-3 border-b border-white/[0.04]">
                          <div className="flex items-center gap-3">
                            <select
                              value={guideline.category}
                              onChange={(e) => {
                                setGuidelinesConfig(prev => ({
                                  ...prev,
                                  guidelines: prev.guidelines.map(g =>
                                    g.id === guideline.id 
                                      ? { ...g, category: e.target.value as Guideline['category'], updatedAt: new Date().toISOString() } 
                                      : g
                                  ),
                                  lastUpdated: new Date().toISOString()
                                }));
                              }}
                              className={`text-[10px] uppercase tracking-wider px-2.5 py-1 rounded-md cursor-pointer outline-none border-none ${
                                guideline.category === 'tone' ? 'bg-blue-500/15 text-blue-400' :
                                guideline.category === 'compliance' ? 'bg-amber-500/15 text-amber-400' :
                                guideline.category === 'business' ? 'bg-emerald-500/15 text-emerald-400' :
                                guideline.category === 'escalation' ? 'bg-red-500/15 text-red-400' :
                                'bg-zinc-700/50 text-zinc-400'
                              }`}
                            >
                              <option value="tone">Communication</option>
                              <option value="compliance">Policies</option>
                              <option value="business">Business Rules</option>
                              <option value="escalation">Escalation</option>
                              <option value="other">Other</option>
                            </select>
                            <button
                              onClick={() => {
                                setGuidelinesConfig(prev => ({
                                  ...prev,
                                  guidelines: prev.guidelines.map(g =>
                                    g.id === guideline.id 
                                      ? { ...g, isActive: !g.isActive, updatedAt: new Date().toISOString() } 
                                      : g
                                  ),
                                  lastUpdated: new Date().toISOString()
                                }));
                              }}
                              className={`text-[10px] px-2.5 py-1 rounded-md transition-colors ${
                                guideline.isActive 
                                  ? 'bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20' 
                                  : 'bg-zinc-800 text-zinc-500 hover:bg-zinc-700'
                              }`}
                            >
                              {guideline.isActive ? '● Active' : '○ Inactive'}
                            </button>
                          </div>
                          <button
                            onClick={() => {
                              setGuidelinesConfig(prev => ({
                                ...prev,
                                guidelines: prev.guidelines.filter(g => g.id !== guideline.id),
                                lastUpdated: new Date().toISOString()
                              }));
                            }}
                            className="p-1.5 hover:bg-zinc-800 rounded-lg text-zinc-600 hover:text-red-400 transition-colors"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        
                        {/* Guideline Content */}
                        <div className="p-5 space-y-4">
                          {/* Title */}
                          <input
                            type="text"
                            value={guideline.title}
                            onChange={(e) => {
                              setGuidelinesConfig(prev => ({
                                ...prev,
                                guidelines: prev.guidelines.map(g =>
                                  g.id === guideline.id 
                                    ? { ...g, title: e.target.value, updatedAt: new Date().toISOString() } 
                                    : g
                                ),
                                lastUpdated: new Date().toISOString()
                              }));
                            }}
                            className="text-base text-white bg-transparent border-none outline-none w-full font-medium placeholder:text-zinc-600"
                            placeholder="Guideline title..."
                          />
                          
                          {/* Description */}
                          <textarea
                            value={guideline.content}
                            onChange={(e) => {
                              setGuidelinesConfig(prev => ({
                                ...prev,
                                guidelines: prev.guidelines.map(g =>
                                  g.id === guideline.id 
                                    ? { ...g, content: e.target.value, updatedAt: new Date().toISOString() } 
                                    : g
                                ),
                                lastUpdated: new Date().toISOString()
                              }));
                            }}
                            className="text-sm text-zinc-400 bg-zinc-900/30 border border-white/[0.04] rounded-lg outline-none w-full resize-none p-4 placeholder:text-zinc-600 focus:border-white/[0.08] transition-colors leading-relaxed"
                            placeholder="Describe the guideline in detail. Include specific rules, examples, and any exceptions..."
                            rows={4}
                          />
                          
                          {/* Attachments */}
                          <div className="pt-3 border-t border-white/[0.04]">
                            <div className="flex items-center justify-between mb-3">
                              <span className="text-xs text-zinc-500">Attachments & References</span>
                              <div className="flex items-center gap-1">
                                <button
                                  onClick={() => {
                                    const url = prompt('Enter URL:');
                                    if (url) {
                                      const newAttachment: LoopAttachment = {
                                        id: `att_${Date.now()}`,
                                        name: url.replace(/^https?:\/\//, '').split('/')[0],
                                        type: 'link',
                                        url
                                      };
                                      setGuidelinesConfig(prev => ({
                                        ...prev,
                                        guidelines: prev.guidelines.map(g =>
                                          g.id === guideline.id 
                                            ? { ...g, attachments: [...(g.attachments || []), newAttachment], updatedAt: new Date().toISOString() } 
                                            : g
                                        ),
                                        lastUpdated: new Date().toISOString()
                                      }));
                                    }
                                  }}
                                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors"
                                >
                                  <Link2 size={12} /> Link
                                </button>
                                <button
                                  onClick={() => {
                                    const url = prompt('Enter document URL (PDF, Google Doc, Notion, etc.):');
                                    if (url) {
                                      const newAttachment: LoopAttachment = {
                                        id: `att_${Date.now()}`,
                                        name: 'Document',
                                        type: 'doc',
                                        url
                                      };
                                      setGuidelinesConfig(prev => ({
                                        ...prev,
                                        guidelines: prev.guidelines.map(g =>
                                          g.id === guideline.id 
                                            ? { ...g, attachments: [...(g.attachments || []), newAttachment], updatedAt: new Date().toISOString() } 
                                            : g
                                        ),
                                        lastUpdated: new Date().toISOString()
                                      }));
                                    }
                                  }}
                                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors"
                                >
                                  <FileText size={12} /> Document
                                </button>
                                <button
                                  onClick={() => {
                                    const url = prompt('Enter video URL (YouTube, Loom, etc.):');
                                    if (url) {
                                      const newAttachment: LoopAttachment = {
                                        id: `att_${Date.now()}`,
                                        name: 'Video',
                                        type: 'video',
                                        url
                                      };
                                      setGuidelinesConfig(prev => ({
                                        ...prev,
                                        guidelines: prev.guidelines.map(g =>
                                          g.id === guideline.id 
                                            ? { ...g, attachments: [...(g.attachments || []), newAttachment], updatedAt: new Date().toISOString() } 
                                            : g
                                        ),
                                        lastUpdated: new Date().toISOString()
                                      }));
                                    }
                                  }}
                                  className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800 rounded-lg transition-colors"
                                >
                                  <Video size={12} /> Video
                                </button>
                              </div>
                            </div>

                            {/* Attachment List */}
                            {guideline.attachments && guideline.attachments.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {guideline.attachments.map((att) => (
                                  <div 
                                    key={att.id}
                                    className="flex items-center gap-2 px-3 py-2 bg-zinc-800/50 border border-white/[0.04] rounded-lg group"
                                  >
                                    {att.type === 'video' && <Video size={12} className="text-zinc-500" />}
                                    {att.type === 'doc' && <FileText size={12} className="text-zinc-500" />}
                                    {att.type === 'link' && <Link2 size={12} className="text-zinc-500" />}
                                    <a 
                                      href={att.url} 
                                      target="_blank" 
                                      rel="noopener noreferrer"
                                      className="text-xs text-zinc-300 hover:text-white truncate max-w-[180px]"
                                    >
                                      {att.name}
                                    </a>
                                    <button
                                      onClick={() => {
                                        setGuidelinesConfig(prev => ({
                                          ...prev,
                                          guidelines: prev.guidelines.map(g =>
                                            g.id === guideline.id 
                                              ? { ...g, attachments: (g.attachments || []).filter(a => a.id !== att.id), updatedAt: new Date().toISOString() } 
                                              : g
                                          ),
                                          lastUpdated: new Date().toISOString()
                                        }));
                                      }}
                                      className="opacity-0 group-hover:opacity-100 p-0.5 hover:bg-zinc-700 rounded text-zinc-500 hover:text-red-400 transition-all"
                                    >
                                      <X size={10} />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                        
                        {/* Guideline Footer */}
                        <div className="flex items-center justify-between px-5 py-2.5 border-t border-white/[0.04] bg-zinc-900/20">
                          <span className="text-[10px] text-zinc-600">
                            Created {new Date(guideline.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
                          </span>
                          {guideline.updatedAt !== guideline.createdAt && (
                            <span className="text-[10px] text-zinc-600">
                              Last edited {new Date(guideline.updatedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              
              {/* API Keys Section */}
              <div className="mb-8">
                <div className="flex items-center justify-between mb-6">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/[0.04] flex items-center justify-center">
                      <Key size={18} className="text-zinc-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-white">API Keys</h2>
                      <p className="text-xs text-zinc-500">Manage API keys for external services and integrations</p>
                    </div>
                  </div>
                  <button className="flex items-center gap-2 px-4 py-2 bg-white/[0.06] hover:bg-white/[0.1] text-white text-sm font-medium rounded-lg transition-colors">
                    <Plus size={14} /> Add API Key
                  </button>
                </div>
                
                <div className="bg-[#111113] border border-white/[0.06] rounded-2xl overflow-hidden">
                  {/* API Keys List */}
                  <div className="divide-y divide-white/[0.04]">
                    {/* OpenAI */}
                    <div className="flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors group">
                      <div className="w-10 h-10 rounded-xl bg-emerald-500/10 flex items-center justify-center flex-shrink-0">
                        <Zap size={18} className="text-emerald-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <p className="text-sm font-medium text-white">OpenAI</p>
                          <span className="px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/10 text-emerald-400 rounded">Connected</span>
                        </div>
                        <p className="text-xs text-zinc-500">sk-••••••••••••••••••••abcd</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-zinc-600">Added Jan 15</span>
                        <button className="p-2 opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] rounded-lg transition-all">
                          <MoreHorizontal size={14} className="text-zinc-500" />
                        </button>
                      </div>
                    </div>
                    
                    {/* Anthropic */}
                    <div className="flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors group">
                      <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center flex-shrink-0">
                        <Bot size={18} className="text-amber-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <p className="text-sm font-medium text-white">Anthropic</p>
                          <span className="px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/10 text-emerald-400 rounded">Connected</span>
                        </div>
                        <p className="text-xs text-zinc-500">sk-ant-••••••••••••••••1234</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-zinc-600">Added Jan 20</span>
                        <button className="p-2 opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] rounded-lg transition-all">
                          <MoreHorizontal size={14} className="text-zinc-500" />
                        </button>
                      </div>
                    </div>
                    
                    {/* Slack Webhook */}
                    <div className="flex items-center gap-4 px-5 py-4 hover:bg-white/[0.02] transition-colors group">
                      <div className="w-10 h-10 rounded-xl bg-purple-500/10 flex items-center justify-center flex-shrink-0">
                        <MessageSquare size={18} className="text-purple-400" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <p className="text-sm font-medium text-white">Slack Webhook</p>
                          <span className="px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/10 text-emerald-400 rounded">Connected</span>
                        </div>
                        <p className="text-xs text-zinc-500">https://hooks.slack.com/••••••••</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-zinc-600">Added Feb 1</span>
                        <button className="p-2 opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] rounded-lg transition-all">
                          <MoreHorizontal size={14} className="text-zinc-500" />
                        </button>
                      </div>
                    </div>
                  </div>
                  
                  {/* Add More */}
                  <div className="p-4 border-t border-white/[0.04]">
                    <button className="w-full flex items-center justify-center gap-2 py-3 border border-dashed border-white/[0.08] rounded-xl text-sm text-zinc-500 hover:text-zinc-300 hover:border-white/[0.15] hover:bg-white/[0.02] transition-all">
                      <Plus size={14} />
                      Add another API key
                    </button>
                  </div>
                </div>
              </div>
              
              {/* Alerts Section */}
              <div className="mb-8">
                <div className="flex items-center justify-between mb-6">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-white/[0.04] flex items-center justify-center">
                      <Bell size={18} className="text-zinc-400" />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-white">Alerts</h2>
                      <p className="text-xs text-zinc-500">Set up custom alerts for monitoring and notifications</p>
                    </div>
                  </div>
                  <button className="flex items-center gap-2 px-4 py-2 bg-white/[0.06] hover:bg-white/[0.1] text-white text-sm font-medium rounded-lg transition-colors">
                    <Plus size={14} /> Create Alert
                  </button>
                </div>
                
                <div className="bg-[#111113] border border-white/[0.06] rounded-2xl overflow-hidden">
                  {/* Alerts List */}
                  <div className="divide-y divide-white/[0.04]">
                    {/* Alert 1 - Task Failure */}
                    <div className="p-5 hover:bg-white/[0.02] transition-colors group">
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-red-500/10 flex items-center justify-center flex-shrink-0">
                            <AlertTriangle size={14} className="text-red-400" />
                          </div>
                          <div>
                            <p className="text-sm font-medium text-white">Procedure Failure Alert</p>
                            <p className="text-xs text-zinc-500">Triggers when any task fails</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button className="px-2.5 py-1 text-[10px] font-medium bg-emerald-500/10 text-emerald-400 rounded-md">
                            ● Active
                          </button>
                          <button className="p-1.5 opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] rounded-lg transition-all">
                            <MoreHorizontal size={14} className="text-zinc-500" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-zinc-500 ml-11">
                        <span className="flex items-center gap-1.5">
                          <Bell size={10} /> Slack #ops-alerts
                        </span>
                        <span className="flex items-center gap-1.5">
                          <Mail size={10} /> ops@acme.com
                        </span>
                      </div>
                    </div>
                    
                    {/* Alert 2 - High Priority Customer */}
                    <div className="p-5 hover:bg-white/[0.02] transition-colors group">
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center flex-shrink-0">
                            <Users size={14} className="text-amber-400" />
                          </div>
                          <div>
                            <p className="text-sm font-medium text-white">VIP Customer Interaction</p>
                            <p className="text-xs text-zinc-500">Notify when interacting with tagged accounts</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button className="px-2.5 py-1 text-[10px] font-medium bg-emerald-500/10 text-emerald-400 rounded-md">
                            ● Active
                          </button>
                          <button className="p-1.5 opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] rounded-lg transition-all">
                            <MoreHorizontal size={14} className="text-zinc-500" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-zinc-500 ml-11">
                        <span className="flex items-center gap-1.5">
                          <Bell size={10} /> Slack #customer-success
                        </span>
                      </div>
                    </div>
                    
                    {/* Alert 3 - Compliance Flag */}
                    <div className="p-5 hover:bg-white/[0.02] transition-colors group">
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center flex-shrink-0">
                            <Shield size={14} className="text-blue-400" />
                          </div>
                          <div>
                            <p className="text-sm font-medium text-white">Compliance Review Required</p>
                            <p className="text-xs text-zinc-500">Flag when agent encounters compliance-sensitive data</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button className="px-2.5 py-1 text-[10px] font-medium bg-zinc-700/50 text-zinc-400 rounded-md">
                            ○ Paused
                          </button>
                          <button className="p-1.5 opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] rounded-lg transition-all">
                            <MoreHorizontal size={14} className="text-zinc-500" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-zinc-500 ml-11">
                        <span className="flex items-center gap-1.5">
                          <Mail size={10} /> compliance@acme.com
                        </span>
                      </div>
                    </div>
                    
                    {/* Alert 4 - Daily Summary */}
                    <div className="p-5 hover:bg-white/[0.02] transition-colors group">
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-zinc-700/50 flex items-center justify-center flex-shrink-0">
                            <Clock size={14} className="text-zinc-400" />
                          </div>
                          <div>
                            <p className="text-sm font-medium text-white">Daily Operations Summary</p>
                            <p className="text-xs text-zinc-500">Scheduled daily digest at 9am</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button className="px-2.5 py-1 text-[10px] font-medium bg-emerald-500/10 text-emerald-400 rounded-md">
                            ● Active
                          </button>
                          <button className="p-1.5 opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] rounded-lg transition-all">
                            <MoreHorizontal size={14} className="text-zinc-500" />
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-zinc-500 ml-11">
                        <span className="flex items-center gap-1.5">
                          <Mail size={10} /> team@acme.com
                        </span>
                        <span className="flex items-center gap-1.5">
                          <Clock size={10} /> Daily @ 9:00 AM
                        </span>
                      </div>
                    </div>
                  </div>
                  
                  {/* Add More */}
                  <div className="p-4 border-t border-white/[0.04]">
                    <button className="w-full flex items-center justify-center gap-2 py-3 border border-dashed border-white/[0.08] rounded-xl text-sm text-zinc-500 hover:text-zinc-300 hover:border-white/[0.15] hover:bg-white/[0.02] transition-all">
                      <Plus size={14} />
                      Create another alert
                    </button>
                  </div>
                </div>
              </div>
              
              {/* Workspace Settings - Collapsed by default */}
              <div className="space-y-4">
                {/* Workspace Settings - Collapsible */}
                <div className="bg-[#111113] border border-white/[0.06] rounded-2xl overflow-hidden">
                  <button
                    onClick={() => setIsAdvancedExpanded(!isAdvancedExpanded)}
                    className="w-full flex items-center justify-between px-5 py-4 hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex items-center gap-3">
                      <Settings size={16} className="text-zinc-500" />
                      <div className="text-left">
                        <p className="text-sm text-zinc-300 font-medium">Workspace Settings</p>
                        <p className="text-xs text-zinc-600 mt-0.5">General preferences and notifications</p>
                      </div>
                    </div>
                    <ChevronDown 
                      size={16} 
                      className={`text-zinc-500 transition-transform duration-200 ${isAdvancedExpanded ? 'rotate-180' : ''}`} 
                    />
                  </button>
                  
                  <AnimatePresence>
                    {isAdvancedExpanded && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="px-5 pb-5 border-t border-white/[0.04]">
                          {/* General Settings */}
                          <div className="py-4 space-y-4">
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="text-sm text-white">Workspace Name</p>
                                <p className="text-xs text-zinc-500 mt-0.5">Your organization&apos;s identifier</p>
                              </div>
                              <input 
                                type="text" 
                                defaultValue="Perspective Workspace"
                                className="bg-white/[0.02] border border-white/[0.06] rounded-lg px-3 py-2 text-sm text-white w-56 focus:outline-none focus:border-zinc-600/50"
                              />
                            </div>
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="text-sm text-white">Timezone</p>
                                <p className="text-xs text-zinc-500 mt-0.5">For scheduling and timestamps</p>
                              </div>
                              <select className="bg-white/[0.02] border border-white/[0.06] rounded-lg px-3 py-2 text-sm text-white w-56 focus:outline-none focus:border-zinc-600/50 appearance-none cursor-pointer">
                                <option>UTC</option>
                                <option>America/New_York</option>
                                <option>America/Los_Angeles</option>
                                <option>Europe/London</option>
                              </select>
                            </div>
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="text-sm text-white">Email Notifications</p>
                                <p className="text-xs text-zinc-500 mt-0.5">Receive alerts via email</p>
                              </div>
                              <button className="relative w-11 h-6 bg-zinc-700 rounded-full transition-colors">
                                <div className="absolute right-0.5 top-0.5 w-5 h-5 bg-white rounded-full transition-transform" />
                              </button>
                            </div>
                          </div>
                          
                          {/* Danger Zone */}
                          <div className="pt-4 border-t border-white/[0.04]">
                            <p className="text-xs text-zinc-500 uppercase tracking-wider font-medium mb-4">Danger Zone</p>
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="text-sm text-white">Delete workspace</p>
                                <p className="text-xs text-zinc-500 mt-0.5 max-w-sm">
                                  Permanently remove all data. This cannot be undone.
                                </p>
                              </div>
                              <button 
                                onClick={() => setShowDeleteWorkspaceModal(true)}
                                className="px-4 py-2 text-sm text-zinc-400 hover:text-red-400 border border-zinc-700 hover:border-red-500/30 rounded-lg transition-colors"
                              >
                                Delete…
                              </button>
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          )}
          
          {/* ===== BILLING ===== */}
          {dashboardNav === 'billing' && (
            <div className="p-10 max-w-5xl">
              {/* Header */}
              <div className="mb-10">
                <h1 className="text-3xl font-semibold tracking-tight mb-2">Billing</h1>
                <p className="text-sm text-zinc-500">Manage your subscription and usage.</p>
              </div>
              
              {/* Current Plan Card */}
              <div className="bg-gradient-to-br from-[#111113] to-[#0d0d0f] border border-white/[0.06] rounded-2xl p-6 mb-6">
                <div className="flex items-start justify-between mb-6">
                  <div>
                    <div className="flex items-center gap-3 mb-2">
                      <span className="text-lg font-semibold text-white">Pro Plan</span>
                      <span className="px-2 py-0.5 text-[10px] font-medium tracking-wide uppercase bg-emerald-500/10 text-emerald-400 rounded-full border border-emerald-500/20">
                        Active
                      </span>
                    </div>
                    <p className="text-sm text-zinc-500">Your plan renews on March 1, 2026</p>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-semibold text-white">$49<span className="text-sm font-normal text-zinc-500">/mo</span></p>
                    <p className="text-xs text-zinc-600">Billed monthly</p>
                  </div>
                </div>
                
                {/* Usage Metrics */}
                <div className="grid grid-cols-3 gap-4 mb-6">
                  {/* Loop Runs */}
                  <div className="bg-white/[0.02] border border-white/[0.04] rounded-xl p-4">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs text-zinc-500 uppercase tracking-wider font-medium">Loop Runs</span>
                      <span className="text-xs text-zinc-400">2,847 / 5,000</span>
                    </div>
                    <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-blue-500 to-cyan-400 rounded-full" style={{ width: '57%' }} />
                    </div>
                    <p className="text-[10px] text-zinc-600 mt-2">Resets Feb 28</p>
                  </div>
                  
                  {/* Agent Hours */}
                  <div className="bg-white/[0.02] border border-white/[0.04] rounded-xl p-4">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs text-zinc-500 uppercase tracking-wider font-medium">Agent Hours</span>
                      <span className="text-xs text-zinc-400">18.4 / 50</span>
                    </div>
                    <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-purple-500 to-pink-400 rounded-full" style={{ width: '37%' }} />
                    </div>
                    <p className="text-[10px] text-zinc-600 mt-2">Resets Feb 28</p>
                  </div>
                  
                  {/* Storage */}
                  <div className="bg-white/[0.02] border border-white/[0.04] rounded-xl p-4">
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs text-zinc-500 uppercase tracking-wider font-medium">Storage</span>
                      <span className="text-xs text-zinc-400">4.2 / 10 GB</span>
                    </div>
                    <div className="h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                      <div className="h-full bg-gradient-to-r from-amber-500 to-orange-400 rounded-full" style={{ width: '42%' }} />
                    </div>
                    <p className="text-[10px] text-zinc-600 mt-2">Screenshots & logs</p>
                  </div>
                </div>
                
                {/* Quick Actions */}
                <div className="flex items-center gap-3 pt-4 border-t border-white/[0.04]">
                  <button className="px-4 py-2 text-sm font-medium text-white bg-white/[0.06] hover:bg-white/[0.1] rounded-lg transition-colors">
                    Change Plan
                  </button>
                  <button className="px-4 py-2 text-sm text-zinc-400 hover:text-white transition-colors">
                    Cancel Subscription
                  </button>
                </div>
              </div>
              
              {/* Plan Comparison */}
              <div className="bg-[#111113] border border-white/[0.06] rounded-2xl overflow-hidden mb-6">
                <div className="px-6 py-4 border-b border-white/[0.04]">
                  <h3 className="text-sm font-semibold text-white">Compare Plans</h3>
                </div>
                <div className="p-6">
                  <div className="grid grid-cols-4 gap-4">
                    {/* Free Tier */}
                    <div className="border border-white/[0.06] rounded-xl p-5 bg-white/[0.01]">
                      <p className="text-sm font-medium text-zinc-400 mb-1">Free</p>
                      <p className="text-xl font-semibold text-white mb-4">$0<span className="text-sm font-normal text-zinc-500">/mo</span></p>
                      <ul className="space-y-2 text-xs text-zinc-500 mb-5">
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          100 loop runs/month
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          1 concurrent agent
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          1 GB storage
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          Community support
                        </li>
                      </ul>
                      <button className="w-full py-2 text-xs font-medium text-zinc-500 border border-zinc-700 rounded-lg hover:border-zinc-600 transition-colors">
                        Downgrade
                      </button>
                    </div>
                    
                    {/* Pro Tier - Current */}
                    <div className="border-2 border-blue-500/30 rounded-xl p-5 bg-blue-500/[0.03] relative">
                      <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                        <span className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider bg-blue-500 text-white rounded-full">
                          Current
                        </span>
                      </div>
                      <p className="text-sm font-medium text-white mb-1">Pro</p>
                      <p className="text-xl font-semibold text-white mb-4">$49<span className="text-sm font-normal text-zinc-500">/mo</span></p>
                      <ul className="space-y-2 text-xs text-zinc-400 mb-5">
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-blue-400" />
                          5,000 loop runs/month
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-blue-400" />
                          5 concurrent agents
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-blue-400" />
                          10 GB storage
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-blue-400" />
                          Priority support
                        </li>
                      </ul>
                      <button className="w-full py-2 text-xs font-medium text-zinc-500 bg-zinc-800 rounded-lg cursor-default">
                        Current Plan
                      </button>
                    </div>
                    
                    {/* Team Tier */}
                    <div className="border border-white/[0.06] rounded-xl p-5 bg-white/[0.01]">
                      <p className="text-sm font-medium text-zinc-400 mb-1">Team</p>
                      <p className="text-xl font-semibold text-white mb-4">$149<span className="text-sm font-normal text-zinc-500">/mo</span></p>
                      <ul className="space-y-2 text-xs text-zinc-500 mb-5">
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          25,000 loop runs/month
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          Unlimited agents
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          100 GB storage
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          SSO & audit logs
                        </li>
                      </ul>
                      <button className="w-full py-2 text-xs font-medium text-white bg-gradient-to-r from-blue-600 to-cyan-500 rounded-lg hover:opacity-90 transition-opacity">
                        Upgrade
                      </button>
                    </div>
                    
                    {/* Enterprise Tier */}
                    <div className="border border-white/[0.06] rounded-xl p-5 bg-white/[0.01]">
                      <p className="text-sm font-medium text-zinc-400 mb-1">Enterprise</p>
                      <p className="text-xl font-semibold text-white mb-4">Custom</p>
                      <ul className="space-y-2 text-xs text-zinc-500 mb-5">
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          Unlimited everything
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          Dedicated instances
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          Custom integrations
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle size={12} className="text-zinc-600" />
                          24/7 support & SLA
                        </li>
                      </ul>
                      <button className="w-full py-2 text-xs font-medium text-white border border-zinc-600 rounded-lg hover:border-zinc-500 transition-colors">
                        Contact Sales
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              
              {/* Two Column Layout - Payment & History */}
              <div className="grid grid-cols-2 gap-6">
                {/* Payment Method */}
                <div className="bg-[#111113] border border-white/[0.06] rounded-2xl p-6">
                  <h3 className="text-sm font-semibold text-white mb-4">Payment Method</h3>
                  <div className="flex items-center gap-4 p-4 bg-white/[0.02] border border-white/[0.04] rounded-xl mb-4">
                    <div className="w-12 h-8 bg-gradient-to-br from-[#1a1f71] to-[#2a3990] rounded-md flex items-center justify-center">
                      <span className="text-[10px] font-bold text-white tracking-wider">VISA</span>
                    </div>
                    <div className="flex-1">
                      <p className="text-sm text-white">•••• •••• •••• 4242</p>
                      <p className="text-xs text-zinc-500">Expires 12/27</p>
                    </div>
                    <span className="px-2 py-0.5 text-[10px] font-medium bg-emerald-500/10 text-emerald-400 rounded-full">
                      Default
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button className="text-sm text-zinc-400 hover:text-white transition-colors">
                      Update card
                    </button>
                    <span className="text-zinc-700">•</span>
                    <button className="text-sm text-zinc-400 hover:text-white transition-colors">
                      Add new method
                    </button>
                  </div>
                </div>
                
                {/* Billing Info */}
                <div className="bg-[#111113] border border-white/[0.06] rounded-2xl p-6">
                  <h3 className="text-sm font-semibold text-white mb-4">Billing Information</h3>
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Company</span>
                      <span className="text-white">Perspective AI Inc.</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Email</span>
                      <span className="text-white">billing@perspective.ai</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-500">Address</span>
                      <span className="text-white text-right">548 Market St, #12345<br/>San Francisco, CA 94104</span>
                    </div>
                  </div>
                  <button className="text-sm text-zinc-400 hover:text-white transition-colors mt-4">
                    Edit billing info
                  </button>
                </div>
              </div>
              
              {/* Billing History */}
              <div className="bg-[#111113] border border-white/[0.06] rounded-2xl mt-6">
                <div className="px-6 py-4 border-b border-white/[0.04] flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">Billing History</h3>
                  <button className="text-xs text-zinc-400 hover:text-white transition-colors">
                    Download all
                  </button>
                </div>
                <div className="divide-y divide-white/[0.04]">
                  {[
                    { date: 'Feb 1, 2026', amount: '$49.00', status: 'Paid', invoice: 'INV-2026-002' },
                    { date: 'Jan 1, 2026', amount: '$49.00', status: 'Paid', invoice: 'INV-2026-001' },
                    { date: 'Dec 1, 2025', amount: '$49.00', status: 'Paid', invoice: 'INV-2025-012' },
                    { date: 'Nov 1, 2025', amount: '$49.00', status: 'Paid', invoice: 'INV-2025-011' },
                    { date: 'Oct 1, 2025', amount: '$49.00', status: 'Paid', invoice: 'INV-2025-010' },
                  ].map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between px-6 py-4 hover:bg-white/[0.02] transition-colors">
                      <div className="flex items-center gap-6">
                        <span className="text-sm text-white w-28">{item.date}</span>
                        <span className="text-sm text-zinc-400">{item.invoice}</span>
                      </div>
                      <div className="flex items-center gap-6">
                        <span className="text-sm text-white">{item.amount}</span>
                        <span className="px-2 py-0.5 text-[10px] font-medium bg-emerald-500/10 text-emerald-400 rounded-full">
                          {item.status}
                        </span>
                        <button className="text-xs text-zinc-500 hover:text-white transition-colors">
                          Download
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          
          {/* ===== TEAM ===== */}
          {dashboardNav === 'team' && (
            <div className="p-10 max-w-4xl">
              {/* Header */}
              <div className="mb-10">
                <h1 className="text-3xl font-semibold tracking-tight mb-2">Team</h1>
                <p className="text-sm text-zinc-500">Manage who has access to your organization.</p>
              </div>
              
              {/* Invite Section */}
              <div className="bg-[#111113] border border-white/[0.06] rounded-2xl p-6 mb-6">
                <h3 className="text-sm font-semibold text-white mb-4">Invite Team Members</h3>
                <div className="flex gap-3">
                  <div className="flex-1 relative">
                    <Mail size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-600" />
                    <input
                      type="email"
                      placeholder="Enter email address"
                      className="w-full bg-white/[0.02] border border-white/[0.06] rounded-xl pl-11 pr-4 py-3 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-600/50 transition-colors"
                    />
                  </div>
                  <select className="bg-white/[0.02] border border-white/[0.06] rounded-xl px-4 py-3 text-sm text-white focus:outline-none focus:border-zinc-600/50 appearance-none cursor-pointer w-32">
                    <option>Member</option>
                    <option>Admin</option>
                    <option>Viewer</option>
                  </select>
                  <button className="flex items-center gap-2 px-5 py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-sm font-semibold transition-colors">
                    <Plus size={16} /> Invite
                  </button>
                </div>
              </div>
              
              {/* Team Members List */}
              <div className="bg-[#111113] border border-white/[0.06] rounded-2xl overflow-hidden mb-6">
                <div className="px-6 py-4 border-b border-white/[0.04] flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">Team Members</h3>
                  <span className="text-xs text-zinc-500">3 members</span>
                </div>
                
                <div className="divide-y divide-white/[0.04]">
                  {/* Member Row - Owner (You) */}
                  <div className="flex items-center gap-4 px-6 py-4 hover:bg-white/[0.02] transition-colors">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-cyan-400 flex items-center justify-center text-white font-semibold text-sm flex-shrink-0">
                      F
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium text-white">fklavoie@gmail.com</p>
                        <span className="text-xs text-zinc-500">(You)</span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-zinc-400">Owner</span>
                        <span className="text-zinc-600">•</span>
                        <span className="px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/10 text-emerald-400 rounded">Active</span>
                      </div>
                    </div>
                    <div className="text-xs text-zinc-600">Joined Jan 15, 2026</div>
                  </div>
                  
                  {/* Member Row - Admin */}
                  <div className="flex items-center gap-4 px-6 py-4 hover:bg-white/[0.02] transition-colors group">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-purple-500 to-pink-400 flex items-center justify-center text-white font-semibold text-sm flex-shrink-0">
                      S
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white">sarah@acme.com</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-zinc-400">Admin</span>
                        <span className="text-zinc-600">•</span>
                        <span className="px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/10 text-emerald-400 rounded">Active</span>
                      </div>
                    </div>
                    <div className="text-xs text-zinc-600">Joined Jan 20, 2026</div>
                    <button className="p-2 opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] rounded-lg transition-all">
                      <MoreHorizontal size={14} className="text-zinc-500" />
                    </button>
                  </div>
                  
                  {/* Member Row - Member */}
                  <div className="flex items-center gap-4 px-6 py-4 hover:bg-white/[0.02] transition-colors group">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-amber-500 to-orange-400 flex items-center justify-center text-white font-semibold text-sm flex-shrink-0">
                      M
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white">mike@acme.com</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-zinc-400">Member</span>
                        <span className="text-zinc-600">•</span>
                        <span className="px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/10 text-emerald-400 rounded">Active</span>
                      </div>
                    </div>
                    <div className="text-xs text-zinc-600">Joined Feb 1, 2026</div>
                    <button className="p-2 opacity-0 group-hover:opacity-100 hover:bg-white/[0.06] rounded-lg transition-all">
                      <MoreHorizontal size={14} className="text-zinc-500" />
                    </button>
                  </div>
                </div>
              </div>
              
              {/* Pending Invitations */}
              <div className="bg-[#111113] border border-white/[0.06] rounded-2xl overflow-hidden mb-6">
                <div className="px-6 py-4 border-b border-white/[0.04] flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">Pending Invitations</h3>
                  <span className="text-xs text-zinc-500">2 pending</span>
                </div>
                
                <div className="divide-y divide-white/[0.04]">
                  {/* Pending Invite Row */}
                  <div className="flex items-center gap-4 px-6 py-4 hover:bg-white/[0.02] transition-colors group">
                    <div className="w-10 h-10 rounded-full bg-zinc-800 flex items-center justify-center flex-shrink-0">
                      <Mail size={16} className="text-zinc-500" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white">alex@acme.com</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-zinc-400">Member</span>
                        <span className="text-zinc-600">•</span>
                        <span className="px-1.5 py-0.5 text-[9px] font-medium bg-amber-500/10 text-amber-400 rounded">Pending</span>
                      </div>
                    </div>
                    <div className="text-xs text-zinc-600">Sent Feb 2, 2026</div>
                    <div className="flex items-center gap-2">
                      <button className="px-3 py-1.5 text-xs text-zinc-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors">
                        Resend
                      </button>
                      <button className="p-2 opacity-0 group-hover:opacity-100 hover:bg-red-500/10 hover:text-red-400 rounded-lg transition-all">
                        <X size={14} className="text-zinc-500" />
                      </button>
                    </div>
                  </div>
                  
                  {/* Another Pending Invite */}
                  <div className="flex items-center gap-4 px-6 py-4 hover:bg-white/[0.02] transition-colors group">
                    <div className="w-10 h-10 rounded-full bg-zinc-800 flex items-center justify-center flex-shrink-0">
                      <Mail size={16} className="text-zinc-500" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-white">jordan@acme.com</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-xs text-zinc-400">Viewer</span>
                        <span className="text-zinc-600">•</span>
                        <span className="px-1.5 py-0.5 text-[9px] font-medium bg-amber-500/10 text-amber-400 rounded">Pending</span>
                      </div>
                    </div>
                    <div className="text-xs text-zinc-600">Sent Feb 3, 2026</div>
                    <div className="flex items-center gap-2">
                      <button className="px-3 py-1.5 text-xs text-zinc-400 hover:text-white hover:bg-white/[0.06] rounded-lg transition-colors">
                        Resend
                      </button>
                      <button className="p-2 opacity-0 group-hover:opacity-100 hover:bg-red-500/10 hover:text-red-400 rounded-lg transition-all">
                        <X size={14} className="text-zinc-500" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
              
              {/* Role Permissions Info */}
              <div className="bg-[#111113] border border-white/[0.06] rounded-2xl overflow-hidden">
                <div className="px-6 py-4 border-b border-white/[0.04]">
                  <h3 className="text-sm font-semibold text-white">Role Permissions</h3>
                </div>
                
                <div className="p-6">
                  <div className="grid grid-cols-4 gap-4 text-xs">
                    {/* Header Row */}
                    <div className="text-zinc-500 font-medium">Permission</div>
                    <div className="text-center text-zinc-500 font-medium">Viewer</div>
                    <div className="text-center text-zinc-500 font-medium">Member</div>
                    <div className="text-center text-zinc-500 font-medium">Admin</div>
                    
                    {/* View loops & tasks */}
                    <div className="text-zinc-300 py-2 border-t border-white/[0.04]">View loops & tasks</div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><Check size={14} className="text-emerald-400 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><Check size={14} className="text-emerald-400 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><Check size={14} className="text-emerald-400 mx-auto" /></div>
                    
                    {/* Create & edit loops */}
                    <div className="text-zinc-300 py-2 border-t border-white/[0.04]">Create & edit loops</div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><X size={14} className="text-zinc-600 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><Check size={14} className="text-emerald-400 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><Check size={14} className="text-emerald-400 mx-auto" /></div>
                    
                    {/* Deploy loops */}
                    <div className="text-zinc-300 py-2 border-t border-white/[0.04]">Deploy loops</div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><X size={14} className="text-zinc-600 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><Check size={14} className="text-emerald-400 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><Check size={14} className="text-emerald-400 mx-auto" /></div>
                    
                    {/* Manage credentials */}
                    <div className="text-zinc-300 py-2 border-t border-white/[0.04]">Manage credentials</div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><X size={14} className="text-zinc-600 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><X size={14} className="text-zinc-600 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><Check size={14} className="text-emerald-400 mx-auto" /></div>
                    
                    {/* Invite members */}
                    <div className="text-zinc-300 py-2 border-t border-white/[0.04]">Invite members</div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><X size={14} className="text-zinc-600 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><X size={14} className="text-zinc-600 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><Check size={14} className="text-emerald-400 mx-auto" /></div>
                    
                    {/* Billing & settings */}
                    <div className="text-zinc-300 py-2 border-t border-white/[0.04]">Billing & settings</div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><X size={14} className="text-zinc-600 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><X size={14} className="text-zinc-600 mx-auto" /></div>
                    <div className="text-center py-2 border-t border-white/[0.04]"><Check size={14} className="text-emerald-400 mx-auto" /></div>
                  </div>
                </div>
              </div>
            </div>
          )}
          
          {/* ============================================================ */}
          {/* FOCUSED PROCEDURE EDITOR - Side Panel Overlay                 */}
          {/* Appears when editing a procedure from within Loop context     */}
          {/* ============================================================ */}
          <AnimatePresence>
            {focusedProcedureEdit && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40"
                onClick={() => setFocusedProcedureEdit(null)}
              >
                <motion.div
                  initial={{ x: '100%' }}
                  animate={{ x: 0 }}
                  exit={{ x: '100%' }}
                  transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                  className="absolute right-0 top-0 bottom-0 w-full max-w-2xl bg-[#0a0a0b] border-l border-white/[0.08] shadow-2xl flex flex-col"
                  onClick={(e) => e.stopPropagation()}
                >
                  {(() => {
                    const procedure = tasks.find(t => t.id === focusedProcedureEdit.procedureId);
                    const fromLoop = threads.find(t => t.id === focusedProcedureEdit.fromLoopId);
                    
                    if (!procedure) {
                      return (
                        <div className="flex-1 flex items-center justify-center">
                          <p className="text-zinc-500">Procedure not found</p>
                        </div>
                      );
                    }
                    
                    return (
                      <>
                        {/* Header with breadcrumb */}
                        <div className="px-6 py-4 border-b border-white/[0.06] bg-[#0d0d0f]">
                          <div className="flex items-center justify-between mb-2">
                            <button
                              onClick={() => setFocusedProcedureEdit(null)}
                              className="flex items-center gap-2 text-sm text-zinc-400 hover:text-white transition-colors"
                            >
                              <ChevronLeft size={16} />
                              Back to Loop
                            </button>
                            <button
                              onClick={() => setFocusedProcedureEdit(null)}
                              className="p-1.5 text-zinc-500 hover:text-white hover:bg-white/[0.05] rounded transition-colors"
                            >
                              <X size={16} />
                            </button>
                          </div>
                          <div className="flex items-center gap-2">
                            <BookOpen size={16} className="text-purple-400" />
                            <span className="text-sm font-medium text-white">{procedure.title || 'Procedure'}</span>
                            <span className="text-[9px] px-1.5 py-0.5 bg-purple-500/20 text-purple-400 rounded">Procedure</span>
                          </div>
                          {fromLoop && (
                            <p className="text-xs text-zinc-500 mt-1">
                              Used in Loop: {fromLoop.title || 'Untitled Loop'}
                            </p>
                          )}
                        </div>
                        
                        {/* Procedure content - scrollable */}
                        <div className="flex-1 overflow-y-auto p-6">
                          {/* Procedure description */}
                          <div className="mb-6">
                            <label className="text-[10px] text-zinc-500 uppercase tracking-wide mb-2 block">When to use</label>
                            <textarea
                              value={procedure.description || ''}
                              onChange={(e) => {
                                setTasks(prev => prev.map(t =>
                                  t.id === procedure.id
                                    ? { ...t, description: e.target.value, updatedAt: new Date().toISOString() }
                                    : t
                                ));
                              }}
                              placeholder="Describe when this procedure should be applied..."
                              className="w-full bg-zinc-900/50 border border-white/[0.06] rounded-lg px-4 py-3 text-sm text-white placeholder-zinc-600 outline-none resize-none"
                              rows={2}
                            />
                          </div>
                          
                          {/* Procedure steps */}
                          <div>
                            <div className="flex items-center justify-between mb-3">
                              <label className="text-[10px] text-zinc-500 uppercase tracking-wide">Steps</label>
                              <span className="text-[10px] text-zinc-600">{procedure.procedureSteps.length} step{procedure.procedureSteps.length !== 1 ? 's' : ''}</span>
                            </div>
                            
                            <div className="space-y-2">
                              {procedure.procedureSteps.map((procStep, procIdx) => (
                                <div 
                                  key={procStep.id} 
                                  className="group p-3 bg-zinc-900/30 border border-white/[0.04] rounded-lg hover:border-white/[0.08] transition-colors"
                                >
                                  <div className="flex items-start gap-3">
                                    <div className="w-5 h-5 rounded bg-zinc-800 flex items-center justify-center text-zinc-500 text-[10px] font-semibold flex-shrink-0 mt-0.5">
                                      {procIdx + 1}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <textarea
                                        value={procStep.instructions}
                                        onChange={(e) => {
                                          const value = e.target.value.replace(/\n{3,}/g, '\n\n');
                                          setTasks(prev => prev.map(t =>
                                            t.id === procedure.id
                                              ? {
                                                  ...t,
                                                  procedureSteps: t.procedureSteps.map((ps, i) =>
                                                    i === procIdx ? { ...ps, instructions: value } : ps
                                                  ),
                                                  updatedAt: new Date().toISOString()
                                                }
                                              : t
                                          ));
                                        }}
                                        placeholder="Step instructions..."
                                        className="w-full bg-transparent text-sm text-white placeholder-zinc-600 outline-none resize-none"
                                        rows={2}
                                      />
                                      {procStep.source && (
                                        <div className="flex items-center gap-2 mt-2">
                                          <Globe size={10} className="text-zinc-600" />
                                          <input
                                            type="text"
                                            value={procStep.source}
                                            onChange={(e) => {
                                              setTasks(prev => prev.map(t =>
                                                t.id === procedure.id
                                                  ? {
                                                      ...t,
                                                      procedureSteps: t.procedureSteps.map((ps, i) =>
                                                        i === procIdx ? { ...ps, source: e.target.value } : ps
                                                      ),
                                                      updatedAt: new Date().toISOString()
                                                    }
                                                  : t
                                              ));
                                            }}
                                            className="flex-1 bg-transparent text-xs text-zinc-400 outline-none"
                                            placeholder="Source URL"
                                          />
                                        </div>
                                      )}
                                    </div>
                                    <button
                                      onClick={() => {
                                        setTasks(prev => prev.map(t =>
                                          t.id === procedure.id
                                            ? {
                                                ...t,
                                                procedureSteps: t.procedureSteps.filter((_, i) => i !== procIdx),
                                                updatedAt: new Date().toISOString()
                                              }
                                            : t
                                        ));
                                      }}
                                      className="p-1 text-zinc-700 hover:text-red-400 opacity-0 group-hover:opacity-100 transition-all"
                                    >
                                      <X size={12} />
                                    </button>
                                  </div>
                                </div>
                              ))}
                              
                              {/* Add step button */}
                              <button
                                onClick={() => {
                                  const newStepId = `step-${Date.now()}`;
                                  setTasks(prev => prev.map(t =>
                                    t.id === procedure.id
                                      ? {
                                          ...t,
                                          procedureSteps: [...t.procedureSteps, { id: newStepId, instructions: '' }],
                                          updatedAt: new Date().toISOString()
                                        }
                                      : t
                                  ));
                                }}
                                className="w-full p-2 border border-dashed border-white/[0.08] rounded-lg text-xs text-zinc-500 hover:text-zinc-400 hover:border-white/[0.15] transition-colors flex items-center justify-center gap-1.5"
                              >
                                <Plus size={12} /> Add step
                              </button>
                            </div>
                          </div>
                        </div>
                        
                        {/* Footer */}
                        <div className="px-6 py-4 border-t border-white/[0.06] bg-[#0d0d0f]">
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-zinc-600">
                              Changes auto-save to draft
                            </span>
                            <button
                              onClick={() => setFocusedProcedureEdit(null)}
                              className="px-4 py-2 bg-purple-500/20 text-purple-400 hover:bg-purple-500/30 rounded-lg text-sm font-medium transition-colors"
                            >
                              Done
                            </button>
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
        
        {/* Loop deployed toast */}
        {showLoopSavedToast && (
          <div className="absolute top-6 right-6 bg-white text-black px-4 py-3 rounded-lg shadow-2xl flex items-center gap-3 z-50 animate-in slide-in-from-top-2 fade-in">
            <CheckCircle size={18} className="text-green-600"/>
            <div>
              <span className="text-sm font-semibold">Loop deployed.</span>
              <span className="text-sm text-zinc-600 ml-1">View in Operations.</span>
            </div>
          </div>
        )}
        
        {/* ============================================================ */}
        {/* DELETE WORKSPACE MODAL - Stripe-style confirmation           */}
        {/* ============================================================ */}
        <AnimatePresence>
          {showDeleteWorkspaceModal && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50"
              onClick={(e) => {
                if (e.target === e.currentTarget && !isDeletingWorkspace) {
                  setShowDeleteWorkspaceModal(false);
                  setDeleteConfirmationText('');
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && !isDeletingWorkspace) {
                  setShowDeleteWorkspaceModal(false);
                  setDeleteConfirmationText('');
                }
              }}
            >
              <motion.div 
                initial={{ scale: 0.95, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.95, opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="bg-[#111113] border border-white/[0.08] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Header */}
                <div className="p-6 pb-4">
                  <h2 className="text-lg font-semibold text-white">Delete workspace?</h2>
                </div>
                
                {/* Content */}
                <div className="px-6 pb-6 space-y-5">
                  <p className="text-sm text-zinc-400 leading-relaxed">
                    This will immediately stop all agents and permanently delete all loops, credentials, and data. This can&apos;t be undone.
                  </p>
                  
                  {/* Typed confirmation */}
                  <div className="space-y-2">
                    <label className="block text-xs text-zinc-500 font-medium">
                      Type <span className="text-zinc-300 font-mono">DELETE</span> to confirm
                    </label>
                    <input
                      ref={deleteInputRef}
                      type="text"
                      value={deleteConfirmationText}
                      onChange={(e) => setDeleteConfirmationText(e.target.value)}
                      onKeyDown={(e) => {
                        // Prevent Enter from triggering deletion unless valid
                        if (e.key === 'Enter') {
                          e.preventDefault();
                        }
                      }}
                      placeholder="DELETE"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full px-3 py-2.5 bg-zinc-900/50 border border-zinc-700 rounded-lg text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500 transition-colors font-mono"
                      disabled={isDeletingWorkspace}
                      autoFocus
                    />
                  </div>
                </div>
                
                {/* Footer */}
                <div className="px-6 py-4 border-t border-white/[0.06] flex items-center justify-end gap-3">
                  <button
                    onClick={() => {
                      setShowDeleteWorkspaceModal(false);
                      setDeleteConfirmationText('');
                    }}
                    disabled={isDeletingWorkspace}
                    className="px-4 py-2.5 bg-zinc-700 hover:bg-zinc-600 text-white rounded-xl text-sm font-semibold transition-colors disabled:opacity-50"
                    autoFocus={false}
                  >
                    Cancel
                  </button>
                  <button
              onClick={async () => {
                      if (deleteConfirmationText !== 'DELETE') return;
                      
                      setIsDeletingWorkspace(true);
                      try {
                        // Simulate deletion delay (replace with actual deletion logic)
                        await new Promise(resolve => setTimeout(resolve, 1500));
                        
                        // Clear all local state and reset to landing
                        setShowDeleteWorkspaceModal(false);
                        setDeleteConfirmationText('');
                        setThreads([]);
                        setActiveThreadId(null);
                        setStep('landing');
                        setIntent('');
                        
                        // TODO: Call actual workspace deletion API
                        console.log('[Workspace] Deleted workspace');
                      } catch (error) {
                        console.error('[Workspace] Deletion failed:', error);
                      } finally {
                        setIsDeletingWorkspace(false);
                      }
                    }}
                    disabled={deleteConfirmationText !== 'DELETE' || isDeletingWorkspace}
                    className={`px-4 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                      deleteConfirmationText === 'DELETE' && !isDeletingWorkspace
                        ? 'bg-red-600 hover:bg-red-500 text-white'
                        : 'bg-zinc-800 text-zinc-500 cursor-not-allowed'
                    }`}
                  >
                    {isDeletingWorkspace ? (
                      <span className="flex items-center gap-2">
                        <Loader2 size={14} className="animate-spin" />
                        Deleting…
                      </span>
                    ) : (
                      'Delete workspace'
                    )}
            </button>
          </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
        
        {/* ============================================================ */}
        {/* GUIDELINES DRAWER - View global guidelines from Loop Builder */}
        {/* ============================================================ */}
        <AnimatePresence>
          {isGuidelinesDrawerOpen && (
            <>
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="fixed inset-0 bg-black/30 z-40"
                onClick={() => setIsGuidelinesDrawerOpen(false)}
              />
              
              {/* Panel */}
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                className="fixed right-0 top-0 bottom-0 w-[380px] bg-[#111113] border-l border-zinc-800/50 z-50 flex flex-col"
              >
                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800/50">
                  <div className="flex items-center gap-2">
                    <Shield size={14} className="text-zinc-400" />
                    <div>
                      <h2 className="text-sm font-medium text-white">Guidelines</h2>
                      <p className="text-[10px] text-zinc-500">
                        Global rules • {guidelinesConfig.guidelines.filter(g => g.isActive).length} active
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setIsGuidelinesDrawerOpen(false)}
                    className="p-1.5 hover:bg-zinc-800 rounded transition-colors"
                  >
                    <X size={14} className="text-zinc-500" />
                  </button>
        </div>

                {/* Content */}
                <div className="flex-1 overflow-y-auto p-4">
                  {guidelinesConfig.guidelines.length === 0 ? (
                    <div className="text-center py-12 border border-dashed border-white/[0.08] rounded-xl">
                      <Shield size={24} className="mx-auto text-zinc-600 mb-3" />
                      <p className="text-zinc-500 text-sm mb-1">No guidelines configured</p>
                      <p className="text-zinc-600 text-xs mb-4">Configure in Settings → Configuration</p>
                      <button
                        onClick={() => {
                          setIsGuidelinesDrawerOpen(false);
                          setDashboardNav('configuration');
                          setStep('dashboard');
                        }}
                        className="px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs rounded-lg transition-colors"
                      >
                        Go to Configuration
                      </button>
        </div>
                  ) : (
                    <div className="space-y-3">
                      {guidelinesConfig.guidelines.filter(g => g.isActive).map((guideline) => (
                        <div 
                          key={guideline.id}
                          className="p-3 bg-zinc-900/50 border border-white/[0.04] rounded-lg"
                        >
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded ${
                              guideline.category === 'tone' ? 'bg-blue-500/20 text-blue-400' :
                              guideline.category === 'compliance' ? 'bg-amber-500/20 text-amber-400' :
                              guideline.category === 'business' ? 'bg-green-500/20 text-green-400' :
                              guideline.category === 'escalation' ? 'bg-red-500/20 text-red-400' :
                              'bg-zinc-500/20 text-zinc-400'
                            }`}>{guideline.category}</span>
                          </div>
                          <p className="text-sm text-white mb-1">{guideline.title}</p>
                          <p className="text-xs text-zinc-500">{guideline.content}</p>
                        </div>
                      ))}
                      
                      <button
                        onClick={() => {
                          setIsGuidelinesDrawerOpen(false);
                          setDashboardNav('configuration');
                          setStep('dashboard');
                        }}
                        className="w-full mt-4 px-3 py-2 bg-zinc-800/50 hover:bg-zinc-800 text-zinc-400 text-xs rounded-lg transition-colors text-center"
                      >
                        Manage in Configuration
                      </button>
                    </div>
                  )}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
        
        {/* ============================================================ */}
        {/* ALERTS PANEL - Minimal, scalable, Stripe-level restraint    */}
        {/* Three classes only: action_required, attention, informational */}
        {/* Allowed actions: Fix, Provide, Add guidance, View details, Dismiss */}
        {/* ============================================================ */}
        <AnimatePresence>
          {isAlertsPanelOpen && !guidanceDrawerAlert && !inputsDrawerAlert && (
            <>
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="fixed inset-0 bg-black/30 z-40"
                onClick={() => setIsAlertsPanelOpen(false)}
              />
              
              {/* Panel */}
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                className="fixed right-0 top-0 bottom-0 w-[380px] bg-[#111113] border-l border-zinc-800/50 z-50 flex flex-col"
              >
                {/* Header - Minimal */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800/50">
                  <div>
                    <h2 className="text-sm font-medium text-white">Alerts</h2>
                    <p className="text-[10px] text-zinc-500">
                      {alerts.filter(a => !a.resolved).length} active
                    </p>
                  </div>
                  <button
                    onClick={() => setIsAlertsPanelOpen(false)}
                    className="p-1.5 hover:bg-zinc-800 rounded transition-colors"
                  >
                    <X size={14} className="text-zinc-500" />
                  </button>
                </div>

                {/* Tabs - Minimal */}
                <div className="flex items-center gap-3 px-4 py-2 border-b border-zinc-800/30">
                  <button
                    onClick={() => setAlertsSubTab('active')}
                    className={`text-[11px] transition-colors ${alertsSubTab === 'active' ? 'text-white' : 'text-zinc-500 hover:text-zinc-400'}`}
                  >
                    Active ({alerts.filter(a => !a.resolved).length})
                  </button>
                  <button
                    onClick={() => setAlertsSubTab('history')}
                    className={`text-[11px] transition-colors ${alertsSubTab === 'history' ? 'text-white' : 'text-zinc-500 hover:text-zinc-400'}`}
                  >
                    History ({alerts.filter(a => a.resolved).length})
                  </button>
                </div>
                
                {/* Alert List - Uniform, minimal rows */}
                <div className="flex-1 overflow-y-auto">
                  {alerts.filter(a => alertsSubTab === 'active' ? !a.resolved : a.resolved).length === 0 ? (
                    <div className="text-center py-16 px-4">
                      <p className="text-zinc-500 text-xs">No {alertsSubTab} alerts</p>
                    </div>
                  ) : (
                    <div className="divide-y divide-zinc-800/30">
                      {alerts
                        .filter(a => alertsSubTab === 'active' ? !a.resolved : a.resolved)
                        .sort((a, b) => {
                          // Sort: action_required first, then attention, then informational
                          const classOrder: Record<AlertClass, number> = { action_required: 0, attention: 1, informational: 2 };
                          const classDiff = classOrder[a.class] - classOrder[b.class];
                          if (classDiff !== 0) return classDiff;
                          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
                        })
                        .map(alert => {
                          // Format relative time
                          const createdDate = new Date(alert.createdAt);
                          const now = new Date();
                          const diffMs = now.getTime() - createdDate.getTime();
                          const diffMins = Math.floor(diffMs / 60000);
                          const diffHours = Math.floor(diffMs / 3600000);
                          const diffDays = Math.floor(diffMs / 86400000);
                          const relativeTime = diffDays > 0 ? `${diffDays}d` :
                                              diffHours > 0 ? `${diffHours}h` :
                                              diffMins > 0 ? `${diffMins}m` : 'now';
                          
                          // Handle primary action
                          const handlePrimaryAction = () => {
                            switch (alert.primaryAction) {
                              case 'fix':
                                setDashboardNav('vault');
                                setIsAlertsPanelOpen(false);
                                break;
                              case 'provide':
                                setInputsDrawerAlert(alert);
                                setInputValues({});
                                break;
                              case 'add_guidance':
                                setGuidanceDrawerAlert(alert);
                                setGuidanceText('');
                                setGuidanceScope('step');
                                break;
                              case 'view_details':
                                // TODO: Open details drawer
                                console.log('View details:', alert);
                                break;
                            }
                          };
                          
                          // Only action_required class gets red indicator
                          const isBlocking = alert.class === 'action_required';
                          
                          return (
                            <div
                              key={alert.id}
                              className="px-4 py-3 hover:bg-zinc-800/20 transition-colors"
                            >
                              {/* Row content */}
                              <div className="flex items-start gap-3">
                                {/* Single icon for all alerts - only red for blocking */}
                                <div className={`w-5 h-5 rounded flex items-center justify-center flex-shrink-0 mt-0.5 ${
                                  isBlocking ? 'bg-red-500/10' : 'bg-zinc-800/50'
                                }`}>
                                  <AlertCircle size={12} className={isBlocking ? 'text-red-400' : 'text-zinc-500'} />
                                </div>
                                
                                {/* Content */}
                                <div className="flex-1 min-w-0">
                                  {/* Title */}
                                  <p className={`text-xs font-medium leading-snug ${isBlocking ? 'text-red-300' : 'text-zinc-200'}`}>
                                    {alert.title}
                                  </p>
                                  
                                  {/* Description */}
                                  <p className="text-[11px] text-zinc-500 mt-0.5 line-clamp-1">
                                    {alert.description}
                                  </p>
                                  
                                  {/* Meta: Loop · Step · Time */}
                                  <p className="text-[10px] text-zinc-600 mt-1">
                                    {alert.loopName}
                                    {alert.stepName && ` · ${alert.stepName}`}
                                    {` · ${relativeTime}`}
                                  </p>
                                  
                                  {/* Actions - single row, minimal */}
                                  <div className="flex items-center gap-2 mt-2">
                                    {/* Primary action */}
                                    <button
                                      onClick={handlePrimaryAction}
                                      className="px-2 py-1 bg-zinc-800 hover:bg-zinc-700 rounded text-[10px] text-zinc-300 transition-colors"
                                    >
                                      {ACTION_LABELS[alert.primaryAction]}
                                    </button>
                                    
                                    {/* Dismiss */}
                                    {!alert.resolved && (
                                      <button
                                        onClick={() => {
                                          setAlerts(prev => prev.map(a => a.id === alert.id ? { ...a, resolved: true } : a));
                                        }}
                                        className="px-2 py-1 hover:bg-zinc-800/50 rounded text-[10px] text-zinc-600 hover:text-zinc-400 transition-colors"
                                      >
                                        Dismiss
                                      </button>
                                    )}
                                  </div>
        </div>
      </div>
    </div>
  );
                        })
                      }
                    </div>
                  )}
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
        
        {/* ============================================================ */}
        {/* GUIDANCE DRAWER - Simple, focused guidance input             */}
        {/* Goal: See what happened → Tell agent what to do              */}
        {/* ============================================================ */}
        <AnimatePresence>
          {guidanceDrawerAlert && (
            <>
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.15 }}
                className="fixed inset-0 bg-black/40 z-50"
                onClick={() => setGuidanceDrawerAlert(null)}
              />
              
              {/* Drawer - narrower, simpler */}
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                className="fixed right-0 top-0 bottom-0 w-[380px] bg-[#0a0a0c] border-l border-zinc-800/50 z-50 flex flex-col"
              >
                {/* Header - minimal */}
                <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800/50">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setGuidanceDrawerAlert(null)}
                      className="p-1 hover:bg-zinc-800 rounded transition-colors"
                    >
                      <ChevronLeft size={16} className="text-zinc-500" />
                    </button>
                    <h2 className="text-sm font-medium text-white">Add guidance</h2>
                  </div>
                  <button
                    onClick={() => setGuidanceDrawerAlert(null)}
                    className="p-1 hover:bg-zinc-800 rounded transition-colors"
                  >
                    <X size={14} className="text-zinc-500" />
                  </button>
                </div>
                
                {/* Content - streamlined */}
                <div className="flex-1 overflow-y-auto">
                  {/* Context: What happened */}
                  <div className="px-4 py-4 border-b border-zinc-800/30">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] text-zinc-600 uppercase tracking-wider">What happened</span>
                      {/* Replay link - to see the failure in detail */}
                      <button 
                        className="text-[10px] text-zinc-500 hover:text-zinc-300 transition-colors flex items-center gap-1"
                        onClick={() => {
                          // TODO: Open replay view for this step
                          console.log('Replay step:', guidanceDrawerAlert.stepId);
                        }}
                      >
                        <Play size={10} />
                        Replay
                      </button>
                    </div>
                    <p className="text-sm text-zinc-300 leading-relaxed">
                      {guidanceDrawerAlert.context?.fullDescription || guidanceDrawerAlert.description}
                    </p>
                    
                    {/* Last attempt - subtle inline */}
                    {guidanceDrawerAlert.context?.lastAttempt && (
                      <p className="text-xs text-zinc-500 mt-2 pt-2 border-t border-zinc-800/30">
                        Last tried: {guidanceDrawerAlert.context.lastAttempt}
                      </p>
                    )}
                  </div>
                  
                  {/* Guidance input - the main focus */}
                  <div className="px-4 py-4">
                    <label className="block text-[10px] text-zinc-600 uppercase tracking-wider mb-2">
                      Tell the agent what to do
                    </label>
                    <textarea
                      value={guidanceText}
                      onChange={(e) => setGuidanceText(e.target.value)}
                      placeholder="e.g., Click the blue 'Submit' button in the top right corner..."
                      rows={5}
                      autoFocus
                      className="w-full bg-zinc-900/30 border border-zinc-800/50 rounded-lg px-3 py-2.5 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-600 resize-none leading-relaxed"
                    />
                    <p className="text-[10px] text-zinc-600 mt-2">
                      Be specific. Describe exactly what action to take.
                    </p>
                  </div>
                </div>
                
                {/* Footer - clean actions with Create Task option */}
                <div className="px-4 py-3 border-t border-zinc-800/50">
                  {/* Create Task - secondary action for reusable procedures */}
                  <div className="flex items-center justify-between mb-3 pb-3 border-b border-zinc-800/30">
                    <div>
                      <p className="text-[10px] text-zinc-500 mb-0.5">Will this happen again?</p>
                      <p className="text-[10px] text-zinc-600">Save as a reusable procedure for future cases.</p>
                    </div>
                    <button
                      onClick={() => {
                        // Create task from this guidance context
                        const alertContext = guidanceDrawerAlert;
                        const loopName = savedLoops.find(l => l.id === alertContext.loopId)?.title || 'Unknown Loop';
                        
                        // Prefill a new task with the new schema
                        setTaskFormData({
                          title: `Handle: ${alertContext.title || alertContext.description.slice(0, 40)}`,
                          description: `Situation: ${alertContext.context?.fullDescription || alertContext.description}`,
                          type: 'customer-ops' as TaskType, // default, will be derived
                          systems: [], // User can fill this in
                          procedureSteps: guidanceText.trim() ? [{
                            id: crypto.randomUUID(),
                            instructions: guidanceText,
                            guidance: `Created from guidance on "${loopName}" - Step: ${alertContext.stepId || 'Unknown'}`
                          }] : [],
                          escalationRules: ''
                        });
                        
                        // Close drawer and open task creation
                        setGuidanceDrawerAlert(null);
                        setGuidanceText('');
                        setDashboardNav('task');
                        setIsCreatingTask(true);
                        setIsNewTaskDrafting(true);
                      }}
                      className="px-3 py-1.5 text-[10px] text-zinc-500 hover:text-zinc-300 border border-zinc-800 hover:border-zinc-700 rounded transition-colors flex items-center gap-1.5"
                    >
                      <BookOpen size={10} />
                      Create Task
                    </button>
                  </div>
                  
                  {/* Primary action buttons */}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      onClick={() => {
                        setGuidanceDrawerAlert(null);
                        setGuidanceText('');
                      }}
                      className="px-3 py-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={() => {
                        // Apply guidance to the step and retry (one-off)
                        console.log('Apply guidance:', { 
                          alertId: guidanceDrawerAlert.id,
                          guidance: guidanceText,
                          loopId: guidanceDrawerAlert.loopId,
                          stepId: guidanceDrawerAlert.stepId
                        });
                        
                        // Mark alert as resolved
                        setAlerts(prev => prev.map(a => 
                          a.id === guidanceDrawerAlert.id ? { ...a, resolved: true } : a
                        ));
                        setGuidanceDrawerAlert(null);
                        setGuidanceText('');
                      }}
                      disabled={!guidanceText.trim()}
                      className={`px-4 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                        guidanceText.trim()
                          ? 'bg-white text-black hover:bg-zinc-200'
                          : 'bg-zinc-800 text-zinc-600 cursor-not-allowed'
                      }`}
                    >
                      Apply & retry
                    </button>
                  </div>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
        
        {/* ============================================================ */}
        {/* MISSING INPUT DRAWER - Collect required fields               */}
        {/* Opened when user clicks "Provide inputs" on MISSING_INPUT    */}
        {/* ============================================================ */}
        <AnimatePresence>
          {inputsDrawerAlert && (
            <>
              {/* Backdrop */}
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 bg-black/50 z-50"
                onClick={() => setInputsDrawerAlert(null)}
              />
              
              {/* Drawer */}
              <motion.div
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ type: 'spring', damping: 30, stiffness: 300 }}
                className="fixed right-0 top-0 bottom-0 w-[420px] bg-[#0c0c0e] border-l border-zinc-800 z-50 flex flex-col shadow-2xl"
              >
                {/* Header */}
                <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => setInputsDrawerAlert(null)}
                      className="p-1.5 hover:bg-zinc-800 rounded-lg transition-colors -ml-1"
                    >
                      <ChevronLeft size={16} className="text-zinc-400" />
                    </button>
                    <div>
                      <h2 className="text-base font-semibold text-white">Provide Inputs</h2>
                      <p className="text-[11px] text-zinc-500">Fill in the required fields to continue</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setInputsDrawerAlert(null)}
                    className="p-2 hover:bg-zinc-800 rounded-lg transition-colors"
                  >
                    <X size={16} className="text-zinc-400" />
                  </button>
                </div>
                
                {/* Content */}
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                  {/* Context */}
                  <div className="bg-zinc-900/50 border border-zinc-800/50 rounded-lg p-3">
                    <p className="text-xs text-zinc-500 mb-1">Loop: {inputsDrawerAlert.loopName}</p>
                    {inputsDrawerAlert.stepName && (
                      <p className="text-xs text-zinc-500">Step: {inputsDrawerAlert.stepName}</p>
                    )}
                  </div>
                  
                  {/* Required fields */}
                  <div className="space-y-4">
                    {inputsDrawerAlert.context?.requiredFields?.map((field) => (
                      <div key={field.key}>
                        <label className="block text-xs font-medium text-zinc-400 mb-1.5">{field.label}</label>
                        {field.type === 'select' && field.options ? (
                          <select
                            value={inputValues[field.key] || ''}
                            onChange={(e) => setInputValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                            className="w-full bg-zinc-900/50 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-zinc-600"
                          >
                            <option value="">Select an option...</option>
                            {field.options.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={inputValues[field.key] || ''}
                            onChange={(e) => setInputValues(prev => ({ ...prev, [field.key]: e.target.value }))}
                            placeholder={`Enter ${field.label.toLowerCase()}...`}
                            className="w-full bg-zinc-900/50 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-600"
                          />
                        )}
                      </div>
                    )) || (
                      <p className="text-sm text-zinc-500 italic">No specific fields defined</p>
                    )}
                  </div>
                </div>
                
                {/* Footer */}
                <div className="px-5 py-4 border-t border-zinc-800 flex items-center justify-end gap-3">
                  <button
                    onClick={() => setInputsDrawerAlert(null)}
                    className="px-4 py-2 text-sm text-zinc-400 hover:text-zinc-300 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={() => {
                      // TODO: Persist inputs to Loop state
                      console.log('Provide inputs:', {
                        alertId: inputsDrawerAlert.id,
                        inputs: inputValues,
                        loopId: inputsDrawerAlert.loopId,
                        stepId: inputsDrawerAlert.stepId
                      });
                      
                      // Mark alert as resolved
                      setAlerts(prev => prev.map(a => 
                        a.id === inputsDrawerAlert.id ? { ...a, resolved: true } : a
                      ));
                      setInputsDrawerAlert(null);
                      setInputValues({});
                    }}
                    className="px-4 py-2 bg-zinc-700 hover:bg-zinc-600 rounded-lg text-sm font-medium text-white transition-colors"
                  >
                    Submit
                  </button>
                </div>
              </motion.div>
            </>
          )}
        </AnimatePresence>
        
        {/* ============================================================ */}
        {/* MOVE TO TASK MODAL - Move/copy selected steps to Task Library */}
        {/* ============================================================ */}
        <MoveToTaskModal
          isOpen={showMoveToTaskModal}
          onClose={() => {
            setShowMoveToTaskModal(false);
            clearStepSelection();
          }}
          steps={loopState?.steps
            .filter(s => selectedStepIds.has(s.id))
            .map(s => ({
              id: s.id,
              title: s.title || '',
              instruction: s.actions?.[0]?.instruction || s.intent || '',
              system: s.actions?.[0]?.instruction?.includes('http') 
                ? { url: s.actions[0].instruction } 
                : undefined,
              guidance: s.guidance ? { text: typeof s.guidance === 'string' ? s.guidance : '' } : undefined
            })) || []
          }
          onMove={handleMoveStepsToTask}
          onCopy={handleCopyStepsToTask}
        />
        
        {/* ============================================================ */}
        {/* INSERT TASK MODAL - Insert task reference into loop          */}
        {/* ============================================================ */}
        <InsertTaskModal
          isOpen={showInsertTaskModal}
          onClose={() => setShowInsertTaskModal(false)}
          tasks={taskProcedures}
          onInsert={handleInsertTask}
          onCreateNew={() => {
            setShowInsertTaskModal(false);
            setDashboardNav('task');
            setIsCreatingTask(true);
          }}
        />
    </div>
  );
  }

  return null;
}