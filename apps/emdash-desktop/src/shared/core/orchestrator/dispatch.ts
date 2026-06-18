import type { AgentProviderId } from '@shared/core/agents/agent-provider-registry';

/**
 * Categories the orchestrator classifies a sub-task into, mapping to an agent +
 * model. Mirrors the dispatch table in CLAUDE.md §4.
 */
export type OrchestratorTaskKind =
  | 'architecture'
  | 'feature'
  | 'boilerplate'
  | 'ide-refactor'
  | 'python-data'
  | 'google-android'
  | 'code-analysis'
  | 'testing';

/** The agent + (optional) model chosen for a sub-task. */
export type AgentDispatch = {
  provider: AgentProviderId;
  /** Model id (e.g. 'opus'); undefined = the agent's own default. */
  model?: string;
};

/**
 * Default dispatch table (CLAUDE.md §4). Model ids match the providers'
 * selectable model options (e.g. Claude Code: 'opus'|'sonnet'|'haiku').
 * User-configurable and learnable over time — overrides are merged in dispatchFor.
 */
export const DEFAULT_DISPATCH: Record<OrchestratorTaskKind, AgentDispatch> = {
  architecture: { provider: 'claude', model: 'opus' },
  feature: { provider: 'claude', model: 'sonnet' },
  boilerplate: { provider: 'claude', model: 'haiku' },
  'ide-refactor': { provider: 'cursor' },
  'python-data': { provider: 'codex' },
  'google-android': { provider: 'gemini', model: 'pro' },
  'code-analysis': { provider: 'kimi' },
  testing: { provider: 'claude', model: 'haiku' },
};

/**
 * Resolve the agent + model for a task kind, applying user overrides on top of
 * the default table. A partial override (e.g. only `model`) is merged with the
 * default for that kind.
 */
export function dispatchFor(
  kind: OrchestratorTaskKind,
  overrides?: Partial<Record<OrchestratorTaskKind, Partial<AgentDispatch>>>
): AgentDispatch {
  const base = DEFAULT_DISPATCH[kind];
  const override = overrides?.[kind];
  if (!override) return { ...base };
  return { ...base, ...override };
}
