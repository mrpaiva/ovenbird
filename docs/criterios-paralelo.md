# Os critérios da fatia Paralelo

Estão aqui o critério 9, pela [issue 38](https://github.com/mrpaiva/ovenbird/issues/38); a correção da [issue 50](https://github.com/mrpaiva/ovenbird/issues/50), a limpeza do início que não espera; e o critério 14, pela [issue 42](https://github.com/mrpaiva/ovenbird/issues/42), o aviso de quem mexe nos mesmos arquivos. Para rodar: `node --test tests/copies-at-once.test.ts`, `node --test tests/busy-leftovers.test.ts` e `node --test tests/overlap.test.ts`.

Resultado da issue 38, de 2026-12-29, com Node 24.18.0, util-linux 2.41.3 e git 2.53.0, num Linux de mesa. A suíte inteira passou, com 1.142 testes: os 1.131 que já estavam na `main` e 11 da issue 38.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 9 | criar e apagar uma cópia no mesmo repositório é um de cada vez | passou | `copies-at-once.test.ts`: os 11 testes com `issue 38, critério N`, N de 1 a 6 |

Os critérios de S1 (1 a 6) estão nos testes com o número no nome. O critério 1 tem cinco testes: os dois sentidos de espera, com a pasta do git direta e por link, a janela ao apagar, e a trava que não pode ser usada.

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

## O que não deu para testar

- O aviso da issue 42 num fluxo com agente: a suíte roda `check` e `run` nesse fluxo, mas nenhum teste confere o aviso ali.
- Um git anterior ao 2.41 não junta sem gravar: ali uma entrega só é reconhecida pelo commit, pela linha da execução ou pela mesma mudança.
- Duas execuções inteiras, com agentes, no mesmo repositório: os testes usam só a criação e a retirada das cópias, em processos separados.
- O instante exato em que o git falha por dentro: o teste do critério 1 prova que ele não acontece, porque quem apaga espera.
- Uma espera curta na limpeza, bem menor que 1 s por sobra: o caso `ocupada` só vê que a limpeza inteira cabe em 5 s.
- Uma execução inteira que começa com outro repositório ocupado: os testes chamam a limpeza como o condutor a chama, e não pelos passos dele.

## O que se sabe que falta

- O aviso da issue 42 tem quatro falhas raras conhecidas, e três testes a melhorar: [issue 86](https://github.com/mrpaiva/ovenbird/issues/86).
- Um `git worktree` rodado à mão pela pessoa não passa pela trava, e pode colidir com a limpeza.
- Um git que sobrevive ao `kill -9` da execução segue rodando sem a trava, e quem vem depois não espera por ele. Se ele registra a cópia no instante em que outra execução apaga a última, essa outra falha com `ENOTEMPTY` e deixa um `worktree-N.apagando`. A tentativa seguinte limpa tudo. Já era assim antes da trava.
- `ovenbird cancel` não é atendido enquanto se espera a trava de um repositório.
- A limpeza não tira o que já foi gravado como `unsaved`.
- Se `.git/worktrees` não aceita escrita quando uma cópia é apagada, um registro vazio pode ficar nela, e a limpeza não o acha mais. Nada da pessoa se perde. Já era assim antes da issue 50.
