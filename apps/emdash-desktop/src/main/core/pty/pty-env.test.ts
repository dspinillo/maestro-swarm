import { afterEach, describe, expect, it, vi } from 'vitest';

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');
const originalEnv = { ...process.env };

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', {
    value: platform,
    configurable: true,
  });
}

async function loadPtyEnv() {
  vi.resetModules();
  return import('./pty-env');
}

afterEach(() => {
  process.env = { ...originalEnv };
  if (originalPlatform) {
    Object.defineProperty(process, 'platform', originalPlatform);
  }
  vi.resetModules();
});

describe('pty env Windows shell handling', () => {
  it('does not synthesize /bin/bash as SHELL for Windows terminals', async () => {
    setPlatform('win32');
    delete process.env.SHELL;
    process.env.ComSpec = 'C:\\Windows\\System32\\cmd.exe';

    const { buildTerminalEnv } = await loadPtyEnv();
    const env = buildTerminalEnv();

    expect(env.SHELL).toBeUndefined();
    expect(env.ComSpec).toBe('C:\\Windows\\System32\\cmd.exe');
  });

  it('does not synthesize /bin/bash when includeShellVar is true on Windows', async () => {
    setPlatform('win32');
    delete process.env.SHELL;
    process.env.ComSpec = 'C:\\Windows\\System32\\cmd.exe';

    const { buildAgentEnv } = await loadPtyEnv();
    const env = buildAgentEnv({ includeShellVar: true, agentApiVars: false });

    expect(env.SHELL).toBeUndefined();
    expect(env.ComSpec).toBe('C:\\Windows\\System32\\cmd.exe');
  });

  it('keeps POSIX shell fallback for non-Windows terminal envs', async () => {
    setPlatform('linux');
    delete process.env.SHELL;

    const { buildTerminalEnv } = await loadPtyEnv();
    const env = buildTerminalEnv();

    expect(env.SHELL).toBe('/bin/bash');
  });
});

describe('buildAgentEnv provider env forwarding', () => {
  it('passes through global user environment variables by default', async () => {
    Object.assign(process.env, {
      EDITOR: 'zed',
      VISUAL: 'zed --wait',
      GIT_EDITOR: 'zed --wait',
      HOME: '/Users/dev',
      HOSTNAME: 'dev-machine',
      LANG: 'en_US.UTF-8',
      TZ: 'America/Los_Angeles',
    });

    const { buildAgentEnv } = await loadPtyEnv();
    const env = buildAgentEnv({ agentApiVars: false });

    expect(env.EDITOR).toBe('zed');
    expect(env.VISUAL).toBe('zed --wait');
    expect(env.GIT_EDITOR).toBe('zed --wait');
    expect(env.HOME).toBe('/Users/dev');
    expect(env.HOSTNAME).toBe('dev-machine');
    expect(env.LANG).toBe('en_US.UTF-8');
    expect(env.TZ).toBe('America/Los_Angeles');
  });

  it('only passes SHELL when requested', async () => {
    setPlatform('linux');
    process.env.SHELL = '/bin/zsh';

    const { buildAgentEnv } = await loadPtyEnv();

    expect(buildAgentEnv({ agentApiVars: false }).SHELL).toBeUndefined();
    expect(buildAgentEnv({ agentApiVars: false, includeShellVar: true }).SHELL).toBe('/bin/zsh');
  });

  it('uses the resolved POSIX shell profile for agent SHELL', async () => {
    setPlatform('darwin');
    process.env.SHELL = '/bin/zsh';

    const { buildAgentEnv } = await loadPtyEnv();
    const env = buildAgentEnv({
      agentApiVars: false,
      shellProfile: {
        id: 'bash',
        resolvedShellId: 'bash',
        resolvedFromSystem: false,
        executable: '/bin/bash',
        available: true,
        family: 'posix',
        interactiveArgs: ['-il'],
        commandArgs: ['-lc'],
      },
    });

    expect(env.SHELL).toBe('/bin/bash');
  });

  it('passes through documented provider launch environment variables', async () => {
    const providerEnv = {
      CLAUDE_CONFIG_DIR: '/tmp/claude-config',
      ANTHROPIC_AUTH_TOKEN: 'anthropic-token',
      ANTHROPIC_BASE_URL: 'https://anthropic.example.test',
      CODEX_HOME: '/tmp/codex-home',
      OPENAI_ORGANIZATION: 'org_123',
      OPENAI_PROJECT: 'proj_123',
      GEMINI_MODEL: 'gemini-2.5-pro',
      GOOGLE_GENAI_API_VERSION: 'v1beta',
      GROK_CODE_XAI_API_KEY: 'xai-key',
      GROK_HOME: '/tmp/grok-home',
      BAILIAN_CODING_PLAN_API_KEY: 'bailian-key',
      GOOSE_PROVIDER: 'openai',
      GOOSE_MODEL: 'gpt-5.1',
      GOOSE_PROVIDER__HOST: 'https://goose.example.test',
      OPENCODE_MODEL: 'anthropic/claude-sonnet-4-5',
      AMP_TOOLBOX: '/tmp/amp-toolbox',
      ALL_PROXY: 'socks5://127.0.0.1:9000',
    };
    Object.assign(process.env, providerEnv, {
      CLAUDE_PROJECT_DIR: '/tmp/hook-owned',
      CODEX_ACCESS_TOKEN: 'do-not-pass',
      GOOSE_TERMINAL: 'do-not-pass',
      TOOLBOX_ACTION: 'do-not-pass',
    });

    const { buildAgentEnv } = await loadPtyEnv();
    // subscriptionOnly: false to test the raw passthrough mechanism; the default
    // (guardrail on) is covered separately in the subscription guardrail block.
    const env = buildAgentEnv({ subscriptionOnly: false });

    for (const [key, value] of Object.entries(providerEnv)) {
      expect(env[key]).toBe(value);
    }
    expect(env.CLAUDE_PROJECT_DIR).toBeUndefined();
    expect(env.CODEX_ACCESS_TOKEN).toBeUndefined();
    expect(env.GOOSE_TERMINAL).toBeUndefined();
    expect(env.TOOLBOX_ACTION).toBeUndefined();
  });

  it('adds provider vars while keeping hook variables authoritative', async () => {
    const { buildAgentEnv } = await loadPtyEnv();
    const env = buildAgentEnv({
      agentApiVars: false,
      subscriptionOnly: false,
      hook: { port: 1234, ptyId: 'claude:conv-1', token: 'real-token' },
      providerVars: {
        ANTHROPIC_BASE_URL: 'https://example.test',
        EDITOR: 'vim',
        EMDASH_HOOK_PORT: '9999',
        EMDASH_PTY_ID: 'wrong',
        EMDASH_HOOK_TOKEN: 'wrong-token',
      },
    });

    expect(env.ANTHROPIC_BASE_URL).toBe('https://example.test');
    expect(env.EDITOR).toBe('vim');
    expect(env.EMDASH_HOOK_PORT).toBe('1234');
    expect(env.EMDASH_PTY_ID).toBe('claude:conv-1');
    expect(env.EMDASH_HOOK_TOKEN).toBe('real-token');
  });
});

describe('subscription guardrail (principle 3.3)', () => {
  it('strips subscription-bypass vars from process.env by default', async () => {
    Object.assign(process.env, {
      ANTHROPIC_API_KEY: 'sk-ant-should-not-leak',
      OPENAI_API_KEY: 'sk-openai-should-not-leak',
      GEMINI_API_KEY: 'gem-should-not-leak',
      ANTHROPIC_BASE_URL: 'https://paid.example.test',
    });
    const { buildAgentEnv } = await loadPtyEnv();
    const env = buildAgentEnv();

    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.GEMINI_API_KEY).toBeUndefined();
    expect(env.ANTHROPIC_BASE_URL).toBeUndefined();
  });

  it('strips subscription-bypass vars even when injected via providerVars', async () => {
    const { buildAgentEnv } = await loadPtyEnv();
    const env = buildAgentEnv({
      agentApiVars: false,
      providerVars: { ANTHROPIC_API_KEY: 'sk-ant-byok', GH_TOKEN: 'gho-keep-me' },
    });

    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    // Git/PR tokens and subscription auth are NOT bypass vars — they must survive.
    expect(env.GH_TOKEN).toBe('gho-keep-me');
  });

  it('keeps API keys when subscriptionOnly is explicitly disabled (BYOK opt-out)', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-ant-byok';
    const { buildAgentEnv } = await loadPtyEnv();
    const env = buildAgentEnv({ subscriptionOnly: false });

    expect(env.ANTHROPIC_API_KEY).toBe('sk-ant-byok');
  });

  it('stripSubscriptionBypassEnv removes keys but preserves proxies and git tokens', async () => {
    const { stripSubscriptionBypassEnv } = await loadPtyEnv();
    const env = stripSubscriptionBypassEnv({
      ANTHROPIC_API_KEY: 'strip-me',
      OPENAI_BASE_URL: 'strip-me',
      COPILOT_CLI_TOKEN: 'keep-me',
      HTTP_PROXY: 'http://proxy:8080',
      GITHUB_TOKEN: 'keep-me',
    });

    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.OPENAI_BASE_URL).toBeUndefined();
    // Subscription auth token, proxy, and git token are preserved.
    expect(env.COPILOT_CLI_TOKEN).toBe('keep-me');
    expect(env.HTTP_PROXY).toBe('http://proxy:8080');
    expect(env.GITHUB_TOKEN).toBe('keep-me');
  });
});
