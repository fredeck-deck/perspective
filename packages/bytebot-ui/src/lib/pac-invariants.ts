/**
 * PAC Invariant Spine - Ontology, Guardrails & Decision Engine
 * 
 * This module implements the core invariants for the PAC (Perspective AI Chat) system:
 * - Loop: standing responsibility with triggers/cadence
 * - Procedure: finite execution unit, no triggers
 * - Steps: ordered actions with optional surface/source
 * 
 * INVARIANT RULES (enforced, not suggestions):
 * 1. Temporal Authority: Loop iff work-initiating temporality exists
 * 2. Non-Promotion: Procedure→Loop only with explicit triggers
 * 3. Extraction Asymmetry: Loop→Procedure allowed for complexity
 * 4. Structural Fidelity: Preserve user step order/intent
 * 5. Inference with Reversibility: Assertive but editable
 * 6. High-Consequence Guardrail: Surface assumptions for risky ops
 * 7. Surface Requirement: Ask for missing surfaces in Loops
 * 8. Lifecycle Authority: Procedures publish, Loops deploy
 * 9. Continuity: Detect scope shifts, never silently overwrite
 */

// ============================================================
// CONFIGURATION - Single source for all thresholds
// ============================================================

export const PAC_CONFIG = {
  // Extraction thresholds (configurable, not hardcoded)
  extraction: {
    minConditionalSteps: 3,           // Min steps in conditional to suggest extraction
    minSourcesInBranch: 2,            // Min different sources to suggest extraction
    maxStepsBeforeRequired: 5,        // Force extraction above this
    maxBranchDepth: 2,                // Nested conditionals threshold
  },
  
  // Step materialization
  steps: {
    maxStepsToInfer: 10,              // Don't infer more than this many steps
    mergeRedundancyThreshold: 0.85,   // Similarity threshold for merging
  },
  
  // Temporal inference defaults
  temporal: {
    defaultPollingIntervalMinutes: 15,
    defaultBusinessHoursStart: 9,     // 9 AM
    defaultBusinessHoursEnd: 17,      // 5 PM
    defaultTimezone: 'America/New_York',
  },
  
  // Confidence thresholds
  confidence: {
    highConfidence: 0.8,
    mediumConfidence: 0.5,
    lowConfidence: 0.3,
  },
  
  // Scope shift detection
  scopeShift: {
    domainChangeThreshold: 0.7,       // How different domains need to be
    minOverlapForSameScope: 0.3,      // Minimum overlap to stay in scope
  },
} as const;

// ============================================================
// TYPES - Core data structures
// ============================================================

export type ArtifactType = 'loop' | 'procedure';

export type TemporalityEvidence = {
  type: 'explicit-cadence' | 'standing-trigger' | 'subscription-language' | 'none';
  pattern: string;
  matchedText: string;
  confidence: number;
};

export type ClassificationResult = {
  type: ArtifactType;
  confidence: number;
  evidence: TemporalityEvidence[];
  reasoning: string;
};

export type InferenceMetadata = {
  inferred: boolean;
  evidence?: string;
  confidence?: number;
  source: 'user-explicit' | 'pac-inferred' | 'default';
  timestamp: string;
  reversible: boolean;
};

export type MaterializedStep = {
  id: string;
  content: string;
  order: number;
  surface?: string;
  metadata: InferenceMetadata;
  inputs?: { label: string; inferred: boolean }[];
  outputs?: { label: string; inferred: boolean }[];
};

export type ConsequenceLevel = 'high' | 'medium' | 'low';

export type ConsequenceClassification = {
  level: ConsequenceLevel;
  reasons: string[];
  requiresConfirmation: boolean;
  blocksDeploy: boolean;
};

export type ScopeShiftResult = {
  isShift: boolean;
  confidence: number;
  newDomain?: string;
  currentDomain?: string;
  recommendation: 'continue' | 'branch' | 'ask';
  message?: string;
};

export type SurfaceRequirement = {
  required: boolean;
  suggestedSurfaces?: string[];
  ambiguous: boolean;
  blocksDeploy: boolean;
  message?: string;
};

// ============================================================
// A) ARTIFACT TYPE DECISION ENGINE
// ============================================================

/**
 * Classifies user text as Loop or Procedure based ONLY on temporal authority.
 * 
 * MUST classify as Loop iff work-initiating temporality is present:
 * - Explicit cadence: "every day", "every 5 minutes", "weekly"
 * - Standing trigger: "monitor", "whenever", "when a new ticket arrives"
 * - Subscription language: "keep an eye on", "alert me when"
 * 
 * MUST NOT use as classification signals:
 * - Step count
 * - Presence of branching
 * - Importance/high consequence
 * - References to real systems
 */
export function classifyArtifact(
  userText: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _context?: { existingType?: ArtifactType; existingTitle?: string }
): ClassificationResult {
  const lowerText = userText.toLowerCase();
  const evidence: TemporalityEvidence[] = [];
  
  // ========================================
  // Explicit Cadence Detection
  // ========================================
  const explicitCadencePatterns = [
    { regex: /every\s+(day|morning|evening|night|hour|minute|week|month)/i, desc: 'daily/weekly/monthly cadence' },
    { regex: /every\s+\d+\s*(minutes?|hours?|days?|weeks?|months?)/i, desc: 'numeric interval' },
    { regex: /\b(daily|weekly|monthly|hourly)\b/i, desc: 'frequency keyword' },
    { regex: /at\s+\d{1,2}(:\d{2})?\s*(am|pm)/i, desc: 'scheduled time' },
    { regex: /on\s+(mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?)/i, desc: 'day-of-week schedule' },
    { regex: /run\s+(this\s+)?(every|daily|weekly)/i, desc: 'run frequency' },
    { regex: /schedule\s+(this|to\s+run|it\s+to)/i, desc: 'scheduling intent' },
    { regex: /on\s+a\s+schedule/i, desc: 'scheduled execution' },
    { regex: /\bcron\b/i, desc: 'cron job reference' },
    { regex: /recurring\s+(task|job|process|check)/i, desc: 'recurring execution' },
  ];
  
  for (const { regex, desc } of explicitCadencePatterns) {
    const match = lowerText.match(regex);
    if (match) {
      evidence.push({
        type: 'explicit-cadence',
        pattern: desc,
        matchedText: match[0],
        confidence: 0.9,
      });
    }
  }
  
  // ========================================
  // Standing Trigger Detection
  // ========================================
  const standingTriggerPatterns = [
    { regex: /monitor(ing)?\s+(for\s+)?(new|incoming|the)/i, desc: 'monitoring trigger' },
    { regex: /watch(ing)?\s+(for\s+)?(new|incoming|the)/i, desc: 'watching trigger' },
    { regex: /whenever\s+(a\s+new|there'?s|something)/i, desc: 'whenever trigger' },
    { regex: /when\s+(a\s+new|there'?s\s+a\s+new|something\s+new)/i, desc: 'when-new trigger' },
    { regex: /when\s+.{0,30}\s+(appears?|arrives?|comes?\s+in|is\s+created|is\s+submitted)/i, desc: 'arrival trigger' },
    { regex: /triggered?\s+by\s+(a\s+)?(new|incoming|event)/i, desc: 'explicit trigger' },
    { regex: /in\s+response\s+to\s+(a\s+)?(new|incoming)/i, desc: 'response trigger' },
    { regex: /check(ing)?\s+for\s+(new|incoming)/i, desc: 'check-for trigger' },
    { regex: /continuously|constantly|always\s+running/i, desc: 'continuous execution' },
  ];
  
  for (const { regex, desc } of standingTriggerPatterns) {
    const match = lowerText.match(regex);
    if (match) {
      evidence.push({
        type: 'standing-trigger',
        pattern: desc,
        matchedText: match[0],
        confidence: 0.85,
      });
    }
  }
  
  // ========================================
  // Subscription Language Detection
  // ========================================
  const subscriptionPatterns = [
    { regex: /keep\s+(an?\s+)?eye\s+on/i, desc: 'monitoring subscription' },
    { regex: /alert\s+me\s+when/i, desc: 'alert subscription' },
    { regex: /notify\s+(me\s+)?when/i, desc: 'notification subscription' },
    { regex: /let\s+me\s+know\s+(when|if)/i, desc: 'notification request' },
    { regex: /send\s+(me\s+)?(an?\s+)?(alert|notification)\s+when/i, desc: 'alert request' },
    { regex: /flag\s+(any|new|incoming)/i, desc: 'flagging request' },
    { regex: /track\s+(all\s+)?(new|incoming)/i, desc: 'tracking request' },
  ];
  
  for (const { regex, desc } of subscriptionPatterns) {
    const match = lowerText.match(regex);
    if (match) {
      evidence.push({
        type: 'subscription-language',
        pattern: desc,
        matchedText: match[0],
        confidence: 0.8,
      });
    }
  }
  
  // ========================================
  // Classification Decision
  // ========================================
  const hasTemporalEvidence = evidence.length > 0;
  const maxConfidence = evidence.length > 0 
    ? Math.max(...evidence.map(e => e.confidence))
    : 0;
  
  // Calculate overall confidence
  const overallConfidence = hasTemporalEvidence
    ? Math.min(0.95, maxConfidence + (evidence.length - 1) * 0.05)
    : 0.9; // High confidence it's a procedure if no temporality
  
  // Generate reasoning
  let reasoning: string;
  if (hasTemporalEvidence) {
    const evidenceTypes = [...new Set(evidence.map(e => e.type))];
    reasoning = `Classified as Loop: detected ${evidenceTypes.join(', ')} in "${evidence[0].matchedText}"`;
  } else {
    reasoning = 'Classified as Procedure: no work-initiating temporality detected (no triggers, cadence, or subscription language)';
  }
  
  return {
    type: hasTemporalEvidence ? 'loop' : 'procedure',
    confidence: overallConfidence,
    evidence: evidence.length > 0 ? evidence : [{
      type: 'none',
      pattern: 'no temporality signals',
      matchedText: '',
      confidence: 0.9,
    }],
    reasoning,
  };
}

// ============================================================
// B) PROCEDURE → LOOP PROMOTION GUARD
// ============================================================

export type PromotionDecision = {
  allowed: boolean;
  reason: string;
  evidence?: TemporalityEvidence[];
  guidanceMessage?: string;
};

/**
 * Guards against invalid Procedure→Loop promotion.
 * 
 * INVARIANT: Promotion allowed ONLY when trigger/recurrence is explicitly present.
 * MUST NOT invent triggers to make something deployable.
 */
export function canPromoteProcedureToLoop(
  userText: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _existingProcedure?: { title?: string; steps?: unknown[] }
): PromotionDecision {
  const classification = classifyArtifact(userText);
  
  if (classification.type === 'loop') {
    return {
      allowed: true,
      reason: classification.reasoning,
      evidence: classification.evidence,
    };
  }
  
  // Promotion blocked - provide guidance
  return {
    allowed: false,
    reason: 'No work-initiating temporality detected',
    guidanceMessage: `Procedures define *how* to execute a task—the steps and logic.

To create a Loop, describe *when* it should run:
• **Schedule:** "every morning at 9am", "weekly on Mondays"
• **Trigger:** "when a new ticket arrives", "when a customer signs up"
• **Continuous:** "continuously monitor for new emails"

Once you add timing, I'll automatically create a Loop for you.`,
  };
}

/**
 * Detects explicit user requests to convert to Loop.
 */
export function isExplicitLoopRequest(userText: string): boolean {
  const patterns = [
    /\b(make|turn|convert)\s+(this|it)\s+(into\s+)?(a\s+)?loop\b/i,
    /\b(create|start)\s+(a\s+)?loop\s+(from|with|for)\s+this\b/i,
    /\bthis\s+should\s+be\s+a\s+loop\b/i,
    /\bdeploy\s+this\b/i,
  ];
  
  return patterns.some(p => p.test(userText));
}

// ============================================================
// C) LOOP → PROCEDURE EXTRACTION (REFACTORER)
// ============================================================

export type ExtractionCandidate = {
  stepIds: number[];
  reason: string;
  suggestedName: string;
  confidence: number;
  required: boolean;
};

export type ExtractionResult = {
  shouldExtract: boolean;
  candidates: ExtractionCandidate[];
  message?: string;
};

/**
 * Analyzes loop steps to suggest/require extraction into Procedures.
 * 
 * INVARIANT: Extraction must preserve Loop trigger/cadence/deploy semantics.
 * Only extracts execution logic, never temporal authority.
 */
export function analyzeForExtraction(
  steps: Array<{ id: number; title?: string; desc?: string; system?: string }>,
  config: typeof PAC_CONFIG.extraction = PAC_CONFIG.extraction
): ExtractionResult {
  if (!steps || steps.length < config.minConditionalSteps) {
    return { shouldExtract: false, candidates: [] };
  }
  
  const candidates: ExtractionCandidate[] = [];
  
  // Analyze for conditional sequences
  let conditionalSequence: number[] = [];
  let sourcesInSequence = new Set<string>();
  let branchDepth = 0;
  
  steps.forEach((step, idx) => {
    const content = (step.title || step.desc || '').toLowerCase();
    
    // Detect conditional start
    const isConditionalStart = /\b(if|when|in\s+case|should|depending\s+on)\b/.test(content);
    const isNestedConditional = /\b(otherwise|else|if\s+not|if\s+instead)\b/.test(content);
    const hasRetryWait = /\b(retry|wait|poll|timeout|until|repeat)\b/.test(content);
    
    if (isConditionalStart) {
      conditionalSequence.push(step.id);
      if (step.system) sourcesInSequence.add(step.system);
    } else if (conditionalSequence.length > 0) {
      // Continue sequence if we're in one
      conditionalSequence.push(step.id);
      if (step.system) sourcesInSequence.add(step.system);
    }
    
    if (isNestedConditional) {
      branchDepth++;
    }
    
    // Check for extraction trigger conditions
    const shouldSuggest = (
      conditionalSequence.length >= config.minConditionalSteps ||
      sourcesInSequence.size >= config.minSourcesInBranch ||
      branchDepth >= config.maxBranchDepth ||
      hasRetryWait && conditionalSequence.length >= 2
    );
    
    const shouldRequire = (
      conditionalSequence.length >= config.maxStepsBeforeRequired ||
      (sourcesInSequence.size >= 3 && conditionalSequence.length >= 3)
    );
    
    // Generate candidate if conditions met and sequence ends
    if (shouldSuggest && (idx === steps.length - 1 || !isConditionalStart)) {
      // Generate name from first conditional step
      let suggestedName = 'Handle this flow';
      const firstStep = steps.find(s => conditionalSequence.includes(s.id));
      if (firstStep) {
        const title = firstStep.title || firstStep.desc || '';
        const match = title.match(/(?:if|when|handle)\s+(.{10,50}?)(?:\.|,|then|$)/i);
        if (match) {
          suggestedName = `Handle ${match[1].trim().toLowerCase()}`;
        }
      }
      
      let reason: string;
      if (conditionalSequence.length >= config.maxStepsBeforeRequired) {
        reason = `Complex flow with ${conditionalSequence.length} steps exceeds threshold`;
      } else if (sourcesInSequence.size >= config.minSourcesInBranch) {
        reason = `Flow spans ${sourcesInSequence.size} different systems`;
      } else if (branchDepth >= config.maxBranchDepth) {
        reason = 'Deep branching detected';
      } else {
        reason = `Multi-step conditional sequence (${conditionalSequence.length} steps)`;
      }
      
      candidates.push({
        stepIds: [...conditionalSequence],
        reason,
        suggestedName,
        confidence: shouldRequire ? 0.9 : 0.7,
        required: shouldRequire,
      });
      
      // Reset for next sequence
      conditionalSequence = [];
      sourcesInSequence = new Set();
      branchDepth = 0;
    }
  });
  
  return {
    shouldExtract: candidates.length > 0,
    candidates,
    message: candidates.length > 0
      ? candidates[0].required
        ? 'Extraction recommended for manageability'
        : 'Consider extracting this flow as a reusable procedure'
      : undefined,
  };
}

// ============================================================
// D) STEP MATERIALIZATION
// ============================================================

export type MaterializationResult = {
  steps: MaterializedStep[];
  hadExplicitStructure: boolean;
  inferenceApplied: boolean;
  warnings?: string[];
};

/**
 * Materializes user text into discrete steps.
 * 
 * INVARIANT: Preserve logical sequence + intent of user steps.
 * Explicit user steps are authoritative; merge only removes redundancy.
 */
export function materializeSteps(userText: string): MaterializationResult {
  const timestamp = new Date().toISOString();
  const steps: MaterializedStep[] = [];
  const warnings: string[] = [];
  
  // Check for explicit step structure
  // Patterns: "Step N: ...", "1. ...", bullet points
  
  let hadExplicitStructure = false;
  const matches: Array<{ order: number; content: string }> = [];
  
  // Try numbered "Step N:" format
  const stepNPattern = /step\s*(\d+)[:\.\s]+(.+?)(?=step\s*\d+|$)/gi;
  let match;
  while ((match = stepNPattern.exec(userText)) !== null) {
    matches.push({ order: parseInt(match[1]), content: match[2].trim() });
  }
  
  if (matches.length > 0) {
    hadExplicitStructure = true;
  } else {
    // Try numbered list "1. ..." format
    const numberedPattern = /^(\d+)\.\s*(.+)$/gm;
    while ((match = numberedPattern.exec(userText)) !== null) {
      matches.push({ order: parseInt(match[1]), content: match[2].trim() });
    }
    
    if (matches.length > 0) {
      hadExplicitStructure = true;
    }
  }
  
  if (hadExplicitStructure) {
    // Sort by order and create steps
    matches.sort((a, b) => a.order - b.order);
    
    for (let i = 0; i < matches.length; i++) {
      const { content } = matches[i];
      
      // Extract surface hints from content
      const surfaceMatch = content.match(/\b(?:on|in|at|using)\s+([A-Z][a-zA-Z]+(?:\.[a-z]+)?)/);
      
      steps.push({
        id: `step-${Date.now()}-${i}`,
        content: content.replace(/\s*\(on\s+.+?\)\s*$/, '').trim(),
        order: i + 1,
        surface: surfaceMatch ? surfaceMatch[1] : undefined,
        metadata: {
          inferred: false,
          source: 'user-explicit',
          timestamp,
          reversible: true,
        },
      });
    }
  } else {
    // Infer steps from loose text (assertive-by-default)
    const inferredSteps = inferStepsFromText(userText);
    
    for (let i = 0; i < Math.min(inferredSteps.length, PAC_CONFIG.steps.maxStepsToInfer); i++) {
      steps.push({
        id: `step-${Date.now()}-${i}`,
        content: inferredSteps[i].content,
        order: i + 1,
        surface: inferredSteps[i].surface,
        metadata: {
          inferred: true,
          evidence: inferredSteps[i].evidence,
          confidence: inferredSteps[i].confidence,
          source: 'pac-inferred',
          timestamp,
          reversible: true,
        },
        inputs: inferredSteps[i].inputs,
        outputs: inferredSteps[i].outputs,
      });
    }
    
    if (inferredSteps.length > PAC_CONFIG.steps.maxStepsToInfer) {
      warnings.push(`Truncated to ${PAC_CONFIG.steps.maxStepsToInfer} steps (${inferredSteps.length} detected)`);
    }
  }
  
  return {
    steps,
    hadExplicitStructure,
    inferenceApplied: !hadExplicitStructure && steps.length > 0,
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}

/**
 * Infers steps from unstructured text.
 * Internal helper for materializeSteps.
 */
function inferStepsFromText(text: string): Array<{
  content: string;
  surface?: string;
  evidence: string;
  confidence: number;
  inputs?: { label: string; inferred: boolean }[];
  outputs?: { label: string; inferred: boolean }[];
}> {
  const steps: Array<{
    content: string;
    surface?: string;
    evidence: string;
    confidence: number;
    inputs?: { label: string; inferred: boolean }[];
    outputs?: { label: string; inferred: boolean }[];
  }> = [];
  
  // Split by action verbs and sentence boundaries
  const actionVerbs = /\b(access|open|go\s+to|navigate|click|enter|type|fill|submit|send|check|verify|confirm|update|create|delete|find|search|select|choose|download|upload|attach|copy|paste|save|close|log\s*in|sign\s*in)\b/gi;
  
  // Split on action verbs or sentence boundaries
  const sentences = text.split(/(?<=[.!?])\s+|(?=\b(?:then|next|after\s+that|finally|first|second|third)\b)/i);
  
  for (const sentence of sentences) {
    if (sentence.trim().length < 5) continue;
    
    // Check if contains action verb
    const hasAction = actionVerbs.test(sentence);
    actionVerbs.lastIndex = 0; // Reset regex state
    
    if (hasAction || sentence.length > 20) {
      // Extract surface from sentence
      const surfacePatterns = [
        /\b(?:on|in|at|using|via)\s+([A-Z][a-zA-Z]+(?:\.[a-z]+)?)/,
        /\b([A-Z][a-zA-Z]+(?:CRM|ERP|Portal|App|System))\b/,
      ];
      
      let surface: string | undefined;
      for (const pattern of surfacePatterns) {
        const match = sentence.match(pattern);
        if (match) {
          surface = match[1];
          break;
        }
      }
      
      // Infer inputs/outputs
      const inputs: { label: string; inferred: boolean }[] = [];
      const outputs: { label: string; inferred: boolean }[] = [];
      
      // Input patterns
      if (/\b(using|with|based\s+on)\s+(the\s+)?(\w+\s+)?(id|number|code|name)/i.test(sentence)) {
        inputs.push({ label: 'Identifier', inferred: true });
      }
      if (/\b(customer|user|client|account)\b/i.test(sentence)) {
        inputs.push({ label: 'Customer reference', inferred: true });
      }
      
      // Output patterns
      if (/\b(get|retrieve|fetch|pull|extract)\b/i.test(sentence)) {
        outputs.push({ label: 'Retrieved data', inferred: true });
      }
      if (/\b(send|notify|email|message)\b/i.test(sentence)) {
        outputs.push({ label: 'Communication sent', inferred: true });
      }
      
      steps.push({
        content: sentence.trim(),
        surface,
        evidence: hasAction ? 'action verb detected' : 'sentence structure',
        confidence: hasAction ? 0.8 : 0.6,
        inputs: inputs.length > 0 ? inputs : undefined,
        outputs: outputs.length > 0 ? outputs : undefined,
      });
    }
  }
  
  return steps;
}

// ============================================================
// E) TEMPORAL INFERENCE (REVERSIBLE DEFAULTS)
// ============================================================

export type TemporalInference = {
  cadence?: {
    value: string;
    intervalMinutes?: number;
    metadata: InferenceMetadata;
  };
  executionWindow?: {
    startHour: number;
    endHour: number;
    timezone: string;
    days?: string[];
    metadata: InferenceMetadata;
  };
  needsClarification: boolean;
  clarificationQuestion?: string;
};

/**
 * Infers temporal defaults from user intent.
 * 
 * INVARIANT: Apply inferred defaults immediately (assertive-by-default).
 * All inferences are stored with metadata for later editing.
 */
export function inferTemporalDefaults(userText: string): TemporalInference {
  const lowerText = userText.toLowerCase();
  const timestamp = new Date().toISOString();
  const result: TemporalInference = { needsClarification: false };
  
  // ========================================
  // Cadence Inference
  // ========================================
  
  // Explicit cadence
  const everyMatch = userText.match(/every\s+(\d+)?\s*(day|hour|minute|week|month|morning|evening)/i);
  if (everyMatch) {
    const num = everyMatch[1] ? parseInt(everyMatch[1]) : 1;
    const unit = everyMatch[2].toLowerCase();
    
    let intervalMinutes: number;
    switch (unit) {
      case 'minute': intervalMinutes = num; break;
      case 'hour': intervalMinutes = num * 60; break;
      case 'day': case 'morning': case 'evening': intervalMinutes = num * 24 * 60; break;
      case 'week': intervalMinutes = num * 7 * 24 * 60; break;
      case 'month': intervalMinutes = num * 30 * 24 * 60; break;
      default: intervalMinutes = PAC_CONFIG.temporal.defaultPollingIntervalMinutes;
    }
    
    result.cadence = {
      value: everyMatch[0],
      intervalMinutes,
      metadata: {
        inferred: false,
        source: 'user-explicit',
        timestamp,
        reversible: true,
      },
    };
  }
  // Implied monitoring cadence
  else if (/monitor|watch|check\s+for|keep\s+an?\s+eye/i.test(lowerText)) {
    result.cadence = {
      value: `every ${PAC_CONFIG.temporal.defaultPollingIntervalMinutes} minutes`,
      intervalMinutes: PAC_CONFIG.temporal.defaultPollingIntervalMinutes,
      metadata: {
        inferred: true,
        evidence: 'monitoring intent implies polling',
        confidence: 0.7,
        source: 'pac-inferred',
        timestamp,
        reversible: true,
      },
    };
  }
  
  // ========================================
  // Execution Window Inference
  // ========================================
  
  // Explicit business hours
  if (/business\s+hours?/i.test(lowerText)) {
    const tzMatch = lowerText.match(/\b(et|pt|ct|mt|est|pst|cst|mst|utc)\b/i);
    const timezone = tzMatch 
      ? normalizeTimezone(tzMatch[1])
      : PAC_CONFIG.temporal.defaultTimezone;
    
    result.executionWindow = {
      startHour: PAC_CONFIG.temporal.defaultBusinessHoursStart,
      endHour: PAC_CONFIG.temporal.defaultBusinessHoursEnd,
      timezone,
      days: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
      metadata: {
        inferred: false,
        source: 'user-explicit',
        timestamp,
        reversible: true,
      },
    };
  }
  // Explicit time range
  else {
    const timeRangeMatch = userText.match(/(\d{1,2})(:\d{2})?\s*(am|pm)?\s*(-|to|until)\s*(\d{1,2})(:\d{2})?\s*(am|pm)?/i);
    if (timeRangeMatch) {
      let startHour = parseInt(timeRangeMatch[1]);
      let endHour = parseInt(timeRangeMatch[5]);
      
      if (timeRangeMatch[3]?.toLowerCase() === 'pm' && startHour < 12) startHour += 12;
      if (timeRangeMatch[7]?.toLowerCase() === 'pm' && endHour < 12) endHour += 12;
      
      result.executionWindow = {
        startHour,
        endHour,
        timezone: PAC_CONFIG.temporal.defaultTimezone,
        metadata: {
          inferred: false,
          source: 'user-explicit',
          timestamp,
          reversible: true,
        },
      };
    }
  }
  
  // ========================================
  // Unclear Intent - Ask
  // ========================================
  
  // If user wants autonomous running but we have no specifics
  if (/\b(run|start|deploy)\s+(this|the)\s+(loop|task|job)\b/i.test(lowerText) && !result.cadence) {
    result.needsClarification = true;
    result.clarificationQuestion = 'How often should this run? (e.g., "every hour", "daily at 9am", "when a new ticket arrives")';
  }
  
  return result;
}

/**
 * Normalize timezone abbreviation to full timezone string.
 */
function normalizeTimezone(abbrev: string): string {
  const map: Record<string, string> = {
    'et': 'America/New_York',
    'est': 'America/New_York',
    'pt': 'America/Los_Angeles',
    'pst': 'America/Los_Angeles',
    'ct': 'America/Chicago',
    'cst': 'America/Chicago',
    'mt': 'America/Denver',
    'mst': 'America/Denver',
    'utc': 'UTC',
  };
  return map[abbrev.toLowerCase()] || PAC_CONFIG.temporal.defaultTimezone;
}

// ============================================================
// F) HIGH-CONSEQUENCE GUARDRAIL
// ============================================================

/**
 * Classifies consequence level of actions/inputs.
 * 
 * High: money movement, irreversible comms, identity matching
 * Low: wrong URL, element not found, retry cadence
 */
export function classifyConsequence(
  text: string,
  context?: { hasFinancialData?: boolean; hasPersonalData?: boolean }
): ConsequenceClassification {
  const lowerText = text.toLowerCase();
  const reasons: string[] = [];
  let level: ConsequenceLevel = 'low';
  
  // ========================================
  // High Consequence Patterns
  // ========================================
  
  // Money movement
  const moneyPatterns = [
    /\b(transfer|send|move|wire)\s+(money|funds|payment)/i,
    /\b(refund|reimburse|payout|disburse)/i,
    /\b(charge|bill|invoice|debit)/i,
    /\b(payment|transaction)\s+(of|for)\s+\$?\d/i,
    /\bdefer\s+(a\s+)?payment\b/i,
  ];
  
  for (const pattern of moneyPatterns) {
    if (pattern.test(lowerText)) {
      reasons.push('Financial operation detected');
      level = 'high';
      break;
    }
  }
  
  // Irreversible external communications
  const commPatterns = [
    /\b(send|email|message|notify)\s+(the\s+)?(customer|client|user)/i,
    /\b(reply|respond)\s+to\s+(the\s+)?(customer|client)/i,
    /\bpost\s+(to|on)\s+(social|twitter|linkedin|slack)/i,
  ];
  
  for (const pattern of commPatterns) {
    if (pattern.test(lowerText) && level !== 'high') {
      reasons.push('External communication detected');
      level = 'high';
      break;
    }
  }
  
  // Identity matching with sensitive identifiers
  const identityPatterns = [
    /\b(ssn|social\s+security|tax\s+id)/i,
    /\b(passport|driver'?s?\s+license)/i,
    /\b(bank\s+account|routing\s+number)/i,
    /\bdate\s+of\s+birth\b/i,
  ];
  
  for (const pattern of identityPatterns) {
    if (pattern.test(lowerText)) {
      reasons.push('Sensitive identity data detected');
      level = 'high';
      break;
    }
  }
  
  // Account modifications
  const accountPatterns = [
    /\b(delete|remove|cancel)\s+(the\s+)?(account|profile|user)/i,
    /\b(disable|suspend|terminate)\s+(the\s+)?(account|access)/i,
    /\b(change|update)\s+(the\s+)?(password|credentials)/i,
  ];
  
  for (const pattern of accountPatterns) {
    if (pattern.test(lowerText) && level !== 'high') {
      reasons.push('Account modification detected');
      level = 'high';
      break;
    }
  }
  
  // ========================================
  // Medium Consequence Patterns
  // ========================================
  
  if (level === 'low') {
    const mediumPatterns = [
      /\b(update|modify|change)\s+(the\s+)?(record|data|entry)/i,
      /\bcreate\s+(a\s+)?(new\s+)?(record|entry|ticket)/i,
      /\bclose\s+(the\s+)?(ticket|case|issue)/i,
    ];
    
    for (const pattern of mediumPatterns) {
      if (pattern.test(lowerText)) {
        reasons.push('Data modification detected');
        level = 'medium';
        break;
      }
    }
  }
  
  // ========================================
  // Context amplifiers
  // ========================================
  
  if (context?.hasFinancialData && level === 'medium') {
    level = 'high';
    reasons.push('Financial data context');
  }
  
  if (context?.hasPersonalData && level === 'medium') {
    level = 'high';
    reasons.push('Personal data context');
  }
  
  return {
    level,
    reasons: reasons.length > 0 ? reasons : ['No high-consequence patterns detected'],
    requiresConfirmation: level === 'high',
    blocksDeploy: level === 'high' && reasons.some(r => 
      r.includes('Financial') || r.includes('Sensitive identity')
    ),
  };
}

// ============================================================
// G) SURFACE REQUIREMENT LOGIC
// ============================================================

/**
 * Checks if surface/source is properly specified for a Loop.
 * 
 * INVARIANT: If no surface implied/specified, ask.
 * If surface exists but ambiguous/mismatched, proceed (don't block).
 */
export function checkSurfaceRequirement(
  steps: Array<{ surface?: string; content: string }>,
  userText: string
): SurfaceRequirement {
  // Check if any step has a surface
  const stepsWithSurface = steps.filter(s => s.surface);
  const allSurfaces = stepsWithSurface.map(s => s.surface!);
  const uniqueSurfaces = [...new Set(allSurfaces)];
  
  // Try to extract surface from user text
  const surfacePatterns = [
    /\b(?:on|in|at|using|via)\s+([A-Z][a-zA-Z]+(?:\.[a-z]+)?)/g,
    /\b([A-Z][a-zA-Z]*(?:CRM|ERP|Portal|App|System|\.com|\.io))\b/g,
  ];
  
  const extractedSurfaces: string[] = [];
  for (const pattern of surfacePatterns) {
    let match;
    while ((match = pattern.exec(userText)) !== null) {
      extractedSurfaces.push(match[1]);
    }
  }
  
  // No surface anywhere - ask
  if (uniqueSurfaces.length === 0 && extractedSurfaces.length === 0) {
    return {
      required: true,
      ambiguous: false,
      blocksDeploy: false, // Don't block, but ask
      message: 'Where does this happen? (which system, site, or app)',
    };
  }
  
  // Surface exists but might be ambiguous
  const combinedSurfaces = [...new Set([...uniqueSurfaces, ...extractedSurfaces])];
  if (combinedSurfaces.length > 3) {
    return {
      required: false,
      suggestedSurfaces: combinedSurfaces.slice(0, 3),
      ambiguous: true,
      blocksDeploy: false, // Don't block
      message: `Multiple systems detected (${combinedSurfaces.join(', ')}). You can refine later.`,
    };
  }
  
  return {
    required: false,
    suggestedSurfaces: combinedSurfaces,
    ambiguous: false,
    blocksDeploy: false,
  };
}

// ============================================================
// I) SCOPE SHIFT DETECTION
// ============================================================

/**
 * Detects major scope shift from current artifact.
 * 
 * INVARIANT: Never silently overwrite/discard existing artifact.
 * When detected, prompt to branch or create new.
 */
export function detectScopeShift(
  newText: string,
  existingArtifact?: {
    title?: string;
    steps?: Array<{ content?: string; surface?: string }>;
    description?: string;
  }
): ScopeShiftResult {
  if (!existingArtifact || !existingArtifact.steps?.length) {
    return {
      isShift: false,
      confidence: 1.0,
      recommendation: 'continue',
    };
  }
  
  // Extract domains/systems from existing artifact
  const existingDomains = new Set<string>();
  const existingKeywords = new Set<string>();
  
  // From title
  if (existingArtifact.title) {
    const titleWords = existingArtifact.title.toLowerCase().split(/\s+/);
    titleWords.forEach(w => existingKeywords.add(w));
  }
  
  // From steps
  existingArtifact.steps.forEach(step => {
    if (step.surface) {
      existingDomains.add(step.surface.toLowerCase());
    }
    if (step.content) {
      // Extract nouns/systems
      const systems = step.content.match(/\b[A-Z][a-z]+(?:[A-Z][a-z]+)*\b/g);
      systems?.forEach(s => existingDomains.add(s.toLowerCase()));
    }
  });
  
  // Extract domains from new text
  const newDomains = new Set<string>();
  const newSystems = newText.match(/\b[A-Z][a-z]+(?:[A-Z][a-z]+)*\b/g);
  newSystems?.forEach(s => newDomains.add(s.toLowerCase()));
  
  // Check for explicit new artifact signals
  const newArtifactSignals = [
    /\b(new|different|another)\s+(loop|procedure|task|workflow)\b/i,
    /\b(start\s+fresh|from\s+scratch)\b/i,
    /\b(unrelated|separate|independent)\b/i,
    /\bforget\s+(about\s+)?(this|the\s+previous|what\s+we)\b/i,
  ];
  
  for (const pattern of newArtifactSignals) {
    if (pattern.test(newText)) {
      return {
        isShift: true,
        confidence: 0.9,
        recommendation: 'ask',
        message: 'This sounds like a new, separate task. Would you like to continue refining the current one, or start a new one?',
      };
    }
  }
  
  // Calculate domain overlap
  const domainOverlap = [...existingDomains].filter(d => newDomains.has(d)).length;
  const overlapRatio = existingDomains.size > 0
    ? domainOverlap / existingDomains.size
    : 1;
  
  // Detect topic change
  const topicChangePatterns = [
    /\b(instead|rather|switch\s+to|move\s+to|change\s+to)\b/i,
    /\b(actually|wait|hold\s+on|never\s*mind)\b/i,
  ];
  
  const hasTopicChange = topicChangePatterns.some(p => p.test(newText));
  
  // Determine if shift
  const isShift = overlapRatio < PAC_CONFIG.scopeShift.minOverlapForSameScope || hasTopicChange;
  
  if (isShift) {
    return {
      isShift: true,
      confidence: hasTopicChange ? 0.8 : (1 - overlapRatio),
      currentDomain: [...existingDomains].slice(0, 2).join(', '),
      newDomain: [...newDomains].slice(0, 2).join(', '),
      recommendation: 'ask',
      message: hasTopicChange
        ? 'This seems like a change of direction. Continue here or create a new artifact?'
        : `This involves different systems (${[...newDomains].slice(0, 2).join(', ')}) than your current flow (${[...existingDomains].slice(0, 2).join(', ')}). Continue here or start a new one?`,
    };
  }
  
  return {
    isShift: false,
    confidence: overlapRatio,
    recommendation: 'continue',
  };
}

// ============================================================
// ACCEPTANCE TESTS
// ============================================================

/**
 * Run all acceptance tests for PAC invariants.
 * Returns test results for each test case.
 */
export function runAcceptanceTests(): Array<{
  name: string;
  passed: boolean;
  expected: string;
  actual: string;
}> {
  const results: Array<{ name: string; passed: boolean; expected: string; actual: string }> = [];
  
  // TEST 1: Procedure with steps, no trigger → stays Procedure
  {
    const input = 'Defer a payment. Step 1, access the user\'s profile (on CustomerCRM.com) Step 2. verify eligibility Step 3. if eligible, defer payment Step 4. communicate to the user the outcome';
    const classification = classifyArtifact(input);
    const passed = classification.type === 'procedure';
    results.push({
      name: '1. Procedure with steps, no trigger → stays Procedure',
      passed,
      expected: 'procedure',
      actual: classification.type,
    });
  }
  
  // TEST 2: Procedure text with explicit trigger → becomes Loop
  {
    const input = 'Every day at 9am, check for new tickets and respond to them';
    const classification = classifyArtifact(input);
    const passed = classification.type === 'loop';
    results.push({
      name: '2. Procedure text with explicit trigger → becomes Loop',
      passed,
      expected: 'loop',
      actual: classification.type,
    });
  }
  
  // TEST 3: Loop with branch → extraction yields candidates
  {
    const steps = [
      { id: 1, title: 'Check inbox for new tickets', system: 'Zendesk' },
      { id: 2, title: 'If ticket is urgent, escalate to manager', system: 'Zendesk' },
      { id: 3, title: 'Otherwise, if it\'s a billing issue, forward to billing', system: 'Billing' },
      { id: 4, title: 'If not handled, add to general queue', system: 'Zendesk' },
      { id: 5, title: 'Send confirmation to customer', system: 'Email' },
    ];
    const extraction = analyzeForExtraction(steps);
    const passed = extraction.shouldExtract && extraction.candidates.length > 0;
    results.push({
      name: '3. Loop with branch → extraction yields candidates',
      passed,
      expected: 'shouldExtract: true, candidates > 0',
      actual: `shouldExtract: ${extraction.shouldExtract}, candidates: ${extraction.candidates.length}`,
    });
  }
  
  // TEST 4: Explicit steps are materialized; order preserved
  {
    const input = 'Step 1. Open the CRM. Step 2. Find the customer. Step 3. Update their record.';
    const materialization = materializeSteps(input);
    const orderPreserved = materialization.steps.every((s, i) => s.order === i + 1);
    const passed = materialization.hadExplicitStructure && orderPreserved && materialization.steps.length === 3;
    results.push({
      name: '4. Explicit steps materialized; order preserved',
      passed,
      expected: 'hadExplicitStructure: true, 3 steps in order',
      actual: `hadExplicitStructure: ${materialization.hadExplicitStructure}, ${materialization.steps.length} steps`,
    });
  }
  
  // TEST 5: "Business hours ET" inference creates window default
  {
    const input = 'Run this during business hours ET';
    const inference = inferTemporalDefaults(input);
    const passed = inference.executionWindow !== undefined && 
      inference.executionWindow.timezone === 'America/New_York' &&
      inference.executionWindow.startHour === 9;
    results.push({
      name: '5. "Business hours ET" creates window default',
      passed,
      expected: 'executionWindow with ET timezone, 9am start',
      actual: inference.executionWindow 
        ? `${inference.executionWindow.timezone}, ${inference.executionWindow.startHour}am`
        : 'no window',
    });
  }
  
  // TEST 6: No surface for loop → asks
  {
    const steps = [{ content: 'Process the request', surface: undefined }];
    const requirement = checkSurfaceRequirement(steps, 'Process customer requests');
    const passed = requirement.required === true && !requirement.blocksDeploy;
    results.push({
      name: '6. No surface for loop → asks (doesn\'t block)',
      passed,
      expected: 'required: true, blocksDeploy: false',
      actual: `required: ${requirement.required}, blocksDeploy: ${requirement.blocksDeploy}`,
    });
  }
  
  // TEST 7: High-consequence blocks deploy; low-consequence does not
  {
    const highConseq = classifyConsequence('Transfer $500 to the customer\'s bank account');
    const lowConseq = classifyConsequence('Check the URL and retry if not found');
    const passed = highConseq.level === 'high' && lowConseq.level === 'low';
    results.push({
      name: '7. High-consequence vs low-consequence',
      passed,
      expected: 'high: "high", low: "low"',
      actual: `high: "${highConseq.level}", low: "${lowConseq.level}"`,
    });
  }
  
  // TEST 8: Scope shift prompts; no silent overwrite
  {
    const existing = {
      title: 'Customer Support Workflow',
      steps: [{ content: 'Handle Zendesk tickets', surface: 'Zendesk' }],
    };
    const shiftResult = detectScopeShift('Actually, let\'s do something completely different with Salesforce', existing);
    const passed = shiftResult.isShift && shiftResult.recommendation === 'ask';
    results.push({
      name: '8. Scope shift detected; prompts user',
      passed,
      expected: 'isShift: true, recommendation: ask',
      actual: `isShift: ${shiftResult.isShift}, recommendation: ${shiftResult.recommendation}`,
    });
  }
  
  return results;
}
