import { describe, expect, it } from 'vitest';
import { parseTranscript, parseTranscriptLine } from './transcript-entry';

function jsonl(...objs: unknown[]): string {
  return objs.map((o) => JSON.stringify(o)).join('\n');
}

describe('parseTranscriptLine', () => {
  it('returns null for blank, malformed, or non-chat lines', () => {
    expect(parseTranscriptLine('')).toBeNull();
    expect(parseTranscriptLine('   ')).toBeNull();
    expect(parseTranscriptLine('{not json')).toBeNull();
    expect(parseTranscriptLine(JSON.stringify({ type: 'mode', mode: 'normal' }))).toBeNull();
    expect(parseTranscriptLine(JSON.stringify({ type: 'system' }))).toBeNull();
  });

  it('drops meta lines', () => {
    const line = JSON.stringify({
      type: 'user',
      isMeta: true,
      uuid: 'a',
      message: { role: 'user', content: 'hello' },
    });
    expect(parseTranscriptLine(line)).toBeNull();
  });

  it('parses a plain string user turn', () => {
    const line = JSON.stringify({
      type: 'user',
      uuid: 'u1',
      timestamp: '2026-06-19T12:00:00.000Z',
      message: { role: 'user', content: 'ok, pode seguir' },
    });
    expect(parseTranscriptLine(line)).toEqual({
      uuid: 'u1',
      role: 'user',
      timestamp: '2026-06-19T12:00:00.000Z',
      blocks: [{ type: 'text', text: 'ok, pode seguir' }],
    });
  });

  it('drops slash-command and local-command plumbing user lines', () => {
    const cmd = JSON.stringify({
      type: 'user',
      uuid: 'c1',
      message: { role: 'user', content: '<command-name>/clear</command-name>\nmore' },
    });
    const caveat = JSON.stringify({
      type: 'user',
      uuid: 'c2',
      message: { role: 'user', content: '<local-command-caveat>Caveat...</local-command-caveat>' },
    });
    expect(parseTranscriptLine(cmd)).toBeNull();
    expect(parseTranscriptLine(caveat)).toBeNull();
  });

  it('parses assistant text + thinking, skipping empty thinking', () => {
    const line = JSON.stringify({
      type: 'assistant',
      uuid: 'a1',
      timestamp: '2026-06-19T12:01:00.000Z',
      message: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '' },
          { type: 'thinking', thinking: 'let me reason' },
          { type: 'text', text: 'Here is the answer' },
          { type: 'text', text: '   ' },
        ],
      },
    });
    const msg = parseTranscriptLine(line);
    expect(msg).not.toBeNull();
    expect(msg?.role).toBe('assistant');
    expect(msg?.blocks).toEqual([
      { type: 'thinking', text: 'let me reason' },
      { type: 'text', text: 'Here is the answer' },
    ]);
  });

  it('parses tool_use blocks', () => {
    const line = JSON.stringify({
      type: 'assistant',
      uuid: 'a2',
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }],
      },
    });
    expect(parseTranscriptLine(line)?.blocks).toEqual([
      { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } },
    ]);
  });

  it('preserves tool_use id and tool_result toolUseId through parsing', () => {
    const useLine = JSON.stringify({
      type: 'assistant',
      uuid: 'a-use',
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 'toolu_abc123', name: 'Read', input: { file_path: 'x.ts' } }],
      },
    });
    const resultLine = JSON.stringify({
      type: 'user',
      uuid: 'u-res',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_abc123',
            content: 'file contents',
            is_error: false,
          },
        ],
      },
    });
    expect(parseTranscriptLine(useLine)?.blocks[0]).toMatchObject({ id: 'toolu_abc123' });
    expect(parseTranscriptLine(resultLine)?.blocks[0]).toMatchObject({
      toolUseId: 'toolu_abc123',
      text: 'file contents',
    });
  });

  it('keeps tool_result lines with empty output without breaking the model', () => {
    const line = JSON.stringify({
      type: 'user',
      uuid: 'r-empty',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 't-empty', content: '', is_error: false }],
      },
    });
    expect(parseTranscriptLine(line)).toEqual({
      uuid: 'r-empty',
      role: 'user',
      timestamp: null,
      blocks: [{ type: 'tool_result', toolUseId: 't-empty', text: '', isError: false }],
    });
  });

  it('marks tool_result errors from is_error', () => {
    const line = JSON.stringify({
      type: 'user',
      uuid: 'r-err',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 't-err',
            content: 'command failed',
            is_error: true,
          },
        ],
      },
    });
    expect(parseTranscriptLine(line)?.blocks[0]).toMatchObject({
      toolUseId: 't-err',
      text: 'command failed',
      isError: true,
    });
  });

  it('parses tool_result with string and array content, including errors', () => {
    const strResult = JSON.stringify({
      type: 'user',
      uuid: 'r1',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 't1', content: 'done', is_error: false }],
      },
    });
    const arrResult = JSON.stringify({
      type: 'user',
      uuid: 'r2',
      message: {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 't2',
            content: [
              { type: 'text', text: 'line A' },
              { type: 'image' },
              { type: 'text', text: 'line B' },
            ],
            is_error: true,
          },
        ],
      },
    });
    expect(parseTranscriptLine(strResult)?.blocks).toEqual([
      { type: 'tool_result', toolUseId: 't1', text: 'done', isError: false },
    ]);
    expect(parseTranscriptLine(arrResult)?.blocks).toEqual([
      { type: 'tool_result', toolUseId: 't2', text: 'line A\n[image]\nline B', isError: true },
    ]);
  });

  it('returns null when a turn has no renderable blocks', () => {
    const onlyEmpty = JSON.stringify({
      type: 'assistant',
      uuid: 'a3',
      message: { role: 'assistant', content: [{ type: 'thinking', thinking: '' }] },
    });
    expect(parseTranscriptLine(onlyEmpty)).toBeNull();
  });

  it('synthesizes an id when uuid is missing', () => {
    const line = JSON.stringify({ type: 'user', message: { role: 'user', content: 'hi' } });
    const msg = parseTranscriptLine(line);
    expect(msg?.uuid).toMatch(/^synthetic-/);
  });
});

describe('parseTranscript', () => {
  it('parses a multi-line transcript in order, skipping noise', () => {
    const blob = jsonl(
      { type: 'mode', mode: 'normal' },
      { type: 'user', uuid: 'u1', message: { role: 'user', content: 'do the thing' } },
      {
        type: 'assistant',
        uuid: 'a1',
        message: { role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'Read', input: {} }] },
      },
      {
        type: 'user',
        uuid: 'r1',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'ok' }] },
      },
      {
        type: 'assistant',
        uuid: 'a2',
        message: { role: 'assistant', content: [{ type: 'text', text: 'all done' }] },
      }
    );
    const msgs = parseTranscript(blob);
    expect(msgs.map((m) => m.uuid)).toEqual(['u1', 'a1', 'r1', 'a2']);
    expect(msgs[3]?.blocks).toEqual([{ type: 'text', text: 'all done' }]);
  });

  it('preserves tool ids when pairing tool_use and tool_result in order', () => {
    const blob = jsonl(
      {
        type: 'assistant',
        uuid: 'a1',
        message: {
          role: 'assistant',
          content: [
            { type: 'tool_use', id: 'id-1', name: 'Bash', input: { command: 'echo a' } },
            { type: 'tool_use', id: 'id-2', name: 'Read', input: { file_path: 'b.ts' } },
          ],
        },
      },
      {
        type: 'user',
        uuid: 'r1',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'id-1', content: 'a\n', is_error: false }],
        },
      },
      {
        type: 'user',
        uuid: 'r2',
        message: {
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'id-2', content: 'export {}', is_error: false },
          ],
        },
      }
    );
    const msgs = parseTranscript(blob);
    expect(msgs[0]?.blocks.map((b) => (b.type === 'tool_use' ? b.id : null))).toEqual([
      'id-1',
      'id-2',
    ]);
    expect(msgs[1]?.blocks[0]).toMatchObject({ toolUseId: 'id-1' });
    expect(msgs[2]?.blocks[0]).toMatchObject({ toolUseId: 'id-2' });
  });
});
