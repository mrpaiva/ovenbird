# O painel acompanha as mudanças da execução

**Kind**: feature

## Problem

O leitor do painel, `src/run-feed.ts`, lê a execução uma vez e sai. Com o painel aberto, a pessoa precisa ver a execução andar sem fechar e abrir de novo.

É o segundo ticket da parte 1-3 da spec `.specs/features/agir-na-janela/plan.md`: cobre os critérios 8 e 9 no que toca o leitor.

## Criteria

### S1: O leitor aberto (P1)

**Acceptance Criteria**

1. WHEN a pessoa roda `node src/run-feed.ts <execução> --follow` THEN the system SHALL escrever a linha logo, outra em até 2 s depois de cada mudança dela, e um sinal de vida a cada 5 s, até a entrada fechar, e então sair com 0
   - o sinal de vida é o do quadro: `{"v":1,"type":"alive","at":"<hora>"}`
   - uma linha que só difere na hora `at` não é escrita de novo
   - uma mudança em outra execução, que não aparece neste painel, não escreve nada
2. IF a execução some ou deixa de poder ser lida com o leitor aberto THEN the system SHALL escrever a mensagem `problem` que já escreve hoje, uma vez, e continuar; WHEN ela volta, SHALL escrever a linha dela
3. The system SHALL recusar qualquer argumento além de um identificador e de um `--follow` depois dele, com uma mensagem no erro, nada na saída e o código 1
   - `--follow` sozinho também é recusado; qualquer outro texto sozinho, como `../x`, continua sendo uma execução que não existe

## Como montar os casos

Cada caso roda numa pasta temporária, que é também o `HOME`, com `TZ=UTC` e `GIT_CONFIG_GLOBAL=/dev/null`. Nenhum muda a pasta do projeto. **O leitor aberto** é `node src/run-feed.ts aaaaaa --follow`, com a entrada num cano. Se ele termina antes de escrever uma linha, o caso grava `[]`.

**Uma execução** é `.local/state/ovenbird/runs/<id>/`, escrita à mão, com `lock` vazio, `project.json` (`version` 1, `name` igual a `loja`, `repository` igual à pasta `repo`, que existe e está vazia, e `flow` igual a `flow.json`), `flow/flow.json`, igual a `examples/entrega/flow/flow.json`, `ticket.md` igual a `# Um ticket` e uma quebra de linha, e `events.jsonl`. Cada evento tem `v` 1, `seq` a partir de 1 e `at`, 2026-12-01 às 12:00:00 em UTC. O primeiro é `run_created`, com `project` igual a `loja`, `flow` igual a `f` e, em `ticket`, `version` 1, `sha256` do texto e `source` igual a um caminho da pasta temporária. O segundo é `asked`, com `step` igual a `approve`, `question` igual a `Aprova?` e `options` igual a `["approved"]`. **A mudança** é um terceiro evento, `ended`, com `state` igual a `cancelled`, acrescentado de uma vez ao fim de `events.jsonl`. Espere cada linha por até 10 s.

## Cases

### acompanha

- criterion: 1
- level: command
- action: com as execuções `aaaaaa` e `aaaaab`, abrir o leitor. Depois da primeira linha, fazer a mudança na `aaaaab` e esperar um sinal de vida; depois, fazer a mudança na `aaaaaa`, e, quando vier outra linha de `type` igual a `run`, fechar a entrada. Gravar uma lista JSON com os `seen` das linhas `run`, se o primeiro sinal de vida veio entre elas, e o código de saída
- expected: `[[2,3],true,0]`
- uses: src/run-feed.ts

### some-e-volta

- criterion: 2
- level: command
- action: com a execução `aaaaaa`, abrir o leitor. Depois da primeira linha, tirar a pasta dela de `runs` com um `rename`; depois da linha `problem`, esperar um sinal de vida e pôr a pasta de volta; depois de outra linha `run`, fechar a entrada. Gravar uma lista JSON com o `type` das linhas que não são sinal de vida, o `text` da linha `problem` e o código de saída
- expected: `[["run","problem","run"],"Esta execução não existe mais.",0]`
- uses: src/run-feed.ts

### argumentos

- criterion: 3
- level: command
- action: com a execução `aaaaaa` e a entrada ligada a `/dev/null`, rodar `node src/run-feed.ts` com `aaaaaa --follow`, com `--follow`, com `--follow aaaaaa`, com `aaaaaa --follow --follow` e com `aaaaaa --outro`. Gravar uma lista JSON com os cinco códigos de saída, e com se os quatro últimos não escreveram nada na saída e escreveram algo no erro
- expected: `[[0,1,1,1,1],true]`
- uses: src/run-feed.ts

## Para quem escreve o código

- Faça só esta mudança e preserve o que já funciona. Sem `--follow`, o leitor continua igual.
- Use `followRuns`, de `src/follow.ts`, que já faz o laço, o sinal de vida, a saída e o recomeço com o motor novo. Ele entrega todas as execuções, que é o que `look` precisa: a deste painel sai da lista pelo identificador, e uma que não está nela é a que não existe. Não leia as execuções uma segunda vez.
- A comparação das linhas ignora só `at`, e fica numa função pura de `src/panel.ts`.
- O tempo nas etiquetas muda a cada minuto, e essa mudança sai: não invente outra pausa nem outro tempo.
- Um erro ao ler continua virando a mensagem `problem`, também com `--follow`: `followRuns` não trata erro de quem o chama.
- Os testes ficam em `tests/run-feed.test.ts`, com `janela, critério 8` ou `janela, critério 9` no nome. Um deles estraga `events.jsonl` com o leitor aberto e confere uma única linha `problem`. O prazo de 2 s só se mede com `world.elapsed()`, num mundo criado com `uncached()`, como em `tests/board-feed.test.ts`. Um teste que já existe só muda se recusava `--follow` ou dois argumentos.
- Em `docs/criterios-agir-na-janela.md`, diga o que ficou provado dos critérios 8 e 9, e que o aviso de painel velho e a rolagem são das partes 1-4 e 1-5. Em `docs/arquivos.md`, a linha de `src/run-feed.ts` passa a citar `--follow`.
- Não deixe na pasta do projeto rascunho nem saída de comando, como `r.txt`. Se criar um, apague, e confira a raiz com `ls -A` antes de terminar. O `git status` não funciona na caixa.

## Delivery

- title: feat(window): keep the panel reader open (#246)
- changes: Com `--follow`, o leitor do painel fica aberto: escreve de novo quando a execução muda, avisa quando ela some ou não pode ser lida, e dá um sinal de vida a cada 5 s. Com isto, a parte 1-3 da issue #246 fica completa. Refs #246.
- check: rode `node src/run-feed.ts <execução> --follow` com uma execução sua e responda a ela em outro terminal: sai uma linha nova em até 2 s.
- branch: feature/window-run-feed-follow

## Scope

- files: src/run-feed.ts, src/panel.ts, tests/run-feed.test.ts, tests/panel.test.ts, docs/criterios-agir-na-janela.md, docs/arquivos.md
- risk: none
