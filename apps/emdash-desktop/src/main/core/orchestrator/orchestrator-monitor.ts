import { events } from '@main/lib/events';
import { log } from '@main/lib/logger';
import { conversationAgentStatusChangedChannel } from '@shared/core/conversations/conversationEvents';
import { applyChildStatus, withDerivedStatus } from '@shared/core/orchestrator/plan-reducer';
import { executeOrchestrate } from './execute-orchestrate';
import { findOrchestratorTaskByChildTaskId, saveOrchestratorPlan } from './plan-store';

let started = false;

/**
 * Wire the orchestrator fan-out to child task lifecycles. Subscribes to agent
 * status changes; when a child of some plan reaches a terminal status, applies
 * it to the step, persists, and — if the plan is still running — dispatches the
 * next wave whose dependencies just unblocked. This is the loop that drives a
 * plan from one wave to the next without user intervention. See ADR 0003.
 */
export function startOrchestratorMonitor(): void {
  if (started) return;
  started = true;

  events.on(conversationAgentStatusChangedChannel, (event) => {
    // Only terminal statuses move a step; skip the noise early.
    if (event.status !== 'completed' && event.status !== 'error') return;

    void (async () => {
      try {
        const task = findOrchestratorTaskByChildTaskId(event.taskId);
        if (!task?.plan) return;

        const applied = applyChildStatus(task.plan, event.taskId, event.status);
        // No-op if the step was already terminal or the status isn't terminal.
        if (applied === task.plan) return;

        const next = withDerivedStatus(applied);
        saveOrchestratorPlan(task.id, task.projectId, next);

        if (next.status === 'running') {
          const result = await executeOrchestrate(task.id);
          if (!result.success) {
            log.error('Orchestrator next-wave dispatch failed', {
              taskId: task.id,
              error: result.error,
            });
          }
        }
      } catch (error) {
        log.error('Orchestrator monitor failed to handle status change', {
          taskId: event.taskId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
  });

  log.info('Orchestrator monitor started');
}
