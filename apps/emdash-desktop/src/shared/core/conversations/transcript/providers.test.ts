import { describe, expect, it } from 'vitest';
import { TRANSCRIPT_CHAT_PROVIDERS, supportsTranscriptChat } from './providers';

describe('supportsTranscriptChat', () => {
  it('lists the providers with transcript readers', () => {
    expect(TRANSCRIPT_CHAT_PROVIDERS).toEqual(['claude', 'codex']);
  });

  it('returns true for supported providers', () => {
    expect(supportsTranscriptChat('claude')).toBe(true);
    expect(supportsTranscriptChat('codex')).toBe(true);
  });

  it('returns false for unsupported or missing providers', () => {
    expect(supportsTranscriptChat('antigravity')).toBe(false);
    expect(supportsTranscriptChat('gemini')).toBe(false);
    expect(supportsTranscriptChat(undefined)).toBe(false);
  });
});
