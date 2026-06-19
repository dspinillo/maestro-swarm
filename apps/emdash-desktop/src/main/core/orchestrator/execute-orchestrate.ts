import { randomUUID } from 'node:crypto';
import { createConversation } from '@main/core/conversations/createConversation';
import { projectManager } from '@main/core/projects/project-manager';
import { generateRandom } from '@main/core/tasks/name-generation/generateTaskName';
import {
  ensureProjectOpen,
  type SpawnChildTaskError,
  spawnChildTask,
} from '@main/core/tasks/operations/spawnChildTask';
import { log } from '@main/lib/logger';
import type { AgentProviderId } from '@shared/core/agents/agent-provider-registry';
import {
  type OrchestratorPlan,
  type OrchestratorStep,
  readySteps,
} from '@shared/core/orchestrator/plan';
import {
  markStepRunning,
  setStepStatus,
  withDerivedStatus,
} from '@shared/core/orchestrator/plan-reducer';
import type { WorkspaceConfig } from '@shared/core/workspaces/workspace-config';
import { err, ok, type Result } from '@shared/lib/result';
import { getOrchestratorTask, saveOrchestratorPlan } from './plan-store';

/** Turn a spawn failure into a short reason the plan panel can show on the step. */
function describeSpawnError(error: SpawnChildTaskError): string {
  switch (error.stage) {
    case 'project':
      return 'Project could not be opened.';
    case 'prepare':
      return `Could not prepare the workspace (${error.error.type}).`;
    case 'launch':
      // missing-workspace / no-intent here almost always mean the repo has no
      // initial commit, so git can't create a worktree/branch for the child.
      if (error.errorType === 'missing-workspace' || error.errorType === 'no-intent') {
        return 'Could not create a worktree — does the repository have an initial commit?';
      }
      return error.message ?? `Workspace provisioning failed (${error.errorType}).`;
    case 'conversation':
      return `Agent could not be started: ${error.message}`;
  }
}

export type ExecuteOrchestrateError =
  | { type: 'task-not-found' }
  | { type: 'not-orchestrator' }
  | { type: 'no-plan' }
  | { type: 'project-not-found' };

/** Build the create-branch worktree config for a child, branching off the project default. */
function childWorkspaceConfig(branchName: string, fromBranch: string): WorkspaceConfig {
  return {
    version: '2',
    git: {
      kind: 'create-branch',
      branchName,
      fromBranch: { type: 'local', branch: fromBranch },
      pushBranch: false,
    },
    workspace: { kind: 'new-worktree' },
  };
}

/**
 * Advance an orchestrator pipeline by one step. The whole plan runs in a single
 * shared worktree so each step sees the files the previous ones produced (real
 * git/FS truth — the parallel-isolated-worktree model could not chain results).
 *
 * At most one step runs at a time: if a step is already running, this is a no-op
 * and the monitor calls again when it finishes. Otherwise the next `pending` step
 * whose dependencies are all completed (ordered) is dispatched — the first step
 * provisions the shared workspace (and its initial conversation), later steps add
 * a new conversation to that same workspace with their own provider/model/mode.
 * Each transition is persisted so a crash never loses progress. See ADR 0003.
 */
export async function executeOrchestrate(
  taskId: string
): Promise<Result<OrchestratorPlan, ExecuteOrchestrateError>> {
  const task = getOrchestratorTask(taskId);
  if (!task) return err({ type: 'task-not-found' });
  if (task.type !== 'orchestrator') return err({ type: 'not-orchestrator' });
  if (!task.plan) return err({ type: 'no-plan' });

  const projectResult = await ensureProjectOpen(task.projectId);
  if (!projectResult.success) return err({ type: 'project-not-found' });

  const project = projectManager.getProject(task.projectId);
  if (!project) return err({ type: 'project-not-found' });

  let plan = task.plan;

  // Pipeline invariant: only one step runs at a time. Wait for it to finish.
  if (plan.steps.some((s) => s.status === 'running')) return ok(plan);

  // Next runnable step: the first pending step whose deps are all completed.
  const next = readySteps(plan)[0];
  if (next) {
    // The shared workspace is created by the first step and reused thereafter.
    const sharedTaskId = plan.steps.find((s) => s.childTaskId)?.childTaskId;
    plan = sharedTaskId
      ? await dispatchInSharedWorkspace(task.id, task.projectId, plan, next, sharedTaskId)
      : await dispatchFirstStep(
          task.id,
          task.projectId,
          plan,
          next,
          await project.gitRepository.getDefaultBranch()
        );
  }

  plan = withDerivedStatus(plan);
  saveOrchestratorPlan(task.id, task.projectId, plan);
  return ok(plan);
}

/** First step: provision the shared worktree and start its initial conversation. */
async function dispatchFirstStep(
  taskId: string,
  projectId: string,
  plan: OrchestratorPlan,
  step: OrchestratorStep,
  fromBranch: string
): Promise<OrchestratorPlan> {
  const branchName = generateRandom();
  const spawned = await spawnChildTask({
    projectId,
    name: branchName,
    workspaceConfig: childWorkspaceConfig(branchName, fromBranch),
    prompt: step.prompt,
    provider: step.provider as AgentProviderId,
    model: step.model,
    permissionMode: step.permissionMode,
    autoApprove: true,
    conversationTitle: step.title,
  });

  if (!spawned.success) {
    log.error('Orchestrator first-step dispatch failed', { taskId, stepId: step.id, error: spawned.error });
    return setStepStatus(plan, step.id, 'failed', describeSpawnError(spawned.error));
  }
  return markStepRunning(plan, step.id, spawned.data.taskId, spawned.data.conversationId);
}

/** Later step: add a new conversation to the existing shared workspace. */
async function dispatchInSharedWorkspace(
  taskId: string,
  projectId: string,
  plan: OrchestratorPlan,
  step: OrchestratorStep,
  sharedTaskId: string
): Promise<OrchestratorPlan> {
  const conversationId = randomUUID();
  try {
    await createConversation({
      id: conversationId,
      projectId,
      taskId: sharedTaskId,
      provider: step.provider as AgentProviderId,
      title: step.title,
      autoApprove: true,
      model: step.model,
      permissionMode: step.permissionMode,
      initialPrompt: step.prompt,
      isInitialConversation: false,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.error('Orchestrator step dispatch failed', { taskId, stepId: step.id, error: message });
    return setStepStatus(plan, step.id, 'failed', `Agent could not be started: ${message}`);
  }
  return markStepRunning(plan, step.id, sharedTaskId, conversationId);
}
