import { useMemo } from 'react';
import { useAgents } from '@renderer/lib/stores/use-agents';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@renderer/lib/ui/select';
import type { AgentProviderId } from '@shared/core/agents/agent-provider-registry';

/** Sentinel for "let the agent pick its own default model" (Radix Select forbids empty values). */
const DEFAULT_MODEL = '__default__';

/**
 * Returns the selectable model options for a provider, or null when the provider
 * has no model selection (so the caller can hide the selector entirely).
 */
export function useModelOptions(providerId: AgentProviderId | null | undefined) {
  const { data: agents } = useAgents();
  return useMemo(() => {
    const agent = providerId ? agents?.find((a) => a.id === providerId) : undefined;
    const capability = agent?.capabilities.models;
    return capability?.kind === 'selectable' ? capability.modelOptions : null;
  }, [agents, providerId]);
}

interface InlineModelSelectorProps {
  providerId: AgentProviderId | null | undefined;
  /** Selected model id, or undefined for the agent's default. */
  value: string | undefined;
  onChange: (model: string | undefined) => void;
  triggerClassName?: string;
}

/**
 * Reusable model picker shared by the create-conversation modal and the initial
 * conversation composer. Renders nothing unless the provider exposes selectable
 * models. `undefined` means "agent default" and is mapped to/from a Select sentinel.
 */
export function InlineModelSelector({
  providerId,
  value,
  onChange,
  triggerClassName,
}: InlineModelSelectorProps) {
  const modelOptions = useModelOptions(providerId);
  if (!modelOptions) return null;

  // value->label map so the trigger shows the model name (e.g. "Default", "Opus")
  // instead of the raw sentinel/id before the dropdown is ever opened.
  const items: Record<string, string> = {
    [DEFAULT_MODEL]: 'Default',
    ...Object.fromEntries(Object.entries(modelOptions).map(([id, option]) => [id, option.name])),
  };

  return (
    <Select
      items={items}
      value={value ?? DEFAULT_MODEL}
      onValueChange={(next) => onChange(!next || next === DEFAULT_MODEL ? undefined : next)}
    >
      <SelectTrigger className={triggerClassName ?? 'h-auto w-auto gap-1'}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={DEFAULT_MODEL}>Default</SelectItem>
        {Object.entries(modelOptions).map(([id, option]) => (
          <SelectItem key={id} value={id}>
            {option.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
