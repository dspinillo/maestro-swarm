import type { AgentProviderId } from '@shared/core/agents/agent-provider-registry';

// Agents whose on-disk session transcript we can parse into the chat view. Each
// has a reader (locator + parser) registered in the main process; the renderer
// uses this list to decide whether to offer the Chat tab. Other agents fall back
// to the terminal.
export const TRANSCRIPT_CHAT_PROVIDERS = ['claude', 'codex'] as const;

export function supportsTranscriptChat(providerId: AgentProviderId | string | undefined): boolean {
  return (
    providerId !== undefined &&
    (TRANSCRIPT_CHAT_PROVIDERS as readonly string[]).includes(providerId)
  );
}
