import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { ensureProjectOpen } from '@main/core/tasks/operations/spawnChildTask';
import { mapTaskRowToTask } from '@main/core/tasks/utils/utils';
import { db } from '@main/db/client';
import { tasks } from '@main/db/schema';
import { events } from '@main/lib/events';
import { orchestratorPlanChangedChannel } from '@shared/core/orchestrator/events';
import {
  buildInitialPlan,
  type DraftStep,
  type OrchestratorPlan,
  type PlanDependencyError,
  validatePlanDependencies,
} from '@shared/core/orchestrator/plan';
import { taskCreatedChannel } from '@shared/core/tasks/taskEvents';
import { err, ok, type Result } from '@shared/lib/result';

export type CreateOrchestratorTaskParams = {
  projectId: string;
  mission: string;
  steps: DraftStep[];
};

export type CreateOrchestratorTaskError =
  | { type: 'project-not-found' }
  | { type: 'invalid-plan'; errors: PlanDependencyError[] };

/** A mission line makes a poor task name; clip it to something list-friendly. */
function deriveName(mission: string): string {
  const trimmed = mission.trim().replace(/\s+/g, ' ');
  return trimmed.length > 60 ? `${trimmed.slice(0, 57)}…` : trimmed || 'Orchestrator';
}

/**
 * Create an orchestrator task from a mission and its draft steps. The plan is
 * built in `awaiting-approval` (nothing dispatched until the user approves —
 * CLAUDE.md §7) and validated for a sound dependency graph before persisting.
 * The orchestrator task itself owns no worktree; it coordinates child tasks.
 */
export async function createOrchestratorTask(
  params: CreateOrchestratorTaskParams
): Promise<Result<{ taskId: string; plan: OrchestratorPlan }, CreateOrchestratorTaskError>> {
  const projectResult = await ensureProjectOpen(params.projectId);
  if (!projectResult.success) return err({ type: 'project-not-found' });

  const plan = buildInitialPlan(params.mission, params.steps);
  const errors = validatePlanDependencies(plan);
  if (errors.length > 0) return err({ type: 'invalid-plan', errors });

  const taskId = randomUUID();
  const [row] = db
    .insert(tasks)
    .values({
      id: taskId,
      projectId: params.projectId,
      name: deriveName(params.mission),
      status: 'in_progress',
      type: 'orchestrator',
      orchestratorPlan: plan,
      updatedAt: sql`CURRENT_TIMESTAMP`,
      statusChangedAt: sql`CURRENT_TIMESTAMP`,
      lastInteractedAt: sql`CURRENT_TIMESTAMP`,
    })
    .returning()
    .all();

  events.emit(taskCreatedChannel, { task: mapTaskRowToTask(row) });
  events.emit(orchestratorPlanChangedChannel, { taskId, projectId: params.projectId, plan });

  return ok({ taskId, plan });
}
