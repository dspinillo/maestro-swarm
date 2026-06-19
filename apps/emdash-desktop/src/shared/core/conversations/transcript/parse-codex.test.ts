import { describe, expect, it } from 'vitest';
import { parseCodexLine, parseCodexTranscript } from './parse-codex';

function line(type: string, payload: unknown, timestamp = '2026-06-19T00:00:00.000Z'): string {
  return JSON.stringify({ timestamp, type, payload });
}

function responseItem(payload: unknown): string {
  return line('response_item', payload);
}

describe('parseCodexLine', () => {
  it('skips metadata and event_msg lines', () => {
    expect(parseCodexLine(line('session_meta', { cwd: '/x' }))).toBeNull();
    expect(parseCodexLine(line('turn_context', {}))).toBeNull();
    expect(parseCodexLine(line('event_msg', { type: 'agent_message', message: 'hi' }))).toBeNull();
    expect(parseCodexLine('{bad json')).toBeNull();
  });

  it('parses a user message from input_text blocks', () => {
    const msg = parseCodexLine(
      responseItem({ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'version' }] })
    );
    expect(msg?.role).toBe('user');
    expect(msg?.blocks).toEqual([{ type: 'text', text: 'version' }]);
    expect(msg?.uuid).toMatch(/^codex-/);
  });

  it('parses an assistant message from output_text blocks', () => {
    const msg = parseCodexLine(
      responseItem({
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'On it.' }],
      })
    );
    expect(msg?.role).toBe('assistant');
    expect(msg?.blocks).toEqual([{ type: 'text', text: 'On it.' }]);
  });

  it('drops developer messages and environment/permissions noise', () => {
    expect(
      parseCodexLine(
        responseItem({ type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'x' }] })
      )
    ).toBeNull();
    expect(
      parseCodexLine(
        responseItem({
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: '<environment_context>\n  <cwd>/x</cwd>' }],
        })
      )
    ).toBeNull();
    expect(
      parseCodexLine(
        responseItem({
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: '<permissions instructions>Always ask</permissions instructions>' }],
        })
      )
    ).toBeNull();
  });

  it('parses a function_call into a tool_use with parsed arguments', () => {
    const msg = parseCodexLine(
      responseItem({
        type: 'function_call',
        name: 'exec_command',
        arguments: '{"cmd":"ls","workdir":"/x"}',
        call_id: 'call_1',
      })
    );
    expect(msg?.blocks).toEqual([
      { type: 'tool_use', id: 'call_1', name: 'exec_command', input: { cmd: 'ls', workdir: '/x' } },
    ]);
  });

  it('preserves call_id on function_call and function_call_output pairs', () => {
    const call = parseCodexLine(
      responseItem({
        type: 'function_call',
        name: 'exec_command',
        arguments: '{"cmd":"pwd"}',
        call_id: 'call_xyz',
      })
    );
    const output = parseCodexLine(
      responseItem({
        type: 'function_call_output',
        call_id: 'call_xyz',
        output: 'Process exited with code 0\nOutput:\n/home/user\n',
      })
    );
    expect(call?.blocks[0]).toMatchObject({ type: 'tool_use', id: 'call_xyz' });
    expect(output?.blocks[0]).toMatchObject({
      type: 'tool_result',
      toolUseId: 'call_xyz',
      text: '/home/user',
    });
  });

  it('keeps malformed function_call arguments as a raw string input', () => {
    const msg = parseCodexLine(
      responseItem({
        type: 'function_call',
        name: 'exec_command',
        arguments: '{not json',
        call_id: 'call_bad',
      })
    );
    expect(msg?.blocks[0]).toMatchObject({
      type: 'tool_use',
      id: 'call_bad',
      input: '{not json',
    });
  });

  it('parses function_call_output, stripping the exec wrapper and flagging errors', () => {
    const ok = parseCodexLine(
      responseItem({
        type: 'function_call_output',
        call_id: 'call_1',
        output: 'Chunk ID: 3c2c28\nProcess exited with code 0\nOutput:\nhello\n',
      })
    );
    expect(ok?.blocks).toEqual([
      { type: 'tool_result', toolUseId: 'call_1', text: 'hello', isError: false },
    ]);

    const failed = parseCodexLine(
      responseItem({
        type: 'function_call_output',
        call_id: 'call_2',
        output: 'Process exited with code 127\nOutput:\ncommand not found: rg\n',
      })
    );
    expect(failed?.blocks[0]).toMatchObject({ isError: true, text: 'command not found: rg' });
  });

  it('keeps empty function_call_output without breaking the model', () => {
    const msg = parseCodexLine(
      responseItem({
        type: 'function_call_output',
        call_id: 'call_empty',
        output: '',
      })
    );
    expect(msg).toEqual({
      uuid: expect.stringMatching(/^codex-/),
      role: 'user',
      timestamp: '2026-06-19T00:00:00.000Z',
      blocks: [{ type: 'tool_result', toolUseId: 'call_empty', text: '', isError: false }],
    });
  });

  it('marks non-zero exit codes as errors even with empty output body', () => {
    const msg = parseCodexLine(
      responseItem({
        type: 'function_call_output',
        call_id: 'call_fail',
        output: 'Process exited with code 1\nOutput:\n',
      })
    );
    expect(msg?.blocks[0]).toMatchObject({ toolUseId: 'call_fail', text: '', isError: true });
  });

  it('skips reasoning with an empty (encrypted) summary but keeps real summaries', () => {
    expect(parseCodexLine(responseItem({ type: 'reasoning', summary: [] }))).toBeNull();
    const msg = parseCodexLine(
      responseItem({
        type: 'reasoning',
        summary: [{ type: 'summary_text', text: 'Checking the repo first.' }],
      })
    );
    expect(msg?.blocks).toEqual([{ type: 'thinking', text: 'Checking the repo first.' }]);
  });

  it('produces a stable uuid for identical lines', () => {
    const raw = responseItem({
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'same' }],
    });
    expect(parseCodexLine(raw)?.uuid).toBe(parseCodexLine(raw)?.uuid);
  });
});

describe('parseCodexTranscript', () => {
  it('parses an ordered conversation, skipping noise', () => {
    const blob = [
      line('session_meta', { cwd: '/x', id: 'abc' }),
      line('event_msg', { type: 'task_started' }),
      responseItem({ type: 'message', role: 'user', content: [{ type: 'input_text', text: 'hi' }] }),
      responseItem({ type: 'reasoning', summary: [] }),
      responseItem({ type: 'function_call', name: 'exec_command', arguments: '{"cmd":"ls"}', call_id: 'c1' }),
      responseItem({ type: 'function_call_output', call_id: 'c1', output: 'Output:\nfiles' }),
      responseItem({
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'done' }],
      }),
    ].join('\n');
    const msgs = parseCodexTranscript(blob);
    expect(msgs.map((m) => `${m.role}:${m.blocks[0].type}`)).toEqual([
      'user:text',
      'assistant:tool_use',
      'user:tool_result',
      'assistant:text',
    ]);
  });
});
