# Track 2 — Transcript Chat UI

Chat-first conversation view for agents whose session logs can be parsed into a
normalized transcript model. The terminal remains mounted as a fallback; the chat
composer is the primary way to talk to supported agents.

## Architecture

```mermaid
flowchart TB
  JSONL[Provider JSONL on disk] --> Reader[Main-process transcript reader]
  Reader --> RPC[rpc.transcript snapshot + watch]
  RPC --> Hook[useTranscript renderer hook]
  Hook --> View[TranscriptView + composer]
  Composer --> PTY[rpc.pty.sendInput]
  PTY --> Agent[CLI agent session]
  Agent --> JSONL
  PtyPane[PtyPane terminal tab] -. fallback, stays mounted .-> Agent
```

### Chat-first, terminal as fallback

- **Default for Claude and Codex:** Chat tab is the main interface.
- **Other agents:** Chat tab is hidden; Terminal is the only option.
- **Terminal stays mounted** when Chat is selected (CSS `hidden`, not unmounted) so
  the PTY session and scrollback survive tab switches.
- **Composer writes to the PTY** via `rpc.pty.sendInput` (bracketed paste for
  multiline). The agent CLI is an implementation detail behind the chat surface.

### Data flow

1. Each provider persists a session as **JSONL on disk** (one JSON object per line).
2. The **main process** locates the file, parses new lines, and tails changes.
3. The **renderer** loads a snapshot and merges live append events by message `uuid`.
4. **Optimistic user bubbles** reconcile when the real user turn appears in the log.

## Code map

| Layer | Path | Role |
| --- | --- | --- |
| Shared model + parsers | `src/shared/core/conversations/transcript/` | Pure JSONL → `TranscriptMessage` (testable, no I/O) |
| Provider gate | `providers.ts` | `TRANSCRIPT_CHAT_PROVIDERS`, `supportsTranscriptChat()` |
| Main readers | `src/main/core/conversations/transcript/` | Locate files, tail, watch, RPC (`registry.ts`) |
| Renderer UI | `src/renderer/features/tasks/conversations/transcript/` | View, composer, hook; tool-activity helpers |

### Shared transcript model

`transcript-entry.ts` defines blocks:

- `text`, `thinking`, `tool_use` (id, name, input), `tool_result` (toolUseId, text, isError)

Claude and Codex parsers both normalize into this shape so the renderer stays
provider-agnostic.

## Provider readers

Readers are registered in `src/main/core/conversations/transcript/registry.ts`.
Each entry supplies:

- **`locate`** — find the session JSONL for a conversation (by `providerSessionId`
  and/or workspace cwd).
- **`parse`** — turn file bytes into `TranscriptMessage[]`.

| Provider | On-disk location | Parser |
| --- | --- | --- |
| Claude | `~/.claude/projects/<encoded-cwd>/<sessionId>.jsonl` | `parseTranscript` |
| Codex | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | `parseCodexTranscript` |

Enable the Chat tab by adding the provider id to `TRANSCRIPT_CHAT_PROVIDERS` in
`providers.ts` and registering locate + parse in `registry.ts`.

### Adding a new reader (e.g. Antigravity)

1. **Parser (shared, pure):** add `parse-<provider>.ts` under
   `src/shared/core/conversations/transcript/` with unit tests in the `node` Vitest
   project. Map provider-specific lines to `TranscriptMessage` blocks; filter
   metadata and plumbing noise.
2. **Locator (main):** add `locate-<provider>.ts` with tests for path resolution
   (use temp dirs in tests).
3. **Registry:** wire `{ locate, parse }` in `registry.ts`.
4. **Provider list:** append the id to `TRANSCRIPT_CHAT_PROVIDERS`.
5. **Renderer:** no parser changes needed if the shared model is sufficient.

Inspect the provider’s on-disk JSONL format first; keep parsing I/O-free in
`shared/` and file access in `main/`.

## Tool calls in the UI

Tool activity should render as **collapsible, low-noise rows** (e.g. “Ran command”,
“Read file”), not full-width cards for every call.

Pure helpers for pairing and labeling live in
`transcript-tool-activity.ts` (beside the React components):

- `summarizeToolInput()` — one-line summary from tool input
- `toolActivityLabel()` — short human label for a tool name
- `pairToolActivities()` — match `tool_use` blocks to `tool_result` by id

**Do not wire these into React components until coordinated** with in-flight UI
polish on other branches (Codex is iterating on `transcript-message.tsx`,
`transcript-thinking.tsx`, `transcript-view.tsx`).

## Noise filtering

Parsers intentionally drop non-chat lines so the UI stays readable:

**Claude:** `mode`, `system`, `isMeta`, slash-command echoes, `<local-command-*>` tags,
empty thinking blocks.

**Codex:** `session_meta`, `turn_context`, `event_msg`, developer messages,
`<environment_context>`, `<permissions instructions>`, empty encrypted reasoning summaries.

**Both:** malformed JSON lines are skipped; empty renderable turns return `null`.

## Known limitations

- **Provider coverage:** only Claude and Codex have readers today. Other agents use
  Terminal only.
- **New conversations:** before `providerSessionId` is set, Claude falls back to the
  newest JSONL for the workspace cwd; Codex scans recent rollout files.
- **Tool pairing in UI:** shared helpers exist; collapsible paired rendering is still
  landing in renderer components on other branches.
- **Thinking content:** Codex reasoning summaries are often empty (encrypted); Claude
  may include redacted thinking types that are ignored.
- **Composer vs hooks:** user messages appear in the transcript after the agent CLI
  writes them; optimistic bubbles cover the gap.
- **Live tail:** snapshot + tailer use byte offsets; incomplete trailing lines are
  held until a newline arrives.
- **Codex PTY:** interactive Codex TUI in the terminal tab has separate trust/resize
  issues; the chat reader works from rollout JSONL independently.

## Tests

Shared parsers and provider gate:

```bash
pnpm --filter @emdash/emdash-desktop exec vitest run --project node \
  src/shared/core/conversations/transcript
```

Renderer tool-activity helpers (pure, no React mount):

```bash
pnpm --filter @emdash/emdash-desktop exec vitest run --project node \
  src/renderer/features/tasks/conversations/transcript/transcript-tool-activity.test.ts
```

Main-process locate/tail tests:

```bash
pnpm --filter @emdash/emdash-desktop exec vitest run --project node \
  src/main/core/conversations/transcript
```

## Related docs

- [Provider integration](../integrations/providers.md)
- [Renderer patterns](../conventions/renderer-patterns.md)
- [Testing workflow](testing.md)
