# A cota gratuita que acabou numa execução pausa as outras

**Kind**: feature

## Problem

Quando a cota gratuita do opencode acaba, a execução pausa com a hora em que ela volta. Mas as outras execuções não sabem disso: cada uma abre o opencode, gasta tempo e bate no mesmo limite. Com o limite do plano do Claude isso já não acontece: uma execução lê as outras antes de chamar o modelo.

Quando este ticket estiver pronto, a cota esgotada de um modelo do opencode pausa as outras execuções antes de elas o chamarem.

É o ticket G da issue #171: os critérios 18, 19 e 20 da spec `.specs/features/opencode/plan.md`, no que o F2 não fez. A spec vale no que este ticket não disser.

## Criteria

### S1: A cota de um modelo vale para todas as execuções (P1)

**Acceptance Criteria**

1. WHILE a cota de um modelo do opencode está esgotada numa execução the system SHALL pausar as outras antes de chamar esse modelo, em `free_limit`, com `a cota gratuita do opencode acabou na execução <id>`
   - a pausa leva o modelo, a hora em que a cota volta, se ela é conhecida, e a execução de onde veio, nos mesmos campos da pausa do limite do plano
   - vale para execuções com outro login do Claude
   - nada é cobrado, a visita não conta como tentativa, e o opencode não é aberto
   - a prova e o plano, do Claude Code, seguem: a pausa só vem no passo do implementador
   - quem esperou uma vaga confere outra vez antes de chamar
2. WHEN a hora em que a cota volta passou, ou o mesmo modelo respondeu, em qualquer execução, numa visita que começou depois da parada, THEN the system SHALL não pausar por ela
   - outro modelo do opencode, ou um do Claude, respondeu → a parada continua valendo
   - `opencode/big-pickle` não é barrado pela cota de `opencode/deepseek-v4.1-flash-free`
   - a parada mais recente daquele modelo decide; se ela é da própria execução, nada a pausa
   - uma pausa por causa de outra execução não é parada nova
   - a hora da volta não é conhecida → a parada vale até o modelo responder, também se a execução que parou foi cancelada; quem libera é um `resume` que responda
   - a visita começou antes da parada e respondeu depois dela → a parada continua valendo
3. WHEN a pessoa usa `resume` numa execução pausada pela cota THEN the system SHALL tentar mesmo assim, uma vez, como no limite do plano
   - a cota ainda não voltou → pausa de novo, com a hora nova
4. The system SHALL não deixar a cota do opencode valer para o Claude Code
   - `free_limit` numa execução → testador, planejador e revisor das outras começam, e o pedido mínimo sai
   - o Claude responde depois de um `free_limit` → a parada do opencode continua

## Decisões

- Continuar a mesma conversa no `resume`, dos critérios 18 e 24 da spec, é do ticket I: aqui a retomada abre outra, como hoje.
- As duas regras, a do plano e a da cota, continuam separadas e no mesmo arquivo, `src/plan-limit.ts`. A do plano compara a família do modelo e olha o login; a da cota compara o nome inteiro e não olha o login, porque o opencode não usa conta.
- `limitWarnings`, o aviso de `ovenbird ticket`, continua só com o plano do Claude: quem escreve o ticket não usa o opencode.
- Uma execução cujos eventos não podem ser lidos não para as outras, como hoje.

## Como montar os casos

Cada caso é um programa Node que importa do código em prova e grava JSON sem espaços. Nenhum abre caixa.

- **Hora(m)** é `new Date(Date.UTC(2026, 0, 1, 10, m)).toISOString()`.
- **Parou(m, modelo, extra)** é `{ seq: 1, at: Hora(m), type: 'paused', step: 'implement', reason: 'free_limit', detail: 'x', model: modelo, ...extra }`.
- **Respondeu(m, modelo)** é a lista de dois eventos: `{ seq: 2, at: Hora(m), type: 'step_started', step: 'implement', visit: 1, interrupted: false }` e `{ seq: 3, at: Hora(m + 1), type: 'step_finished', step: 'implement', verdict: 'done', summary: '', usage: { usd: 0, seconds: 1, models: [modelo] } }`.
- **Barra(fatos, modelo, m)** é `quotaStop(fatos, modelo, new Date(Hora(m)), 'esta')?.run ?? null`, com `fatos` uma lista de `quotaFacts(<id>, <eventos>)`.

## O que a prova não alcança

A caixa da prova não abre outra. Fica para testes do projeto, com `bwrap` de verdade, o Claude de mentira e `tests/fake-opencode.mjs`: a pausa do critério 1, com o texto, os campos e o opencode sem ser aberto; outro login; quem esperou a vaga; o `resume` do 3; e, no 4, o testador, o planejador e o revisor que começam.

## Cases

### pausa-as-outras

- criterion: 1
- level: command
- action: com `s = quotaStop([quotaFacts('outra', [Parou(0, 'opencode/a', { resets_at: Hora(60) })])], 'opencode/a', new Date(Hora(5)), 'esta')`, gravar a lista com `s.run`, `s.reason`, `s.model` e `s.resets_at`
- expected: `["outra","free_limit","opencode/a","2026-01-01T11:00:00.000Z"]`
- uses: quotaFacts, quotaStop

### acaba

- criterion: 2
- level: command
- action: gravar a lista de Barra para o modelo `opencode/a`: com Parou(0, `opencode/a`, `resets_at` igual a Hora(60)), aos 59 e aos 60 minutos; com Parou(0, `opencode/a`), sem hora, aos 600 minutos; com esse Parou seguido de Respondeu(10, `opencode/a`), aos 20 minutos; e com Parou(5, `opencode/a`) em `outra` e, em `terceira`, Respondeu(0, `opencode/a`) com a hora do segundo evento trocada por Hora(10), aos 20 minutos
- expected: `["outra",null,"outra",null,"outra"]`
- uses: quotaFacts, quotaStop

### so-o-mesmo-modelo

- criterion: 2
- level: command
- action: gravar a lista de Barra aos 20 minutos: de `opencode/b` com Parou(0, `opencode/a`); de `opencode/a` com Parou(0, `opencode/a`) seguido de Respondeu(10, `opencode/b`); de `opencode/a` com Parou(0, `opencode/a`) seguido de Respondeu(10, `claude-opus-5-6`); e de `opencode/sonnet-b` com Parou(0, `opencode/sonnet-a`)
- expected: `[null,"outra","outra",null]`
- uses: quotaFacts, quotaStop

### a-mais-recente

- criterion: 2
- level: command
- action: gravar a lista de Barra de `opencode/a` aos 20 minutos: com `outra` parada aos 0 e `esta` parada aos 5; com `esta` parada aos 0 e `outra` aos 5; e com `outra` parada aos 0 com `from_run` igual a `terceira`
- expected: `[null,"outra",null]`
- uses: quotaFacts, quotaStop

### nao-mistura

- criterion: 4
- level: command
- action: com `e = [Parou(0, 'opencode/a')]`, gravar a lista com `activeStop([planFacts('outra', e)], 'claude-opus-5-6', new Date(Hora(5)), 'esta') ?? null`, e com Barra de `opencode/a` aos 5 minutos quando `outra` tem, em vez de `e`, a mesma pausa com `reason` igual a `usage_limit`; e quando tem a mesma pausa com `reason` igual a `paid_credits` e sem `model`
- expected: `[null,null,null]`
- uses: planFacts, activeStop, quotaFacts, quotaStop

### tenta-de-novo

- criterion: 3
- level: command
- action: com `f = { steps: { implement: { kind: 'agent', role: 'implementer', next: {} } } }`, gravar a lista de `isRetry(f, e)` para `e` igual a Parou(0, `opencode/a`) seguido de `{ seq: 2, at: Hora(1), type: 'resumed' }`; e para o mesmo `e` seguido do primeiro evento de Respondeu(2, `opencode/a`)
- expected: `[true,false]`
- uses: isRetry

## Names

- quotaFacts: função exportada em `src/plan-limit.ts`; recebe o id de uma execução e os eventos dela, e devolve as paradas por `free_limit` e as respostas de modelos do opencode, na forma de `planFacts`
- quotaStop: função exportada em `src/plan-limit.ts`; recebe uma lista do que `quotaFacts` devolve, o modelo, a hora e a execução que pergunta, e devolve a parada que ainda impede esse modelo, com `run`, `at`, `reason`, `model` e `resets_at`, ou `undefined`

## Para quem escreve o código

- `limitElsewhere`, em `src/agent.ts`, é consultada antes de `step_started` e outra vez depois da vaga. No passo do opencode, hoje nenhuma das duas pergunta pelo modelo dele: agora perguntam, pela cota. O filtro do pedido mínimo continua perguntando pelo limite do plano, para os modelos do Claude, também quando o opencode é o primeiro agente.
- `readPlanFacts` filtra pelo login e lê o `runtime.json`. A leitura da cota percorre todas as execuções e só precisa dos eventos.
- `recordStop` já grava o modelo em `free_limit`.
- O caso `tenta-de-novo` já passa no código de hoje: é guarda do que o passo usa.
- Os testes novos ficam em `tests/opencode-quota.test.ts` e `tests/plan-limit.test.ts`, com `issue 171, parte G, critério N` no nome, e o N é o deste ticket. Todo critério, e toda linha dele, ganha um teste: confira isso antes de responder `done`. O teste que a caixa não roda é escrito do mesmo jeito, e o comando dele vai anotado no resumo. Quem aprova uma execução num teste usa `await world.approved()`: aprovar logo depois de `world.run()` falha.
- `docs/criterios-opencode.md` ganha a seção do ticket G, e as frases do ticket D que dizem que `free_limit` não pausa outra execução são corrigidas. A linha de `plan-limit.ts` em `docs/arquivos.md` diz também a cota. Os trechos que `tests/sabotage/list.ts` procura nos arquivos mudados precisam continuar aparecendo uma vez só. Se um precisar mudar, atualize a lista.

## Delivery

- title: feat(agent): hold other runs while an opencode free quota is spent (#171)
- changes: A cota gratuita de um modelo do opencode que acaba numa execução pausa as outras antes de elas o chamarem, com a hora em que ela volta. Outro modelo do opencode e o Claude Code seguem. O `resume` tenta mesmo assim. Refs #171.
- check: Rode `npm run limitado -- node --test tests/opencode-quota.test.ts tests/plan-limit.test.ts`.
- branch: feature/opencode-quota

## Scope

- files: src/plan-limit.ts, src/agent.ts, tests/plan-limit.test.ts, tests/opencode-quota.test.ts, tests/tempos/motivos.json, docs/criterios-opencode.md, docs/arquivos.md, .specs/features/opencode/plan.md, tests/sabotage/list.ts
- risk: none
