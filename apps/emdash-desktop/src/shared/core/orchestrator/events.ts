import { defineEvent } from '@shared/lib/ipc/events';
import type { OrchestratorPlan } from './plan';

/**
 * Emitted whenever an orchestrator task's plan is persisted (created, a step
 * dispatched, a child status applied, or the plan finished). Lets the renderer
 * render approval/progress live without polling.
 */
export const orchestratorPlanChangedChannel = defineEvent<{
  taskId: string;
  projectId: string;
  plan: OrchestratorPlan;
}>('orchestrator:plan-changed');
