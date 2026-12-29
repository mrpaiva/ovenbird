# A sequência de 10 soma os projetos

**Kind**: feature

## Problem

O `ovenbird stats` mostra uma sequência de aceites para cada projeto. O dono usa a fábrica em mais de um projeto e quer uma lista só de 10: a pergunta que o número responde é o quanto confiar na fábrica, e ela é a mesma em todos. Decisão dele em 2026-12-28: "Somar os projetos reais".

## Criteria

### S1: Uma sequência para todos os projetos (P1)

**Acceptance Criteria**

1. The system SHALL calcular uma sequência geral com as execuções de todos os projetos reais juntas, pela mesma regra da sequência de um projeto
   - aceitas em projetos diferentes → somam, na ordem em que terminaram
2. WHEN uma entrega de um projeto real é recusada, ou ganha um defeito THEN the system SHALL zerar também a sequência geral, até o caso ser registrado
3. The system SHALL deixar fora da sequência geral os projetos de exemplo: o de nome `demo` e os de nome que começa por `exemplo`
4. WHEN a pessoa executa `ovenbird stats` sem nome de projeto e há execuções de dois ou mais projetos reais THEN the system SHALL imprimir, antes dos projetos, a linha `sequência geral: <n> de 10` e uma linha vazia
   - o que segura a conta aparece no fim da linha, com o mesmo texto da linha `sequência`
   - com um projeto real só, ou com nome de projeto → a linha não aparece, e a saída é a de hoje
5. WHEN a pessoa executa `ovenbird review` e há dois ou mais projetos reais THEN the system SHALL imprimir a linha `sequência geral` logo depois da linha `sequência`
6. The system SHALL manter como hoje a sequência de cada projeto

## Textos que os casos usam

"As execuções de teste" são pastas escritas à mão em `.local/state/ovenbird/runs/`, dentro de um `HOME` temporário. Cada uma tem `ticket.md`, um `lock` vazio, `flow/flow.json`, `project.json`, com `flow` apontando para `flow/flow.json`, e o `events.jsonl` de uma entrega: `run_created`, `step_started`, `step_finished`, `ended` com `delivered` e, quando avaliada, `reviewed`. Os casos de função montam as mesmas histórias com `computeState`, de `src/state.ts`. As entregas terminam na ordem em que são citadas.

## Cases

### case-1

- criterion: 1
- level: command
- action: chamar `overallStreak` com três entregas aceitas, a primeira de `loja`, a segunda de `site` e a terceira de `loja`, e gravar `streak`
- expected: `3`
- uses: overallStreak, src/stats.ts

### case-1b

- criterion: 1
- level: command
- action: chamar `overallStreak` com uma entrega aceita de `loja`, uma sem avaliação de `site`, de id `bbbbbb`, e uma aceita de `loja`, e gravar `streak`, um espaço e `held_by.run`
- expected: `1 bbbbbb`
- uses: overallStreak, src/stats.ts

### case-2

- criterion: 2
- level: command
- action: chamar `overallStreak` com uma entrega aceita de `loja` e uma recusada de `site`, de id `bbbbbb`, sem caso, e gravar `streak`, um espaço e `held_by.run`
- expected: `0 bbbbbb`
- uses: overallStreak, src/stats.ts

### case-3

- criterion: 3
- level: command
- action: chamar `overallStreak` com uma entrega aceita de `loja`, uma recusada de `demo`, uma sem avaliação de `exemplo-frete` e uma aceita de `site`, e gravar `streak`
- expected: `2`
- uses: overallStreak, src/stats.ts

### case-4

- criterion: 4
- level: command
- action: com uma entrega aceita de `loja` e uma aceita de `site`, rodar `ovenbird stats` e gravar a primeira linha, uma barra `/`, e quantas linhas da saída de `ovenbird stats loja` começam por `sequência geral`
- expected: `sequência geral: 2 de 10/0`
- uses: src/cli.ts

### case-4b

- criterion: 4
- level: command
- action: com uma entrega aceita de `loja` e uma aceita de `demo`, rodar `ovenbird stats` e gravar quantas linhas começam por `sequência geral`
- expected: `0`
- uses: src/cli.ts

### case-5

- criterion: 5
- level: command
- action: com uma entrega aceita de `loja` e uma sem avaliação de `site`, rodar `ovenbird review <execução de site> aceitaria` e gravar as duas últimas linhas, separadas por `/`
- expected: `sequência: 1 de 10/sequência geral: 2 de 10`
- uses: src/cli.ts

### case-6

- criterion: 6
- level: command
- action: com uma entrega aceita de `loja` e uma recusada de `site`, sem caso, rodar `ovenbird stats loja` e gravar a segunda linha
- expected: `sequência: 1 de 10`
- uses: src/cli.ts

## Names

- overallStreak: função pura exportada em `src/stats.ts`; recebe a mesma lista de execuções que `projectStats` e devolve `streak`, `held_by` e `projects`, a quantidade de projetos reais

## Delivery

- title: feat(stats): count accepted deliveries across projects in one streak
- changes: `ovenbird stats` and `ovenbird review` now also show one streak for all your projects, so deliveries
  accepted in different repositories add up to the same list of 10. A refusal in any of them resets it.
  Example projects are left out, and each project keeps its own streak.
- check: run `ovenbird stats` with accepted deliveries in two projects. The first line is
  `sequência geral: <n> de 10`, and each project still shows its own `sequência`.

## Scope

- files: src/stats.ts, src/report.ts, src/cli.ts, tests/stats-overall.test.ts, docs/design.md, README.md
- risk: none

## Para quem escreve o código

- `stats --json` ganha `overall`, com `streak`, `target`, `held_by` e `projects`, ou `null` com menos de dois projetos reais.
- `docs/design.md`, na fatia Avaliação e em "Como saberemos que funcionou", e o README, em "Avaliar uma entrega", passam a dizer que há uma sequência geral e o que fica fora dela.
- Fora do escopo: juntar num projeto só as contas de um repositório que mudou de pasta.
