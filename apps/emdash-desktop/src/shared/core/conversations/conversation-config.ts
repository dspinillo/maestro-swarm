import z from 'zod';
import { defineVersionedSchema } from '@shared/lib/versioned-schema/versioned-schema';

const DROID_SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isDroidProviderSessionId(value: string): boolean {
  return DROID_SESSION_ID_PATTERN.test(value);
}

const conversationConfigV0Schema = z.object({
  autoApprove: z.boolean().optional(),
  /** Selected model id for the agent (e.g. 'opus'); empty/undefined = agent default. */
  model: z.string().optional(),
  /**
   * Permission/interaction mode for agents that support it (e.g. 'plan' → Claude Code's
   * `--permission-mode plan`); undefined = the agent's default ("Agent") mode.
   */
  permissionMode: z.string().optional(),
  /** Provider-native session id (e.g. Droid UUID) for resuming the correct chat. */
  providerSessionId: z.string().optional(),
  /** Initial prompt to deliver on the first spawn; cleared from config after the session starts. */
  initialPrompt: z.string().optional(),
});

export const conversationConfig = defineVersionedSchema()
  .unversioned(conversationConfigV0Schema)
  .build();

export type ConversationConfig = typeof conversationConfig.Type;
