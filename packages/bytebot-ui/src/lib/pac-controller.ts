type StepType = 'action' | 'policy_check' | 'condition' | 'notify' | 'manual';

export type StepDraft = {
  id: string;
  title: string;
  system?: string;
  type: StepType;
  required_inputs: string[];
  outputs?: string[];
  branches?: { condition: string; steps: StepDraft[] }[];
};

export type DependencyDraft = {
  type: 'policy' | 'credential' | 'input';
  ref?: string;
  required: boolean;
};

export type BlockerDraft = {
  code: string;
  message: string;
  step_id?: string;
  severity: 'blocker' | 'major' | 'minor';
  required_field: string;
};

export type ProcedureDraft = {
  title: string;
  description: string;
  systems: string[];
  steps: StepDraft[];
  dependencies: DependencyDraft[];
  blockers: BlockerDraft[];
  status: 'draft' | 'blocked' | 'ready';
};

export type LoopDraft = {
  title: string;
  intent: string;
  procedures: ProcedureDraft[];
  systems: string[];
  when: { type: 'manual' | 'schedule' | 'event'; detail?: string };
  blockers: BlockerDraft[];
  status: 'draft' | 'blocked' | 'ready';
};

export type DraftState = {
  activeArtifact: 'procedure' | 'loop' | null;
  procedure?: ProcedureDraft;
  loop?: LoopDraft;
  askedBlockers: Record<string, boolean>;
};

export type DraftResponse = {
  snapshot: string;
  blockers: BlockerDraft[];
  question?: string;
  message: string;
};

export type DraftingResult = {
  nextState: DraftState;
  response: DraftResponse;
};

export const createEmptyDraftState = (): DraftState => ({
  activeArtifact: null,
  procedure: undefined,
  loop: undefined,
  askedBlockers: {}
});

const DEBUG_ENDPOINT = 'http://127.0.0.1:7242/ingest/17d836b0-bd18-443e-bafc-39cae213f49c';

const logController = (message: string, data: Record<string, unknown>, hypothesisId: string) => {
  if (typeof window === 'undefined') return;
  // #region agent log
  fetch(DEBUG_ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'lib/pac-controller.ts',message,data,timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId})}).catch(()=>{});
  // #endregion agent log
};

const SYSTEM_PATTERNS = [
  /\b(slack|notion|salesforce|hubspot|zendesk|jira|linear|github|airtable|gmail|intercom)\b/gi,
  /\b([a-zA-Z0-9-]+\.(?:com|io|app|co|net|org))\b/gi,
];

const TRIGGER_PATTERNS = /\b(when|whenever|every|daily|hourly|weekly|schedule|trigger|alert)\b/i;
const MANUAL_PATTERNS = /\b(manual|on demand|run manually)\b/i;

const POLICY_PATTERNS = /\b(according to policies|policy|eligibility|eligible)\b/i;

const CONDITION_PATTERNS = /\b(if\s+.+?\b(else|either way)|either way)\b/i;
const SCHEDULE_PATTERNS = /\b(every\s+\d+|daily|hourly|weekly|monthly|every\s+day|every\s+week)\b/i;
const EVENT_PATTERNS = /\b(when|whenever|trigger(ed)?|on\s+new)\b/i;

const normalizeSystem = (raw: string) => raw.replace(/^https?:\/\//i, '').trim();

const generateStepId = (index: number) => `step-${index + 1}`;

const extractSystems = (text: string): string[] => {
  const systems = new Set<string>();
  for (const pattern of SYSTEM_PATTERNS) {
    const matches = text.match(pattern);
    if (matches) {
      matches.forEach(m => systems.add(normalizeSystem(m)));
    }
  }
  return Array.from(systems);
};

const extractNumberedSteps = (text: string): Array<{ num: number; desc: string }> => {
  const lineStartPattern = /(?:^|\n)\s*(\d+)[.\)]\s*(.+?)(?=(?:\n\s*\d+[.\)])|$)/gm;
  const stepKeywordPattern = /step\s*(\d+)[,.:]\s*(.+?)(?=step\s*\d+|$)/gi;
  let matches = [...text.matchAll(lineStartPattern)];
  if (matches.length === 0) {
    matches = [...text.matchAll(stepKeywordPattern)];
  }
  if (matches.length === 0) return [];
  return matches
    .map(m => ({ num: parseInt(m[1], 10), desc: m[2].trim() }))
    .sort((a, b) => a.num - b.num);
};

const stepTypeFromText = (desc: string): StepType => {
  if (CONDITION_PATTERNS.test(desc)) return 'condition';
  if (POLICY_PATTERNS.test(desc)) return 'policy_check';
  if (/\bnotify|communicate|message|email|call\b/i.test(desc)) return 'notify';
  return 'action';
};

const buildSteps = (text: string, systems: string[]): StepDraft[] => {
  const numbered = extractNumberedSteps(text);
  if (numbered.length > 0) {
    return numbered.map((s, idx) => {
      const type = stepTypeFromText(s.desc);
      return {
        id: generateStepId(idx),
        title: s.desc,
        system: systems[0],
        type,
        required_inputs: [],
        branches: type === 'condition' ? [{ condition: s.desc, steps: [] }] : undefined
      };
    });
  }
  return [];
};

const computeProcedureBlockers = (procedure: ProcedureDraft): BlockerDraft[] => {
  const blockers: BlockerDraft[] = [];
  if (procedure.steps.length === 0) {
    blockers.push({
      code: 'procedure.steps_missing',
      message: 'Add at least one step to the procedure.',
      severity: 'major',
      required_field: 'steps'
    });
  }
  procedure.steps.forEach(step => {
    if (step.type === 'policy_check') {
      blockers.push({
        code: 'policy.criteria_missing',
        message: 'What policy criteria determine eligibility?',
        step_id: step.id,
        severity: 'major',
        required_field: 'policy_criteria'
      });
    }
  });
  return blockers;
};

const computeLoopBlockers = (loop: LoopDraft): BlockerDraft[] => {
  const blockers: BlockerDraft[] = [];
  if (loop.procedures.length === 0) {
    blockers.push({
      code: 'loop.procedure_missing',
      message: 'Define at least one procedure for this loop.',
      severity: 'major',
      required_field: 'procedures'
    });
  }
  if (!loop.when || loop.when.type === 'unknown') {
    blockers.push({
      code: 'loop.trigger_missing',
      message: 'When should this run?',
      severity: 'major',
      required_field: 'when'
    });
  }
  return blockers;
};

const detectWhen = (text: string): { type: 'manual' | 'schedule' | 'event' | 'unknown'; detail?: string } => {
  if (SCHEDULE_PATTERNS.test(text)) return { type: 'schedule', detail: text.match(SCHEDULE_PATTERNS)?.[0] };
  if (EVENT_PATTERNS.test(text)) return { type: 'event', detail: text.match(EVENT_PATTERNS)?.[0] };
  if (MANUAL_PATTERNS.test(text)) return { type: 'manual', detail: 'manual' };
  return { type: 'unknown' };
};

const chooseNextBlocker = (blockers: BlockerDraft[], askedBlockers: Record<string, boolean>): BlockerDraft | undefined => {
  return blockers.find(b => !askedBlockers[b.code]);
};

const renderSnapshot = (procedure?: ProcedureDraft, loop?: LoopDraft): string => {
  const lines: string[] = [];
  if (procedure) {
    lines.push(`Draft Procedure: ${procedure.title || 'Untitled'}`);
    if (procedure.steps.length > 0) {
      lines.push('Steps:');
      procedure.steps.forEach((s, i) => lines.push(`  ${i + 1}. ${s.title}`));
    }
  }
  if (loop) {
    lines.push(`Draft Loop: ${loop.title || 'Untitled'}`);
    lines.push(`When: ${loop.when?.type || 'unspecified'}`);
  }
  return lines.join('\n');
};

export function draftingController(input: { priorState: DraftState; userMessage: string }): DraftingResult {
  const { priorState, userMessage } = input;
  console.log('[PAC_PROOF] controller invoked');
  logController('task_message_received', { messageLength: userMessage.length }, 'H2');
  const systems = extractSystems(userMessage);
  const steps = buildSteps(userMessage, systems);
  const isLoop = TRIGGER_PATTERNS.test(userMessage);
  const isProcedure = steps.length > 0 && !isLoop;
  logController('task_step_extraction', { stepsCount: steps.length, systemCount: systems.length }, 'H3');

  let procedure: ProcedureDraft | undefined = priorState.procedure;
  let loop: LoopDraft | undefined = priorState.loop;
  let activeArtifact: DraftState['activeArtifact'] = priorState.activeArtifact;

  if (isProcedure) {
    activeArtifact = 'procedure';
    procedure = {
      title: priorState.procedure?.title || userMessage.split(/[.!?\n]/)[0].trim(),
      description: userMessage,
      systems: systems.length > 0 ? systems : (priorState.procedure?.systems || []),
      steps,
      dependencies: [],
      blockers: [],
      status: 'draft'
    };
  } else if (isLoop) {
    activeArtifact = 'loop';
    const when = detectWhen(userMessage);
    const procedureForLoop: ProcedureDraft = {
      title: priorState.procedure?.title || userMessage.split(/[.!?\n]/)[0].trim(),
      description: userMessage,
      systems: systems.length > 0 ? systems : (priorState.procedure?.systems || []),
      steps,
      dependencies: [],
      blockers: [],
      status: 'draft'
    };
    loop = {
      title: priorState.loop?.title || userMessage.split(/[.!?\n]/)[0].trim(),
      intent: userMessage,
      procedures: steps.length > 0 ? [procedureForLoop] : (priorState.loop?.procedures || []),
      systems: systems.length > 0 ? systems : (priorState.loop?.systems || []),
      when,
      blockers: [],
      status: 'draft'
    };
    procedure = procedureForLoop;
  }

  if (!procedure && priorState.procedure) {
    procedure = priorState.procedure;
  }
  if (!loop && priorState.loop) {
    loop = priorState.loop;
  }

  if (procedure) {
    procedure.dependencies = procedure.steps.some(s => s.type === 'policy_check')
      ? [{ type: 'policy', required: true }]
      : [];
    procedure.blockers = computeProcedureBlockers(procedure);
    procedure.status = procedure.blockers.length > 0 ? 'blocked' : 'ready';
  }
  if (loop) {
    loop.blockers = computeLoopBlockers(loop);
    loop.status = loop.blockers.length > 0 ? 'blocked' : 'ready';
  }

  const blockers = activeArtifact === 'loop' ? (loop?.blockers || []) : (procedure?.blockers || []);
  const nextBlocker = chooseNextBlocker(blockers, priorState.askedBlockers);
  const askedBlockers = { ...priorState.askedBlockers };
  if (nextBlocker) askedBlockers[nextBlocker.code] = true;
  logController(nextBlocker ? 'branch_critical_blocker' : 'branch_ready_pending', { blockerCode: nextBlocker?.code || null }, 'H4');

  const snapshot = renderSnapshot(procedure, loop);
  const blockersText = blockers.map(b => `- ${b.message}`).join('\n');
  const question = nextBlocker?.message;
  const messageParts = [snapshot];
  if (blockersText) messageParts.push('Blockers:\n' + blockersText);
  if (question) messageParts.push('Question:\n' + question);
  const message = messageParts.filter(Boolean).join('\n\n');

  return {
    nextState: {
      activeArtifact,
      procedure,
      loop,
      askedBlockers
    },
    response: {
      snapshot,
      blockers,
      question,
      message
    }
  };
}
