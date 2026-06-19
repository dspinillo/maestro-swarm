import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TranscriptTailer, readTranscriptChunk } from './read-transcript';

function line(obj: unknown): string {
  return `${JSON.stringify(obj)}\n`;
}

const userLine = (uuid: string, content: string) =>
  line({ type: 'user', uuid, message: { role: 'user', content } });

describe('readTranscriptChunk', () => {
  let file: string;

  beforeEach(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'transcript-read-'));
    file = path.join(dir, 'session.jsonl');
  });

  afterEach(async () => {
    await fs.rm(path.dirname(file), { recursive: true, force: true });
  });

  it('returns empty for a missing file', async () => {
    const chunk = await readTranscriptChunk(path.join(os.tmpdir(), 'nope.jsonl'));
    expect(chunk.messages).toEqual([]);
    expect(chunk.offset).toBe(0);
  });

  it('parses complete lines and reports the consumed offset', async () => {
    const content = userLine('u1', 'hello') + userLine('u2', 'world');
    await fs.writeFile(file, content);
    const chunk = await readTranscriptChunk(file, 0);
    expect(chunk.messages.map((m) => m.uuid)).toEqual(['u1', 'u2']);
    expect(chunk.offset).toBe(Buffer.byteLength(content));
  });

  it('does not consume a trailing partial line', async () => {
    const complete = userLine('u1', 'hi');
    await fs.writeFile(file, complete + '{"type":"user","uuid":"u2"');
    const chunk = await readTranscriptChunk(file, 0);
    expect(chunk.messages.map((m) => m.uuid)).toEqual(['u1']);
    expect(chunk.offset).toBe(Buffer.byteLength(complete));
  });

  it('reads only what was appended since the given offset', async () => {
    const first = userLine('u1', 'one');
    await fs.writeFile(file, first);
    const a = await readTranscriptChunk(file, 0);

    const second = userLine('u2', 'two');
    await fs.appendFile(file, second);
    const b = await readTranscriptChunk(file, a.offset);

    expect(b.messages.map((m) => m.uuid)).toEqual(['u2']);
    expect(b.offset).toBe(Buffer.byteLength(first + second));
  });

  it('handles multibyte UTF-8 offsets correctly', async () => {
    const first = userLine('u1', 'café ☕ resumé');
    await fs.writeFile(file, first);
    const a = await readTranscriptChunk(file, 0);
    expect(a.offset).toBe(Buffer.byteLength(first));

    const second = userLine('u2', 'ação 你好');
    await fs.appendFile(file, second);
    const b = await readTranscriptChunk(file, a.offset);
    expect(b.messages.map((m) => m.uuid)).toEqual(['u2']);
  });

  it('restarts from the beginning if the file shrank (rotation)', async () => {
    await fs.writeFile(file, userLine('u1', 'a') + userLine('u2', 'b'));
    const a = await readTranscriptChunk(file, 0);
    expect(a.messages).toHaveLength(2);

    await fs.writeFile(file, userLine('u3', 'fresh'));
    const b = await readTranscriptChunk(file, a.offset);
    expect(b.messages.map((m) => m.uuid)).toEqual(['u3']);
  });
});

describe('TranscriptTailer', () => {
  let file: string;

  beforeEach(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'transcript-tailer-'));
    file = path.join(dir, 'session.jsonl');
  });

  afterEach(async () => {
    await fs.rm(path.dirname(file), { recursive: true, force: true });
  });

  it('yields only new messages across successive polls', async () => {
    await fs.writeFile(file, userLine('u1', 'one'));
    const tailer = new TranscriptTailer(file);

    expect((await tailer.poll()).map((m) => m.uuid)).toEqual(['u1']);
    expect(await tailer.poll()).toEqual([]);

    await fs.appendFile(file, userLine('u2', 'two'));
    expect((await tailer.poll()).map((m) => m.uuid)).toEqual(['u2']);
  });

  it('re-reads from the start after reset', async () => {
    await fs.writeFile(file, userLine('u1', 'one'));
    const tailer = new TranscriptTailer(file);
    await tailer.poll();
    tailer.reset();
    expect((await tailer.poll()).map((m) => m.uuid)).toEqual(['u1']);
  });
});
