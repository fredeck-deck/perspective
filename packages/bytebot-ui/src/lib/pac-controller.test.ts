import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftingController, createEmptyDraftState } from './pac-controller';

test('defer payment procedure preserves 4 steps and policy blocker', () => {
  const message = "Defer a payment. Step 1, access the user's profile (on CustomerCRM.com) Step 2. verify eligibility (according to policies) Step 3. if eligible, defer payment Step 4. either way, communicate to the user the outcome, and the revised repayment schedule (which hasn't changed if not eligible, and has changed if eligible)";
  const result = draftingController({ priorState: createEmptyDraftState(), userMessage: message });
  assert.equal(result.nextState.activeArtifact, 'procedure');
  assert.ok(result.nextState.procedure);
  assert.ok(result.nextState.procedure!.steps.length >= 4);
  const hasPolicy = result.nextState.procedure!.steps.some(s => s.type === 'policy_check');
  assert.ok(hasPolicy);
  const hasPolicyBlocker = result.nextState.procedure!.blockers.some(b => b.code === 'policy.criteria_missing');
  assert.ok(hasPolicyBlocker);
});

test('loop missing trigger yields blocker and single question', () => {
  const message = "Monitor tickets and update CRM.";
  const result = draftingController({ priorState: createEmptyDraftState(), userMessage: message });
  assert.equal(result.nextState.activeArtifact, 'procedure');
  // Explicit loop should create loop artifact and trigger blocker
  const loopMessage = "Every day monitor tickets and update CRM.";
  const loopResult = draftingController({ priorState: createEmptyDraftState(), userMessage: loopMessage });
  assert.equal(loopResult.nextState.activeArtifact, 'loop');
  assert.ok(loopResult.nextState.loop);
  const hasTriggerBlocker = loopResult.nextState.loop!.blockers.some(b => b.code === 'loop.trigger_missing');
  assert.ok(hasTriggerBlocker);
  assert.ok(loopResult.response.question);
});

test('ask-once blocker behavior across turns', () => {
  const message = "Step 1. verify eligibility (according to policies)";
  const first = draftingController({ priorState: createEmptyDraftState(), userMessage: message });
  const second = draftingController({ priorState: first.nextState, userMessage: message });
  assert.ok(first.response.question);
  assert.ok(second.response.question);
  // Ask-once registry should mark blocker as asked
  assert.ok(first.nextState.askedBlockers['policy.criteria_missing']);
});

test('system answer carry-forward', () => {
  const base = draftingController({ priorState: createEmptyDraftState(), userMessage: "Step 1. verify eligibility" });
  const followUp = draftingController({ priorState: base.nextState, userMessage: "Use CustomerCRM.com" });
  assert.ok(followUp.nextState.procedure);
  assert.ok(followUp.nextState.procedure!.systems.length > 0);
});
