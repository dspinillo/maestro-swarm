# CLAUDE.md — Orchestr (nome provisório)
> Documento preliminar de briefing para refinamento e execução pelo Opus 4.8
> Gerado como insumo estruturado — decisões de stack intencionalmente abertas

---

## 0. Ponto de Partida: Fork do Emdash

**Este projeto é um fork do [Emdash](https://github.com/generalaction/emdash)** (Apache 2.0, YC W26).

O Emdash é um Agentic Development Environment (ADE) open-source que já resolve a parte difícil: Electron app multiplataforma, execução de 31+ CLI agents em paralelo, isolamento via git worktrees, diff view, integrações com Linear/Jira/GitHub Issues, suporte a SSH remoto, SQLite local como persistência, MCP integrado.

**O que NÃO existe no Emdash e é o diferencial deste fork:**
- Workspace do tipo **Orquestrador** com dispatch inteligente de sub-workspaces
- Seleção de modelo por workspace (ex: Claude Opus vs Sonnet vs Haiku)
- Garantia de consumo por **assinatura** ao invés de tokens API
- Encadeamento de orquestradores para projetos grandes

### Primeiros passos obrigatórios para o Opus
Antes de qualquer código:
1. Clonar o fork: `git clone https://github.com/[seu-usuario]/emdash`
2. Ler o `AGENTS.md` do Emdash — é o documento de arquitetura interna deles
3. Explorar a estrutura de diretórios, especialmente `src/main/core/` e `agents/`
4. Entender como eles implementam subprocess de agentes antes de adicionar qualquer coisa

---

## 1. Visão do Produto

Um fork do Emdash que adiciona **orquestração inteligente entre workspaces**: um workspace especial do tipo Orquestrador recebe uma missão em linguagem natural, gera um plano de execução, e spawna automaticamente outros workspaces com o agente e modelo mais adequado para cada sub-tarefa.

O usuário aprova o plano, acompanha o progresso em tempo real, e integra os resultados — tudo sem sair do app.

Licença: Apache 2.0 (herdada do Emdash). Pode ser distribuído publicamente com nome próprio, mantendo créditos ao Emdash no README.

---

## 2. O que o Emdash já resolve (não reimplementar)

- ✅ App Electron multiplataforma (macOS, Windows, Linux)
- ✅ Git worktrees — criação, isolamento, gestão de branches
- ✅ Execução de CLI agents como subprocess com PTY
- ✅ Streaming de output em tempo real
- ✅ Diff view e operações git (commit, push, PR, merge)
- ✅ Integração com Linear, Jira, GitHub Issues, Asana, Trello
- ✅ Suporte a MCP servers por workspace
- ✅ SQLite local como banco de estado
- ✅ SSH remoto para execução em máquinas remotas
- ✅ Detecção automática de CLIs instaladas
- ✅ 31+ agentes suportados (Claude Code, Codex, Cursor, Gemini, Kimi, Amp, etc.)

---

## 3. O que este fork adiciona

### 3.1 Workspace Orquestrador (diferencial principal)
Novo tipo de workspace com papel de PM/Arquiteto:

- Recebe missão em linguagem natural (ex: "Construa sistema de autenticação")
- Analisa e quebra em sub-tarefas
- Para cada sub-tarefa, decide: qual agente + qual modelo
- Apresenta plano ao usuário para aprovação/edição
- Após aprovação, spawna workspaces filho automaticamente
- Monitora progresso e integra resultados
- Pode ser encadeado (orquestrador de orquestradores para projetos grandes)

### 3.2 Seleção de Modelo por Workspace
Atualmente o Emdash seleciona o agente mas não o modelo dentro do agente. Este fork adiciona:

| Agente | Modelos disponíveis |
|--------|-------------------|
| Claude Code | Opus 4, Sonnet 4, Haiku 4 |
| Gemini CLI | Gemini 2.5 Pro, Flash |
| Kimi CLI | K2 (verificar suporte nativo) |
| Codex | GPT-4o, o3 |
| Cursor | Modelo configurado na assinatura |

### 3.3 Garantia de Consumo por Assinatura
Princípio inviolável: nenhum agente deve consumir tokens de API pagos.
- Claude Code → Assinatura Max/Pro
- Cursor → Assinatura Cursor
- Codex → Assinatura ChatGPT
- Gemini CLI → Assinatura Google One AI Premium
- Kimi CLI → Assinatura Kimi (verificar)

O Opus deve auditar como o Emdash invoca cada CLI e garantir que nenhuma chamada bypass a autenticação local para chamar API diretamente.

---

## 4. Lógica de Dispatch do Orquestrador

Critérios de decisão para o orquestrador ao escolher agente/modelo:

| Tipo de Tarefa | Agente | Modelo |
|----------------|--------|--------|
| Arquitetura / decisões complexas | Claude Code | Opus |
| Implementação de features | Claude Code | Sonnet |
| Boilerplate / scaffolding | Claude Code | Haiku |
| Refatoração com contexto de IDE | Cursor | — |
| Tasks Python/data | Codex | — |
| Tasks com contexto Google/Android | Gemini CLI | Pro |
| Análise de código extensa | Kimi CLI | — |
| Testes automatizados | Claude Code | Haiku |

> Critérios configuráveis pelo usuário e aprendidos ao longo do uso.

---

## 5. Interface do Orquestrador (adição ao Emdash)

O Emdash já tem o painel de workspaces. Este fork adiciona:

```
┌─────────────────────────────────────────────────────────────┐
│  ORQUESTRADOR  •  Claude Code (Opus)              [⚙️]      │
├─────────────────────────────────────────────────────────────┤
│  Missão: "Construa sistema completo de autenticação"        │
│                                                             │
│  Plano gerado:                                              │
│  ├── [1] Schema do banco          → Claude Sonnet  ⏳       │
│  ├── [2] API endpoints (JWT)      → Claude Sonnet  🔄       │
│  ├── [3] Middleware de auth       → Codex           ⏳       │
│  ├── [4] Frontend login/register  → Cursor          ⏳       │
│  └── [5] Testes e2e               → Claude Haiku   ⏳       │
│                                                             │
│  [Aprovar Plano]  [Editar]  [Cancelar]                      │
└─────────────────────────────────────────────────────────────┘
```

Indicador visual diferenciado para workspace tipo Orquestrador na sidebar.

---

## 6. Funcionalidades Pós-MVP

- [ ] Templates de orquestração ("Full-stack feature", "Bug fix workflow", "Code review pipeline")
- [ ] Orquestrador de orquestradores para projetos grandes
- [ ] Modo "competição" — mesma tarefa enviada para múltiplos agentes, usuário escolhe o melhor resultado
- [ ] Métricas de uso por agente/modelo/workspace
- [ ] Aprendizado de preferências de dispatch ao longo do tempo

---

## 7. Restrições e Princípios

- **Zero custo de tokens API** — toda execução consome assinaturas existentes
- **Fork respeitoso** — manter créditos ao Emdash, licença Apache 2.0
- **Não reinventar o que o Emdash já faz** — extender, não reescrever
- **Aprovação humana antes de agir** — orquestrador sempre apresenta plano antes de executar
- **Git como verdade única** — todo trabalho existe em branches
- **Janela de contexto respeitada** — sub-workspaces existem para não extrapolar contexto de nenhum agente

---

## 8. Decisões Abertas para o Opus

1. **Onde adicionar o tipo Orquestrador** no schema do Emdash (DB, tipos TypeScript, UI)
2. **Protocolo de comunicação orquestrador → sub-workspaces** — como o pai sabe que o filho terminou? (o Emdash já tem algum mecanismo de status — verificar antes de criar novo)
3. **Como passar contexto entre workspaces** — o resultado do workspace 1 precisa alimentar o workspace 2
4. **Seleção de modelo no CLI do Claude Code** — verificar flag `--model` ou variável de ambiente
5. **Verificação do suporte nativo ao Kimi** no Emdash — se já suportado, apenas garantir que usa assinatura
6. **Estratégia de rollback** — se orquestrador falha no meio, como reverter sub-workspaces já executados

---

## 9. Instrução para o Opus

Ao receber este documento:

1. **Clone e leia o Emdash** — especialmente `AGENTS.md`, `src/main/core/`, `agents/` e o schema do SQLite
2. **Mapeie o que já existe** — liste o que pode ser reaproveitado antes de propor qualquer código novo
3. **Apresente o plano de execução** com as camadas a adicionar, sem reescrever o que já funciona
4. **Defina os roles dos subagentes** que você vai spawnar e qual modelo cada um usará
5. **Solicite aprovação** do plano antes de executar qualquer modificação
6. **Execute de forma incremental** — cada adição deve deixar o app funcional
7. **Documente decisões** como ADRs simples no repo

> **Primeira instrução ao abrir o Claude Code:**
> *"Leia o CLAUDE.md. Clone e explore o codebase do Emdash (AGENTS.md primeiro, depois src/main/core/). Mapeie o que já existe e apresente o plano de adições antes de escrever qualquer código."*

---

## 10. Arquitetura interna herdada do Emdash

A documentação de arquitetura interna do Emdash (base deste fork) está em `@AGENTS.md`.
Estrutura real: monorepo pnpm — app Electron em `apps/emdash-desktop/`, lógica de
agentes/plugins em `packages/core/` (`@emdash/core`).

@AGENTS.md
