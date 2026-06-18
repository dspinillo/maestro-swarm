# ADR 0001 — Seleção de modelo por workspace

**Status:** aceito · **Data:** 2026-06-17 · **Camada:** A

## Contexto

O Emdash seleciona o *agente* (Claude Code, Gemini, etc.) mas não o *modelo* dentro
do agente. A capability `models` já existia no framework de plugins
(`packages/core/src/agents/plugins/capabilities/models.ts`, union `selectable | none`),
e `CommandContext.model` já era passado a `buildCommand` — porém:

- nenhum provider declarava `modelOptions`;
- `buildStandardCommand` ignorava `ctx.model` (nunca emitia `--model`);
- as conversations passavam `model: ''` fixo.

## Decisão

Fiar a seleção de modelo ponta-a-ponta, reusando o que já existia, sem migração SQL:

1. **`buildStandardCommand`** ganha `modelFlag?`; emite `<flag> <model>` quando
   `ctx.model` é não-vazio. O modelo vai como flag de CLI ao binário local.
2. **Plugin `claude`**: `models` → `selectable` (Opus/Sonnet/Haiku, ids compatíveis
   com a flag `--model` do Claude Code) + `modelFlag: '--model'`.
3. **Persistência**: campo opcional `model` em `conversationConfig` (coluna JSON
   versionada *unversioned* — sem migração). Espelha exatamente o caminho de
   `autoApprove`: `CreateConversationParams → config → Conversation → buildCommand`.
4. **UI**: `<Select>` de modelo no modal de novo chat, exibido só quando
   `models.kind === 'selectable'`; "Default" preserva o comportamento do agente.

## Consequências

- **Princípio 3.3 (assinatura)**: o modelo é um argumento de CLI ao binário local —
  nenhuma API key é introduzida. A garantia de auth por assinatura é auditada na
  Camada B.
- **Habilita o orquestrador (Camada C)**: `CreateConversationParams.model` permite
  dispatch programático de modelo por sub-workspace, mesmo sem UI.
- **Granularidade**: o modelo vive na *conversation* (a entidade que spawna o agente),
  não no workspace. Para a visão "um modelo por sub-workspace" do orquestrador, cada
  conversa-filha recebe seu modelo na criação.
- Outros providers (`gemini` Pro/Flash, etc.) podem adotar o padrão declarando
  `modelOptions` + `modelFlag`.

## Alternativas consideradas

- **Modelo em `workspaceConfig`**: exigiria migração de schema versionado (v3) e não
  casa com conversas múltiplas por workspace. Rejeitado por custo/risco.
- **Modelo nas settings por-provider** (`providerOverrideSettings`): é global, não
  por-workspace/conversa. Rejeitado.
