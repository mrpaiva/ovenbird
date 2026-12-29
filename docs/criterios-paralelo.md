# Os critérios da fatia Paralelo

Por enquanto só o critério 9 da spec está aqui, pela [issue 38](https://github.com/mrpaiva/ovenbird/issues/38). Para rodar: `node --test tests/copies-at-once.test.ts`.

Resultado de 2026-12-28, com Node 24.18.0, util-linux 2.41.3 e git 2.53.0, numa caixa Linux sem internet. A suíte inteira não rodou aqui: `npm test` abre outra caixa, e roda fora dela antes do PR.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 9 | criar e apagar uma cópia no mesmo repositório é um de cada vez | passou | `copies-at-once.test.ts`: os 11 testes com `issue 38, critério N`, N de 1 a 6 |

Os critérios de S1 (1 a 6) estão nos testes com o número no nome. O critério 1 tem cinco testes: os dois sentidos de espera, com a pasta do git direta e por link, a janela na limpeza, e a trava que não pode ser usada.

## O que não deu para testar

- Duas execuções inteiras, com agentes, no mesmo repositório: a caixa dos testes não abre outra caixa para elas. A suíte inteira roda fora dela, antes do PR.
- O instante exato em que o git falha por dentro: o teste do critério 1 prova que ele não acontece, porque quem apaga espera.

## O que se sabe que falta

- Um `git worktree` rodado à mão pela pessoa não passa pela trava, e pode colidir com a limpeza.
- Um git que sobrevive ao `kill -9` da execução segue rodando sem a trava, e quem vem depois não espera por ele.
