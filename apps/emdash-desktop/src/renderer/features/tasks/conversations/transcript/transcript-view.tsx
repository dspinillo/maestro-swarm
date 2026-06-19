import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { TranscriptMessage } from '@shared/core/conversations/transcript/transcript-entry';
import { TranscriptComposer } from './transcript-composer';
import { TranscriptMessageView } from './transcript-message';
import { useTranscript } from './use-transcript';

interface TranscriptViewProps {
  conversationId: string | null | undefined;
  sessionId: string | null;
  /** PTY session is ready to receive input. */
  ready: boolean;
  /** Agent is currently working. */
  working: boolean;
}

interface PendingMessage {
  id: string;
  text: string;
}

/** Plain text of a user message, used to reconcile optimistic bubbles. */
function userText(message: TranscriptMessage): string {
  return message.blocks
    .filter((b) => b.type === 'text')
    .map((b) => (b.type === 'text' ? b.text : ''))
    .join('\n')
    .trim();
}

let pendingSeq = 0;

/**
 * Chat-first rendering of a Claude conversation, read from its transcript JSONL,
 * with a composer that writes to the agent's PTY. The terminal is an
 * implementation detail — this is the primary way to talk to the agent.
 */
export function TranscriptView({ conversationId, sessionId, ready, working }: TranscriptViewProps) {
  const { messages, available, loading } = useTranscript(conversationId);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(true);

  // Drop optimistic bubbles once the real user turn shows up in the transcript.
  useEffect(() => {
    const realTexts = new Set(messages.filter((m) => m.role === 'user').map(userText));
    setPending((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.filter((p) => !realTexts.has(p.text.trim()));
      return next.length === prev.length ? prev : next;
    });
  }, [messages]);

  // Clear optimistic state when switching conversations.
  useEffect(() => {
    setPending([]);
    pinnedToBottom.current = true;
  }, [conversationId]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    pinnedToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && pinnedToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages, pending]);

  const handleSubmit = (text: string) => {
    setPending((prev) => [...prev, { id: `pending-${pendingSeq++}`, text }]);
    pinnedToBottom.current = true;
  };

  const composer = available ? (
    <TranscriptComposer
      sessionId={sessionId}
      ready={ready}
      working={working}
      onSubmit={handleSubmit}
    />
  ) : null;

  let body: React.ReactNode;
  if (!available && !loading) {
    body = (
      <div className="flex h-full items-center justify-center px-6 text-center text-sm text-foreground-muted">
        Chat view is available for Claude conversations. Use the Terminal tab for this agent.
      </div>
    );
  } else if (loading && messages.length === 0 && pending.length === 0) {
    body = (
      <div className="flex h-full items-center justify-center text-sm text-foreground-muted">
        Loading conversation…
      </div>
    );
  } else if (messages.length === 0 && pending.length === 0) {
    body = (
      <div className="flex h-full items-center justify-center text-sm text-foreground-muted">
        Send a message to get started.
      </div>
    );
  } else {
    body = (
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-4">
        {messages.map((message) => (
          <TranscriptMessageView key={message.uuid} message={message} />
        ))}
        {pending.map((p) => (
          <div key={p.id} className="flex justify-end opacity-60">
            <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-background-secondary px-3 py-2 text-sm leading-relaxed">
              {p.text}
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <div ref={scrollRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto">
        {body}
      </div>
      {composer}
    </div>
  );
}
