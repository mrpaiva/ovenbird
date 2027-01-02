# Monólito modular: o motor em partes, cada uma com uma porta

**Approved**: 2026-12-30, pelo dono do projeto. Pergunta: "Aprovar a spec da issue 76, que organiza o motor em módulos?"; escolha: "Aprovar a spec e construir": as 23 partes na ordem desta spec, um PR por parte, com revisão e CI verde, sem perguntar a cada uma
**Settled mid-build:** none
**Review:** da spec, 2026-12-30, por quem não a escreveu: a conta foi refeita por outro script, sobre o mapa de módulos desta spec, e deu o mesmo: 70 arquivos, 481 pares e 24 exceções. A revisão de cada parte fica em `review.md`
**Fix pass:** ainda não
**Break the plan:** round 1 - critical: 0 - três achados altos, conferidos aqui e aceitos: a conta de exceções eram 24, e não 21, e uma só some na parte 12 (critérios 3 e 13, e a tabela de partes); mover `runner` deixaria um teste de proteção passar sem provar nada (critério 26 e parte 14); faltavam duas execuções paradas, e dizer se uma parada conta (critério 25)

Escrita sobre a `main` em `f708152`, de 2026-12-30; `src/` está igual em `6a85cd2`, que só mudou `app/`. É a [issue 76](https://github.com/mrpaiva/ovenbird/issues/76). Esta spec não move nenhum arquivo.

## Problem

Os 70 arquivos do motor ficam juntos em `src/`, e qualquer um importa qualquer outro. Quem muda uma parte precisa conhecer as outras.

A issue contou em 29/12. A conta foi refeita em `f708152`, por um script que lê os imports e separa o de tipo do de execução:

| O que | 29/12, na issue | `f708152`, em 30/12 |
| --- | --- | --- |
| arquivos `.ts` em `src/` | 59 | 70, com 17.059 linhas |
| pares de arquivo que importam um do outro | não contado | 481 |
| ciclos na execução | nenhum | nenhum |
| maior ciclo, contando tipos | 16 arquivos | 16: `delivery`, `findings`, `habits`, `journal`, `proof`, `proof-report`, `pull-text`, `rules`, `runtime`, `sandbox`, `state`, `store`, `template`, `ticket`, `versions`, `worktree` |
| outros ciclos, contando tipos | `claude`, `draft`, `prompt` | `claude`, `draft`, `prompt`; e `after`, `intake`, `overlap`, que é novo |

Nada disso está quebrado hoje. O custo aparece em três planos: o aplicativo instalado, no Linux e no Windows (issue 17); o segundo programa de agente (issue 171); e a onda, que precisa começar execuções sem passar pelo terminal (issue 115). Hoje o motor supõe que roda do código-fonte, num terminal, no Linux, e com o Claude Code.

Quando isto ficar pronto, quem muda uma parte lê a porta das outras, e não o código delas. Um teste acusa quem furar a regra. Para quem usa o Ovenbird, nada muda.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Uma execução criada antes deixar de ser lida ou retomada | nenhuma parte muda o que se grava; três execuções gravadas pelo motor de hoje ficam em `tests/` e são lidas em todo CI | 7, 8, 9 |
| Uma execução em andamento quebrar porque a pasta mudou no disco | os nove arquivos abertos pelo caminho nunca saem de `src/` (porta 1), e o condutor já aberto não abre nenhum outro do motor | 10, 11 |
| A janela aberta perder o leitor | `src/board-feed.ts` fica no lugar, e é por esse caminho que o leitor recomeça | 12 |
| Um teste ser afrouxado para a mudança passar | nas partes de mover, o diff dos testes só tem caminho de import; a revisão confere linha por linha | 24 |
| Um teste de proteção continuar verde sem provar mais nada | o programa que o teste escreve em texto precisa dizer que abriu, e uma sabotagem nova confirma que o teste cai | 26 |
| A regra virar letra morta | o teste compara a lista de exceções nos dois sentidos: a que falta e a que sobra | 1, 2, 3, 4 |
| Trabalho em andamento se perder num conflito | uma parte só começa se nenhuma execução, rodando ou parada, nem PR aberto mexe nos arquivos dela | 25 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| O Node abre uma porta com `export { a, type A } from './a.ts'`, sem build | sandbox | 2026-12-30, Node 24.18, arquivos de brinquedo |
| O `sh` já aberto termina o `watch.sh` antigo se o arquivo é trocado por outro, e abre o `after-crash.ts` que estiver no disco | sandbox | 2026-12-30: com o arquivo trocado, rodou o novo; com o arquivo removido, o Node saiu com `Cannot find module` |
| O `bwrap` não abre a caixa se um arquivo a montar sumiu | sandbox | 2026-12-30: `Can't find source path`, saída 1. É o que aconteceria a uma execução em andamento sem `src/relay.ts` |
| O git leva para o lugar novo a mudança de uma branch num arquivo que a `main` moveu | sandbox | 2026-12-30: um arquivo mudado na branch, movido e com 9 imports trocados na `main`, juntou sem conflito. Mudança na mesma linha de import dá conflito |
| Carregar todos os arquivos do motor cabe nos prazos | sandbox | 2026-12-30, mediana de 7: Node vazio 17 ms, `status` 148 ms, leitor do quadro 134 ms, `store` com `notify` 93 ms, todos os arquivos 158 ms. A porta faz carregar o módulo inteiro, e o pior caso sobe para perto de 160 ms |

## Shape

Reusa os arquivos como estão, a leitura de imports que `tests/app-boundary.test.ts` já faz e o jeito de `tests/deadlines.test.ts` guardar exceções. As regras que mudam um resultado continuam em funções puras; a única regra nova, a dos limites, é uma função pura em `tests/`, provada com textos de mentira.

1. a pessoa, a janela ou o vigia abre um arquivo de `src/` -> porta do programa (door 1) - só chama a porta de um módulo
2. porta do módulo, `src/<módulo>/index.ts` (door 2) - diz o que os outros podem usar
3. arquivo do módulo (exists, em pasta nova) - faz o que já fazia; importa os vizinhos direto, e os outros módulos pela porta
4. `tests/modules.test.ts` (new) - lê todos os imports de `src/` e `app/` e acusa o que foge da regra

```mermaid
flowchart TD
    P["1. portas do programa: cli, conductor, board-feed, after-crash, relay, bridge, watch.sh"]
    I["2. src/&lt;módulo&gt;/index.ts: a porta de cada módulo abaixo"]
    P --> I
    I --> terminal & board & conductor
    terminal --> control
    control --> preparation & evaluation
    board --> evaluation
    conductor --> agent
    preparation --> agent
    evaluation --> agent
    agent --> parallel
    parallel --> delivery
    delivery --> proof
    proof --> ticket
    ticket --> repository
    repository --> run
    run --> system
    T["4. tests/modules.test.ts"] -.-> P
```

O desenho mostra só o vizinho mais próximo. Toda seta entre módulos passa pela porta (2) e chega a arquivos do módulo (3).

### Os módulos

São 14, e não os 8 da proposta da issue. Com 8, a conta mostrou ciclos: por exemplo, "ticket" junta a leitura do formato, que todos usam, e a escrita do ticket, que usa o agente. O nome da pasta é em inglês, como os arquivos.

Um módulo só importa os da coluna "Pode usar", que estão sempre acima dele na tabela. Por isso não há como formar ciclo.

| Módulo | Na issue | O que faz | Arquivos de hoje | Pode usar |
| --- | --- | --- | --- | --- |
| `system` | sistema | o que depende do sistema operacional, os caminhos e os textos de base | `errors`, `launch`, `lock`, `notify`, `process`, `runner`, `sandbox` | nenhum |
| `run` | execução | fluxo, eventos, estado, disco, vagas e tempos de uma execução | `flow`, `journal`, `plan-limit`, `runtime`, `slots`, `state`, `store`, `times`, `versions` | `system` |
| `repository` | entrega | o repositório da pessoa: cópias, branches e costumes | `branch`, `ending`, `habits`, `names`, `repository`, `rules`, `template`, `worktree` | `system`, `run` |
| `ticket` | ticket | formato do ticket, a conferência e o caminho curto | `short-path`, `ticket` | `system`, `run`, `repository` |
| `proof` | prova | casos, testes do projeto e achados | `findings`, `junit`, `proof`, `proof-report`, `prover`, `proving` | os de `ticket`, e `ticket` |
| `delivery` | entrega | commit, texto e publicação | `delivering`, `delivery`, `delivery-report`, `habits-report`, `publishing`, `pull-text` | os de `proof`, e `proof` |
| `parallel` | não havia | uma execução olha as outras: sobreposição, espera e nova prova | `after`, `dependency`, `others`, `overlap`, `reprove` | os de `delivery`, e `delivery` |
| `agent` | agente | papéis e o programa do agente | `agent`, `claude`, `commands`, `handoff`, `planner-talk`, `preflight`, `prompt`, `roles` | os de `parallel`, e `parallel` |
| `preparation` | ticket | o que vem antes da execução: `setup`, `ticket` e a conferência do pedido | `cases`, `configured`, `draft`, `drafting`, `intake`, `issue`, `progress`, `setup` | `system`, `run`, `repository`, `ticket`, `delivery`, `parallel`, `agent` |
| `evaluation` | avaliação | aceite, medidas e o que espera a pessoa | `adjusted`, `pending`, `review`, `stats` | `system`, `run`, `repository`, `ticket`, `delivery`, `agent` |
| `conductor` | execução | roda os passos, percebe a queda e diz o motivo do aviso | `after-crash`, `conductor`, e parte de `notify` | `system`, `run`, `repository`, `ticket`, `proof`, `delivery`, `parallel`, `agent` |
| `control` | terminal | o que a pessoa manda fazer com uma execução, sem imprimir nada | sai de `cli` | `system` até `evaluation` |
| `board` | não havia | o quadro da janela | `board`, `board-feed` | `system`, `run`, `repository`, `proof`, `delivery`, `parallel`, `evaluation` |
| `terminal` | terminal | lê os argumentos e imprime | `cli`, `report` | todos, menos `agent`, `conductor` e `board` |

São 69 arquivos. O 70º, `relay`, é uma porta do programa e não importa nada.

Depois desta spec veio o 15º módulo, `window`, entre `board` e `terminal`: o painel de uma execução e o pedido que a janela manda, com `panel`, `run-feed` e `run-order`. Ele é da [spec agir-na-janela](../agir-na-janela/plan.md), e sai da raiz na parte 22.

### O que fica direto em `src/`

Nove arquivos são abertos pelo caminho, por algo que pode ter começado antes da mudança. Eles nunca saem do lugar. O sétimo, `src/bridge.ts`, veio com a caixa do opencode, em 2026-12-31; `src/run-feed.ts` e `src/run-order.ts`, com o painel da janela, em 2027-01-01:

| Porta do programa | Quem abre | O que passa a ter |
| --- | --- | --- |
| `src/cli.ts` | a pessoa, o `bin` do `package.json`, `examples/*/testar.sh`, `tests/world.ts` | chama `terminal` |
| `src/conductor.ts` | `watch.sh` | chama `conductor` |
| `src/after-crash.ts` | `watch.sh`, também o de uma execução já aberta | chama `conductor` |
| `src/board-feed.ts` | `app/src/main.ts`, e o próprio leitor, por `process.execve` | chama `board` |
| `src/run-feed.ts` e `src/run-order.ts` | `app/src/main.ts`, e o próprio leitor do painel, por `process.execve` | chamam `window` |
| `src/relay.ts` | a caixa do agente, a cada passo de uma execução já aberta | fica igual |
| `src/bridge.ts` | a caixa do opencode, como o `relay` na do Claude Code | fica igual |
| `src/watch.sh` | `launch` | fica igual |

### Os imports que precisam mudar para o ciclo sumir

A conta foi feita por declaração: que função ou tipo usa qual. Com o mapa acima, 24 pares de arquivo apontam para um módulo que não podem usar. Destes, 21 apontam para um módulo que vem depois, e por isso podem formar ciclo. Os outros três são `intake` com `proof`, `notify` com `stats` e `cli` com `roles`. Com as mudanças abaixo e a parte 12, nenhum sobra. Todo o resto só muda de caminho.

| Hoje | O que muda | Parte |
| --- | --- | --- |
| `sandbox`, `worktree` e `intake` usam `PROOF_DIR` de `proof`; `rules` usa `shorten` de `proof` | `PROOF_DIR` vai para `system/paths.ts`. `shorten`, `CUT`, `normalize`, `joinSome`, `shortId`, `sha256` e o tipo `Language` vão para `system/text.ts` | 3 |
| `state` usa tipos de `proof`, `findings`, `habits`, `rules` e `pull-text`; `journal`, de `proof` e `habits` | o que se grava numa execução é da execução. Os tipos dos resultados e `itemsBy` vão para `run/results.ts`, e a prova passa a importá-los dali | 4 |
| `repository` e `short-path` usam a marcação de mudança delicada, de `delivery`; `proving` usa `shortName`; `habits` usa o tipo `Promised` | a marcação vai para `repository/attention.ts`; `shortName` e `branchName`, para `branch`; `plannedBranch`, para `ticket/planned.ts`. `deliveryLanguage` declara só os dois campos que lê | 5 |
| `dependency` usa `checkTicket` de `intake`; `overlap` usa o tipo `Request` | a conferência do ticket sai de `intake` para `ticket/check.ts`. `overlap` declara só os campos que lê | 6 |
| `dependency` usa `notify`; `prover` usa `openLog` de `commands`; `launch` usa o tipo `RunDir` | o envio do aviso fica em `notify`, que vai para `system`. O motivo dele vai para `conductor/notice.ts`. `openLog` vai para `system/log.ts`. `launch` recebe a pasta. `isExample`, de `stats`, vai para `store` | 7 |
| `claude` usa de `draft` os formatos da resposta | os formatos e a leitura deles vão para `agent/answers.ts` | 8 |
| `board-feed` usa cinco funções de `report` | elas vão para `evaluation/figures.ts`, e o tipo do gasto vai junto | 9 |
| `cli` usa `saveRoles`, de `roles`. Não forma ciclo, mas o terminal não pode usar o agente | começar uma execução vai para `control`, que pode | 12 |

Restam ciclos só de tipo entre arquivos do mesmo módulo: `journal`, `runtime` e `state`; `store` e `versions`; `habits` e `template`. A issue pede que não haja entre módulos, e um arquivo pode conhecer o vizinho.

### O que depende do caminho

| O que | Como continua funcionando |
| --- | --- |
| `app/src/main.ts` abre `../../src/board-feed.ts` | o arquivo não sai do lugar. O mesmo vale para `app/tests/window.ts` e `app/README.md` |
| `app/` importa tipos de `src/board.ts`, em 8 arquivos | passam a importar de `src/board/index.ts`, na parte 22. O import de tipo some na execução, e a janela aberta não percebe |
| `src/launch.ts` acha o `watch.sh`, e o `watch.sh` acha os vizinhos | `system/paths.ts` diz onde fica o `watch.sh`; ele, o condutor e o `after-crash.ts` continuam na mesma pasta |
| `src/sandbox.ts` monta `relay.ts` e `bridge.ts`; `src/roles.ts` lê `roles/`; `src/configured.ts` lê `examples/entrega` | os caminhos passam a sair de `system/paths.ts`. As pastas `roles/` e `examples/` não mudam |
| `examples/*/testar.sh` e o `bin` chamam `src/cli.ts` | nada muda |
| `tests/deadlines.test.ts` lista linhas de testes, e uma delas cita `src/cli.ts` numa sabotagem | a linha muda com a sabotagem, que segue o `takeOver`: nas partes 12 e 20 |
| `tests/app-boundary.test.ts` exige achar `src/state.ts` entre os imports | passa a exigir `src/run/state.ts`, na parte 15. A regra do aplicativo não muda |
| `tests/sabotage/list.ts` tem 98 alterações em arquivos de `src/` | o campo `file` muda com o arquivo. O texto a trocar e o teste que o pega ficam iguais. A lista de sabotagens já reprova uma que não acha o trecho |
| `tests/board-feed.test.ts`, `tests/busy-leftovers.test.ts`, `tests/copies-at-once.test.ts` e `tests/notice-ending.test.ts` montam o caminho de um arquivo em texto | os três primeiros mudam nas partes 15 e 16, e o último na 14. O `typecheck` não os pega: eles entram à mão na lista de testes ligados |
| `tests/dependency.test.ts` aponta para `src/conductor.ts` | nada muda: é uma porta do programa |
| `tests/crash-window.test.ts` copia `src/` e troca o condutor por um programa em texto, que importa `./runner.ts` | **o caso perigoso.** Com o `runner` movido, esse programa morre ao abrir, e o teste passa sem provar nada. A parte 14 corrige o caminho e segue o critério 26 |
| `tests/a11-owner.test.ts` copia `src/` inteira e abre `src/cli.ts` | continua: é uma porta do programa |
| `tests/revisor/lista.ts`, `tests/revisor/defeitos/` e `tests/revisor/entregas/` citam `src/…` | **não mudam**: são caminhos dentro de entregas antigas, montadas no commit de partida delas. Os scripts de `tests/revisor/` que importam o motor de hoje mudam como os outros testes |
| `tests/tempos/tempos.json` | não muda: usa o nome do teste, e nenhum arquivo de teste muda de nome |
| Os comandos da documentação e do `AGENTS.md` | nenhum comando muda. `git grep -l "/<arquivo>.ts'"` continua achando os testes ligados, porque os testes importam o arquivo, e não a porta |
| Specs, revisões e `docs/criterios*.md` já escritos | ficam como estão, porque dizem onde a coisa estava naquele dia |
| Execução criada antes | nada do que se grava em `~/.local/state/ovenbird` tem caminho de `src/`. As instruções dos papéis são copiadas para a execução quando ela começa |
| Execução em andamento durante a troca | o condutor carrega todo o código ao abrir. Depois, só abre `relay.ts` ou `bridge.ts`, e o vigia só abre `after-crash.ts`. Os três ficam no lugar |
| Leitor do quadro aberto antes | ao ver um evento que não conhece, recomeça por `process.argv[1]`, que é `src/board-feed.ts` |

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | none - nenhum termo muda de sentido |
| stored data | nothing to migrate - nenhum evento, arquivo ou campo muda |
| readers | none - ninguém passa a ver dado novo |
| shared code | `checkRuntime` passa a receber os programas aceitos - callers (`grep -rn "checkRuntime("`): `src/intake.ts`, `src/figures.ts`, `tests/c2-suggest.test.ts`, `tests/c4-setup.test.ts`, `tests/c5-ticket.test.ts` (criterion 17) |
| shared code | `launchConductor` passa a receber a pasta, e não o `RunDir` - callers: `src/cli.ts` (criterion 14) |
| shared code | as declarações da tabela de imports mudam de arquivo, com o mesmo nome e o mesmo corpo - callers: contados por parte em [Parts](#parts) (criterion 24) |

Data: none - só o lugar do código muda.

States: none - nada passa por estados novos.

## Parts

Cada parte é um ticket e um PR, e deixa a `main` verde. "Muda dependência" é a que decide algo. "Mecânica" é a que só troca caminhos.

Os números foram contados em `f708152`: arquivos de `src/` de fora que mudam de import, testes que mudam de import e alterações de `tests/sabotage/list.ts` que mudam de arquivo. Eles crescem um pouco a cada feature que entrar antes.

| Parte | O que muda | `src/` | Testes | Sabotagens | Depende de | Tipo |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | `tests/modules.test.ts`, com o mapa, as dependências permitidas e as 24 exceções; a regra no `AGENTS.md` | 0 | 0 | 0 | nenhuma | só teste |
| 2 | três execuções gravadas pelo motor de hoje, e o teste que as lê, responde e retoma | 0 | 0 | 0 | nenhuma | só teste |
| 3 | `text.ts` e `paths.ts` novos; tira 4 exceções | 24 | 7 | 0 | 1, 2 | muda dependência |
| 4 | `results.ts` novo; tira 7 | 18 | 5 | 0 | 3 | muda dependência |
| 5 | `attention.ts` e `planned.ts` novos; nomes de branch em `branch.ts`; tira 4 | 14 | 5 | 4 | 4 | muda dependência |
| 6 | `check.ts` novo; tira 2 | 4 | 1 | 1 | 5 | muda dependência |
| 7 | `log.ts` e `notice.ts` novos; tira 4 | 8 | 2 | 2 | 3 | muda dependência |
| 8 | `answers.ts` novo; tira 1 | 3 | 1 | 0 | 1, 2 | muda dependência |
| 9 | `figures.ts` novo; tira 1 | 3 | 0 | 0 | 1, 2 | muda dependência |
| 10 | `machine.ts` novo, com a conferência da caixa; a espera pela trava das cópias vai para `lock`; todo caminho em `paths.ts` | 12 | 1 | 0 | 3, 7 | muda dependência |
| 11 | `claude-box.ts` novo: a caixa, o login e o nome do programa ficam com o agente | 8 | 4 | 0 | 9, 10 | muda dependência |
| 12 | `control.ts` novo: começar, retomar, cancelar e provar de novo; tira a última exceção | 1 | 0 | 4, com a 13 | 9 | muda dependência |
| 13 | `control.ts`: responder, avaliar e publicar | 1 | 0 | 4, com a 12 | 12 | muda dependência |
| 14 | mover `system`, e uma sabotagem nova para o critério 26 | 47 | 15 | 8 | 3 a 13 | mecânica |
| 15 | mover `run` | 45 | 41 | 10 | 14 | mecânica |
| 16 | mover `repository` e `ticket` | 34 | 21 | 21 | 15 | mecânica |
| 17 | mover `proof` e `delivery` | 23 | 18 | 30 | 16 | mecânica |
| 18 | mover `parallel` e `evaluation` | 10 | 9 | 0 | 17 | mecânica |
| 19 | mover `agent` | 6 | 13 | 9 | 18 | mecânica |
| 20 | mover `preparation` e `control` | 5 | 3 | 14 | 19 | mecânica |
| 21 | mover `conductor`, e deixar as duas portas dele | 1 | 3 | 4 | 20 | mecânica, menos as portas |
| 22 | mover `board` e `window`, e deixar as portas deles; 8 arquivos de `app/` mudam de import | 0 | 3 | 0 | 21 | mecânica, menos a porta |
| 23 | mover `terminal`, e deixar a porta dele; `docs/arquivos.md` e `AGENTS.md`; o mapa do teste fica só com as pastas | 1 | 0 | 2 | 22 | mecânica, menos a porta |

- **Até a parte 13, os arquivos ficam direto em `src/`.** Um arquivo novo já nasce com o nome que terá no módulo. Assim o ciclo some, na parte 9, antes de qualquer pasta existir, e quem parar no meio já tem o ganho.
- **As partes 3 a 9 mudam uma declaração de arquivo sem mudar o corpo dela.** As exceções são as que dizem "declara só os campos que lê".
- **As partes de mover não têm caso novo a provar.** O que as prova é o `typecheck`, a suíte e o teste dos limites. Um script temporário troca os caminhos, e ele não entra no repositório.
- **Cada parte de mover atualiza as linhas de `docs/arquivos.md`** dos arquivos que move.

### As outras frentes

Visto em 2026-12-30, em `f708152`. Uma parte só começa se nenhuma execução nem PR aberto mexe nos arquivos dela (critério 25).

| Frente | Arquivos | Partes que batem | Ordem |
| --- | --- | --- | --- |
| 30, plano mais barato | `agent`, `claude`, `prompt` | 8, 11, 19 | o PR 183 já entrou, e esta spec parte dele. Nada a esperar |
| 168, entrega empilhada (execução `azgh22`, à espera de uma resposta) | `adjusted` | 3, 5, 18 | ela primeiro |
| 67, execução viva vista de uma caixa (execução `gqcw23`, em andamento) | `lock`, `store` | 7, 10, 14, 15 | ela primeiro |
| `ihd3xr`, parada no limite de custo | `after-crash`, `after`, `cli`, `conductor`, `intake`, `journal`, `notify`, `report`, `state`, `store`, `times` | 3 a 7, 9, 10, 12 a 23 | decidir antes: retomar ou cancelar |
| `wogvyb`, parada no limite de custo | `agent`, `conductor`, `drafting`, `lock`, `report`, `slots`, `times` | 3 a 5, 7, 8, 10, 12, 14 a 23 | decidir antes: retomar ou cancelar |
| 65 e 68, `--seen` e `--said` | `cli`, e o evento da resposta | 4, 13 | as duas antes da 13, que muda o mesmo trecho de lugar |
| 66, `status --json` | `report` | 9 | tanto faz qual vai antes, mas uma por vez |
| 69, a instrução para o agente | `skills/`, nova | nenhuma | livre |
| 70 | nenhum | nenhuma | já fechada |
| 114, limite opcional | `runtime`, e quem usa os limites | 11, 15 | a 114 antes da 11 |
| 171, opencode | `runtime`, `claude`, `sandbox`, `preflight` | 11, 19 | a 11 antes: ela abre o lugar do segundo programa. Sem ela, a 171 espalharia o segundo nome pelos mesmos cinco arquivos |
| 115, 116, 119 a 121, a onda | código novo, e `cli`, `conductor`, `state` | 12, 13 | as partes 12 e 13 antes da 115, que precisa começar e responder execuções sem o terminal. O código dela já nasce num módulo próprio, `src/wave/`, acima de `control` |
| 117 e 118, auditor e tickets da onda | `agent`, `roles`, `drafting` | 19, 20 | vêm depois da 115. Se já tiverem começado, as partes 19 e 20 esperam |
| telas | `app/` | 22 | o PR 184, o último da fatia, já entrou. Nada a esperar |

A ordem recomendada:

1. Já: partes 1 e 2, que não mexem em `src/`. A partir da 1, todo arquivo novo em `src/` precisa dizer o módulo.
2. Decidir as execuções paradas `ihd3xr` e `wogvyb`. As issues que elas atendiam já foram fechadas por outras entregas, então a recomendação é cancelar as duas. O `cancel` guarda a mudança em `changes.patch`.
3. Partes 8 e 9, que não batem com as execuções em andamento.
4. Quando a 168 e a 67 entrarem: 3 a 7 e 10. As issues 65, 66 e 68 andam no meio, uma por vez com a parte que bate.
5. A 114, depois a parte 11, depois a 171.
6. Partes 12 e 13, antes da 115.
7. Partes 14 a 23, seguidas, numa janela sem execução mexendo no motor. O melhor momento é entre a 114 e a 115. São 10 PRs mecânicos, e quanto mais tempo entre eles, mais branch para atualizar.

## Surface

None - nenhum comando, opção, texto ou formato de saída muda

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Os nove caminhos que não saem de `src/` | `src/cli.ts`, `src/conductor.ts`, `src/after-crash.ts`, `src/board-feed.ts`, `src/run-feed.ts`, `src/run-order.ts`, `src/relay.ts`, `src/bridge.ts`, `src/watch.sh`; nenhum outro arquivo fica direto ali | mover também estes, com o caminho novo em quem os abre: um condutor, um vigia ou um leitor aberto antes procuraria o caminho antigo, e a execução quebraria |
| 2. Um módulo só é visto pela porta | `src/<módulo>/index.ts`, com `export { a, type A } from './a.ts'` e nome por nome, sem `export *` | uma pasta por módulo sem porta: qualquer arquivo de dentro viraria contrato, que é o problema de hoje. Um pacote por módulo, com `workspaces`: `tests/app-boundary.test.ts` proíbe, e o motor não tem build |
| 3. O que cada módulo pode usar é uma lista fechada | em `tests/modules.test.ts`: `{ name: 'ticket', uses: ['system', 'run', 'repository'] }` | uma biblioteca que vigia imports: a issue a deixa fora, e o teste do aplicativo já lê imports em 10 linhas |

- Nothing else in this change is hard to reverse

As três valem para as próximas features. Elas entram em `.specs/STATE.md` como AD-010, na parte 1.

## Criteria

### S1: um teste acusa quem fura o limite (P1)

Quem importa o que não pode vê o teste cair, com o arquivo e o que fazer. É a parte 1.

**Acceptance Criteria**

1. IF um arquivo de um módulo importa um módulo que não está na lista dele THEN `tests/modules.test.ts` SHALL falhar com `<arquivo> importa <arquivo>: <módulo> não pode usar <módulo>`
   - vale para `import`, `import type`, `import { type A }`, `export … from`, `import()` e `import` só pelo efeito, também quando ocupam várias linhas
   - `src/state.ts` com `import type { Proof } from './proof.ts'`, fora das exceções → falha; `src/proof.ts` com `import type { Side } from './flow.ts'` → passa
   - `import()` com um caminho que não é texto fixo → falha com `<arquivo> tem um import() com caminho que não é texto fixo`, porque o teste não sabe para onde ele vai
   - texto com `${}`, texto somado a outro e comentário antes do caminho também contam como não fixos
2. IF um arquivo importa outro módulo, já numa pasta, sem ser pela porta THEN o teste SHALL falhar com `<arquivo> importa <arquivo>: use src/<módulo>/index.ts`
   - vale para `src/` e para `app/`; um teste de `tests/` pode importar um arquivo de dentro, e um de `app/tests/` segue a regra de `app/`
   - dentro do módulo, um arquivo importa o vizinho direto; um arquivo da pasta que importa a própria porta → falha com `<arquivo> importa a porta do próprio módulo: importe o arquivo direto`
   - um arquivo direto em `src/` pode importar a porta do próprio módulo: é o que as portas do programa vão fazer
   - se o módulo importado nem está na lista, só a frase do critério 1 aparece
3. The teste SHALL comparar os pares fora da regra com a lista de exceções, que começa com 24 linhas, e falhar com a exceção que falta e com a que não acontece mais
   - a que falta sai com a frase do critério 1; a que não acontece mais, com `<arquivo> não importa mais <arquivo>: tire a exceção de tests/modules.test.ts`
   - até a parte 7 dividir `notify`, ele conta inteiro em `conductor`, porque hoje também escreve o motivo do aviso; cada parte que tira exceções baixa junto o limite do teste
4. IF um arquivo de `src/` não tem módulo, ou uma pasta de `src/` não está na lista THEN o teste SHALL falhar com `diga o módulo de <caminho> em tests/modules.test.ts`
   - o caminho de uma pasta sai sem barra no fim, como `src/nova`
5. IF a lista permite um módulo que vem depois THEN o teste SHALL falhar com `<módulo> não pode usar <módulo>, que vem depois dele`, e por isso a lista nunca tem ciclo
6. The `AGENTS.md` SHALL trazer a regra dos módulos, e que uma exceção nova pede o sim do dono do projeto, com o motivo: em 30/12/2026, 16 dos 70 arquivos formavam um ciclo só, e nenhum teste mostrava

### S2: uma execução de antes continua valendo (P1)

A pessoa atualiza o Ovenbird e não perde nenhum trabalho. É a parte 2, e vale em todas as seguintes.

**Acceptance Criteria**

7. WHEN `status`, `status --json`, `pending --json` e o leitor do quadro leem as três execuções gravadas por `f708152` THEN the system SHALL mostrar o mesmo que o motor de `f708152` mostrou, guardado com elas
   - as três: uma espera a aprovação do ticket, uma parou por queda e uma foi entregue
   - só o tempo que passou, as datas e as pastas da máquina são trocados antes de comparar: o teste leva a última escrita para dois dias atrás, porque o quadro muda com a idade da execução
8. WHEN a pessoa responde `approved` à que espera THEN the system SHALL seguir até `delivered`
   - o projeto dela é recriado pelo teste, com autor e data fixos, para o commit de partida ser o gravado
9. WHEN a pessoa dá `resume` na que parou por queda THEN the system SHALL retomar do passo gravado e terminar
   - o fluxo dela só tem scripts, sem cópia do projeto
10. The pasta `src/` SHALL ter, em qualquer parte, os nove arquivos da porta 1
11. WHILE uma execução está em andamento, WHEN todos os outros arquivos do motor somem do disco THEN o condutor já aberto SHALL rodar os passos que faltam, até um passo de agente que usa a ferramenta de comando
    - o teste usa uma cópia do motor, e nunca a pasta do repositório
12. WHEN o leitor aberto vê um evento que não conhece THEN ele SHALL recomeçar por `src/board-feed.ts`, sem fechar a entrada nem a saída
    - já provado em `tests/board-feed.test.ts`; o teste continua com o caminho novo do `journal.ts`

### S3: nenhum ciclo entre módulos (P1)

Partes 3 a 9. Quem abre `src/state.ts` não precisa mais ler a prova nem a entrega.

**Acceptance Criteria**

13. WHEN as partes 3 a 9 entram THEN a lista de exceções SHALL ter só `cli` com `roles`, que não aponta para um módulo seguinte, e a parte 12 SHALL esvaziá-la
    - em qualquer ordem, as partes 3 a 9 tiram 4, 7, 4, 2, 4, 1 e 1 linhas; sobra 1 das 24

### S4: o sistema operacional num módulo só (P1)

Parte 10. Quem for atender o Windows, na issue 17, sabe onde mexer.

**Acceptance Criteria**

14. The `tests/modules.test.ts` SHALL falhar se uma linha de código fora de `system` trouxer `'bwrap'`, `'flock'`, `'notify-send'`, `process.kill` ou `/proc/`, ou abrir um `sh` fora da caixa
    - `src/watch.sh` é a exceção: encerra o próprio grupo de processos, e é porta do programa
    - o `bash` que o agente usa roda dentro da caixa, e não conta
15. The teste SHALL falhar se `import.meta.dirname`, `process.execPath` ou `os.homedir()` aparecer fora de `system/paths.ts`
    - a pasta pessoal é lida a cada chamada, e não ao carregar o arquivo, porque os testes a trocam

### S5: só o agente conhece o fornecedor (P1)

Parte 11. Um segundo programa entra mexendo num módulo.

**Acceptance Criteria**

16. The `tests/modules.test.ts` SHALL falhar se uma linha de código fora de `agent` trouxer `claude`, em qualquer caixa, menos as da lista de exceções dele
    - ficam na lista: `claude.json`, o arquivo que a pessoa edita; e `claude.md` e `.claude`, nomes de arquivos do repositório dela
17. IF o `claude.json` traz um `program` que o papel não aceita THEN the system SHALL recusar com o texto de hoje: `só pode ser "claude-code"`, ou `só pode ser "claude-code" ou "opencode"` no `implementer`

### S6: o motor sem o terminal (P1)

Partes 12 e 13. Outro programa começa e responde uma execução.

**Acceptance Criteria**

18. WHEN um programa importa as portas dos módulos, menos `terminal`, e começa uma execução, responde e a acompanha até `delivered` THEN the system SHALL não escrever nada na saída nem no erro dele
19. IF o pedido é recusado THEN `control` SHALL lançar `Refused` com o mesmo texto que o comando mostra hoje, e quem chamou decide o que fazer com ele
20. The comandos `run`, `answer`, `resume`, `cancel`, `reprove`, `review` e `publish` SHALL manter a saída, o erro e o código de saída de hoje
    - o `publish` continua mostrando cada linha na hora em que ela acontece, porque enviar demora
    - sem destino, o `publish` não envia nada, e as linhas dele saem juntas no fim, desde a parte 13
    - uma exceção, na parte 12: depois de `não consegui iniciar o condutor`, some o rastro de um evento de erro que ninguém ouvia, e que derrubaria o programa que chamou
    - a hora do pedido vai como argumento, `askedAt`: num programa que fica aberto, a hora em que o processo nasceu faria todo pedido parecer atrasado
    - `control` nunca deixa a trava da execução aberta em quem o chamou, nem quando falha

### S7: cada arquivo na pasta do seu módulo (P1)

Partes 14 a 23.

**Acceptance Criteria**

21. WHEN a parte 23 entra THEN `src/` SHALL ter só os nove arquivos da porta 1 e as 15 pastas, e o teste SHALL falhar com qualquer outro arquivo ali
22. The nove portas do programa SHALL importar só a porta do módulo que a tabela diz, e `src/relay.ts` e `src/bridge.ts` SHALL não importar nada do motor
23. The tabela de `docs/arquivos.md`, "Onde fica cada coisa", SHALL mostrar os 15 módulos, na ordem, com o que cada um faz e o que pode usar, e os arquivos de cada um; e o `AGENTS.md` SHALL citar os arquivos pelo caminho novo

### Valem em todas as partes

24. The suíte SHALL passar no CI com o total de antes mais os testes novos, e o diff dos testes que já existem SHALL ter só caminho de import, caminho de arquivo em texto e o argumento novo de `checkRuntime`
    - na parte 14 muda também a busca de `tests/run-feed.test.ts` que prova que o leitor do painel não alcança o que grava: pela porta de um módulo, ela segue só os nomes importados, porque a porta repassa também o que o leitor não usa
    - nas partes de mover, uma busca que confere um import pelo texto passa a procurar a porta do módulo
    - na parte 12 muda também o texto que a sabotagem `fluxo-7` procura, com `askedAt` no lugar de `calledAt()`, e a cópia dele em `tests/deadlines.test.ts`
25. IF uma execução que ainda não terminou, um PR aberto ou uma entrega ainda não juntada muda um arquivo da parte THEN a parte SHALL esperar
    - `waiting` e `failed` contam: a pessoa pode retomar a execução depois, e ela partiria do código antigo
    - uma execução abandonada não segura a fila para sempre: quem começa a parte pergunta ao dono do projeto se a cancela
    - quem começa a parte confere com `ovenbird status` e `gh pr list`, e diz no PR o que viu. Não há trava para isto
26. WHEN `after-crash.ts` deixa de encerrar os processos largados e o `watch.sh` deixa de encerrar o grupo THEN o teste "6, 26", de `tests/crash-window.test.ts`, SHALL falhar
    - é uma sabotagem nova em `tests/sabotage/list.ts`, com as duas alterações
    - o condutor de mentira grava um arquivo depois de importar o `runner`, e o teste falha se ele não aparecer

## Out of scope

- Funcionalidade nova, e atender o Windows - a issue os deixa fora; a parte 10 só junta o que depende do sistema
- O segundo programa de agente - é a issue 171; a parte 11 só tira o nome do primeiro dos outros módulos
- Uma biblioteca que vigia imports, build ou dependência em execução no motor - a issue e o `AGENTS.md` os proíbem
- Organizar `app/` e `tests/` em módulos - a issue trata do motor
- Diminuir as portas - `run` começa com cerca de 150 nomes, porque quase tudo usa o estado e o fluxo. Diminuir é trabalho de cada módulo, depois
- Dividir arquivos grandes, como `state` e `board` - não muda o limite entre módulos

## Assumptions

Nenhum ponto abaixo é decisão de produto difícil de desfazer. Todos estão decididos, com o motivo, e podem ser trocados num PR comum. As portas 1 a 3 são as que custam mais a voltar, e estão em [Landing](#landing).

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| O que nunca pode acontecer | a lista de [Must never](#must-never) | sai dos critérios 4 e 5 da issue e do que está em andamento | n |
| Quantos módulos | 14 | com os 8 da issue há ciclo; a proposta dela era "para ser fechada na spec" | n |
| Idioma das pastas | inglês | os arquivos e as declarações já são em inglês | n |
| Onde ficam os tipos dos resultados da prova | em `run`, e não em `proof` | eles são o que se grava na execução, e o estado precisa lê-los sem conhecer quem os produz | n |
| Os testes importam o arquivo de dentro, e não a porta | sim | o critério 4 da issue só deixa mudar o caminho, e a busca por testes ligados do `AGENTS.md` depende disso | n |
| O ciclo some antes de mover | sim | mover primeiro pediria portas com ciclo, e uma porta com ciclo na execução pode quebrar ao carregar | n |
| Mover um módulo grande num PR só | sim, até `run`, com 45 arquivos de `src/` e 41 testes | dividir criaria um módulo meio na pasta, com duas regras ao mesmo tempo | n |
| Quem constrói as partes de mover | uma sessão com um script temporário, e não uma execução do Ovenbird | não há caso que falhe no código de hoje, e o Ovenbird exige um | n |
| Parar depois da parte 13, se a fila apertar | aceitável | o ciclo, o sistema e o fornecedor já estarão resolvidos; faltam os critérios 1 e 10 da issue, que são as pastas | n |

**Open questions:** (open) as nove linhas `n` acima, com o padrão como recomendação: o que nunca pode acontecer, quantos módulos, idioma das pastas, onde ficam os tipos dos resultados, os testes importam o arquivo de dentro, o ciclo some antes de mover, mover um módulo grande num PR só, quem constrói as partes de mover, e parar depois da parte 13. Nenhuma impede a construção. São decisões reversíveis, registradas como o `AGENTS.md` pede; o dono do projeto aprovou a spec sem confirmá-las uma a uma.

## Answers

O dono do projeto aprovou a spec inteira em 2026-12-30, num cartão, sem responder ponto a ponto.

## Differences from the source

None - o pedido não traz tela nem desenho a seguir

## Sources

- [Issue 76](https://github.com/mrpaiva/ovenbird/issues/76), lida em 2026-12-30 - binding - o problema, os 10 critérios e o que fica fora
- Pedido da conversa do projeto, 2026-12-30 - binding - o que esta spec precisa trazer, e que nenhum arquivo se move agora
- Issues 17, 30, 65 a 70, 114 a 121, 168 e 171, lidas em 2026-12-30 - binding - a ordem com as outras frentes
- [AGENTS.md](../../../AGENTS.md), [README](../../../README.md), `src/`, `app/` e `tests/` em `f708152` - binding - o que já existe
