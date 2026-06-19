import type { AgentStatus } from '@shared/core/agents/agentEvents';
import type { OrchestratorPlan, OrchestratorStep, OrchestratorStepStatus } from './plan';

/** Immutably replace one step (matched by id) with the result of `fn`. */
function updateStep(
  plan: OrchestratorPlan,
  stepId: string,
  fn: (step: OrchestratorStep) => OrchestratorStep
): OrchestratorPlan {
  return {
    ...plan,
    steps: plan.steps.map((s) => (s.id === stepId ? fn(s) : s)),
  };
}

/** Mark a step as dispatched: status 'running' and record its child task id. */
export function markStepRunning(
  plan: OrchestratorPlan,
  stepId: string,
  childTaskId: string
): OrchestratorPlan {
  // Clear any stale error from a prior failed attempt when (re)dispatching.
  return updateStep(plan, stepId, (s) => ({ ...s, status: 'running', childTaskId, error: undefined }));
}

/** Set an explicit status on a step (e.g. 'skipped'), optionally with a failure reason. */
export function setStepStatus(
  plan: OrchestratorPlan,
  stepId: string,
  status: OrchestratorStepStatus,
  error?: string
): OrchestratorPlan {
  return updateStep(plan, stepId, (s) => ({ ...s, status, error: status === 'failed' ? error : undefined }));
}

/**
 * Map a child conversation's AgentStatus onto its step. Only terminal statuses
 * move the step: 'completed' → completed, 'error' → failed. Transient statuses
 * (working/idle/awaiting-input) leave the step untouched.
 */
export function applyChildStatus(
  plan: OrchestratorPlan,
  childTaskId: string,
  status: AgentStatus
): OrchestratorPlan {
  const next: OrchestratorStepStatus | null =
    status === 'completed' ? 'completed' : status === 'error' ? 'failed' : null;
  if (!next) return plan;
  const step = plan.steps.find((s) => s.childTaskId === childTaskId);
  if (!step || step.status !== 'running') return plan;
  return updateStep(plan, step.id, (s) => ({ ...s, status: next }));
}

/**
 * Derive the plan-level status from its steps:
 * - 'done'    — every step is completed or skipped
 * - 'failed'  — at least one step failed AND nothing can still make progress
 *               (no pending step is unblocked and none are running)
 * - 'running' — otherwise
 */
export function derivePlanStatus(plan: OrchestratorPlan): OrchestratorPlan['status'] {
  if (plan.steps.every((s) => s.status === 'completed' || s.status === 'skipped')) {
    return 'done';
  }
  const anyRunning = plan.steps.some((s) => s.status === 'running');
  const completed = new Set(plan.steps.filter((s) => s.status === 'completed').map((s) => s.id));
  const anyUnblockedPending = plan.steps.some(
    (s) => s.status === 'pending' && (s.dependsOn ?? []).every((d) => completed.has(d))
  );
  const anyFailed = plan.steps.some((s) => s.status === 'failed');
  // Nothing is in flight and nothing can start. If a step failed, the plan failed;
  // remaining pending steps are permanently blocked by that failure.
  if (!anyRunning && !anyUnblockedPending && anyFailed) return 'failed';
  return 'running';
}

/** Recompute and attach the plan-level status. */
export function withDerivedStatus(plan: OrchestratorPlan): OrchestratorPlan {
  return { ...plan, status: derivePlanStatus(plan) };
}
