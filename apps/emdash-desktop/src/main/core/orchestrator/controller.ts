import type { OrchestratorPlan } from '@shared/core/orchestrator/plan';
import { createRPCController } from '@shared/lib/ipc/rpc';
import { err, ok } from '@shared/lib/result';
import {
  type CreateOrchestratorTaskParams,
  createOrchestratorTask,
} from './create-orchestrator-task';
import { executeOrchestrate } from './execute-orchestrate';
import { getOrchestratorTask, saveOrchestratorPlan } from './plan-store';

export const orchestratorController = createRPCController({
  async createOrchestratorTask(params: CreateOrchestratorTaskParams) {
    return createOrchestratorTask(params);
  },

  /** Move an approved plan into execution and dispatch its first wave. */
  async approveOrchestratorPlan(taskId: string) {
    const task = getOrchestratorTask(taskId);
    if (!task) return err({ type: 'task-not-found' as const });
    if (!task.plan) return err({ type: 'no-plan' as const });
    if (task.plan.status !== 'awaiting-approval') {
      return err({ type: 'not-awaiting-approval' as const });
    }
    saveOrchestratorPlan(taskId, task.projectId, { ...task.plan, status: 'running' });
    return executeOrchestrate(taskId);
  },

  /** Cancel a plan before/while running. Already-spawned children are left intact. */
  async cancelOrchestratorPlan(taskId: string) {
    const task = getOrchestratorTask(taskId);
    if (!task) return err({ type: 'task-not-found' as const });
    if (!task.plan) return err({ type: 'no-plan' as const });
    const plan: OrchestratorPlan = { ...task.plan, status: 'cancelled' };
    saveOrchestratorPlan(taskId, task.projectId, plan);
    return ok({ plan });
  },

  async getOrchestratorPlan(taskId: string) {
    const task = getOrchestratorTask(taskId);
    if (!task) return err({ type: 'task-not-found' as const });
    return ok({ plan: task.plan });
  },
});
