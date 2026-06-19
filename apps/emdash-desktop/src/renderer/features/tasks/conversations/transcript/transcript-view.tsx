import { useEffect, useLayoutEffect, useRef } from 'react';
import { TranscriptMessageView } from './transcript-message';
import { useTranscript } from './use-transcript';

interface TranscriptViewProps {
  conversationId: string | null | undefined;
}

/**
 * Chat-first rendering of a Claude conversation, read from its transcript JSONL.
 * Auto-scrolls to the bottom on new messages while the user is near the bottom.
 */
export function TranscriptView({ conversationId }: TranscriptViewProps) {
  const { messages, available, loading } = useTranscript(conversationId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedToBottom = useRef(true);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    pinnedToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && pinnedToBottom.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  useEffect(() => {
    pinnedToBottom.current = true;
  }, [conversationId]);

  if (!available && !loading) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-center text-sm text-foreground-muted">
        Chat view is available for Claude conversations. Use the Terminal tab for this agent.
      </div>
    );
  }

  if (loading && messages.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-foreground-muted">
        Loading conversation…
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-foreground-muted">
        No messages yet.
      </div>
    );
  }

  return (
    <div ref={scrollRef} onScroll={onScroll} className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-4 px-4 py-4">
        {messages.map((message) => (
          <TranscriptMessageView key={message.uuid} message={message} />
        ))}
      </div>
    </div>
  );
}
