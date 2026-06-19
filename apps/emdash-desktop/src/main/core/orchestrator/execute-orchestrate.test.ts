import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createConversation } from '@main/core/conversations/createConversation';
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
vi.mock('@main/core/conversations/createConversation', () => ({
  createConversation: vi.fn(),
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

describe('executeOrchestrate (pipeline)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(ensureProjectOpen).mockResolvedValue({ success: true, data: {} as never });
    vi.mocked(projectManager.getProject).mockReturnValue({
      gitRepository: { getDefaultBranch: vi.fn().mockResolvedValue('main') },
    } as never);
    vi.mocked(generateRandom).mockReturnValue('child-branch');
    vi.mocked(spawnChildTask).mockResolvedValue({
      success: true,
      data: { taskId: 'shared-task', conversationId: 'conv-1' },
    });
    vi.mocked(createConversation).mockResolvedValue({ id: 'conv-2' } as never);
  });

  it('dispatches only the first ready step, provisioning the shared workspace', async () => {
    vi.mocked(getOrchestratorTask).mockReturnValue({
      ...TASK,
      plan: plan([
        { id: 's1', title: 'Schema', prompt: 'p1', provider: 'claude', model: 'sonnet', status: 'pending' },
        { id: 's2', title: 'API', prompt: 'p2', provider: 'claude', model: 'sonnet', status: 'pending' },
      ]),
    });

    const result = await executeOrchestrate('orch-1');

    expect(result.success).toBe(true);
    // Pipeline: exactly one step starts; the second waits its turn.
    expect(spawnChildTask).toHaveBeenCalledTimes(1);
    expect(createConversation).not.toHaveBeenCalled();
    expect(spawnChildTask).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: 'p1', provider: 'claude', model: 'sonnet' })
    );

    const finalPlan = result.success ? result.data : null;
    const s1 = finalPlan?.steps.find((s) => s.id === 's1');
    expect(s1?.status).toBe('running');
    expect(s1?.childTaskId).toBe('shared-task');
    expect(s1?.childConversationId).toBe('conv-1');
    expect(finalPlan?.steps.find((s) => s.id === 's2')?.status).toBe('pending');
  });

  it('is a no-op while a step is still running', async () => {
    vi.mocked(getOrchestratorTask).mockReturnValue({
      ...TASK,
      plan: plan([
        { id: 's1', title: 'Schema', prompt: 'p1', provider: 'claude', childTaskId: 'shared-task', childConversationId: 'conv-1', status: 'running' },
        { id: 's2', title: 'API', prompt: 'p2', provider: 'claude', status: 'pending' },
      ]),
    });

    await executeOrchestrate('orch-1');

    expect(spawnChildTask).not.toHaveBeenCalled();
    expect(createConversation).not.toHaveBeenCalled();
  });

  it('runs the next step as a conversation in the shared workspace', async () => {
    vi.mocked(getOrchestratorTask).mockReturnValue({
      ...TASK,
      plan: plan([
        { id: 's1', title: 'Schema', prompt: 'p1', provider: 'claude', childTaskId: 'shared-task', childConversationId: 'conv-1', status: 'completed' },
        { id: 's2', title: 'API', prompt: 'p2', provider: 'codex', permissionMode: 'plan', status: 'pending' },
      ]),
    });

    const result = await executeOrchestrate('orch-1');

    // Reuses the shared workspace instead of spawning a new worktree.
    expect(spawnChildTask).not.toHaveBeenCalled();
    expect(createConversation).toHaveBeenCalledWith(
      expect.objectContaining({ taskId: 'shared-task', initialPrompt: 'p2', provider: 'codex', permissionMode: 'plan' })
    );

    const s2 = (result.success ? result.data : null)?.steps.find((s) => s.id === 's2');
    expect(s2?.status).toBe('running');
    expect(s2?.childTaskId).toBe('shared-task');
    expect(s2?.childConversationId).toBeDefined();
  });

  it('does not start a dependent step until its dependency completes', async () => {
    vi.mocked(getOrchestratorTask).mockReturnValue({
      ...TASK,
      plan: plan([
        { id: 's1', title: 'Schema', prompt: 'p1', provider: 'claude', status: 'pending' },
        { id: 's2', title: 'Tests', prompt: 'p2', provider: 'claude', dependsOn: ['s1'], status: 'pending' },
      ]),
    });

    const result = await executeOrchestrate('orch-1');

    expect(spawnChildTask).toHaveBeenCalledTimes(1);
    expect(spawnChildTask).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'p1' }));
    const finalPlan = result.success ? result.data : null;
    expect(finalPlan?.steps.find((s) => s.id === 's2')?.status).toBe('pending');
  });

  it('marks a step failed when its child fails to spawn', async () => {
    vi.mocked(spawnChildTask).mockResolvedValue({
      success: false,
      error: { stage: 'launch', errorType: 'setup-failed', message: 'boom' },
    });
    vi.mocked(getOrchestratorTask).mockReturnValue({
      ...TASK,
      plan: plan([{ id: 's1', title: 'Schema', prompt: 'p1', provider: 'claude', status: 'pending' }]),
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
