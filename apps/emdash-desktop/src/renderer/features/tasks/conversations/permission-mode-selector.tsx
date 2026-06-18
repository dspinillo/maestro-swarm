import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@renderer/lib/ui/select';
import type { AgentProviderId } from '@shared/core/agents/agent-provider-registry';
import { type PermissionMode, supportsPlanMode } from '@shared/core/agents/permission-modes';

const MODE_LABELS: Record<PermissionMode, string> = {
  agent: 'Agent',
  plan: 'Plan',
};

interface PermissionModeSelectorProps {
  providerId: AgentProviderId | null | undefined;
  value: PermissionMode;
  onChange: (mode: PermissionMode) => void;
  triggerClassName?: string;
}

/**
 * Agent/Plan mode pill for the composer. Renders nothing unless the provider's CLI
 * supports a plan mode (see `supportsPlanMode`). "Plan" maps to a read-only planning
 * mode (e.g. Claude Code's `--permission-mode plan`); "Agent" is the default.
 */
export function PermissionModeSelector({
  providerId,
  value,
  onChange,
  triggerClassName,
}: PermissionModeSelectorProps) {
  if (!supportsPlanMode(providerId)) return null;

  return (
    <Select
      items={MODE_LABELS}
      value={value}
      onValueChange={(next) => onChange(next === 'plan' ? 'plan' : 'agent')}
    >
      <SelectTrigger className={triggerClassName ?? 'h-auto w-auto gap-1'}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="agent">{MODE_LABELS.agent}</SelectItem>
        <SelectItem value="plan">{MODE_LABELS.plan}</SelectItem>
      </SelectContent>
    </Select>
  );
}
