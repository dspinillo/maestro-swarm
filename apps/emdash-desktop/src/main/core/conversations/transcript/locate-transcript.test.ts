import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encodeProjectDirName, locateTranscript } from './locate-transcript';

describe('encodeProjectDirName', () => {
  it('replaces every non-alphanumeric char with a dash', () => {
    expect(encodeProjectDirName('/Users/dhiego/maestro-swarm')).toBe(
      '-Users-dhiego-maestro-swarm'
    );
    expect(encodeProjectDirName('/a/b.c_d')).toBe('-a-b-c-d');
  });
});

describe('locateTranscript', () => {
  let root: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'transcript-locate-'));
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  async function writeTranscript(dirName: string, sessionId: string): Promise<string> {
    const dir = path.join(root, dirName);
    await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, `${sessionId}.jsonl`);
    await fs.writeFile(file, '{"type":"mode"}\n');
    return file;
  }

  it('finds the file via the encoded cwd hint', async () => {
    const cwd = '/Users/dhiego/proj';
    const file = await writeTranscript(encodeProjectDirName(cwd), 'sess-1');
    expect(await locateTranscript({ sessionId: 'sess-1', cwd, root })).toBe(file);
  });

  it('falls back to scanning project dirs by sessionId', async () => {
    const file = await writeTranscript('-some-other-encoding', 'sess-2');
    expect(await locateTranscript({ sessionId: 'sess-2', root })).toBe(file);
  });

  it('returns null when no transcript exists', async () => {
    await writeTranscript('-dir', 'sess-3');
    expect(await locateTranscript({ sessionId: 'missing', root })).toBeNull();
  });

  it('returns null when the root does not exist', async () => {
    expect(
      await locateTranscript({ sessionId: 'x', root: path.join(root, 'nope') })
    ).toBeNull();
  });

  it('falls back to the newest transcript in the cwd dir when sessionId is unknown', async () => {
    const cwd = '/Users/dhiego/proj';
    const dir = encodeProjectDirName(cwd);
    await writeTranscript(dir, 'older');
    await new Promise((r) => setTimeout(r, 10));
    const newer = await writeTranscript(dir, 'newer');
    expect(await locateTranscript({ cwd, root })).toBe(newer);
  });

  it('prefers the exact sessionId over the cwd fallback', async () => {
    const cwd = '/Users/dhiego/proj';
    const dir = encodeProjectDirName(cwd);
    const exact = await writeTranscript(dir, 'wanted');
    await new Promise((r) => setTimeout(r, 10));
    await writeTranscript(dir, 'newer-but-unwanted');
    expect(await locateTranscript({ sessionId: 'wanted', cwd, root })).toBe(exact);
  });

  it('ignores non-jsonl entries in the cwd fallback', async () => {
    const cwd = '/Users/dhiego/proj';
    const dir = path.join(root, encodeProjectDirName(cwd));
    await fs.mkdir(dir, { recursive: true });
    await fs.mkdir(path.join(dir, 'memory'));
    await fs.writeFile(path.join(dir, 'notes.txt'), 'x');
    expect(await locateTranscript({ cwd, root })).toBeNull();
  });

  it('picks the newest match when the sessionId appears in multiple dirs', async () => {
    const older = await writeTranscript('-old', 'dup');
    await new Promise((r) => setTimeout(r, 10));
    const newer = await writeTranscript('-new', 'dup');
    const found = await locateTranscript({ sessionId: 'dup', root });
    expect(found).toBe(newer);
    expect(found).not.toBe(older);
  });
});
