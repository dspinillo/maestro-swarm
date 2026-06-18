import { type Conversation } from '@shared/core/conversations/conversations';

export interface ConversationProvider {
  startSession(
    conversation: Conversation,
    initialSize?: { cols: number; rows: number },
    isResuming?: boolean,
    initialPrompt?: string
  ): Promise<void>;
  detachSession(conversationId: string): Promise<void>;
  stopSession(conversationId: string): Promise<void>;
  destroyAll(): Promise<void>;
  detachAll(): Promise<void>;
}

export type ConversationConfig = {
  autoApprove?: boolean;
  /** Selected model id passed to the agent CLI (e.g. 'opus'); undefined = agent default. */
  model?: string;
  /** Permission/interaction mode (e.g. 'plan'); undefined = the agent's default mode. */
  permissionMode?: string;
  /** Provider-native session id (e.g. Codex rollout UUID) used when resuming. */
  providerSessionId?: string;
};
