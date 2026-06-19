import { randomUUID } from 'node:crypto';
import { createConversation } from '@main/core/conversations/createConversation';
import { openProject } from '@main/core/projects/operations/openProject';
import { projectManager } from '@main/core/projects/project-manager';
import { db } from '@main/db/client';
import type { ConversationRow, TaskRow } from '@main/db/schema';
import type { AgentProviderId } from '@shared/core/agents/agent-provider-registry';
import type { TaskConfig } from '@shared/core/tasks/task-config';
import type {
  CreateTaskError,
  CreateTaskParams,
  TaskLifecycleStatus,
} from '@shared/core/tasks/tasks';
import type { WorkspaceConfig } from '@shared/core/workspaces/workspace-config';
import { err, ok, type Result } from '@shared/lib/result';
import { taskService } from '../task-service';
import { commitCreateTask, finalizeCreateTask, prepareCreateTask } from './createTask';

/**
 * Ensure a project is loaded in the project manager, opening it on demand.
 * Shared by every code path that provisions a task outside of the normal
 * renderer-driven create flow (automations, orchestrator fan-out).
 */
export async function ensureProjectOpen(projectId: string) {
  let project = projectManager.getProject(projectId);
  if (!project) {
    const openResult = await openProject(projectId);
    if (!openResult.success) return err('project_not_found' as const);
    project = projectManager.getProject(projectId);
    if (!project) return err('project_not_found' as const);
  }
  return ok(project);
}

export type SpawnChildTaskParams = {
  projectId: string;
  /** Task + branch name; also used to scope the worktree. */
  name: string;
  workspaceConfig: WorkspaceConfig;
  prompt: string;
  provider: AgentProviderId;
  /** Model id (e.g. 'opus'); undefined = the agent's own default. */
  model?: string;
  /** Permission mode (e.g. 'plan'); undefined = the agent's own default. */
  permissionMode?: string;
  autoApprove?: boolean;
  conversationTitle?: string;
  /** When set, the child task is tagged as an automation-run instead of a plain task. */
  automationRunId?: string;
  linkedIssue?: TaskConfig['linkedIssue'];
  initialStatus?: TaskLifecycleStatus;
  taskId?: string;
  conversationId?: string;
  /** Lifecycle hooks so callers can record progress (e.g. automation run status). */
  hooks?: {
    onBeforeLaunch?: () => Promise<void> | void;
    onBeforeConversation?: () => Promise<void> | void;
  };
};

/** Stage-tagged failure so callers can map it onto their own progress model. */
export type SpawnChildTaskError =
  | { stage: 'project'; type: 'project_not_found' }
  | { stage: 'prepare'; error: CreateTaskError }
  | { stage: 'launch'; errorType: string; message?: string }
  | { stage: 'conversation'; message: string };

/**
 * Provision a task and start its initial agent conversation, end to end:
 * open project → prepare/commit/finalize the task row → launch (worktree
 * provisioning) → create the initial conversation with the chosen model and
 * permission mode. This is the shared engine behind automation task creation and
 * orchestrator fan-out; both differ only in how they report progress, which they
 * supply via `hooks`.
 */
export async function spawnChildTask(
  params: SpawnChildTaskParams
): Promise<Result<{ taskId: string; conversationId: string }, SpawnChildTaskError>> {
  const taskId = params.taskId ?? randomUUID();
  const conversationId = params.conversationId ?? randomUUID();

  const projectResult = await ensureProjectOpen(params.projectId);
  if (!projectResult.success) return err({ stage: 'project', type: 'project_not_found' });

  const createTaskParams: CreateTaskParams = {
    id: taskId,
    projectId: params.projectId,
    taskConfig: {
      version: '1',
      name: params.name,
      linkedIssue: params.linkedIssue,
      initialStatus: params.initialStatus,
    },
    workspaceConfig: params.workspaceConfig,
    automationRunId: params.automationRunId,
  };

  const prepared = await prepareCreateTask(createTaskParams);
  if (!prepared.success) return err({ stage: 'prepare', error: prepared.error });

  let taskRow!: TaskRow;
  let convRow: ConversationRow | undefined;
  db.transaction((tx) => {
    ({ taskRow, convRow } = commitCreateTask(prepared.data, tx));
  });

  const createSuccess = finalizeCreateTask(prepared.data, taskRow, convRow);
  taskService.notifyTaskCreated(createSuccess.task, createTaskParams);

  await params.hooks?.onBeforeLaunch?.();

  const provision = await taskService.launch(taskId);
  if (!provision.success) {
    const message = provision.error.type === 'setup-failed' ? provision.error.message : undefined;
    return err({ stage: 'launch', errorType: provision.error.type, message });
  }

  await params.hooks?.onBeforeConversation?.();

  try {
    await createConversation({
      id: conversationId,
      projectId: params.projectId,
      taskId,
      provider: params.provider,
      title: params.conversationTitle ?? params.name,
      autoApprove: params.autoApprove,
      model: params.model,
      permissionMode: params.permissionMode,
      initialPrompt: params.prompt,
      isInitialConversation: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return err({ stage: 'conversation', message });
  }

  return ok({ taskId, conversationId });
}
