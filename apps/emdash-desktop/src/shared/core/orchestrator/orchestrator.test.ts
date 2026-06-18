import { describe, expect, it } from 'vitest';
import { DEFAULT_DISPATCH, dispatchFor } from './dispatch';
import {
  buildInitialPlan,
  type DraftStep,
  orchestratorPlanSchema,
  readySteps,
  validatePlanDependencies,
  type OrchestratorStep,
} from './plan';

describe('dispatchFor', () => {
  it('maps task kinds to the CLAUDE.md §4 defaults', () => {
    expect(dispatchFor('architecture')).toEqual({ provider: 'claude', model: 'opus' });
    expect(dispatchFor('feature')).toEqual({ provider: 'claude', model: 'sonnet' });
    expect(dispatchFor('testing')).toEqual({ provider: 'claude', model: 'haiku' });
    expect(dispatchFor('python-data')).toEqual({ provider: 'codex' });
  });

  it('merges a partial override onto the default for that kind', () => {
    const result = dispatchFor('feature', { feature: { model: 'opus' } });
    expect(result).toEqual({ provider: 'claude', model: 'opus' });
  });

  it('lets an override switch the provider entirely', () => {
    const result = dispatchFor('code-analysis', { 'code-analysis': { provider: 'claude' } });
    expect(result.provider).toBe('claude');
  });

  it('returns a fresh object (does not mutate the default table)', () => {
    const result = dispatchFor('architecture', { architecture: { model: 'sonnet' } });
    result.model = 'haiku';
    expect(DEFAULT_DISPATCH.architecture.model).toBe('opus');
  });
});

function step(
  partial: Partial<OrchestratorStep> & Pick<OrchestratorStep, 'id' | 'status'>
): OrchestratorStep {
  return {
    title: partial.id,
    prompt: 'do it',
    provider: 'claude',
    ...partial,
  };
}

describe('readySteps', () => {
  const plan = orchestratorPlanSchema.parse({
    version: '1',
    mission: 'build auth',
    status: 'running',
    steps: [
      step({ id: 'a', status: 'completed' }),
      step({ id: 'b', status: 'pending', dependsOn: ['a'] }),
      step({ id: 'c', status: 'pending', dependsOn: ['b'] }),
      step({ id: 'd', status: 'pending' }),
    ],
  });

  it('returns pending steps whose dependencies are all completed', () => {
    const ready = readySteps(plan).map((s) => s.id);
    expect(ready).toEqual(['b', 'd']);
  });

  it('does not return a step whose dependency is still pending', () => {
    const ready = readySteps(plan).map((s) => s.id);
    expect(ready).not.toContain('c');
  });
});

function draft(partial: Partial<DraftStep> & Pick<DraftStep, 'id'>): DraftStep {
  return { title: partial.id, prompt: 'do it', provider: 'claude', ...partial };
}

describe('buildInitialPlan', () => {
  it('starts the plan awaiting approval with every step pending', () => {
    const plan = buildInitialPlan('build auth', [draft({ id: 'a' }), draft({ id: 'b' })]);
    expect(plan.status).toBe('awaiting-approval');
    expect(plan.steps.map((s) => s.status)).toEqual(['pending', 'pending']);
    // Round-trips through the versioned schema (i.e. it is a valid plan).
    expect(() => orchestratorPlanSchema.parse(plan)).not.toThrow();
  });

  it('preserves dependency edges from the draft steps', () => {
    const plan = buildInitialPlan('m', [draft({ id: 'a' }), draft({ id: 'b', dependsOn: ['a'] })]);
    expect(plan.steps[1].dependsOn).toEqual(['a']);
  });
});

describe('validatePlanDependencies', () => {
  it('accepts a sound DAG', () => {
    const plan = buildInitialPlan('m', [
      draft({ id: 'a' }),
      draft({ id: 'b', dependsOn: ['a'] }),
      draft({ id: 'c', dependsOn: ['a', 'b'] }),
    ]);
    expect(validatePlanDependencies(plan)).toEqual([]);
  });

  it('flags a dependency on a non-existent step', () => {
    const plan = buildInitialPlan('m', [draft({ id: 'a', dependsOn: ['ghost'] })]);
    expect(validatePlanDependencies(plan)).toContainEqual({
      type: 'unknown-dependency',
      stepId: 'a',
      dependsOn: 'ghost',
    });
  });

  it('flags a self-dependency', () => {
    const plan = buildInitialPlan('m', [draft({ id: 'a', dependsOn: ['a'] })]);
    expect(validatePlanDependencies(plan)).toContainEqual({ type: 'self-dependency', stepId: 'a' });
  });

  it('flags duplicate step ids', () => {
    const plan = buildInitialPlan('m', [draft({ id: 'a' }), draft({ id: 'a' })]);
    expect(validatePlanDependencies(plan)).toContainEqual({
      type: 'duplicate-step-id',
      stepId: 'a',
    });
  });

  it('detects a cycle and reports the stuck step ids', () => {
    const plan = buildInitialPlan('m', [
      draft({ id: 'a', dependsOn: ['c'] }),
      draft({ id: 'b', dependsOn: ['a'] }),
      draft({ id: 'c', dependsOn: ['b'] }),
    ]);
    const errors = validatePlanDependencies(plan);
    const cycle = errors.find((e) => e.type === 'cycle');
    expect(cycle).toBeDefined();
    expect(cycle?.type === 'cycle' && cycle.stepIds.sort()).toEqual(['a', 'b', 'c']);
  });

  it('does not report a cycle when an unknown dependency breaks the chain', () => {
    const plan = buildInitialPlan('m', [
      draft({ id: 'a', dependsOn: ['ghost'] }),
      draft({ id: 'b', dependsOn: ['a'] }),
    ]);
    const errors = validatePlanDependencies(plan);
    expect(errors.some((e) => e.type === 'cycle')).toBe(false);
  });
});
