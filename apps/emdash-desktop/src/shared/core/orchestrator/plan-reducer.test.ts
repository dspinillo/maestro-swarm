import { describe, expect, it } from 'vitest';
import { orchestratorPlanSchema, type OrchestratorStep } from './plan';
import { applyChildStatus, derivePlanStatus, markStepRunning, setStepStatus } from './plan-reducer';

function step(
  partial: Partial<OrchestratorStep> & Pick<OrchestratorStep, 'id' | 'status'>
): OrchestratorStep {
  return { title: partial.id, prompt: 'do it', provider: 'claude', ...partial };
}

function makePlan(steps: OrchestratorStep[]) {
  return orchestratorPlanSchema.parse({
    version: '1',
    mission: 'm',
    status: 'running',
    steps,
  });
}

describe('markStepRunning', () => {
  it('sets status running and records the shared task + conversation, immutably', () => {
    const plan = makePlan([step({ id: 'a', status: 'pending' })]);
    const next = markStepRunning(plan, 'a', 'task-1', 'conv-1');
    expect(next.steps[0]).toMatchObject({
      status: 'running',
      childTaskId: 'task-1',
      childConversationId: 'conv-1',
    });
    expect(plan.steps[0].status).toBe('pending'); // original untouched
  });
});

describe('applyChildStatus', () => {
  const base = makePlan([
    step({ id: 'a', status: 'running', childTaskId: 'task-1', childConversationId: 'conv-1' }),
  ]);

  it('maps completed → completed', () => {
    expect(applyChildStatus(base, 'conv-1', 'completed').steps[0].status).toBe('completed');
  });

  it('maps error → failed', () => {
    expect(applyChildStatus(base, 'conv-1', 'error').steps[0].status).toBe('failed');
  });

  it('ignores transient statuses', () => {
    expect(applyChildStatus(base, 'conv-1', 'working').steps[0].status).toBe('running');
    expect(applyChildStatus(base, 'conv-1', 'awaiting-input').steps[0].status).toBe('running');
  });

  it('ignores unknown conversation ids and non-running steps', () => {
    expect(applyChildStatus(base, 'nope', 'completed')).toBe(base);
    const done = setStepStatus(base, 'a', 'completed');
    expect(applyChildStatus(done, 'conv-1', 'error').steps[0].status).toBe('completed');
  });
});

describe('derivePlanStatus', () => {
  it('done when all steps completed or skipped', () => {
    const plan = makePlan([
      step({ id: 'a', status: 'completed' }),
      step({ id: 'b', status: 'skipped' }),
    ]);
    expect(derivePlanStatus(plan)).toBe('done');
  });

  it('running while a step is still in flight', () => {
    const plan = makePlan([
      step({ id: 'a', status: 'completed' }),
      step({ id: 'b', status: 'running' }),
    ]);
    expect(derivePlanStatus(plan)).toBe('running');
  });

  it('running while an unblocked pending step can still start', () => {
    const plan = makePlan([
      step({ id: 'a', status: 'failed' }),
      step({ id: 'b', status: 'pending' }),
    ]);
    expect(derivePlanStatus(plan)).toBe('running');
  });

  it('failed when a step failed and nothing can make progress', () => {
    const plan = makePlan([
      step({ id: 'a', status: 'failed' }),
      step({ id: 'b', status: 'pending', dependsOn: ['a'] }),
    ]);
    expect(derivePlanStatus(plan)).toBe('failed');
  });
});
