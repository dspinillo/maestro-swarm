import { beforeEach, describe, expect, it, vi } from 'vitest';
import { projectManager } from '@main/core/projects/project-manager';
import { generateRandom } from '@main/core/tasks/name-generation/generateTaskName';
import { ensureProjectOpen, spawnChildTask } from '@main/core/tasks/operations/spawnChildTask';
import type { OrchestratorPlan } from '@shared/core/orchestrator/plan';
import { executeOrchestrate } from './execute-orchestrate';
import { getOrchestratorTask } from './plan-store';

vi.mock('./plan-store', () => ({
  getOrchestratorTask: vi.fn(),
  saveOrchestratorPlan: vi.fn(),
}));
vi.mock('@main/core/tasks/operations/spawnChildTask', () => ({
  ensureProjectOpen: vi.fn(),
  spawnChildTask: vi.fn(),
}));
vi.mock('@main/core/projects/project-manager', () => ({
  projectManager: { getProject: vi.fn() },
}));
vi.mock('@main/core/tasks/name-generation/generateTaskName', () => ({
  generateRandom: vi.fn(),
}));
vi.mock('@main/lib/logger', () => ({ log: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

function plan(steps: OrchestratorPlan['steps']): OrchestratorPlan {
  return { version: '1', mission: 'build it', status: 'running', steps };
}

const TASK = { id: 'orch-1', projectId: 'proj-1', type: 'orchestrator' as const };

describe('executeOrchestrate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ensureProjectOpen).mockResolvedValue({ success: true, data: {} as never });
    vi.mocked(projectManager.getProject).mockReturnValue({
      gitRepository: { getDefaultBranch: vi.fn().mockResolvedValue('main') },
    } as never);
    let n = 0;
    vi.mocked(generateRandom).mockImplementation(() => `child-branch-${++n}`);
    vi.mocked(spawnChildTask).mockImplementation(async () => ({
      success: true,
      data: { taskId: `task-for-${n}`, conversationId: `conv-${n}` },
    }));
  });

  it('dispatches every ready step but not ones with unmet dependencies', async () => {
    vi.mocked(getOrchestratorTask).mockReturnValue({
      ...TASK,
      plan: plan([
        { id: 's1', title: 'Schema', prompt: 'p1', provider: 'claude', model: 'sonnet', status: 'pending' },
        { id: 's2', title: 'API', prompt: 'p2', provider: 'claude', model: 'sonnet', status: 'pending' },
        { id: 's3', title: 'Tests', prompt: 'p3', provider: 'claude', dependsOn: ['s1', 's2'], status: 'pending' },
      ]),
    });

    const result = await executeOrchestrate('orch-1');

    expect(result.success).toBe(true);
    // Only the two dependency-free steps are spawned this wave.
    expect(spawnChildTask).toHaveBeenCalledTimes(2);
    expect(spawnChildTask).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: 'p1', provider: 'claude', model: 'sonnet' })
    );

    const finalPlan = result.success ? result.data : null;
    expect(finalPlan?.steps.find((s) => s.id === 's1')?.status).toBe('running');
    expect(finalPlan?.steps.find((s) => s.id === 's2')?.status).toBe('running');
    expect(finalPlan?.steps.find((s) => s.id === 's3')?.status).toBe('pending');
    expect(finalPlan?.steps.find((s) => s.id === 's1')?.childTaskId).toBeDefined();
  });

  it('forwards each step permission mode to the child', async () => {
    vi.mocked(getOrchestratorTask).mockReturnValue({
      ...TASK,
      plan: plan([
        { id: 's1', title: 'Plan it', prompt: 'p1', provider: 'claude', permissionMode: 'plan', status: 'pending' },
      ]),
    });

    await executeOrchestrate('orch-1');

    expect(spawnChildTask).toHaveBeenCalledWith(
      expect.objectContaining({ permissionMode: 'plan' })
    );
  });

  it('marks a step failed when its child fails to spawn', async () => {
    vi.mocked(spawnChildTask).mockResolvedValue({
      success: false,
      error: { stage: 'launch', errorType: 'setup-failed', message: 'boom' },
    });
    vi.mocked(getOrchestratorTask).mockReturnValue({
      ...TASK,
      plan: plan([
        { id: 's1', title: 'Schema', prompt: 'p1', provider: 'claude', status: 'pending' },
      ]),
    });

    const result = await executeOrchestrate('orch-1');

    const finalPlan = result.success ? result.data : null;
    expect(finalPlan?.steps[0].status).toBe('failed');
    expect(finalPlan?.steps[0].error).toBe('boom');
    expect(finalPlan?.status).toBe('failed');
  });

  it('errors when the task is not an orchestrator', async () => {
    vi.mocked(getOrchestratorTask).mockReturnValue({ ...TASK, type: 'task', plan: null });
    const result = await executeOrchestrate('orch-1');
    expect(result).toEqual({ success: false, error: { type: 'not-orchestrator' } });
    expect(spawnChildTask).not.toHaveBeenCalled();
  });
});
