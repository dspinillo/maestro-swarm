import { describe, expect, it } from 'vitest';
import { DEFAULT_DISPATCH, dispatchFor } from './dispatch';
import { orchestratorPlanSchema, readySteps, type OrchestratorStep } from './plan';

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
