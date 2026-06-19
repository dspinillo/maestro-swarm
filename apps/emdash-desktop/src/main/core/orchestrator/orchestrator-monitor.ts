import { events } from '@main/lib/events';
import { log } from '@main/lib/logger';
import { conversationAgentStatusChangedChannel } from '@shared/core/conversations/conversationEvents';
import { applyChildStatus, withDerivedStatus } from '@shared/core/orchestrator/plan-reducer';
import { executeOrchestrate } from './execute-orchestrate';
import { findOrchestratorTaskByChildConversationId, saveOrchestratorPlan } from './plan-store';

let started = false;

/**
 * Drive the orchestrator pipeline from step to step. Subscribes to agent status
 * changes; when a step's conversation reaches a terminal status, applies it to
 * the step, persists, and — if the plan is still running — dispatches the next
 * pending step in the shared workspace. This is the loop that advances a pipeline
 * without user intervention. See ADR 0003.
 */
export function startOrchestratorMonitor(): void {
  if (started) return;
  started = true;

  events.on(conversationAgentStatusChangedChannel, (event) => {
    // Only terminal statuses move a step; skip the noise early.
    if (event.status !== 'completed' && event.status !== 'error') return;

    void (async () => {
      try {
        const task = findOrchestratorTaskByChildConversationId(event.conversationId);
        if (!task?.plan) return;

        const applied = applyChildStatus(task.plan, event.conversationId, event.status);
        // No-op if the step was already terminal or the status isn't terminal.
        if (applied === task.plan) return;

        const next = withDerivedStatus(applied);
        saveOrchestratorPlan(task.id, task.projectId, next);

        if (next.status === 'running') {
          const result = await executeOrchestrate(task.id);
          if (!result.success) {
            log.error('Orchestrator next-step dispatch failed', {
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
