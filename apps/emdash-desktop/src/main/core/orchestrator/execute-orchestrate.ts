import { projectManager } from '@main/core/projects/project-manager';
import { generateRandom } from '@main/core/tasks/name-generation/generateTaskName';
import { ensureProjectOpen, spawnChildTask } from '@main/core/tasks/operations/spawnChildTask';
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
import type { SpawnChildTaskError } from '@main/core/tasks/operations/spawnChildTask';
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
 * Dispatch the next wave of an orchestrator plan: every `pending` step whose
 * dependencies have all completed is spawned as a child task with the step's
 * provider/model/permission-mode. Each dispatch is persisted immediately so a
 * crash mid-wave never loses already-spawned children, and the plan status is
 * re-derived at the end. Idempotent: steps already running/completed are skipped,
 * so the monitor can safely call this after every child completion to advance
 * the graph. See ADR 0003.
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
  const fromBranch = await project.gitRepository.getDefaultBranch();

  let plan = task.plan;
  const wave = readySteps(plan);

  // Dispatch sequentially: concurrent `git worktree add` on the same repo can
  // contend on the index lock. Within a wave the children are independent.
  for (const step of wave) {
    plan = await dispatchStep(task.id, task.projectId, plan, step, fromBranch);
  }

  plan = withDerivedStatus(plan);
  saveOrchestratorPlan(task.id, task.projectId, plan);
  return ok(plan);
}

/** Spawn one step's child task, then persist the step transition (running or failed). */
async function dispatchStep(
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
    log.error('Orchestrator step dispatch failed', {
      taskId,
      stepId: step.id,
      error: spawned.error,
    });
    const next = setStepStatus(plan, step.id, 'failed', describeSpawnError(spawned.error));
    saveOrchestratorPlan(taskId, projectId, next);
    return next;
  }

  const next = markStepRunning(plan, step.id, spawned.data.taskId);
  saveOrchestratorPlan(taskId, projectId, next);
  return next;
}
