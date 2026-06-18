# ADR 0002 — Guardrail de auth por assinatura (zero tokens de API)

**Status:** aceito · **Data:** 2026-06-17 · **Camada:** B

## Contexto

Princípio inviolável do produto (CLAUDE.md §3.3, §7): *nenhum agente deve
consumir tokens de API pagos — toda execução roda na assinatura/login local*
(Claude Max/Pro, ChatGPT, Cursor, Google One, Kimi, etc.).

### Auditoria do caminho de spawn

Os agentes rodam como subprocess via PTY (`terminalOnly`), usando o binário
local — bom para assinatura. **Porém**, `buildAgentEnv`
(`src/main/core/pty/pty-env.ts`) repassa, por padrão (`agentApiVars = true`),
toda a lista `AGENT_ENV_VARS` a partir de `process.env`. Essa lista **inclui
`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_BASE_URL`,
`OPENAI_BASE_URL`, `CLAUDE_CODE_USE_BEDROCK/VERTEX`**, etc.

Quando essas variáveis chegam ao CLI, o agente passa a **faturar na API paga**
em vez da assinatura. Ou seja: o comportamento padrão do Emdash **viola** o
princípio 3.3. Vetores: `process.env`, `providerVars` (settings por provider) e
`taskEnvVars` (`.emdash.json`).

> Variáveis de modelo (flag `--model`, Camada A / ADR 0001) **não** são vetor:
> são passadas como argumento ao binário local e não trocam o método de auth.

## Decisão

Adicionar um guardrail que, por padrão, **remove as variáveis de bypass de
assinatura** antes do spawn, forçando o fallback para login/assinatura.

1. **`SUBSCRIPTION_BYPASS_ENV_VARS`** — subconjunto estrito de `AGENT_ENV_VARS`
   contendo apenas API keys, auth tokens de API e base URLs faturáveis +
   toggles Bedrock/Vertex. **Não** inclui: proxies (`HTTP_PROXY`…), nomes de
   modelo (`ANTHROPIC_MODEL`…), config dirs (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`),
   tokens de git (`GH_TOKEN`, `GITHUB_TOKEN`) nem tokens que **são** a própria
   assinatura (`COPILOT_CLI_TOKEN`, `AUGMENT_SESSION_AUTH`).
2. **`stripSubscriptionBypassEnv(env)`** — função pura que remove esse conjunto.
3. **`buildAgentEnv`** ganha `subscriptionOnly` (default `true`); aplica o strip
   por último, cobrindo `process.env` + `providerVars`.
4. **Spawn final**: o strip é reaplicado ao env mesclado em `local-conversation`
   e `ssh-conversation`, cobrindo também `taskEnvVars` (`.emdash.json`).

## Consequências

- **Padrão = assinatura.** Por padrão nenhuma key de API vaza para os agentes.
- **Opt-out BYOK** preservado: `subscriptionOnly: false` reativa o
  comportamento Emdash (bring-your-own-key). Hoje só programático; uma
  configuração de UI pode expor isso depois.
- **Terminais do usuário não afetados**: usam `buildTerminalEnv` (herança total),
  como deve ser.
- **Cobertura testada**: `pty-env.test.ts` trava strip por padrão, strip de
  `providerVars`, opt-out, e preservação de proxies/git/subscription tokens.

## Riscos / pendências

- A denylist é por julgamento. Casos ambíguos deixados **de fora** (documentados
  para revisão): `AWS_*` (Bedrock vs uso legítimo de AWS),
  `GOOGLE_APPLICATION_CREDENTIALS`/`GOOGLE_CLOUD_PROJECT` (Vertex vs GCP geral),
  `AZURE_OPENAI_*` (incluído como key/endpoint). Ajustar conforme política.
- Área de risco PTY (`agents/risky-areas/pty.md`): não enfraquecemos quoting,
  spawn nem o modelo de allowlist — apenas reduzimos o env repassado.
