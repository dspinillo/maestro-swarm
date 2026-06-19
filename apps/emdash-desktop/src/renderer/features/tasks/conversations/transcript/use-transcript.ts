import { useEffect, useState } from 'react';
import { events, rpc } from '@renderer/lib/ipc';
import type { TranscriptMessage } from '@shared/core/conversations/transcript/transcript-entry';
import { transcriptAppendedChannel } from '@shared/core/conversations/transcript/transcript-events';

export interface UseTranscriptResult {
  messages: TranscriptMessage[];
  /** False when this conversation has no readable transcript (e.g. non-Claude). */
  available: boolean;
  loading: boolean;
}

function mergeByUuid(
  existing: TranscriptMessage[],
  incoming: TranscriptMessage[]
): TranscriptMessage[] {
  if (incoming.length === 0) return existing;
  const index = new Map(existing.map((m) => [m.uuid, m]));
  let changed = false;
  for (const msg of incoming) {
    if (!index.has(msg.uuid)) changed = true;
    index.set(msg.uuid, msg);
  }
  return changed || index.size !== existing.length ? [...index.values()] : existing;
}

/**
 * Subscribe to a conversation's Claude transcript: fetches the initial snapshot,
 * starts a main-process watcher, and merges live appends (deduped by uuid).
 * Stops the watcher on unmount or when the conversation changes.
 */
export function useTranscript(conversationId: string | null | undefined): UseTranscriptResult {
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [available, setAvailable] = useState(true);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      setAvailable(false);
      setLoading(false);
      return;
    }

    let active = true;
    setMessages([]);
    setAvailable(true);
    setLoading(true);

    const unsub = events.on(transcriptAppendedChannel, (payload) => {
      if (!active || payload.conversationId !== conversationId) return;
      setMessages((prev) => mergeByUuid(prev, payload.messages));
    });

    void rpc.transcript.watchTranscript(conversationId).then((result) => {
      if (!active) return;
      if (result.success) {
        setAvailable(result.data.available);
        setMessages((prev) => mergeByUuid(prev, result.data.messages));
      }
      setLoading(false);
    });

    return () => {
      active = false;
      unsub();
      void rpc.transcript.unwatchTranscript(conversationId);
    };
  }, [conversationId]);

  return { messages, available, loading };
}
