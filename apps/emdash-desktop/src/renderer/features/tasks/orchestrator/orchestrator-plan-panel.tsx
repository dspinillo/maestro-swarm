import {
  CheckCircle2,
  CircleDashed,
  Loader2,
  MinusCircle,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { events, rpc } from '@renderer/lib/ipc';
import { useNavigate } from '@renderer/lib/layout/navigation-provider';
import { Badge } from '@renderer/lib/ui/badge';
import { Button } from '@renderer/lib/ui/button';
import { orchestratorPlanChangedChannel } from '@shared/core/orchestrator/events';
import type {
  OrchestratorPlan,
  OrchestratorStep,
  OrchestratorStepStatus,
} from '@shared/core/orchestrator/plan';

const STATUS_META: Record<
  OrchestratorStepStatus,
  { label: string; icon: typeof CircleDashed; className: string }
> = {
  pending: { label: 'Pending', icon: CircleDashed, className: 'text-foreground-muted' },
  running: { label: 'Running', icon: Loader2, className: 'text-blue-500' },
  completed: { label: 'Done', icon: CheckCircle2, className: 'text-emerald-500' },
  failed: { label: 'Failed', icon: XCircle, className: 'text-foreground-destructive' },
  skipped: { label: 'Skipped', icon: MinusCircle, className: 'text-foreground-muted' },
};

const PLAN_STATUS_LABEL: Record<OrchestratorPlan['status'], string> = {
  draft: 'Draft',
  'awaiting-approval': 'Awaiting approval',
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

interface OrchestratorPlanPanelProps {
  projectId: string;
  taskId: string;
}

/**
 * Replaces the normal workspace view for an orchestrator task: it has no worktree,
 * so it shows the mission, the plan's steps with live status, and the approval
 * controls. Updates arrive over `orchestratorPlanChangedChannel` (no polling).
 */
export function OrchestratorPlanPanel({ projectId, taskId }: OrchestratorPlanPanelProps) {
  const [plan, setPlan] = useState<OrchestratorPlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void rpc.orchestrator.getOrchestratorPlan(taskId).then((result) => {
      if (!active) return;
      setPlan(result.success ? (result.data.plan ?? null) : null);
      setLoading(false);
    });
    const unsub = events.on(orchestratorPlanChangedChannel, (payload) => {
      if (payload.taskId === taskId) setPlan(payload.plan);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [taskId]);

  const approve = useCallback(async () => {
    setBusy(true);
    try {
      await rpc.orchestrator.approveOrchestratorPlan(taskId);
    } finally {
      setBusy(false);
    }
  }, [taskId]);

  const cancel = useCallback(async () => {
    setBusy(true);
    try {
      await rpc.orchestrator.cancelOrchestratorPlan(taskId);
    } finally {
      setBusy(false);
    }
  }, [taskId]);

  if (loading) {
    return (
      <div className="flex h-full w-full items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-foreground-muted" />
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="flex h-full w-full items-center justify-center p-8 text-center">
        <p className="font-mono text-xs text-foreground-muted">No plan for this orchestrator.</p>
      </div>
    );
  }

  const awaitingApproval = plan.status === 'awaiting-approval';
  const running = plan.status === 'running';
  const completed = plan.steps.filter((s) => s.status === 'completed').length;

  return (
    <div className="mx-auto flex h-full w-full max-w-2xl flex-col gap-4 overflow-y-auto p-6">
      <header className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="secondary">Orchestrator</Badge>
          <Badge variant={running ? 'default' : 'outline'}>{PLAN_STATUS_LABEL[plan.status]}</Badge>
          <span className="text-xs text-foreground-muted">
            {completed}/{plan.steps.length} done
          </span>
        </div>
        <h1 className="text-base font-medium text-foreground">{plan.mission}</h1>
      </header>

      <ol className="flex flex-col gap-2">
        {plan.steps.map((step, index) => (
          <StepRow key={step.id} step={step} index={index} projectId={projectId} />
        ))}
      </ol>

      {(awaitingApproval || running) && (
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button variant="ghost" onClick={() => void cancel()} disabled={busy}>
            Cancel
          </Button>
          {awaitingApproval && (
            <Button onClick={() => void approve()} disabled={busy}>
              {busy ? 'Approving…' : 'Approve plan'}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function StepRow({
  step,
  index,
  projectId,
}: {
  step: OrchestratorStep;
  index: number;
  projectId: string;
}) {
  const { navigate } = useNavigate();
  const meta = STATUS_META[step.status];
  const Icon = meta.icon;
  const openChild = step.childTaskId
    ? () => navigate('task', { projectId, taskId: step.childTaskId! })
    : undefined;

  return (
    <li
      className={`flex items-start gap-3 rounded-lg border border-border bg-background-1 p-3 ${
        openChild ? 'cursor-pointer hover:bg-background-2' : ''
      }`}
      onClick={openChild}
    >
      <Icon
        className={`mt-0.5 h-4 w-4 shrink-0 ${meta.className} ${
          step.status === 'running' ? 'animate-spin' : ''
        }`}
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] text-foreground-muted">{index + 1}</span>
          <span className="truncate text-sm font-medium text-foreground">{step.title}</span>
        </div>
        <p className="line-clamp-2 text-xs text-foreground-muted">{step.prompt}</p>
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <Badge variant="outline">{step.provider}</Badge>
          {step.model && <Badge variant="outline">{step.model}</Badge>}
          {step.permissionMode === 'plan' && <Badge variant="outline">plan</Badge>}
          <span className={`text-[10px] ${meta.className}`}>{meta.label}</span>
        </div>
        {step.status === 'failed' && step.error && (
          <p className="text-[11px] text-foreground-destructive">{step.error}</p>
        )}
      </div>
    </li>
  );
}
