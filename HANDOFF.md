# HANDOFF — maestro-swarm (fork do Emdash)

> Documento de status para retomar em sessão nova com baixo consumo de tokens.
> Leia este arquivo + `@AGENTS.md` (arquitetura interna do Emdash). Memória da sessão
> em `~/.claude/projects/-Users-dhiego-maestro-swarm/memory/` (MEMORY.md + 4 arquivos).

---

## ⭐ SESSÃO 2026-06-19 (a mais recente) — LEIA PRIMEIRO

Branch `claude-exploration` (worktree `/Users/dhiego/maestro-swarm-claude`).
**Track 2 (chat UI estilo Conductor) FUNCIONAL e validado** — chat é a interface principal de
comunicação (não terminal), com Claude + Codex; composer escreve no PTY; layout estilo Cursor.

### Commitado e verde (typecheck/lint OK; node suite 1908 pass, só falha o pré-existente `deleteProject.test.ts`; 41 testes de transcript)
- `8c7290ae8` **Track 2 passo 1 — reader headless** (24 testes):
  - Parser puro `src/shared/core/conversations/transcript/transcript-entry.ts` — normaliza o
    JSONL do Claude em blocos `text`/`thinking`/`tool_use`/`tool_result`; filtra `meta`,
    `mode`/`system`, e plumbing de slash-commands/`<local-command-caveat>`; pula thinking vazio.
  - `src/main/core/conversations/transcript/locate-transcript.ts` — resolve
    `~/.claude/projects/<cwd-encodado>/<sessionId>.jsonl`. Encoding = cada char não-alfanumérico
    vira `-`. **Lookup é por `sessionId` (UUID, autoritativo)**: cwd é só hint; faz scan dos
    project dirs e pega o mais recente. Não precisa do worktree path.
  - `read-transcript.ts` — `readTranscriptChunk(file, offset)` tail byte-exato (só linhas
    completas, UTF-8 safe, trata rotação) + `TranscriptTailer`.
- `b8e0eea65` **Track 2 passo 2 — view + wiring** (aditivo):
  - Toggle **Chat | Terminal** em `conversations-panel.tsx`. **Terminal fica montado** (escondido
    via CSS `hidden`, NÃO desmontado) p/ continuidade da sessão. Default Chat p/ Claude, Terminal
    p/ outros agentes. Componente `ViewModeToggle` no fim do arquivo.
  - `src/main/core/conversations/transcript/transcript-service.ts` — resolve conversa→
    `providerSessionId` (só provider `claude`), snapshot via reader, watcher por conversa
    (fs.watch + safety poll 1.5s + locate-retry 1s) emitindo `transcriptAppendedChannel`.
  - `transcript/controller.ts` — `getTranscript`/`watchTranscript`/`unwatchTranscript`,
    registrado em `rpc.ts` como `rpc.transcript`.
  - Renderer `conversations/transcript/`: `use-transcript.ts` (snapshot + merge live por `uuid`,
    `unwatch` no unmount), `transcript-view.tsx` (auto-scroll), `transcript-message.tsx`
    (markdown, thinking colapsável, cards de tool).

- `aee5ff8ea` **Track 2 passo 3 — composer (chat é a interface PRINCIPAL)**. Decisão do usuário:
  "o chat precisa ser a fonte principal de comunicação, igual Cursor/ChatGPT/Claude web — não
  quero experiência de terminal". O composer escreve no PTY do agente via `rpc.pty.sendInput`:
  - `transcript-composer.tsx` — textarea auto-grow, Enter envia / Shift+Enter quebra linha.
    Multiline enviado via **bracketed-paste** (`ESC[200~ … ESC[201~`) + `\r` pra newline não
    submeter cedo. Botão **Stop** manda `ESC` (interrompe o Claude) quando `working`. ESC/CR via
    `String.fromCharCode(27)`/`'\r'` (NÃO usar `\xNN` literal no Write — vira byte cru no source).
  - `transcript-view.tsx` — bolhas otimistas (aparecem na hora, reconciliadas com o turn real do
    transcript por texto); composer fixo embaixo. Props vêm do painel: `sessionId`, `ready`
    (`activeSession.status==='ready' && pty`), `working` (`activeConversation.status==='working'`).
  - O PTY é criado pelo ConversationManagerStore (independe do PtyPane montar), então o input
    funciona com o terminal escondido.

- `1d1184f3e` **fix — locate por cwd quando não há `providerSessionId`**. Sintoma: conversa Claude
  nova mostrava "Chat view available for Claude conversations" (service `available:false`) porque
  o `providerSessionId` só é preenchido por hook (vazio em conversa nova). Fix: `locateTranscript`
  aceita cwd-only e cai no `.jsonl` mais recente do dir do worktree; service faz join
  `conversations→tasks→workspaces.path` p/ obter o cwd e trata qualquer Claude como disponível.
- `717fc26cd` **indicador "thinking"** estilo web chat: gerúndio com shimmer (Thinking/Pondering/
  Cogitating…) + dots + contador de segundos. Dispara em `working` OU `justSent` (feedback imediato
  ao enviar, antes do hook; safety clear 15s). `transcript-thinking.tsx` + `.shimmer-text` no
  `index.css`. **VALIDADO** (composer/Enter/Stop funcionam no app — passos 1–4 confirmados).
- `35f412146` **registry de readers por provider + Codex** (14 testes). `shared/.../providers.ts`
  (`TRANSCRIPT_CHAT_PROVIDERS=['claude','codex']` + `supportsTranscriptChat`). `parse-codex.ts`
  (pure): `rollout-*.jsonl` → blocos; usa `response_item` (message/reasoning/function_call/
  function_call_output), descarta `developer`/`<environment_context>`/`<permissions>`/`event_msg`
  duplicados, tira o wrapper do exec output e marca exit≠0 como erro, uuid determinístico (FNV-1a)
  p/ dedup estável. `main/.../registry.ts` (provider→{locate,parse}), `locate-codex.ts` (acha por
  sessionId-no-nome ou `session_meta.cwd`, em `~/.codex/sessions/AAAA/MM/DD/`). `read-transcript.ts`
  ganhou param `parse` + offset semeável. Service usa registry e **semeia o tailer no offset final
  do snapshot** (snapshot/deltas nunca se sobrepõem). **VALIDADO no app com Codex.**
- `463b8e042` + `7bae9a03a` **layout estilo Cursor**: `UserTurn` (card compacto, `bg-background-2`,
  texto puro) + `AgentTurn` (thinking+texto+tools+results agrupados num turn só, texto corrido).
  `groupTurns()` dobra a lista flat em turns user/agent; gap-6 entre turns. NOTA: em dark,
  `background-secondary`/`tertiary` == fundo da página; tons elevados de verdade são `background-2/3`.

### ⚠️ Fix de ambiente desta sessão — Codex (node/arch). Ver [[maestro-swarm-agent-auth-and-chat]]
Codex não rodava ("Missing optional dependency @openai/codex-darwin-x64" numa M2). Causa: 2 nodes
— nvm **arm64** (v24.16.0, shell) e Homebrew **x64** (`/usr/local`, v25.2.1, usado pelo app gráfico
+ `claude-code-router`). O app pegava o codex do nvm (arm64) mas executava com node x64 → pedia
binário x64 inexistente. **NÃO** desinstalei o node x64 (`brew uses` mostrou `claude-code-router`
dependente). Fix aplicado: `npm uninstall -g @openai/codex` (remove o codex do nvm) → sobra só o
`/usr/local/bin/codex` (x64), que casa com o node x64 do app. Codex agora roda (x64/Rosetta).

### Próximo passo ao retomar (Track 2 — polimento opcional)
Track 2 está **funcional e validado** (Claude + Codex, chat como interface principal). Refinos
visuais opcionais sugeridos ao usuário (não começados): (1) tool-calls mais sutis (rótulos cinza
colapsáveis tipo "Ran command"/"Explored 1 file" em vez de cards); (2) label "Thought briefly" no
thinking; (3) talvez card do usuário `w-fit` p/ mensagens curtas. Antigravity seria o 3º reader
(mesmo padrão do registry) se quiser ampliar.

---

## SESSÃO 2026-06-18 — LEIA PRIMEIRO

Branch `claude-exploration` (worktree `/Users/dhiego/maestro-swarm-claude`).
Plano aprovado da sessão: `~/.claude/plans/scalable-nibbling-prism.md` (3 tracks).

### Commitado e verde (typecheck/lint/57 testes da área OK)
- `084fd67f7` **UI do orquestrador (Passo C)**: modal Create Orchestrator (missão + steps
  com agente/modelo/modo/dependsOn), painel do plano com aprovação live, indicador na
  sidebar, trigger no context-menu do projeto. + razões de falha legíveis nos steps.
- `490e82a7b` **Track 1: PIPELINE (worktree compartilhado)** — REDESIGN do núcleo.
  Antes: cada step num worktree isolado → não viam o trabalho um do outro (quebrado).
  Agora: **steps rodam em sequência num único worktree**; step 1 cria o workspace
  (`spawnChildTask`), os seguintes são conversas no mesmo task (`createConversation`);
  1 step por vez; monitor roteia por `conversationId` (`childConversationId` no step).
  ADR 0003 revisado. **VALIDADO pelo usuário** (print: 1 Running, resto Pending em ordem).

### Status dos 3 tracks (usuário quer os 3)
- **Track 0 (auth/estabilização):** ✅ coberto sem código. `AgentSelector` já bloqueia
  agentes não instalados. **Gemini está MORTO** (Google descontinuou OAuth individual) →
  usar agente **Antigravity** (`agy`, OAuth, já registrado). Ver [[maestro-swarm-agent-auth-and-chat]].
- **Track 1 (pipeline):** ✅ FEITO e validado (acima).
- **Track 2 (UI chat estilo Conductor):** ⏳ **PRÓXIMO, não começado.** De-riscado: render
  fiel vem de ler o transcript JSONL do Claude em
  `~/.claude/projects/<worktree-encoded>/<providerSessionId>.jsonl` (entradas `user` +
  `assistant` com blocos `thinking`/`text`/`tool_use`). Plano: (1) reader headless
  (localizar+parsear+tail, testável) → (2) toggle Chat|Terminal em `conversations-panel.tsx`
  (hoje monta `PtyPane`), Claude primeiro, sem remover o terminal.

### CODEX — bloqueado, PARKEADO (não é bug do orquestrador). Diagnóstico completo:
- `codex exec` (não-interativo) **funciona** (gpt-5.5, autenticado, rede OK).
- A **TUI interativa do Codex 0.141 não renderiza** no PTY do Emdash: pinta nada com PTY
  pequeno/0×0; com 120×40 renderiza mas mostra **"trust this directory?"** que os flags do
  Emdash (`-c approval_policy=never -c sandbox_mode=danger-full-access --dangerously-bypass-hook-trust`)
  **NÃO** pulam. Emdash spawna em 80×24 default (`local-conversation.ts`), mas pode haver
  race de resize→~0 no frontend.
- **Fix futuro (escolha do usuário, não começado):** (A) plugin do Codex usar `codex exec`
  nos steps headless + `--dangerously-bypass-approvals-and-sandbox`; ou (B) investigar race
  de resize do PTY garantindo winsize ≥80×24 antes do Codex medir.
- **Agora: usar Claude + Antigravity** (ambos renderizam).

### Pré-requisitos de ambiente (já resolvidos nesta sessão)
- Repo de teste `~/Documents/maestrotests` agora tem commit inicial (`a08385d`) — sem isso,
  unborn repo → não cria worktree → orquestrador falha tudo no `launch` (bug §3 antigo).
- Claude: aceitar o gate "Bypass Permissions — Yes, I accept" UMA vez (fica em `~/.claude`).

### Próximo passo ao retomar
Track 2 (chat UI). Começar pelo reader headless do transcript do Claude (testável sem app),
depois a view visual COM o app aberto (usuário quer iterar visual). Decidir Codex (A/B) depois.

---

## 1. Contexto

Fork do Emdash (monorepo pnpm; app Electron em `apps/emdash-desktop/`, agentes em
`packages/core` + `packages/plugins`). Dois objetivos:
- **Orquestrador**: workspace que recebe missão, gera plano, spawna sub-workspaces com
  agente+modelo por tarefa (sobre o domínio `automations`). Núcleo backend pronto.
- **Redesign UI** estilo Conductor/Cursor: chat-first, painel direito All files/Changes/Checks,
  composer com seletor de modelo. Phases 1–5 entregues.

Branch de trabalho: **`claude-exploration`** (worktree `/Users/dhiego/maestro-swarm-claude`).
Remote `upstream` = generalaction/emdash (para sync). `origin` = dspinillo/maestro-swarm.

## 2. O que está PRONTO e commitado

Histórico (mais recente em cima):
```
d258723a3 feat(orchestrator): tipo 'orchestrator' + plan factory & validação de deps (Camada C passo 1)
40882fcd4 feat(conversations): seletor de modo Agent/Plan no composer (grounded)
6efe713bf feat(tasks): aviso de repo sem commit no Create Task (substitui bloqueio mudo)
b586cee17 fix(tasks): allow creating a task while a workspace is active + model label
ba6dac7a9 feat(ui): collapse control no header do painel direito (Phase 5)
7826c5309 feat(ui): diff stats sutis no hover (Phase 4)
d8123febe feat(ui): model selector reusável + modelo na conversa inicial (Phase 3)
8b67fb453 feat(ui): header All files/Changes/Checks no painel direito (Phase 2)
6e417d4b4 feat(ui): tab bar chat-first no estado inicial seguro (Phase 1)
25cd017a4 feat(orchestrator): plan reducer puro (monitor)
51a4b158a feat(orchestrator): dispatch + plan schema + model na automation
5a242c4ef docs(adr): 0003 design do orquestrador
908d35ca9 feat(pty): guardrail de auth por assinatura (Camada B)
0619c615f docs(adr): 0001 seleção de modelo
038cdf3b7 / 7a96cb994 / e4b1d0531 feat(models): Camada A (seleção de modelo ponta-a-ponta)
(+ 76c63f258 base do fork = merge do upstream Emdash)
```

### Track Orquestrador (backend, testado)
- **Camada A** — seleção de modelo por conversa, ponta-a-ponta: `--model` no spawn
  (`packages/core/.../helpers/standard-command.ts`), plugin `claude` com Opus/Sonnet/Haiku,
  modelo em `conversationConfig` → spawn. ADR `docs/adr/0001`.
- **Camada B** — guardrail de assinatura: `pty-env.ts` `stripSubscriptionBypassEnv` +
  `subscriptionOnly` (default true) remove API keys do env do agente. ADR `docs/adr/0002`.
- **Camada C (núcleo)** — `apps/emdash-desktop/src/shared/core/orchestrator/`:
  `dispatch.ts` (tabela §4), `plan.ts` (schema + readySteps), `plan-reducer.ts` (transições).
  ADR `docs/adr/0003`.
- **Camada C (passo 1, `d258723a3`)** — groundwork inline (sem migração SQL, puro):
  `tasks.type` agora inclui `'orchestrator'` (union `TaskType` + guard `isOrchestratorTask`;
  coluna `type` já é texto default `'task'`, então é mudança só de valor). `plan.ts` ganhou
  `buildInitialPlan(mission, steps)` (cria plano `awaiting-approval`, todos steps `pending`) e
  `validatePlanDependencies` (rejeita ids duplicados, deps desconhecidas/self, e ciclos via Kahn —
  evita deadlock no fan-out). +11 testes.
  **Falta** (precisa do app rodando p/ validar): action `executeOrchestrate` (fan-out sobre
  `automations/actions/taskCreate.ts`, iterando `readySteps` + `markStepRunning`, passando
  `provider`+`model`+`permissionMode` do step ao `createConversation`), monitor via `agent-hooks`
  AgentStatus (`applyChildStatus`→`withDerivedStatus` já prontos), persistir o plano no config da
  task orquestradora, e UI de aprovação. NOTA: `executeTaskCreate` ainda não passa `model`/
  `permissionMode` — é o ponto a estender no fan-out.

### Track UI Redesign
- **Phase 1**: TabBar enxuta no estado inicial seguro (1 conversa, nada aberto) —
  `features/tasks/view/tab-bar.tsx`.
- **Phase 2**: header All files/Changes/Checks — `features/tasks/view/task-sidebar.tsx`
  (reusa EditorFileTree, ChangesPanel, PrChecksList; novo SidebarTab `'checks'`).
- **Phase 3**: `features/tasks/conversations/model-selector.tsx` (InlineModelSelector +
  useModelOptions); modelo na criação inicial da task (fecha gap da Layer A).
- **Phase 4**: diff stats sutis (`features/sidebar/task-item.tsx`).
- **Phase 5**: botão colapsar no header do painel (aditivo).

## 3. BUG investigado e resolvido (criar 2º workspace)

**Sintoma**: com um workspace já aberto, o botão **Create** do Create Task fica desabilitado.
**Causa raiz (confirmada via log)**: o repo de teste (`~/Documents/maestrotests`) tem
`isUnborn: true` — **nenhum commit**. Com unborn, o app força `createBranchAndWorktree=false`,
cai no caminho "checkout da branch existente" (`main`), e como o workspace existente já está
em `main`, o `branchConflict` zera o `isValid`. Git não cria 2 worktrees num repo sem commits.
**Fix do usuário**: `cd ~/Documents/maestrotests && git commit --allow-empty -m "init"`.
Depois disso cria workspaces normalmente.

Commits relacionados (já aplicados, `b586cee17`):
- `use-branch-selection.ts`: fallback de `defaultBranch` → `currentBranch` (robustez; não era a
  causa, mas é benigno e correto).
- `model-selector.tsx`: passa `items` ao `<Select>` para o trigger mostrar "Default" em vez do
  sentinel cru `__default__` (bug visual real, corrigido).

**Melhoria de UX pendente (opcional)**: quando `isUnborn`, em vez de desabilitar o Create em
silêncio, mostrar no modal "Faça um commit inicial neste repositório para criar workspaces".
Lógica relevante: `features/tasks/create-task-modal/use-workspace-config.ts` (isValid) +
`use-create-task-callback.ts` (canCreate) + `use-project-git-context.ts` (isUnborn).

## 4. Warnings de console observados (investigar)
- "Base UI: changing uncontrolled→controlled value of Select" — provavelmente do
  InlineModelSelector; checar se `value` alterna undefined↔string.
- "<button> cannot contain a nested <button>" — checar TooltipTrigger+Button (padrão usado em
  tab-bar-actions e no botão de colapsar da Phase 5).
- "'Mod+Shift+A' is already registered" — hotkey duplicado (`initial-conversation-section.tsx:154`).
Nenhum bloqueia uso; são higiene.

## 5. Ambiente / gotchas (importante p/ não repetir dor)
- **Rodar o app**: `cd /Users/dhiego/maestro-swarm-claude/apps/emdash-desktop && pnpm run dev`
  (uma linha; HMR no renderer). DevTools: `Cmd+Option+I`.
- **Electron**: o binário foi consertado (estava com cache corrompido). Se reaparecer "Electron
  failed to install correctly": limpar `~/Library/Caches/electron` + `node_modules/electron/dist`
  e rodar `node node_modules/electron/install.js`. (Há um `node_modules/electron/fix.cjs` de apoio.)
- **Paste no terminal do usuário** corrompe comandos multi-linha/comentários → sempre dar comando
  em UMA linha, sem `#`.
- **Subagentes em background NÃO funcionam aqui** (worktree base = origin/main vazio + Bash negado).
  Fazer trabalho de codebase inline.
- **1 teste pré-existente falha** no upstream: `deleteProject.test.ts` (não relacionado às mudanças).
  Resto: 1853/1854 verde; typecheck/lint limpos.
- `package.json` aparece modificado por causa de `pnpm approve-builds` (electron-winstaller,
  @parcel/watcher em ignoredBuiltDependencies) — ruído, pode ignorar/descartar.

## 6. Próximos passos sugeridos
1. ✅ FEITO (`6efe713bf`) — mensagem de "repo sem commit" no Create Task quando `isUnborn`
   (Alert warning no topo do modal, `create-task-modal.tsx`).
2. ⏳ PARCIAL (`40882fcd4`) — feature **mode** entregue como toggle grounded **Agent/Plan**:
   `Plan` injeta `--permission-mode plan` (Claude), `Agent` = default. Wiring ponta-a-ponta
   (core `permissionModeFlag` em `standard-command.ts` → suprime auto-approve quando há modo;
   plugin claude opta com `--permission-mode`; schemas `conversation-config`/`task-config`/
   `Conversation`/`CreateConversationParams`; `permission-modes.ts` helper `supportsPlanMode`
   (só claude); main wiring local+ssh; renderer `permission-mode-selector.tsx` no composer e no
   create-conversation modal). **Pílula está como `<Select>` simples** — o **restyle visual
   "pílulas estilo Conductor"** (agent/model/mode/send) ainda não foi feito; fazer COM o app aberto.
   Modos Debug/Ask foram descartados (não têm flag real no Claude CLI; seriam só prompt-prefix).
3. (UI) Phase 6: QA responsivo, dark theme, focus rings, empty states.
4. (Orquestrador) Camada C — **passo 1 FEITO** (`d258723a3`) + **fan-out backend FEITO**
   (Passos A+B, ainda NÃO commitado; tudo verde: typecheck/lint, 1865 testes passam, +18 novos).
   Decisões deste incremento: **plano manual** (usuário define steps na UI) e **sem encadeamento
   de contexto** (só ordenação por `dependsOn` em waves; git é a verdade compartilhada).
   Entregue:
   - **Persistência**: coluna nullable `tasks.orchestrator_plan` (versionedJsonColumn) — migração
     `drizzle/0016_third_rage.sql` (`test:migrations` verde). Fix colateral: `import.meta.env?.`
     em `src/shared/logger.ts` (db:generate falhava em CJS sem isso).
   - **`spawnChildTask`** (`src/main/core/tasks/operations/spawnChildTask.ts`): motor reutilizável
     prepare→commit→finalize→launch→createConversation com `model`/`permissionMode` + hooks de
     lifecycle. `executeTaskCreate` foi refatorado p/ delegar a ele (14/14 testes da automation OK).
   - **`executeOrchestrate`** (`src/main/core/orchestrator/execute-orchestrate.ts`): fan-out por
     wave sobre `readySteps`→`spawnChildTask`→`markStepRunning`, persistindo cada dispatch; branch
     base = `gitRepository.getDefaultBranch()`; dispatch sequencial (evita lock do git worktree).
   - **Monitor** (`orchestrator-monitor.ts`): assina `conversationAgentStatusChangedChannel`,
     `applyChildStatus`→`withDerivedStatus`→persiste→próxima wave. Iniciado no boot (`index.ts`).
   - **plan-store.ts** (read/write + emit `orchestratorPlanChangedChannel`), **controller.ts**
     (`createOrchestratorTask`/`approveOrchestratorPlan`/`cancelOrchestratorPlan`/`getOrchestratorPlan`,
     registrado em `rpc.ts` como `orchestrator`), **create-orchestrator-task.ts**, evento em
     `src/shared/core/orchestrator/events.ts`. Step schema ganhou `permissionMode`. `mapTaskRowToTask`
     agora casteia `type` como `TaskType` (inclui 'orchestrator').
   **FALTA — Passo C (UI, precisa do app aberto p/ iterar visual)**: (a) modal "Create Orchestrator"
   (missão + lista de steps: title/prompt/provider/modelo via `InlineModelSelector`/modo via
   `permission-mode-selector`/`dependsOn`), registrado em `modal-registry.ts`; (b) painel do plano +
   aprovação (badges de status, [Aprovar]/[Cancelar], live via `orchestratorPlanChangedChannel`);
   (c) indicador de task orquestradora na sidebar (`features/sidebar/task-item.tsx`). NOTA: a task
   orquestradora não tem worktree — o painel do plano substitui a view normal de workspace.
   Verificação E2E no plano `~/.claude/plans/sunny-sparking-elephant.md`.

## 7. Gate de verificação (rodar antes de commitar)
```
pnpm --filter @emdash/emdash-desktop run typecheck
pnpm --filter @emdash/emdash-desktop run lint
pnpm --filter @emdash/emdash-desktop exec vitest run --project node
```
(core/plugins precisam de `run build` antes do typecheck do app se mexer neles.)
