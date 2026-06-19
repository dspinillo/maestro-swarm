import { Plus, Trash2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import { AgentSelector } from '@renderer/lib/components/agent-selector/agent-selector';
import { rpc } from '@renderer/lib/ipc';
import { useNavigate } from '@renderer/lib/layout/navigation-provider';
import { type BaseModalProps } from '@renderer/lib/modal/modal-provider';
import { Button } from '@renderer/lib/ui/button';
import { ConfirmButton } from '@renderer/lib/ui/confirm-button';
import { DialogContentArea, DialogHeader, DialogTitle } from '@renderer/lib/ui/dialog';
import { Field, FieldLabel } from '@renderer/lib/ui/field';
import { Input } from '@renderer/lib/ui/input';
import { Textarea } from '@renderer/lib/ui/textarea';
import type { AgentProviderId } from '@shared/core/agents/agent-provider-registry';
import {
  type PermissionMode,
  permissionModeToConfigValue,
  supportsPlanMode,
} from '@shared/core/agents/permission-modes';
import type { DraftStep } from '@shared/core/orchestrator/plan';
import { InlineModelSelector, useModelOptions } from '../conversations/model-selector';
import { PermissionModeSelector } from '../conversations/permission-mode-selector';

/** A plan step while it's being edited: stable local id + UI-only permission mode. */
interface StepDraft {
  id: string;
  title: string;
  prompt: string;
  provider: AgentProviderId;
  model: string | undefined;
  permissionMode: PermissionMode;
  dependsOn: string[];
}

let stepCounter = 0;
function newStep(): StepDraft {
  stepCounter += 1;
  return {
    id: `step-${stepCounter}`,
    title: '',
    prompt: '',
    provider: 'claude',
    model: undefined,
    permissionMode: 'agent',
    dependsOn: [],
  };
}

/**
 * Create-orchestrator modal: capture a mission and a manual list of plan steps
 * (each with its own agent/model/mode and dependencies). The plan is created in
 * `awaiting-approval` — nothing is dispatched until the user approves in the plan
 * panel (CLAUDE.md §7). Dependency graph is validated server-side.
 */
export function CreateOrchestratorModal({
  onSuccess,
  projectId,
}: BaseModalProps<{ taskId: string }> & { projectId: string }) {
  const { navigate } = useNavigate();
  const [mission, setMission] = useState('');
  const [steps, setSteps] = useState<StepDraft[]>(() => [newStep()]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateStep = useCallback((id: string, patch: Partial<StepDraft>) => {
    setSteps((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }, []);

  const addStep = useCallback(() => setSteps((prev) => [...prev, newStep()]), []);

  const removeStep = useCallback((id: string) => {
    setSteps((prev) =>
      prev
        .filter((s) => s.id !== id)
        // Drop dangling dependency references to the removed step.
        .map((s) => ({ ...s, dependsOn: s.dependsOn.filter((d) => d !== id) }))
    );
  }, []);

  const canCreate =
    mission.trim().length > 0 &&
    steps.length > 0 &&
    steps.every((s) => s.title.trim().length > 0 && s.prompt.trim().length > 0);

  const handleCreate = useCallback(async () => {
    if (!canCreate || isSubmitting) return;
    setIsSubmitting(true);
    setError(null);
    const draftSteps: DraftStep[] = steps.map((s) => ({
      id: s.id,
      title: s.title.trim(),
      prompt: s.prompt.trim(),
      provider: s.provider,
      model: s.model,
      permissionMode: permissionModeToConfigValue(s.permissionMode),
      dependsOn: s.dependsOn.length > 0 ? s.dependsOn : undefined,
    }));
    try {
      const result = await rpc.orchestrator.createOrchestratorTask({
        projectId,
        mission: mission.trim(),
        steps: draftSteps,
      });
      if (!result.success) {
        setError(
          result.error.type === 'invalid-plan'
            ? 'The plan has invalid dependencies (cycle or unknown reference).'
            : 'Could not create the orchestrator.'
        );
        setIsSubmitting(false);
        return;
      }
      navigate('task', { projectId, taskId: result.data.taskId });
      onSuccess({ taskId: result.data.taskId });
    } catch {
      setError('Could not create the orchestrator.');
      setIsSubmitting(false);
    }
  }, [canCreate, isSubmitting, steps, mission, projectId, navigate, onSuccess]);

  return (
    <>
      <DialogHeader>
        <DialogTitle>Create Orchestrator</DialogTitle>
      </DialogHeader>
      <DialogContentArea className="max-h-[70vh] overflow-y-auto">
        <div className="flex flex-col gap-4">
          <Field>
            <FieldLabel>Mission</FieldLabel>
            <Textarea
              autoFocus
              value={mission}
              onChange={(e) => setMission(e.target.value)}
              placeholder="Build a complete authentication system"
              rows={2}
            />
          </Field>

          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <FieldLabel>Steps</FieldLabel>
              <Button type="button" variant="ghost" size="xs" onClick={addStep}>
                <Plus />
                Add step
              </Button>
            </div>
            {steps.map((step, index) => (
              <StepEditor
                key={step.id}
                step={step}
                index={index}
                others={steps.filter((s) => s.id !== step.id)}
                canRemove={steps.length > 1}
                onChange={(patch) => updateStep(step.id, patch)}
                onRemove={() => removeStep(step.id)}
              />
            ))}
          </div>

          {error && <p className="text-xs text-foreground-destructive">{error}</p>}
        </div>
      </DialogContentArea>
      <div className="flex justify-end gap-2 border-t border-border px-4 py-3">
        <ConfirmButton onClick={() => void handleCreate()} disabled={!canCreate || isSubmitting}>
          {isSubmitting ? 'Creating…' : 'Create'}
        </ConfirmButton>
      </div>
    </>
  );
}

interface StepEditorProps {
  step: StepDraft;
  index: number;
  others: StepDraft[];
  canRemove: boolean;
  onChange: (patch: Partial<StepDraft>) => void;
  onRemove: () => void;
}

function StepEditor({ step, index, others, canRemove, onChange, onRemove }: StepEditorProps) {
  const modelOptions = useModelOptions(step.provider);

  const toggleDependency = (depId: string, on: boolean) => {
    onChange({
      dependsOn: on ? [...step.dependsOn, depId] : step.dependsOn.filter((d) => d !== depId),
    });
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-background-1 p-3">
      <div className="flex items-center gap-2">
        <span className="font-mono text-[10px] text-foreground-muted">Step {index + 1}</span>
        <Input
          value={step.title}
          onChange={(e) => onChange({ title: e.target.value })}
          placeholder="Step title (e.g. Database schema)"
          className="h-7 flex-1"
        />
        {canRemove && (
          <Button type="button" variant="ghost" size="icon-xs" onClick={onRemove}>
            <Trash2 />
          </Button>
        )}
      </div>

      <Textarea
        value={step.prompt}
        onChange={(e) => onChange({ prompt: e.target.value })}
        placeholder="What should this agent do?"
        rows={2}
      />

      <div className="flex flex-wrap items-center gap-2">
        <AgentSelector
          value={step.provider}
          onChange={(provider) =>
            onChange({ provider, model: undefined, permissionMode: 'agent' })
          }
        />
        {modelOptions && (
          <InlineModelSelector
            providerId={step.provider}
            value={step.model}
            onChange={(model) => onChange({ model })}
            triggerClassName="h-7 w-auto gap-1.5"
          />
        )}
        {supportsPlanMode(step.provider) && (
          <PermissionModeSelector
            providerId={step.provider}
            value={step.permissionMode}
            onChange={(permissionMode) => onChange({ permissionMode })}
            triggerClassName="h-7 w-auto gap-1.5"
          />
        )}
      </div>

      {others.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] text-foreground-muted">Runs after:</span>
          {others.map((other) => {
            const on = step.dependsOn.includes(other.id);
            return (
              <button
                key={other.id}
                type="button"
                onClick={() => toggleDependency(other.id, !on)}
                className={
                  on
                    ? 'rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[10px] text-foreground'
                    : 'rounded-full border border-border px-2 py-0.5 text-[10px] text-foreground-muted hover:bg-background-2'
                }
              >
                {other.title.trim() || other.id}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
