import { parseCodexTranscript } from '@shared/core/conversations/transcript/parse-codex';
import { parseTranscript } from '@shared/core/conversations/transcript/transcript-entry';
import { locateCodexTranscript } from './locate-codex';
import { type LocateTranscriptOptions, locateTranscript } from './locate-transcript';
import type { TranscriptParser } from './read-transcript';

// A transcript reader knows how to find a provider's session file on disk and how
// to parse it into the shared chat model. Adding a new agent = one entry here plus
// its locate/parse functions (and the provider id in TRANSCRIPT_CHAT_PROVIDERS).
export interface TranscriptReader {
  locate(opts: LocateTranscriptOptions): Promise<string | null>;
  parse: TranscriptParser;
}

const READERS: Record<string, TranscriptReader> = {
  claude: { locate: locateTranscript, parse: parseTranscript },
  codex: { locate: locateCodexTranscript, parse: parseCodexTranscript },
};

export function getTranscriptReader(providerId: string | null | undefined): TranscriptReader | null {
  if (!providerId) return null;
  return READERS[providerId] ?? null;
}
