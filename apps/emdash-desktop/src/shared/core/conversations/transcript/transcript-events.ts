import { defineEvent } from '@shared/lib/ipc/events';
import type { TranscriptMessage } from './transcript-entry';

/**
 * Emitted when new messages are appended to a watched conversation transcript.
 * The renderer merges these into its message list by `uuid` (idempotent), so
 * duplicates from an overlapping snapshot+delta are harmless.
 */
export const transcriptAppendedChannel = defineEvent<{
  conversationId: string;
  messages: TranscriptMessage[];
}>('transcript:appended');
