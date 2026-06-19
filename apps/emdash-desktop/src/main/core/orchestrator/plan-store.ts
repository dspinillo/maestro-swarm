import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '@main/db/client';
import { tasks } from '@main/db/schema';
import { events } from '@main/lib/events';
import { orchestratorPlanChangedChannel } from '@shared/core/orchestrator/events';
import type { OrchestratorPlan } from '@shared/core/orchestrator/plan';

/** The orchestrator task row fields the fan-out engine needs. */
export type OrchestratorTaskRow = {
  id: string;
  projectId: string;
  type: string;
  plan: OrchestratorPlan | null;
};

/** Load an orchestrator task with its persisted plan, or null if not found. */
export function getOrchestratorTask(taskId: string): OrchestratorTaskRow | null {
  const [row] = db
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      type: tasks.type,
      plan: tasks.orchestratorPlan,
    })
    .from(tasks)
    .where(eq(tasks.id, taskId))
    .all();
  return row ?? null;
}

/**
 * Find the orchestrator task whose plan has a step running `childConversationId`.
 * Used by the monitor to route a step conversation's status change back to its
 * plan. Scans orchestrator tasks with a plan (a small set in practice).
 */
export function findOrchestratorTaskByChildConversationId(
  childConversationId: string
): OrchestratorTaskRow | null {
  const rows = db
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      type: tasks.type,
      plan: tasks.orchestratorPlan,
    })
    .from(tasks)
    .where(and(eq(tasks.type, 'orchestrator'), isNotNull(tasks.orchestratorPlan)))
    .all();
  return (
    rows.find((r) => r.plan?.steps.some((s) => s.childConversationId === childConversationId)) ??
    null
  );
}

/**
 * Persist a plan onto its orchestrator task and announce the change so the
 * renderer can update live. Every mutation in the fan-out funnels through here
 * so the DB and the UI never diverge.
 */
export function saveOrchestratorPlan(
  taskId: string,
  projectId: string,
  plan: OrchestratorPlan
): void {
  db.update(tasks)
    .set({ orchestratorPlan: plan, updatedAt: sql`CURRENT_TIMESTAMP` })
    .where(eq(tasks.id, taskId))
    .run();
  events.emit(orchestratorPlanChangedChannel, { taskId, projectId, plan });
}
