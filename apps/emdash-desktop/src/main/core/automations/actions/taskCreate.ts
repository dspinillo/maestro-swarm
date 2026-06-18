import { DEFAULT_AGENT_ID } from '@main/core/settings/settings-registry';
import { appSettingsService } from '@main/core/settings/settings-service';
import { generateRandom } from '@main/core/tasks/name-generation/generateTaskName';
import { spawnChildTask } from '@main/core/tasks/operations/spawnChildTask';
import { resolveAutomationAgentAutoApprove } from '@shared/core/agents/agent-auto-approve-defaults';
import type { AgentProviderId } from '@shared/core/agents/agent-provider-registry';
import type { Automation } from '@shared/core/automations/automation';
import type { AutomationRun } from '@shared/core/automations/automation-run';
import type { CreateTaskError } from '@shared/core/tasks/tasks';
import type { WorkspaceConfig } from '@shared/core/workspaces/workspace-config';
import { err, ok, type Result } from '@shared/lib/result';
import {
  markRunCreatingConversation,
  markRunFailed,
  markRunLaunchingTask,
  type OnStepCompleted,
} from '../run-transitions';

/** Map a prepareCreateTask failure onto the automation run's failure code. */
function prepareErrorToRunFailure(error: CreateTaskError): Parameters<typeof markRunFailed>[1] {
  switch (error.type) {
    case 'project-not-found':
      return { step: 'create_task', code: 'project_not_found' };
    case 'initial-commit-required':
      return { step: 'create_task', code: 'initial_commit_required', message: error.branch };
    case 'branch-create-failed':
      return { step: 'create_task', code: 'branch_create_failed', message: error.branch };
    case 'pr-fetch-failed':
      return { step: 'create_task', code: 'pr_fetch_failed', message: error.remote };
    case 'branch-not-found':
      return { step: 'create_task', code: 'branch_not_found', message: error.branch };
    case 'worktree-setup-failed':
      return {
        step: 'create_task',
        code: 'worktree_setup_failed',
        message: error.branch ?? error.message,
      };
    case 'provision-failed':
      return { step: 'create_task', code: 'provision_failed', message: error.message };
    case 'provision-timeout':
      return { step: 'create_task', code: 'provision_timeout', message: String(error.timeoutMs) };
    default:
      return { step: 'create_task', code: 'unknown' };
  }
}

function scopeWorkspaceConfigToRun(config: WorkspaceConfig, taskName: string): WorkspaceConfig {
  const git = config.git;
  if (git.kind === 'create-branch') return { ...config, git: { ...git, branchName: taskName } };
  if (git.kind === 'pr-branch' && git.taskBranch)
    return { ...config, git: { ...git, taskBranch: taskName } };
  return config;
}

export async function executeTaskCreate(
  automation: Automation,
  run: AutomationRun,
  onStepCompleted: OnStepCompleted
): Promise<Result<{ taskId: string }, string>> {
  const prompt = automation.conversationConfig?.prompt.trim();
  if (!prompt) return err('task_create_prompt_empty');

  const projectId = automation.projectId;
  if (!projectId) return err('no_project_attached');

  try {
    const taskConfig = automation.taskConfig;
    const taskName = run.generatedTaskName ?? generateRandom();

    if (!taskConfig?.workspaceConfig) {
      const failed = await markRunFailed(run.id, {
        step: 'create_task',
        code: 'no_workspace_config',
      });
      onStepCompleted(failed);
      return err('no_workspace_config');
    }
    const workspaceConfig = scopeWorkspaceConfigToRun(taskConfig.workspaceConfig, taskName);

    const provider = (automation.conversationConfig?.provider ||
      (await appSettingsService.get('defaultAgent')) ||
      DEFAULT_AGENT_ID) as AgentProviderId;

    const spawned = await spawnChildTask({
      projectId,
      name: taskName,
      workspaceConfig,
      prompt,
      provider,
      model: automation.conversationConfig?.model,
      autoApprove: resolveAutomationAgentAutoApprove(
        provider,
        automation.conversationConfig?.autoApprove
      ),
      conversationTitle: automation.conversationConfig?.title ?? automation.name,
      automationRunId: run.id,
      linkedIssue: taskConfig?.taskConfig.linkedIssue,
      initialStatus: taskConfig?.taskConfig.initialStatus,
      hooks: {
        onBeforeLaunch: async () => {
          onStepCompleted(await markRunLaunchingTask(run.id, Date.now()));
        },
        onBeforeConversation: async () => {
          onStepCompleted(await markRunCreatingConversation(run.id, Date.now()));
        },
      },
    });

    if (!spawned.success) {
      const e = spawned.error;
      let runError: Parameters<typeof markRunFailed>[1];
      let errCode: string;
      switch (e.stage) {
        case 'project':
          runError = { step: 'create_task', code: 'project_not_found' };
          errCode = 'project-not-found';
          break;
        case 'prepare':
          runError = prepareErrorToRunFailure(e.error);
          errCode = e.error.type;
          break;
        case 'launch':
          runError = { step: 'launch_task', code: 'provision_failed', message: e.message };
          errCode = 'provision_failed';
          break;
        case 'conversation':
          runError = { step: 'create_conversation', code: 'failed', message: e.message };
          errCode = e.message;
          break;
      }
      const failed = await markRunFailed(run.id, runError);
      onStepCompleted(failed);
      return err(errCode);
    }

    return ok({ taskId: spawned.data.taskId });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const failed = await markRunFailed(run.id, {
      step: 'create_task',
      code: 'unknown',
      message: msg,
    });
    onStepCompleted(failed);
    return err(msg);
  }
}
