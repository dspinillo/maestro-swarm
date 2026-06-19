import { ArrowUp, Square } from 'lucide-react';
import { useRef, useState } from 'react';
import { rpc } from '@renderer/lib/ipc';
import { cn } from '@renderer/utils/utils';

const ESC = String.fromCharCode(27);
const CR = '\r';

interface TranscriptComposerProps {
  sessionId: string | null;
  /** PTY session is alive and ready to receive input. */
  ready: boolean;
  /** Agent is currently producing output; the send button becomes Stop. */
  working: boolean;
  /** Called with the submitted text so the parent can render it optimistically. */
  onSubmit: (text: string) => void;
}

// Wrap the message in a bracketed-paste sequence so multi-line content is
// inserted into the agent's input box as a single paste (newlines don't submit),
// then send a carriage return to submit it.
function encodeMessageForPty(text: string): string {
  return `${ESC}[200~${text}${ESC}[201~${CR}`;
}

export function TranscriptComposer({ sessionId, ready, working, onSubmit }: TranscriptComposerProps) {
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const canSend = ready && Boolean(sessionId) && value.trim().length > 0;

  const autoGrow = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  };

  const send = () => {
    if (!canSend || !sessionId) return;
    const text = value;
    setValue('');
    requestAnimationFrame(autoGrow);
    onSubmit(text);
    void rpc.pty.sendInput(sessionId, encodeMessageForPty(text));
  };

  const stop = () => {
    if (!sessionId) return;
    // ESC interrupts the Claude agent mid-turn.
    void rpc.pty.sendInput(sessionId, ESC);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div className="shrink-0 px-4 pb-4">
      <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-2xl border border-border bg-background-secondary px-3 py-2 focus-within:border-border-strong">
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            autoGrow();
          }}
          onKeyDown={onKeyDown}
          rows={1}
          placeholder={ready ? 'Message the agent…' : 'Starting agent…'}
          className="max-h-[200px] min-h-[24px] flex-1 resize-none bg-transparent text-sm outline-none placeholder:text-foreground-muted"
        />
        {working ? (
          <button
            type="button"
            onClick={stop}
            title="Stop"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-foreground text-background hover:opacity-90"
          >
            <Square className="h-3 w-3 fill-current" />
          </button>
        ) : (
          <button
            type="button"
            onClick={send}
            disabled={!canSend}
            title="Send"
            className={cn(
              'flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors',
              canSend
                ? 'bg-foreground text-background hover:opacity-90'
                : 'bg-background-tertiary text-foreground-muted'
            )}
          >
            <ArrowUp className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );
}
