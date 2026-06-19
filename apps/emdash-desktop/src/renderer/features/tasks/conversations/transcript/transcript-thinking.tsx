import { useEffect, useState } from 'react';

function thoughtLabel(elapsed: number): string {
  if (elapsed < 2) return 'Thinking';
  if (elapsed < 10) return 'Thought briefly';
  if (elapsed < 45) return 'Thinking';
  return 'Thinking longer';
}

/**
 * Live "the agent is working" indicator shown at the bottom of the chat while a
 * turn is in flight: understated status text, animated dots, and an elapsed timer.
 * Mount/unmount is driven by the parent, so the timer resets each turn.
 */
export function TranscriptThinking() {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex items-center gap-2 text-sm text-foreground-muted" aria-live="polite">
      <span className="font-medium">{thoughtLabel(elapsed)}</span>
      <span className="flex gap-0.5">
        <Dot delay="0ms" />
        <Dot delay="150ms" />
        <Dot delay="300ms" />
      </span>
      {elapsed >= 2 ? <span className="text-xs tabular-nums opacity-60">{elapsed}s</span> : null}
    </div>
  );
}

function Dot({ delay }: { delay: string }) {
  return (
    <span
      className="inline-block h-1 w-1 animate-bounce rounded-full bg-current"
      style={{ animationDelay: delay }}
    />
  );
}
