# Os critérios da fatia Opencode

A spec da fatia está em [../.specs/features/opencode/plan.md](../.specs/features/opencode/plan.md).

## Ticket A: ler a saída e decidir o desfecho

As funções estão em `src/opencode.ts`. Nada as usa ainda. No teste, `critério N` é o número do critério deste ticket (1 a 8), e a coluna da spec diz de qual critério da spec ele é parte.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | resposta aceita vale: a última que terminou bem, mesmo depois de erro ou de tempo esgotado | 13 | passou | 5 testes em `tests/opencode.test.ts`, "critério 1" |
| 2 | programa aberto sem as ferramentas, ferramenta fora da lista ou troca de conversa dá `agent_broken` | 16 | passou | 6 testes, "critério 2" |
| 3 | cota gratuita pausa em `free_limit`, com a hora em que volta | 18 | passou | 3 testes, "critério 3" |
| 4 | outro erro diz o motivo e o que fazer | 23 | passou | 8 testes, "critério 4" |
| 5 | saída sem resposta nem erro diz o porquê; cancelamento e tempo esgotado vêm antes | 14 (só o desfecho) | passou | 4 testes, "critério 5" |
| 6 | o gasto soma os custos e conta os ciclos e o modelo | 15 | passou | 4 testes, "critério 6" |
| 7 | o id da conversa é o do trecho mais novo que tem um, se ao menos um trecho terminou uma fala; em cada trecho, vale o do primeiro evento que traz um | 24 | passou | 4 testes, "critério 7" |
| 8 | linhas que não são evento, pela metade ou desconhecidas são ignoradas | — (vem do ticket) | passou | 3 testes, "critério 8" |

As oito provas de `.ovenbird/` também conferem estes casos. Nesta caixa, cada uma deu o esperado do ticket.

### O que não deu para testar

- Um opencode de verdade não foi lido aqui. Os testes usam só eventos escritos no formato que o ticket descreve; um campo que o programa real traga de outro jeito não está provado.
