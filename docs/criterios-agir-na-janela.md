# Os critérios da fatia Agir na janela

É a parte 2-2 da [spec da fatia](../.specs/features/agir-na-janela/plan.md) e da [issue 247](https://github.com/mrpaiva/ovenbird/issues/247), só no motor: o programa `src/run-order.ts` recebe pela entrada a resposta a uma execução. Os testes têm `janela, critério N` no nome, e o N é o da spec. Da parte 1-1, só a leitura de uma execução, em `src/seen.ts`, está pronta.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 5 | a leitura do título, do estado, do tempo e do gasto de uma execução pode ser usada fora do leitor do quadro; faltam o leitor do painel e o desenho | em parte | `tests/seen.test.ts`, `janela, critério 5` |
| 11 | importar `src/seen.ts` não escreve nada; falta o leitor do painel, `run-feed`, e o teste do que ele importa | em parte | `janela, critério 11` |
| 15 | o programa grava a resposta com `ovenbird answer` (sem o texto na linha de comando), escreve `{"v":1,"done":true}` e sai com 0; a execução segue sozinha; uma aprovação grava o mesmo evento que `ovenbird answer` | passou | `tests/run-order.test.ts`, `janela, critério 15` |
| 16 | um `seen` velho, uma opção ou execução que não existe são recusados com as frases do motor, com saída 1 e nada gravado; dois pedidos iguais gravam uma só resposta | passou | `janela, critério 16` |
| 17 | uma entrada que não é um JSON inteiro, de outra versão, com campo que falta, sobra ou tem a forma errada, é recusada; um texto de 10.001 caracteres também; 10.000 passam | passou | `janela, critério 17` |
| 23 | com a saída fechada por quem pediu, o programa grava do mesmo jeito e sai com 0; uma recusa não grava nada; um erro que não é recusa vai para o erro, com saída 1 | passou | `janela, critério 23` |

## O que falta

- O lado do aplicativo (o clique, a conferência no processo principal, os avisos e abrir o programa solto da janela) é da parte 2-3.
- Retomar e cancelar entram em outras partes: hoje o programa recusa `resume` e `cancel` em `verb`.
