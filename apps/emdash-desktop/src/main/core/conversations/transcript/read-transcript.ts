import { promises as fs } from 'node:fs';
import {
  parseTranscript,
  type TranscriptMessage,
} from '@shared/core/conversations/transcript/transcript-entry';

export interface TranscriptChunk {
  messages: TranscriptMessage[];
  /** Byte offset to pass back on the next read to continue tailing. */
  offset: number;
}

/**
 * Read new complete lines from a transcript starting at a byte offset.
 *
 * Only whole lines (terminated by `\n`) are parsed; a trailing partial line is
 * left for the next read so a half-flushed JSONL entry is never mis-parsed. The
 * returned offset points just past the last consumed newline. If the file shrank
 * since the last read (rotation/truncation), we restart from the beginning.
 */
export async function readTranscriptChunk(
  filePath: string,
  fromOffset = 0
): Promise<TranscriptChunk> {
  let handle: Awaited<ReturnType<typeof fs.open>>;
  try {
    handle = await fs.open(filePath, 'r');
  } catch {
    return { messages: [], offset: fromOffset };
  }

  try {
    const { size } = await handle.stat();
    let start = fromOffset;
    if (start > size) start = 0; // file was rotated/truncated
    if (start === size) return { messages: [], offset: size };

    const length = size - start;
    const buffer = Buffer.allocUnsafe(length);
    const { bytesRead } = await handle.read(buffer, 0, length, start);
    const slice = buffer.subarray(0, bytesRead);

    const lastNewline = slice.lastIndexOf(0x0a);
    if (lastNewline === -1) {
      // No complete line yet; keep the offset so we retry from the same spot.
      return { messages: [], offset: start };
    }

    const complete = slice.subarray(0, lastNewline + 1);
    const messages = parseTranscript(complete.toString('utf8'));
    return { messages, offset: start + complete.length };
  } finally {
    await handle.close();
  }
}

/**
 * Stateful incremental reader for a single transcript file. Construct once per
 * conversation, then call `poll()` (on an fs.watch event or interval) to get any
 * messages appended since the previous poll.
 */
export class TranscriptTailer {
  private offset = 0;

  constructor(private readonly filePath: string) {}

  async poll(): Promise<TranscriptMessage[]> {
    const chunk = await readTranscriptChunk(this.filePath, this.offset);
    this.offset = chunk.offset;
    return chunk.messages;
  }

  /** Reset to re-read the file from the start on the next poll. */
  reset(): void {
    this.offset = 0;
  }
}
