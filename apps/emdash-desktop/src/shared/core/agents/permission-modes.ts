import type { AgentProviderId } from './agent-provider-registry';

/**
 * Permission/interaction modes the composer can offer. `agent` is the agent's default
 * (no flag); `plan` maps to a read-only planning mode on agents whose CLI supports it
 * (currently Claude Code's `--permission-mode plan`).
 *
 * The stored value mirrors the CLI flag value: 'agent' is represented as `undefined`
 * (no flag), and 'plan' is passed straight through to the local binary so it always
 * rides the user's subscription/login — never an API key.
 */
export type PermissionMode = 'agent' | 'plan';

/**
 * Providers whose CLI accepts a `--permission-mode plan` style flag, wired in their
 * plugin via `permissionModeFlag`. Keep this in sync with the plugins that opt in.
 * The renderer uses this to decide whether to show the Agent/Plan mode pill.
 */
const PLAN_MODE_PROVIDERS: ReadonlySet<AgentProviderId> = new Set(['claude']);

export function supportsPlanMode(providerId: AgentProviderId | null | undefined): boolean {
  return providerId ? PLAN_MODE_PROVIDERS.has(providerId) : false;
}

/** Maps a UI `PermissionMode` to the value stored on the conversation (undefined = default). */
export function permissionModeToConfigValue(mode: PermissionMode): string | undefined {
  return mode === 'plan' ? 'plan' : undefined;
}

/** Maps a stored config value back to a UI `PermissionMode`. */
export function permissionModeFromConfigValue(value: string | undefined): PermissionMode {
  return value === 'plan' ? 'plan' : 'agent';
}
