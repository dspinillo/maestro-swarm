# ADR 0003 — Workspace Orquestrador sobre o backbone de automations

**Status:** proposto (design) · **Data:** 2026-06-17 · **Camada:** C

## Contexto

Diferencial principal do fork (CLAUDE.md §3.1): um workspace **Orquestrador**
recebe uma missão em linguagem natural, gera um plano de sub-tarefas (cada uma
com agente + modelo), o usuário aprova, e o sistema spawna workspaces filho,
monitora e integra. Decisão prévia: **reusar o domínio `automations`**, não criar
máquina de estados nova.

### O que já existe (auditado)

- **`automations/actions/taskCreate.ts` → `executeTaskCreate`**: dado um prompt +
  provider + `workspaceConfig`, **cria uma task** (worktree/branch via
  `prepareCreateTask`/`commitCreateTask`/`finalizeCreateTask`), **lança**
  (`taskService.launch`) e **abre uma conversa** (`createConversation`) com
  `initialPrompt`. É exatamente a primitiva "spawna um sub-workspace".
- **`run-transitions.ts`**: máquina de estados
  `queued → creating_task → launching_task → creating_conversation → done|failed|skipped`.
- **`agent-hooks/agent-hook-service.ts` → `deriveAgentStatus`**: status
  `working|completed|error|awaiting-input` por conversa (hooks start/stop/error);
  `stop → task_complete`. **É o sinal de "filho terminou".**
- **Camada A (ADR 0001)**: `createConversation({ model })` já injeta `--model`.
  Nota: `executeTaskCreate` (linha ~181) ainda **não** passa `model` — é o único
  ponto a estender para o dispatch de modelo.

## Decisão (design)

O orquestrador é uma **camada de fan-out acima de `executeTaskCreate`**.

### 1. Modelo de dados (MVP sem migração SQL)
- `tasks.type` ganha `'orchestrator'` (espelha como `'automation-run'` foi
  adicionado — coluna texto, default `'task'`). A task orquestradora guarda a
  missão e o plano.
- **Plano** = JSON versionado (`defineVersionedSchema`) armazenado no `config` da
  task/workspace orquestrador. Estrutura por passo:
  ```
  OrchestratorStep {
    id; title; prompt;
    provider: AgentProviderId; model?: string;
    dependsOn?: string[];          // ids de passos anteriores
    childTaskId?: string;          // preenchido ao spawnar
    status: 'pending'|'running'|'completed'|'failed'|'skipped';
  }
  ```
- Vínculo pai→filho: cada task-filha referencia o orquestrador. Reusar o padrão
  `automationRunId` (campo análogo `orchestratorTaskId`) — **um** campo texto;
  pode ir no `workspaceIntent`/config sem migração, ou migração mínima se
  preferir indexar.

### 2. Geração do plano
- A task orquestradora roda como uma conversa Claude (Opus) cujo system prompt
  pede um plano **estruturado** (JSON dos steps). MVP pode aceitar plano
  determinístico/manual antes de plugar o LLM.
- Dispatch (CLAUDE.md §4): função pura `dispatchFor(taskKind) → { provider, model }`
  (arquitetura→Opus, feature→Sonnet, boilerplate/testes→Haiku, etc.),
  configurável e sobreponível pelo usuário. Vive em `shared/core/orchestrator/`.

### 3. Aprovação humana (princípio inviolável §7)
- Fluxo: missão → `status: 'awaiting-approval'` → UI mostra o plano → usuário
  aprova/edita → só então spawna. Registrar painel via `view-registry.ts` e/ou
  modal via `modal-registry.ts`; indicador visual de orquestrador na sidebar.

### 4. Execução (fan-out)
- Nova action `executeOrchestrate(orchestratorTask)`: itera os steps respeitando
  `dependsOn`; para cada step pronto, chama uma rotina derivada de
  `executeTaskCreate` passando `provider` **e** `model` do step ao
  `createConversation`. Steps independentes podem rodar em paralelo.

### 5. Monitoramento e integração
- Assinar `agent:event`/`AgentStatus` das conversas-filhas. `completed`/
  `task_complete` → marca o step `completed`; quando todos os de uma cadeia
  terminam, libera os dependentes; quando todos terminam, orquestrador `done`.
- **Contexto entre workspaces**: o `initialPrompt` do filho N inclui o
  resumo/diff/branch dos passos `dependsOn` (canal já existente em `buildCommand`).

### 6. Rollback (§8.6)
- Cada filho é worktree/branch isolado. Falha/cancelamento → descartar worktrees
  dos filhos (deleção de task já suportada). Orquestrador marca run `failed`.

## Ordem de implementação incremental
1. `tasks.type='orchestrator'` + schema do plano (JSON versionado) + vínculo pai→filho.
2. `dispatchFor` + tipos compartilhados do plano.
3. `executeOrchestrate` (fan-out sobre a primitiva taskCreate, com `model`).
4. Monitor via `AgentStatus` + transições dos steps.
5. UI: geração/aprovação do plano + indicador de orquestrador.
6. Encadeamento (orquestrador de orquestradores) — pós-MVP (§6).

## Consequências
- Reuso máximo: worktrees, criação de task, conversas, status e modelos (Camada A)
  já existem. O código novo é a **camada de plano + fan-out + UI de aprovação**.
- Guardrail de assinatura (Camada B / ADR 0002) aplica-se automaticamente a todo
  filho, pois todos passam pelo mesmo spawn.

## Alternativas consideradas
- **Domínio `orchestrator/` separado** com máquina de estados própria: duplicaria
  `run-transitions`, scheduler e monitoramento. Rejeitado ("extender, não reescrever").
- **Reusar `automationRuns` 1:1 por filho**: viável, mas o plano multi-step com
  dependências fica melhor explícito num schema de plano dedicado.
