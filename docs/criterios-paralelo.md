# Os critérios da fatia Paralelo

Por enquanto só o critério 9 da spec está aqui, pela [issue 38](https://github.com/mrpaiva/ovenbird/issues/38). Para rodar: `node --test tests/copies-at-once.test.ts`.

Resultado de 2026-12-29, com Node 24.18.0, util-linux 2.41.3 e git 2.53.0, num Linux de mesa. A suíte inteira passou, com 1.142 testes: os 1.131 que já estavam na `main` e 11 desta issue.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 9 | criar e apagar uma cópia no mesmo repositório é um de cada vez | passou | `copies-at-once.test.ts`: os 11 testes com `issue 38, critério N`, N de 1 a 6 |

Os critérios de S1 (1 a 6) estão nos testes com o número no nome. O critério 1 tem cinco testes: os dois sentidos de espera, com a pasta do git direta e por link, a janela ao apagar, e a trava que não pode ser usada.

## O que não deu para testar

- Duas execuções inteiras, com agentes, no mesmo repositório: os testes usam só a criação e a retirada das cópias, em processos separados.
- O instante exato em que o git falha por dentro: o teste do critério 1 prova que ele não acontece, porque quem apaga espera.

## O que se sabe que falta

- Um `git worktree` rodado à mão pela pessoa não passa pela trava, e pode colidir com a limpeza.
- Um git que sobrevive ao `kill -9` da execução segue rodando sem a trava, e quem vem depois não espera por ele. Se ele registra a cópia no instante em que outra execução apaga a última, essa outra falha com `ENOTEMPTY` e deixa um `worktree-N.apagando`. A tentativa seguinte limpa tudo. Já era assim antes da trava.
- Ao começar, uma execução limpa as sobras de todos os projetos, e pode esperar pela trava de outro repositório, sem mensagem ([issue 50](https://github.com/mrpaiva/ovenbird/issues/50)).
