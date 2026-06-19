import { createRPCController } from '@shared/lib/ipc/rpc';
import { ok } from '@shared/lib/result';
import {
  getTranscriptSnapshot,
  startTranscriptWatch,
  stopTranscriptWatch,
} from './transcript-service';

export const transcriptController = createRPCController({
  /** One-shot full transcript for a conversation (no live updates). */
  async getTranscript(conversationId: string) {
    return ok(await getTranscriptSnapshot(conversationId));
  },

  /** Return the current snapshot and start pushing appends over the event channel. */
  async watchTranscript(conversationId: string) {
    return ok(await startTranscriptWatch(conversationId));
  },

  async unwatchTranscript(conversationId: string) {
    stopTranscriptWatch(conversationId);
    return ok({});
  },
});
