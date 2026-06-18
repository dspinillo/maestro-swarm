import { observer } from 'mobx-react-lite';
import { useCallback, useEffect, useState } from 'react';
import { getProjectSshConnectionId } from '@renderer/features/projects/stores/project-selectors';
import { useAgentAutoApproveDefaults } from '@renderer/features/tasks/hooks/useAgentAutoApproveDefaults';
import { conversationRegistry } from '@renderer/features/tasks/stores/conversation-registry';
import { AgentSelector } from '@renderer/lib/components/agent-selector/agent-selector';
import { type BaseModalProps } from '@renderer/lib/modal/modal-provider';
import { ConfirmButton } from '@renderer/lib/ui/confirm-button';
import {
  DialogContentArea,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@renderer/lib/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@renderer/lib/ui/field';
import { Switch } from '@renderer/lib/ui/switch';
import {
  type PermissionMode,
  permissionModeToConfigValue,
  supportsPlanMode,
} from '@shared/core/agents/permission-modes';
import { nextDefaultConversationTitle } from './conversation-title-utils';
import { InlineModelSelector, useModelOptions } from './model-selector';
import { PermissionModeSelector } from './permission-mode-selector';
import { useEffectiveProvider } from './use-effective-provider';

export const CreateConversationModal = observer(function CreateConversationModal({
  onSuccess,
  projectId,
  taskId,
}: BaseModalProps<{ conversationId: string }> & {
  projectId: string;
  taskId: string;
}) {
  const connectionId = getProjectSshConnectionId(projectId);
  const { providerId, setProviderOverride, createDisabled } = useEffectiveProvider(connectionId);
  const conversationMgr = conversationRegistry.get(taskId);
  const autoApproveDefaults = useAgentAutoApproveDefaults();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const skipPermissions = providerId ? autoApproveDefaults.getDefault(providerId) : false;

  // Model selection — only shown for providers whose `models` capability is selectable.
  const modelOptions = useModelOptions(providerId);
  const [model, setModel] = useState<string | undefined>(undefined);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('agent');
  // Reset model/mode when the agent changes so stale, provider-specific choices never leak.
  useEffect(() => {
    setModel(undefined);
    setPermissionMode('agent');
  }, [providerId]);
  const planModeActive = permissionMode === 'plan';

  const titleProviderId = providerId ?? 'claude';
  const title = nextDefaultConversationTitle(
    titleProviderId,
    Array.from(conversationMgr?.conversations.values() ?? [], (conversation) => conversation.data)
  );

  const handleCreateConversation = useCallback(async () => {
    if (createDisabled || isSubmitting || !conversationMgr || !providerId) return;
    const id = crypto.randomUUID();
    setIsSubmitting(true);
    setError(null);
    try {
      await conversationMgr.createConversation({
        projectId,
        taskId,
        id,
        autoApprove: planModeActive ? false : skipPermissions,
        provider: providerId,
        title,
        model,
        permissionMode: permissionModeToConfigValue(permissionMode),
      });
      onSuccess({ conversationId: id });
    } catch {
      setError('Failed to create conversation');
      setIsSubmitting(false);
    }
  }, [
    conversationMgr,
    createDisabled,
    isSubmitting,
    providerId,
    title,
    onSuccess,
    projectId,
    taskId,
    skipPermissions,
    model,
    permissionMode,
    planModeActive,
  ]);

  return (
    <>
      <DialogHeader>
        <DialogTitle>Create Conversation</DialogTitle>
      </DialogHeader>
      <DialogContentArea>
        <FieldGroup>
          <Field>
            <FieldLabel>Agent</FieldLabel>
            <AgentSelector
              autoFocus
              value={providerId}
              onChange={setProviderOverride}
              connectionId={connectionId}
            />
          </Field>
          {modelOptions && (
            <Field>
              <FieldLabel>Model</FieldLabel>
              <InlineModelSelector
                providerId={providerId}
                value={model}
                onChange={setModel}
                triggerClassName="w-auto gap-2"
              />
            </Field>
          )}
          {supportsPlanMode(providerId) && (
            <Field>
              <FieldLabel>Mode</FieldLabel>
              <PermissionModeSelector
                providerId={providerId}
                value={permissionMode}
                onChange={setPermissionMode}
                triggerClassName="w-auto gap-2"
              />
            </Field>
          )}
          <Field>
            <div className="flex items-center gap-2">
              <Switch
                checked={skipPermissions && !planModeActive}
                disabled={
                  !providerId ||
                  planModeActive ||
                  autoApproveDefaults.loading ||
                  autoApproveDefaults.saving
                }
                onCheckedChange={(checked) => {
                  if (providerId) autoApproveDefaults.setDefault(providerId, checked);
                }}
              />
              <FieldLabel>Auto-approve permissions</FieldLabel>
            </div>
          </Field>
          {error && <p className="text-destructive text-xs">{error}</p>}
        </FieldGroup>
      </DialogContentArea>
      <DialogFooter>
        <ConfirmButton
          onClick={() => void handleCreateConversation()}
          disabled={createDisabled || isSubmitting}
        >
          {isSubmitting ? 'Creating...' : 'Create'}
        </ConfirmButton>
      </DialogFooter>
    </>
  );
});
