import { useEffect, useState } from 'react';

// Whimsical gerunds, ChatGPT/Claude-style, so the wait feels alive. They cycle
// while the agent works; the exact word is cosmetic — the point is "it's busy".
const GERUNDS = [
  'Thinking',
  'Pondering',
  'Cogitating',
  'Noodling',
  'Percolating',
  'Ruminating',
  'Conjuring',
  'Synthesizing',
  'Tinkering',
  'Marinating',
  'Brewing',
  'Mulling',
  'Puzzling',
  'Wrangling',
  'Finagling',
  'Spelunking',
  'Computing',
  'Vibing',
];

function pickGerund(index: number): string {
  return GERUNDS[index % GERUNDS.length];
}

/**
 * Live "the agent is working" indicator shown at the bottom of the chat while a
 * turn is in flight: a cycling gerund, animated dots, and an elapsed timer.
 * Mount/unmount is driven by the parent, so the timer resets each turn.
 */
export function TranscriptThinking() {
  const [wordIndex, setWordIndex] = useState(() => Math.floor(Math.random() * GERUNDS.length));
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const word = setInterval(() => setWordIndex((i) => i + 1), 2600);
    const timer = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => {
      clearInterval(word);
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="flex items-center gap-2 text-sm text-foreground-muted" aria-live="polite">
      <span className="shimmer-text font-medium">{pickGerund(wordIndex)}</span>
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
