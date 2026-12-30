# Os critérios da fatia Paralelo

Estão aqui também os critérios 1 a 5 da [issue 46](https://github.com/mrpaiva/ovenbird/issues/46), na seção `Issue 46`, no que toca o ticket: uma execução que depende de outra espera por ela. Os critérios 1 a 4 da segunda parte, quando a espera precisa da pessoa, estão na seção `Issue 46: quando a espera precisa da pessoa`. A prova são os casos de `.ovenbird/`, e os testes com `node --test tests/dependency.test.ts`. Os critérios 1 e 2 da [issue 47](https://github.com/mrpaiva/ovenbird/issues/47), a espera apontada por um agente, estão na seção `Issue 47: a espera apontada por um agente`. Os critérios 1 a 3 da terceira parte da mesma issue, em que um agente aponta de qual execução depende, estão na seção `Issue 47: um agente aponta de qual execução depende`. O critério 1 da quarta parte, a lista das outras execuções que os agentes recebem, está na seção `Issue 47: os agentes recebem a lista das outras execuções`. Os critérios 1 a 5 da segunda parte da mesma issue, o trabalho que recomeça quando a espera acaba, estão na seção `Issue 47: o trabalho recomeça quando a espera acaba`.

Estão aqui o critério 9, pela [issue 38](https://github.com/mrpaiva/ovenbird/issues/38); os critérios 1, 2, 3, 5, 6, 8 e 21, pela [issue 39](https://github.com/mrpaiva/ovenbird/issues/39), a vez de cada passo; os critérios 1, 3, 4, 6 e 7, pela [issue 40](https://github.com/mrpaiva/ovenbird/issues/40), uma vaga de cada vez e o `ovenbird ticket` na fila; a correção da [issue 50](https://github.com/mrpaiva/ovenbird/issues/50), a limpeza do início que não espera; o critério 14, pela [issue 42](https://github.com/mrpaiva/ovenbird/issues/42), o aviso de quem mexe nos mesmos arquivos; os critérios 15 e 16, pela [issue 43](https://github.com/mrpaiva/ovenbird/issues/43), a prova que ficou velha; as duas partes do critério 22 que a [issue 45](https://github.com/mrpaiva/ovenbird/issues/45) cobre: o `after` do ticket, e o `ovenbird ticket` que o escreve; os critérios 10 a 13, pela [issue 41](https://github.com/mrpaiva/ovenbird/issues/41), o limite do plano que para as outras execuções; e os critérios 3 e 16 a 20, pela [issue 44](https://github.com/mrpaiva/ovenbird/issues/44), provar de novo uma entrega. Para rodar: `node --test tests/copies-at-once.test.ts`, `node --test tests/slots.test.ts`, `node --test tests/busy-leftovers.test.ts`, `node --test tests/overlap.test.ts`, `node --test tests/outdated-proof.test.ts`, `node --test tests/after.test.ts`, `node --test tests/c5-ticket.test.ts`, `node --test tests/one-slot.test.ts`, `node --test tests/plan-limit.test.ts` e `node --test tests/reprove.test.ts`.

Resultado da issue 38, de 2026-12-29, com Node 24.18.0, util-linux 2.41.3 e git 2.53.0, num Linux de mesa. A suíte inteira passou, com 1.142 testes: os 1.131 que já estavam na `main` e 11 da issue 38.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 9 | criar e apagar uma cópia no mesmo repositório é um de cada vez | passou | `copies-at-once.test.ts`: os 11 testes com `issue 38, critério N`, N de 1 a 6 |

Os critérios de S1 (1 a 6) estão nos testes com o número no nome. O critério 1 tem cinco testes: os dois sentidos de espera, com a pasta do git direta e por link, a janela ao apagar, e a trava que não pode ser usada.

## Issue 44: provar de novo uma entrega

Testes desta issue: `node --test tests/reprove.test.ts`, com `issue 44, critério N` no nome. A tabela usa os números do ticket, de 1 a 6.

Resultado de 2026-12-30, com Node 24.18.0, util-linux 2.41.3 e git 2.53.0, num Linux de mesa: os 35 testes passaram. Os dez casos da prova, escritos antes do código, passaram na execução que construiu a issue.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | o `status` e o `publish` dizem `para provar na main de hoje: ovenbird reprove <execução>`, e a linha some se a branch de partida não existe mais | passou | critério 1; caso `oferece` |
| 2 | `reprove` junta, prova de novo, chama o revisor e entrega, sem chamar quem prova, planeja ou implementa enquanto a prova passa; o gasto conta no mesmo limite | passou | critério 2; casos `reabre` e `prova-de-novo` |
| 3 | as recusas de `reprove`, sem gravar evento | passou: uma recusa por teste | critério 3; casos `recusas` e `sem-onde-provar` |
| 4 | `machine.json` inválido recusa `reprove` antes de gravar | passou | critério 4; caso `maquina-invalida` |
| 5 | a entrega nova sai em outra branch, a antiga fica listada, e nenhuma tentativa a toma | passou | critério 5; casos `segunda-entrega` e `avaliacao-nova` |
| 6 | cancelar volta à entrega de antes, com textos, patch, avaliação, PRs e branches, também depois de os textos novos serem gravados; se a queda foi no meio do `cancel`, `resume` recusa e manda terminar o `cancel` | passou | critério 6; casos `abandona` e `de-novo` |

## Issue 41: o limite do plano para todas

Critérios 1 a 7 do ticket, que são os critérios 10 a 13 de `.specs/features/paralelo/plan.md`. A tabela usa os números do ticket.

Resultado de 2026-12-30, com Node 24.18.0, util-linux 2.41.3 e git 2.53.0, num Linux de mesa. `tests/plan-limit.test.ts` tem 26 testes, todos com `issue 41, critério N` no nome, e todos passaram; 8 deles usam o Claude de mentira. `npm run typecheck` passou sem erro. Os três arquivos fixos do `AGENTS.md` passaram, com 17 testes e `skipped 0`, e os testes ligados à mudança também: 638, em 31 arquivos. Das 124 sabotagens, rodaram as 11 que mexem num arquivo de `src/` mudado, e as 11 foram pegas; nenhuma é do código novo. A suíte inteira não rodou no computador: ela roda no CI do PR.

O código foi escrito pelo Ovenbird, na execução `0jhyk4`, cujo revisor achou um defeito, corrigido por ela mesma. Dois testes foram acrescentados à mão depois da entrega: o da espera por uma vaga e o do cancelamento. Os 11 casos do ticket passam na prova do Ovenbird, mas não ficam no repositório.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a primeira que bate no limite pausa as outras da mesma família e do mesmo login, sem gastar; `paid_credits` pausa toda família do login; o `status` mostra a execução e a data | passou; a tela do `status`, sem teste no projeto | `plan-limit.test.ts`: `issue 41, critério 1` (7 testes, 3 com o Claude de mentira, entre eles o de quem espera uma vaga); casos `pausa-igual`, `status-mostra`, `depois-da-fila`, `credito-pago`, `quem-nao-para` |
| 2 | o pedido mínimo deixa de fora os modelos de uma família que se sabe parada | passou | `plan-limit.test.ts`: `issue 41, critério 2`; caso `pedido-minimo` |
| 3 | `paused` grava `model` e, numa pausa por outra execução, `from_run` | passou | `plan-limit.test.ts`: `issue 41, critério 3`, e a sequência do critério 1; casos `pausa-igual` e `credito-pago` |
| 4 | o limite volta com `resets_at` passado, ou com uma resposta da mesma família depois da parada; cancelar quem bateu no limite não muda nada | passou | `plan-limit.test.ts`: `issue 41, critério 4` (11 testes); casos `nao-voltou`, `voltou` |
| 5 | `resume` tenta uma vez, mesmo com o limite parado | passou | `plan-limit.test.ts`: `issue 41, critério 5` (2 testes); caso `retomar` |
| 6 | uma execução ilegível não para as outras | passou | `plan-limit.test.ts`: `issue 41, critério 6`; caso `execucao-estragada` |
| 7 | o aviso do `ovenbird ticket`, antes de tentar | passou | `plan-limit.test.ts`: `issue 41, critério 7` (3 testes); caso `avisa-no-ticket` |

## Issue 40: uma vaga de cada vez, e o ticket na fila

Critérios 1, 3, 4, 6 e 7 de `.specs/features/paralelo/plan.md`. A tabela usa os números do ticket, de 1 a 4.

Resultado de 2026-12-30, com Node 24.18.0, util-linux 2.41.3 e git 2.53.0, num Linux de mesa. A suíte inteira passou, com 1.463 testes: os 1.438 que já estavam na `main` e 25 desta issue, todos com `issue 40, critério N` no nome. `npm run typecheck` passou sem erro, e as 124 sabotagens foram pegas; nenhuma delas é deste código.

O código foi escrito pelo Ovenbird, na execução `wogvyb`, que parou no teto de gasto antes de entregar. Quatro acertos foram feitos à mão: `ovenbird run` recusa começar sem a trava da execução, dois testes novos comparavam a coisa errada, e um teste antigo da fatia Agente falhava às vezes. Os 11 casos do ticket passam na prova do Ovenbird, e também na versão final, mas não ficam no repositório.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | cada chamada de modelo espera uma vaga de agente e a devolve no fim; os programas do revisor ocupam vaga de prova; quem espera uma vaga não ocupa outra | passou | `one-slot.test.ts`: `issue 40, critério 1` (8 testes, entre eles o das duas execuções com revisor e 1 vaga de cada tipo); caso `ticket-segue` |
| 2 | `machine.json` inválido recusa `ovenbird ticket` com 1, antes de gravar ou gastar | passou | `one-slot.test.ts`: `issue 40, critério 2`; caso `ticket-recusa` |
| 3 | `ovenbird ticket` diz a posição uma vez por espera, e sai da fila com Ctrl+C, sem chamar modelo | passou | `one-slot.test.ts`: `issue 40, critério 3` (4 testes, um deles num terminal); casos `ticket-espera` e `ticket-sem-fila` |
| 4 | a fila fica fora do tempo dos passos, do limite dos agentes, do prazo da prova e do teto do `ovenbird ticket`, e aparece separada na linha do total e em `times.queued` | passou | `one-slot.test.ts`: `issue 40, critério 4` (12 testes); casos `ticket-teto`, `tempo-na-fila`, `fila-no-meio`, `fila-cancelada`, `queda-na-fila`, `fila-agora` e `sem-fila` |

## Issue 39: cada passo espera a vez dele

Critérios 1, 2, 3, 5, 6, 8 e 21 de `.specs/features/paralelo/plan.md`. A tabela usa os números do ticket, de 1 a 7.

Resultado de 2026-12-29, com Node 24.18.0, util-linux 2.41.3 e git 2.53.0, num Linux de mesa. A suíte inteira passou, com 1.438 testes: os 1.430 que já estavam na `main` e 8 desta issue, todos com `issue 39, critério N` no nome. `npm run typecheck` passou sem erro, e as 124 sabotagens foram pegas; nenhuma delas é deste código.

Os 14 casos do ticket passam na prova do Ovenbird, com processos de verdade, mas não ficam no repositório. Os testes que faltam no projeto estão na [issue 105](https://github.com/mrpaiva/ovenbird/issues/105).

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | sem vaga livre, o passo espera, na ordem de chegada, e grava `queued` e `slot_granted`; quem não espera não grava nenhum dos dois | passou; a ordem de chegada, sem teste no projeto | `slots.test.ts`: `issue 39, critério 1` (2 testes); casos `prova-espera`, `agente-espera`, `vaga-livre`, `ordem`, `sem-vaga` |
| 2 | `machine.json` troca os totais; sem ele valem 3 e 2; aumentar vale em até 2 s, e diminuir não interrompe ninguém | passou; aumentar e diminuir, sem teste no projeto: diminuir só foi visto na revisão | `slots.test.ts`: `issue 39, critério 2`; casos `totais`, `aumentar` |
| 3 | `machine.json` inválido recusa `run`, `answer` e `resume` com 1, sem gravar nada, e quem está na fila espera o conserto | passou; `answer`, `resume` e o conserto, sem teste no projeto | `slots.test.ts`: `issue 39, critério 3` (2 testes); casos `recusa`, `conserto-na-fila` |
| 4 | a queda do condutor dá a vez a outra execução em até 2 s | passou, sem teste no projeto | caso `queda`; [issue 105](https://github.com/mrpaiva/ovenbird/issues/105) |
| 5 | cancelar uma execução na fila a encerra em até 5 s, sem começar o passo | passou | `slots.test.ts`: `issue 39, critério 5`; caso `cancelar` |
| 6 | uma execução parada à espera da pessoa solta a vaga, e volta para o fim da fila | passou, sem teste no projeto | caso `parada-solta`; [issue 105](https://github.com/mrpaiva/ovenbird/issues/105) |
| 7 | o `status` mostra `running (agent_slot)` ou `running (proof_slot)`, e a linha `esperando:`, com a posição e as vagas ocupadas | passou; a linha `esperando:`, sem teste no projeto | `slots.test.ts`: `issue 39, critério 7` (2 testes); casos `status-agente`, `status-prova` |

## Issue 50: a limpeza do início não espera

Resultado de 2026-12-29, com a mesma máquina. A suíte inteira passou, com 1.181 testes: os 1.166 que já estavam na `main` e 15 desta issue. No código antigo, 7 dos 15 falham, todos pelo comportamento: o do critério 1, cinco do critério 3 e o do critério 4. Os outros 8 protegem o que já funcionava. Os 11 casos do ticket também passaram.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | com a trava de um repositório ocupada, a limpeza deixa as sobras dele, limpa as dos outros e não espera | passou; falhou no código antigo | `busy-leftovers.test.ts`: `issue 50, critério 1`; caso `ocupada` |
| 2 | com a trava livre, a limpeza apaga as sobras, inclusive as de uma vez anterior; com a trava quebrada, não falha | passou | `busy-leftovers.test.ts`: `issue 50, critério 2` (três testes); casos `depois-de-solta` e `livre` |
| 3 | encerrar sem conseguir apagar uma cópia já salva, e sem mais nada a salvar, grava `none`, seja a falha da trava, do git ou do disco; uma cópia que não sai não segura as outras; preparar um passo continua parando | passou; cinco falharam no código antigo | `busy-leftovers.test.ts`: `issue 50, critério 3` (seis testes); casos `nada-a-salvar`, `repositorio-fora` e `versao-antiga` |
| 4 | a mudança levada para uma base nova continua salva, mesmo com a cópia meio apagada | passou; falhou no código antigo | `busy-leftovers.test.ts`: `issue 50, critério 4`; caso `mudanca-levada` |
| 5 | sem mudança salva, encerrar grava `unsaved` e deixa a cópia como está | passou | `busy-leftovers.test.ts`: `issue 50, critério 5` (dois testes); casos `nao-salva-atual` e `nao-salva-antiga` |
| 6 | criar e encerrar esperam a trava ocupada do próprio repositório, como antes | passou | `busy-leftovers.test.ts`: `issue 50, critério 6` (dois testes); casos `propria-espera` e `criar-espera` |

## Issue 42: o aviso de quem mexe nos mesmos arquivos

Resultado de 2026-12-29, com git 2.53.0, num Linux de mesa. A suíte inteira passou, com 1.366 testes: os 1.345 que já estavam na `main` e 21 desta issue, todos com `issue 42, critério N` no nome. `npm run typecheck` passou sem erro.

Os 12 casos do ticket também rodaram com `node .ovenbird/casos.mjs <caso>`, e cada resposta bateu com a esperada, byte a byte.

O tempo, nas medidas da revisão: com 40 entregas, o `check` levou de 3 a 6 s, contra 0,2 a 0,3 s sem o aviso. O do `status` não mudou.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | cada execução não encerrada que prevê um arquivo em comum avisa, antes de gastar | passou | `overlap.test.ts`: `issue 42, critério 1` (dois testes); casos `nao-encerradas` e sem aprovação no fluxo |
| 2 | uma entrega ainda não juntada que mudou um arquivo previsto avisa | passou | `overlap.test.ts`: `issue 42, critério 2` (um teste); caso `entrega` |
| 3 | até 3 arquivos em comum, na ordem do ticket, e o resto contado | passou | `overlap.test.ts`: `issue 42, critério 3` (dois testes); caso `quantos-arquivos`, e as listas exatas de 3 e de 4 |
| 4 | execução ou ticket sem `## Scope` avisa que falta; um `## Scope` que não passa conta como falta | passou | `overlap.test.ts`: `issue 42, critério 4` (dois testes); caso `sem-scope` |
| 5 | juntada pelo commit, pela linha da execução, pela mesma mudança ou por juntar de novo sem mudança; a branch de partida conta | passou | `overlap.test.ts`: `issue 42, critério 5` (três testes); casos `juntadas`, `outra-branch`, `base-ja-tem` |
| 6 | recusada, branch apagada e fluxo sem entrega ficam de fora; entrega já no commit de partida não avisa | passou | `overlap.test.ts`: `issue 42, critério 6` (dois testes); caso `fora-da-conta` |
| 7 | o mesmo repositório é a mesma pasta do git ou o mesmo `origin` no GitHub; um git que recusa `--attr-source` ainda reconhece a entrega | passou | `overlap.test.ts`: `issue 42, critério 7` (três testes); caso `mesmo-repositorio` |
| 8 | repositório que não existe mais, arquivo ilegível ou cópia alterada avisa e segue; nenhuma pasta temporária sobra | passou | `overlap.test.ts`: `issue 42, critério 8` (três testes); casos `nao-da-para-ler` |
| 9 | só aviso: a execução começa igual, nada é gravado, e as entregas custam um `for-each-ref` só | passou | `overlap.test.ts`: `issue 42, critério 9` (três testes); casos `run-comeca`, `so-le` |

## Issue 43: a prova que ficou velha

Resultado de 2026-12-29, com git 2.53.0, num Linux de mesa. A suíte inteira passou, com 1.382 testes: os 1.366 que já estavam na `main` e 16 desta issue, todos com `issue 43, critério N` no nome, ou `issue 43, falhas`. `npm run typecheck` passou sem erro. Os 12 casos do ticket rodaram com `node .ovenbird/caso.mjs <caso>`, e cada resposta bateu com a esperada.

O tempo, em execuções de verdade, com 22 entregas no computador: o `status` foi de 0,2 para 0,5 s, e o `status <execução>`, de 0,2 para até 1,1 s. Com 40 entregas, em repositórios de teste, o `status` levou de 0,3 a 6 s, e o `status <execução>`, de 3 a 7 s.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a entrega que se cruza aparece com os arquivos em comum, até 3 e o resto contado; vale no `status` e no `publish` | passou | `outdated-proof.test.ts`: `issue 43, critério 1` (quatro testes); casos `cruzadas`, `muitos-arquivos` |
| 2 | recusada, branch apagada e já juntada não contam; o mesmo `origin` conta como o mesmo repositório | passou | `outdated-proof.test.ts`: `issue 43, critério 2` (dois testes); casos `fora-da-conta`, `outro-clone` |
| 3 | com commit além do provado, a linha termina com o comando para apagar a branch | passou | `outdated-proof.test.ts`: `issue 43, critério 3`; caso `com-outros-commits` |
| 4 | a base que andou diz quantos commits e quais arquivos mexeu; o `publish` mostra a linha antes do envio | passou | `outdated-proof.test.ts`: `issue 43, critério 4` (três testes); casos `andou`, `ao-enviar` |
| 5 | base reescrita, ou branch de partida que sumiu, diz isso no `status`, no `publish` e na lista | passou | `outdated-proof.test.ts`: `issue 43, critério 5` (dois testes); casos `reescrita`, `branch-de-partida-sumiu` |
| 6 | a lista sem execução tem uma linha por entrega cuja base andou | passou | `outdated-proof.test.ts`: `issue 43, critério 6`; caso `lista` |
| 7 | a branch comparada é a deste computador, não a cópia do remoto | passou | `outdated-proof.test.ts`: `issue 43, critério 7`; caso `so-esta-aqui` |
| 8 | entrega já juntada não mostra nenhuma destas linhas | passou | `outdated-proof.test.ts`: `issue 43, critério 8`; caso `ja-juntada` |

Não há teste ainda para: `from` igual a `refs/remotes/origin/main`, caminho de repositório com espaço, entrega sem `from`, a lista de 3 e 4 arquivos fora de `status`, o `status --json` sem as linhas novas, a linha `não deu para comparar com a entrega da execução <id>`, e o git espião que conta os comandos. Está na [issue 88](https://github.com/mrpaiva/ovenbird/issues/88).

## Issue 45: o ticket diz de que depende

Primeira parte do critério 22, em `.specs/features/paralelo/plan.md`.

Resultado de 2026-12-29, com Node 24.18.0, util-linux 2.41.3 e git 2.53.0, num Linux de mesa. A suíte inteira passou, com 1.421 testes: os 1.382 que já estavam na `main` e 39 desta issue, todos com `issue 45, critério N` no nome. `npm run typecheck` passou sem erro, e as 124 sabotagens foram pegas; nenhuma delas é do código desta issue.

Os 10 casos do ticket passam na prova do Ovenbird, e estão também entre os testes de comando. Depois da entrega, a revisão achou três defeitos, corrigidos à mão antes do PR, com 8 testes: uma dependência já juntada que sumia quando o clone dela era apagado, um `after` escrito de outro jeito que passava sem aviso, e o nome da branch de partida que ia sem limpeza para a tela.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | o ticket aponta de que depende, e a linha de cada item, na ordem do ticket | passou | `after.test.ts`: `issue 45, critério 1` (em-que-pe; um item repetido; entrega de outro clone; o nome da branch de partida vai limpo para a tela) |
| 2 | juntada pela branch de partida | passou | `issue 45, critério 2` (ja-na-main; entrega recusada e branch apagada, já juntadas; a pasta do repositório dela apagada) |
| 3 | a execução que conta para uma issue é a mais nova, do mesmo repositório | passou | `issue 45, critério 3` (a-mais-nova; o nome do arquivo; execução de outro repositório, com a pasta e sem ela) |
| 4 | item que não dá para seguir é recusado, sem criar a execução | passou | `issue 45, critério 4` (recusa; issue de outro repositório depois de mesmo número; `after` escrito de um jeito que a leitura não pega; issue solta abaixo dele; um erro só por linha) |
| 5 | não dá para saber quando é juntada: recusa com 1 | passou | `issue 45, critério 5` (sem-branch; base que não é branch; execução ilegível) |
| 6 | vale em qualquer fluxo, também sem aprovação | passou | `issue 45, critério 6` (qualquer-fluxo; sem `files` nem `risk`; `after` que a leitura não pega, pelo comando) |
| 7 | o `status` da aprovação e o `status --json` com `after` | passou | `issue 45, critério 7` (na-aprovacao; execução apagada depois de achada) |
| 8 | ticket novo recusado sem gravar a versão | passou | `issue 45, critério 8` (ticket-novo; `after` que aponta a própria execução; dependência que não dá para saber quando é juntada) |
| 9 | a execução que o ticket põe em `after` não gera aviso de arquivo | passou | `issue 45, critério 9`; caso `sem-aviso-de-arquivo` |
| 10 | ticket sem `after` segue como hoje | passou | `issue 45, critério 10`; caso `nao-muda-o-resto` |

## Issue 45: o `ovenbird ticket` escreve `after`

Segunda parte do critério 22, em `.specs/features/paralelo/plan.md`.

Resultado de 2026-12-29, com Node 24.18.0, util-linux 2.41.3 e git 2.53.0, num Linux de mesa. A suíte inteira passou, com 1.430 testes: os 1.421 que já estavam na `main` e 9 desta parte, todos com `issue 45, critério N` no nome. `npm run typecheck` passou sem erro, e as 124 sabotagens foram pegas; nenhuma delas é deste código. Os 5 casos do ticket passam na prova do Ovenbird.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | `after` vai como última linha de `## Scope`, com os itens limpos; sem dependência, o ticket sai igual ao de hoje | passou | `c5-ticket.test.ts`: `issue 45, critério 1` (3 testes); casos `com-dependencias`, `sem-dependencias` |
| 2 | a resposta de quem escreve pede `after`, como lista de textos e obrigatória | passou | `c5-ticket.test.ts`: `issue 45, critério 2, função`; caso `a-resposta-pede` |
| 3 | o papel de quem escreve diz quando `after` leva uma issue | passou | `c5-ticket.test.ts`: `issue 45, critério 3, função`; caso `quem-escreve-sabe` |
| 4 | `after` que não vale, ou a issue do próprio ticket, volta a quem escreveu com o erro; quando as voltas acabam, o rascunho fica | passou | `c5-ticket.test.ts`: `issue 45, critério 4` (4 testes); caso `passa-pela-conferencia` |

## Issue 46: a execução espera a dependência

Resultado de 2026-12-30, num Linux de mesa. `tests/dependency.test.ts` tem 50 testes, e os 50 passaram. Passaram também os 959 testes ligados à mudança, em 48 arquivos, os 17 dos três arquivos fixos, e as 25 sabotagens dos arquivos mudados. `npm run typecheck` passou sem erro. Os 13 casos de `.ovenbird/` deram o que o ticket espera antes dos últimos ajustes à mão, e não rodaram de novo depois deles. A suíte inteira roda no CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | aprovada com dependência que não está na base, a execução espera antes da vaga; se já está, segue sem evento | passou | casos `espera`, `nada-a-esperar`, `juntada-antes`; `issue 46, critério 1` em `dependency.test.ts` (seis testes, com a espera sem aprovação) |
| 2 | juntada a dependência, continua sozinha da base nova em até 10 s; se o ticket não passa mais, volta à aprovação | passou | casos `continua`, `as-duas`, `nao-serve-mais`; `issue 46, critério 2` em `dependency.test.ts`, inclusive o de espera aberta que só acaba com `wait_over`, mesmo com a dependência já na base, e os dois de `change_ticket` com o mesmo texto depois de consertar o repositório, por uma branch ou por um commit. O de entrega, com `DeliveryWorld`, só roda fora da caixa |
| 3 | `waiting (dependency)` sem vaga e sem tempo de pessoa; `waits_for` no `--json`; `times.waiting_dependency` | passou | casos `o-que-se-ve`, `na-lista`; `issue 46, critério 3`, inclusive a que passa a faltar durante a espera, e o tempo esperado antes de uma queda |
| 4 | `resume --now` segue em até 5 s, sem esperar de novo; sem espera, `resume` e `answer` são recusados | passou | casos `sem-esperar`, `recusas`; `issue 46, critério 4` em `dependency.test.ts`, inclusive a recusa de `resume --now` depois que a espera acabou e o passo falhou. O de `change_ticket` só roda fora da caixa |
| 5 | o condutor que cai aparece como `failed (interrupted)`; `resume` volta à espera; `cancel` encerra em até 5 s | passou | casos `queda`, `now-depois-da-queda`, `cancelar`; `issue 46, critério 5` em `dependency.test.ts`; o `resumed` por motivo que não é queda também tem teste, e falha sem o conserto; `--now` depois da queda solta só as que faltam agora, inclusive a que passou a faltar durante a espera |

Os casos de `.ovenbird/` abrem processos de verdade numa pasta temporária; o `status` de uma execução que espera usa a espera escrita à mão, porque a caixa não mostra a trava de um condutor vivo.

## Issue 46: quando a espera precisa da pessoa

Segunda parte da issue 46: um nome que a dependência ainda vai criar, e o `precisa de você` do `status`, com o aviso uma vez por motivo.

Resultado de 2026-12-30, num Linux de mesa, na versão final. Passaram os 9 casos do ticket, os 1.107 testes ligados à mudança, em 51 arquivos, os 17 dos três arquivos fixos, e as 15 sabotagens dos arquivos mudados. `npm run typecheck` passou sem erro. A suíte inteira roda no CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | um nome que ainda não existe é aceito enquanto há espera, com a linha depois de `depende de`; sem espera, ou com tudo na partida, é recusado | passou nos 10 testes de `dependency.test.ts`: `pendingNames`, `checkTicket`, `check`, a linha da aprovação, `change_ticket` (inclusive com a dependência já na main), e o caso `old_code: fails` que usa nome de `## Names`, que continua recusado. Passaram também os 2 de `c5-ticket.test.ts`, do `ovenbird ticket` | 10 testes em `dependency.test.ts`; 2 em `c5-ticket.test.ts` |
| 2 | ao acabar a espera, o nome é conferido com a base nova, e `found` diz onde; se continua sem existir, a aprovação volta com o erro, também com `resume --now` | passou | 3 testes `issue 46, segunda parte, critério 2`, com o fluxo sem base e a linha do `run` |
| 3 | `precisa de você` por motivo no `status`, `stuck` no `--json`, círculo de duas e de três, e a que precisa da pessoa sobe na lista | passou | 7 testes `issue 46, segunda parte, critério 3`, com o limite, o que não dá para conferir, o círculo que se forma depois do começo da espera, e quem já foi solto |
| 4 | um aviso por motivo, de novo depois de uma queda; `cancel` sai com um aviso travado; outra execução da mesma issue faz a espera seguir | passou | 5 testes `issue 46, segunda parte, critério 4`, com dois motivos ao mesmo tempo |

## Issue 47: a espera apontada por um agente

Primeira de quatro partes da [issue 47](https://github.com/mrpaiva/ovenbird/issues/47). O estado e o `status` já entendem uma espera que um agente aponta, com o papel, o motivo e o gasto da visita. Os agentes apontam desde a terceira parte, que veio com a mesma espera. Os testes têm `issue 47, critério N` no nome, em `dependency.test.ts`.

Resultado de 2026-12-30, num Linux de mesa. Passaram os 3 casos do ticket, os 1.120 testes ligados à mudança, em 51 arquivos, os 17 dos três arquivos fixos, e as 6 sabotagens dos arquivos mudados. `npm run typecheck` passou sem erro. A suíte inteira roda no CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a visita que um agente aponta não conta como tentativa nem em `max_visits`; o gasto dela conta no total, no papel e no limite | passou | casos `gasto` e `nao-conta`; 8 testes `issue 47, critério 1` em `dependency.test.ts` |
| 2 | `status` e `--json` mostram o papel e o motivo do agente, e de quem a espera vem do `on` do evento | passou | caso `o-que-se-ve`; 5 testes `issue 47, critério 2` em `dependency.test.ts` |

## Issue 47: o trabalho recomeça quando a espera acaba

Segunda de quatro partes da [issue 47](https://github.com/mrpaiva/ovenbird/issues/47). Quando a espera que um agente aponta acaba com a base nova, o trabalho recomeça do primeiro passo depois da aprovação, sem outra aprovação, e o código antigo fica em `changes-<versão>-espera-<n>.patch`. Com a mesma base, só o passo que apontou roda de novo. Os agentes apontam desde a terceira parte, e os eventos desses casos são escritos à mão.

Resultado de 2026-12-30, num Linux de mesa. Passaram os 9 casos do ticket, os 31 testes com `recomeço` no nome, `npm run typecheck`, os três arquivos fixos do `AGENTS.md`, com 17 testes e `skipped 0`, e os testes ligados à mudança: 1.233, em 55 arquivos. Das 124 sabotagens, rodaram as 11 que mexem num arquivo de `src/` mudado, e as 11 foram pegas; nenhuma é do código novo. A suíte inteira não rodou no computador: ela roda no CI do PR.

O código foi escrito pelo Ovenbird, na execução `qdxgec`. A revisão independente achou dois defeitos de gravidade baixa, corrigidos à mão, com quatro testes novos: [review.md](../.specs/features/paralelo/review.md). Os casos do ticket não ficam no repositório.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a espera apontada segue sozinha em até 10 s depois da junção, sem ocupar vaga; uma queda, com `resume`, volta a ela com o mesmo motivo, sem contar o gasto outra vez | passou | `dependency.test.ts`: `issue 47, critério 1, recomeço` (5 testes: a espera em 6 s com o processo real, a queda com `kill -9`, um condutor já vivo sem segundo `waiting_on`, e as funções puras do gasto) |
| 2 | com a base nova, o trabalho recomeça do primeiro passo depois da aprovação, sem a prova, o plano e as tentativas; o ticket que não passa volta à aprovação com os erros | passou | `dependency.test.ts`: `issue 47, critério 2, recomeço` (10 testes: `ready` e `released` com a prova, o plano, as tentativas e os defeitos conferidos antes e depois; o caminho curto que passou ao completo; o fluxo sem aprovação; a espera do ticket; a mesma base; a regra; o ticket que não passa com processo; e `--now` com a branch `ovenbird`, com processo) |
| 3 | o código antes da espera vai para `changes-<versão>-espera-<n>.patch`, comparado com a base antiga, e aplica nela; sem mudança não há arquivo; uma falha ao guardar deixa a execução em `copy_broken`, sem `wait_over` | passou | `dependency.test.ts`: `issue 47, critério 3, recomeço` (11 testes: o código que aplica na base antiga, a espera que não tem mudança, a pasta que impede salvar, a espera anterior que conta no `n`, a queda antes de apagar a cópia, a cópia de uma versão anterior salva em `changes-<versão>.patch` com a versão 2 aprovada à mão e o testador apontando, a mudança ainda não escrita na cópia (`carried`), e a queda entre salvar e gravar o evento, que repete o salvamento no mesmo arquivo; a ordem entre gravar o fim da espera e apagar a cópia; a cópia que uma queda deixou, com outra espera na mesma base; e a cópia nova, que volta a ser salva quando o ticket muda) |
| 4 | `resume --now` sem a base andar roda de novo só o passo que apontou, com o código, o plano e a prova como estavam | passou | `dependency.test.ts`: `issue 47, critério 4, recomeço` (3 testes: o processo, a função pura com `nextAction`, e a prova, o plano, as tentativas e os defeitos iguais aos de antes com a mesma base) |
| 5 | cancelar durante a espera guarda o código em `changes.patch` | passou | `dependency.test.ts`: `issue 47, critério 5, recomeço` (2 testes: durante a espera, e enquanto o código é guardado) |

A tela do tempo dos testes do projeto, com um recomeço no meio, não foi mudada: `src/times.ts` fica como está, e a imprecisão é pequena e fora dos critérios.

## Issue 47: um agente aponta de qual execução depende

Terceira de quatro partes da [issue 47](https://github.com/mrpaiva/ovenbird/issues/47). Quem escreve a prova, quem planeja e quem implementa podem apontar, junto da pergunta, a execução de que o trabalho depende. O Ovenbird confere: se dá para esperar, grava a espera e recomeça sobre a mudança dela; se não dá, a pergunta vai à pessoa com o motivo, numa linha do resumo. A lista das outras execuções, que os agentes recebem, vem na quarta parte, na seção `Issue 47: os agentes recebem a lista das outras execuções`. Os testes têm `issue 47, critério N` no nome, em `dependency.test.ts`, e a conferência fica em `src/others.ts`.

Resultado de 2026-12-30, na caixa de implementação. Passaram `npm run typecheck`, os 76 testes dos nove arquivos da lista do projeto, a conferência de sabotagens (cada trecho aparece uma vez), e os seis casos de `.ovenbird/` (`formato`, `sem-motivo`, `aponta`, `juntada-depois`, `nao-da` e `sem-branch`), com o resultado igual ao esperado. Esses seis foram rodados numa cópia da prova, com só o caminho de saída trocado de `/out` para uma pasta da caixa. Passaram também os 27 testes `apontar:` de `tests/dependency.test.ts`, com `node --test --test-name-pattern "apontar:" --test-skip-pattern "chega à entrega na base nova" tests/dependency.test.ts` (`ℹ pass 27`, `ℹ fail 0`). Não rodaram na caixa: o teste de ponta a ponta `issue 47, critério 2, apontar: a execução que aponta espera a outra…`, que abre um Claude de mentira com o fluxo inteiro e está fora desta caixa; os outros testes de `tests/dependency.test.ts`; `tests/deadlines.test.ts`, `tests/a3-claude.test.ts`, `tests/a4-outcomes.test.ts`, `tests/a7-tickets.test.ts` e `tests/c5-ticket.test.ts`, que importam `src/claude.ts`; e a suíte inteira, que roda no CI.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a pergunta de quem escreve a prova, de quem planeja e de quem implementa aceita `stop.waits_for`, com `run` e `why`, opcional e fora de `required`; sem um dos dois, a resposta é recusada com a frase do ticket; `blocked` e o revisor não o têm | passou | `dependency.test.ts`: `issue 47, critério 1, apontar` (4 testes: o formato, a leitura, as recusas e a quebra de linha) |
| 2 | com outra execução que dá para esperar, a espera grava `waiting_on` no lugar da pergunta, com o papel, o motivo numa linha, `on` e o gasto da visita; juntada depois de começar, a espera acaba na hora; a resposta que já estava no disco conta; um implementador que mudou um protegido vira `blocked` e não espera | passou | caso `aponta` e caso `juntada-depois`; `dependency.test.ts`: `issue 47, critério 2, apontar` (8 testes: os três papéis com a outra falhada, a quebra de linha, a juntada, a recusa seguida de juntada, o gasto que não veio, e o protegido) |
| 3 | se não dá para esperar, a pergunta segue à pessoa com a linha `o agente quis esperar <execução>, e não dá: <motivo>`, com um dos motivos de `src/others.ts`; sem branch, ou sem base de partida, a pergunta segue sem a linha | passou | casos `nao-da` e `sem-branch`; `dependency.test.ts`: `issue 47, critério 3, apontar` (15 testes, um por motivo, mais o resumo vazio e os dois casos sem a linha) |

O teste de ponta a ponta, com o Claude de mentira, roda no computador antes do PR: `node --test tests/dependency.test.ts`.

## Issue 47: os agentes recebem a lista das outras execuções

Quarta de quatro partes da [issue 47](https://github.com/mrpaiva/ovenbird/issues/47). Quem escreve a prova, quem planeja e quem implementa recebem, ao começar uma conversa, a lista das outras execuções do repositório que ainda vão trazer algo, com a instrução de quando apontar uma. As que a pessoa mandou não esperar aparecem à parte. A instrução e a lista vão no texto que o Ovenbird monta, e não em `roles/`. Os testes têm `issue 47, critério 1, lista` no nome, em `dependency.test.ts`.

Resultado de 2026-12-30, na caixa de implementação. Passaram `npm run typecheck`; os 13 testes `lista:` que rodam na caixa, com `node --test --test-name-pattern "lista:" --test-skip-pattern "Claude de mentira" tests/dependency.test.ts` (`ℹ pass 13`, `ℹ fail 0`); os 27 testes `apontar:`, com o comando da terceira parte (`ℹ pass 27`, `ℹ fail 0`), que cobrem o `reasonFor` ajustado; `tests/deadlines.test.ts` (`ℹ pass 4`, `ℹ fail 0`); os 76 testes dos nove arquivos da lista do projeto (`ℹ pass 76`, `ℹ fail 0`); e a conferência de sabotagens, sem trecho desatualizado.

Não rodaram na caixa: os dois testes com o Claude de mentira (`Claude de mentira` no nome), que abrem outra caixa; e os casos `a-lista`, `so-dez` e `o-texto` de `.ovenbird/`, que são da prova e rodam fora dela. Para rodar fora da caixa: `node --test tests/dependency.test.ts tests/deadlines.test.ts tests/a3-claude.test.ts tests/a7-tickets.test.ts`, e a prova com `a-lista`, `so-dez` e `o-texto`.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | quem escreve a prova, quem planeja e quem implementa recebem, ao começar uma conversa, até 10 outras execuções que ainda vão trazer algo, da mais nova para a mais antiga, com nome, título, estado e arquivos, marcadas como dado; as que a pessoa mandou não esperar saem da lista e aparecem à parte; sem nenhuma, ou sem branch de partida, a seção não aparece; o revisor não a recebe | passou nos testes da caixa; a prova e os dois testes com o Claude de mentira não rodaram aqui | casos `a-lista`, `so-dez` e `o-texto` (prova, fora da caixa); `dependency.test.ts`: `issue 47, critério 1, lista` (13 testes na caixa, 2 com o Claude de mentira) |

O teste com o Claude de mentira, que mostra quem planeja recebendo a lista e a ordem depois de `resume --now`, roda no computador antes do PR: `node --test tests/dependency.test.ts`.

## O que não deu para testar

- Issue 46: a máquina que reinicia no meio da espera, e a espera com o Claude de verdade. Os testes matam o condutor, e usam o Claude de mentira.
- Issue 46, segunda parte: o aviso `precisa de você` na tela, com o `notify-send` de verdade. Os testes leem um programa de mentira que grava os argumentos.
- Issue 47: se um modelo de verdade aponta quando deve. Só a primeira execução real mostra isso.
- O aviso de limite do plano de verdade nunca foi visto.
- O Claude de verdade esperando uma vaga: os testes usam o Claude de mentira.
- O aviso da issue 42 num fluxo com agente: a suíte roda `check` e `run` nesse fluxo, mas nenhum teste confere o aviso ali.
- Um git anterior ao 2.41 não junta sem gravar: ali uma entrega só é reconhecida pelo commit, pela linha da execução ou pela mesma mudança.
- Duas execuções inteiras, com agentes, no mesmo repositório: os testes usam só a criação e a retirada das cópias, em processos separados.
- O instante exato em que o git falha por dentro: o teste do critério 1 prova que ele não acontece, porque quem apaga espera.
- Uma espera curta na limpeza, bem menor que 1 s por sobra: o caso `ocupada` só vê que a limpeza inteira cabe em 5 s.
- Uma execução inteira que começa com outro repositório ocupado: os testes chamam a limpeza como o condutor a chama, e não pelos passos dele.
- Uma entrega ajustada, juntada com squash e sem a linha `Ovenbird-Run` no commit: pode não ser reconhecida, e o aviso dela segue até a branch ser apagada ou a entrega recusada.
- O envio de verdade ao GitHub: o teste do `publish` com destino para no login do `gh`.
- O `after` num fluxo com agente: nenhum teste confere as linhas dele ali.
- Se o modelo reconhece uma dependência no texto da issue: isso só se vê no uso, e nenhum teste confere.

## O que se sabe que falta

- Da issue 40: a queda do condutor na fila não grava nada nela, então quase todo o tempo dessa espera aparece como `esperando você`. Está no README, em Limites conhecidos. Outros achados pequenos estão na [issue 107](https://github.com/mrpaiva/ovenbird/issues/107).
- As vagas da issue 39 têm poucos testes no projeto: a queda do condutor, a execução parada e outros comportamentos só foram vistos na prova e na revisão. A pasta das vagas estragada derruba a execução sem dizer por quê. Tudo na [issue 105](https://github.com/mrpaiva/ovenbird/issues/105).
- Uma dependência pode sair do ticket sem aviso quando quem escreve a tira numa volta, e há outros achados da segunda parte da issue 45: [issue 103](https://github.com/mrpaiva/ovenbird/issues/103).
- Os achados que ficaram da issue 45 estão na [issue 91](https://github.com/mrpaiva/ovenbird/issues/91).
- Num clone atrasado, os avisos da issue 43 aparecem em entregas já juntadas no GitHub: [issue 88](https://github.com/mrpaiva/ovenbird/issues/88).
- O aviso da issue 42 tem quatro falhas raras conhecidas, e três testes a melhorar: [issue 86](https://github.com/mrpaiva/ovenbird/issues/86).
- Os pontos menores do `reprove`, achados na revisão da issue 44, estão na [issue 131](https://github.com/mrpaiva/ovenbird/issues/131).
- Um defeito registrado na primeira entrega sai das medidas quando a segunda nasce sem avaliação: a avaliação não vale para a nova prova, e as medidas contam só a segunda.
- Um `git worktree` rodado à mão pela pessoa não passa pela trava, e pode colidir com a limpeza.
- Um git que sobrevive ao `kill -9` da execução segue rodando sem a trava, e quem vem depois não espera por ele. Se ele registra a cópia no instante em que outra execução apaga a última, essa outra falha com `ENOTEMPTY` e deixa um `worktree-N.apagando`. A tentativa seguinte limpa tudo. Já era assim antes da trava.
- `ovenbird cancel` não é atendido enquanto se espera a trava de um repositório.
- A limpeza não tira o que já foi gravado como `unsaved`.
- Uma entrega feita em outro clone e juntada aqui sem a linha `Ovenbird-Run` no commit aparece como ainda não juntada. Ler os objetos do outro clone é da issue #46.
- Depois de um recomeço, o tempo dos testes do projeto na base nova só entra na etapa deles quando terminam: se param no meio, aparece no passo seguinte.
- Se `.git/worktrees` não aceita escrita quando uma cópia é apagada, um registro vazio pode ficar nela, e a limpeza não o acha mais. Nada da pessoa se perde. Já era assim antes da issue 50.
