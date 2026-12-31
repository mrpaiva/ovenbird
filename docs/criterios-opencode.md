# Os critérios da fatia Opencode

A spec da fatia está em [../.specs/features/opencode/plan.md](../.specs/features/opencode/plan.md).

## Ticket A: ler a saída e decidir o desfecho

As funções estão em `src/opencode.ts`. Nada as usa ainda. No teste, `critério N` é o número do critério deste ticket (1 a 8), e a coluna da spec diz de qual critério da spec ele é parte.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | resposta aceita vale: a última que terminou bem, mesmo depois de erro ou de tempo esgotado | 13 | passou | 5 testes em `tests/opencode.test.ts`, "critério 1" |
| 2 | programa aberto sem as ferramentas, ferramenta fora da lista ou troca de conversa dá `agent_broken` | 16 | passou | 6 testes, "critério 2" |
| 3 | cota gratuita pausa em `free_limit`, com a hora em que volta | 18 | passou | 3 testes, "critério 3" |
| 4 | outro erro diz o motivo e o que fazer | 23 | passou | 10 testes, "critério 4" |
| 5 | saída sem resposta nem erro diz o porquê; cancelamento e tempo esgotado vêm antes | 14 e 23 (só o desfecho) | passou | 4 testes, "critério 5" |
| 6 | o gasto soma os custos e conta os ciclos e o modelo | 15 | passou | 4 testes, "critério 6" |
| 7 | o id da conversa é o do trecho mais novo que tem um, se ao menos um trecho terminou uma fala; em cada trecho, vale o do primeiro evento que traz um | 24 | passou | 4 testes, "critério 7" |
| 8 | linhas que não são evento, pela metade ou desconhecidas são ignoradas | — (vem do ticket) | passou | 3 testes, "critério 8" |

### O que não deu para testar

- Uma saída real com `ovenbird_answer`. Os testes usam eventos escritos à mão. Na revisão, 37 saídas reais do ensaio passaram pelo código, mas nelas a ferramenta de resposta tinha outro nome, `final_answer`.

## Ticket C1: a ponte e a saída

Prova o critério 8 da spec, menos a caixa sem rede, que fica no C2. Nada usa a ponte nem a saída ainda: o comando `ovenbird` não muda.

Os testes sobem a saída e a ponte de verdade, numa pasta temporária, sem rede. No teste, `critério N` é o número do critério deste ticket (1 a 6).

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a saída liga `opencode.ai:443` e repassa os bytes nos dois sentidos; a resposta `200` só sai depois de o destino aceitar | passou | `critério 1` (6 testes) |
| 2 | outro pedido recebe `403`, não abre nada e grava o endereço no log; o limite de 8192 bytes vale como escrito | passou | `critério 2` (8 testes) |
| 3 | destino que não aceita recebe `502`; erro numa conexão não derruba as outras | passou | `critério 3` (4 testes) |
| 4 | fechar a saída encerra todas as conexões e apaga o socket | passou | `critério 4` (1 teste) |
| 5 | a ponte abre o programa com `HTTPS_PROXY` na porta de `127.0.0.1`, com o resto como recebeu | passou | `critério 5` (4 testes) |
| 6 | a ponte termina com o código do programa; sinal vira 128 mais o número; não abriu, 127; `SIGINT` e `SIGTERM` chegam ao programa; conexão aberta não segura a ponte | passou | `critério 6` (7 testes) |

Os testes ficam em `tests/opencode-exit.test.ts`.

### O que não deu para testar

- O `opencode.ai` de verdade: a prova não tem rede. O teste da saída confere só a que endereço ela ligaria.
- Que o programa não alcança nada por fora da ponte: é da caixa, no C2.

## Ticket D: a cota gratuita que acaba aparece com o nome certo

O motivo `free_limit` existe e é mostrado pelo `status`, pelo `pending`, pelo `stats` e pelo quadro. Nenhuma execução para por ele ainda: quem grava a parada é outro ticket. O `resume` não libera gasto nem minutos para ele, e ele não pausa outra execução, porque não é limite do plano do Claude.

Os critérios 1 a 4 são os do ticket, e provam os critérios 21 e 22 da spec.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | `status` mostra `estado: waiting (free_limit)`, o detalhe, `o limite volta em:` com a hora de `resets_at`, e o `resume`; sem `resets_at`, a linha da hora não aparece | passou | `critério 1` (2 testes) em `tests/opencode-limit.test.ts` |
| 2 | `pending` lista a parada como um limite, sem o campo `releases`; `resume` não libera gasto nem minutos; `stats` conta `cota gratuita do opencode` | passou | `critério 2` (3 testes) em `tests/opencode-limit.test.ts` |
| 3 | o quadro pergunta `A cota gratuita do opencode acabou no meio de <etapa>. Continuo?`, com a hora da volta em `why`; antes da etapa, diz `antes`; sem hora, ou com uma que não é data, não há `why` | passou | `critério 3` (3 testes) em `tests/board.test.ts` |
| 4 | as outras quatro paradas mantêm o texto; `isPlanLimit` não reconhece `free_limit`; a parada não pausa outra execução | passou | `critério 4` (3 testes) em `tests/opencode-limit.test.ts` e (1 teste) em `tests/board.test.ts` |

## Ticket E1: a configuração aceita o opencode

A configuração do projeto aceita o opencode para escrever o código, e diz com clareza o que está errado nela. Nada procura o programa `opencode` ainda: isso é do E2. Por enquanto `check`, `run` e `ticket` recusam, com 1, um fluxo que o usa, antes de criar qualquer coisa. Quem usa só o Claude Code não vê diferença.

No teste, `critério N` é o número do critério deste ticket (1 a 5), e a coluna da spec diz de qual critério da spec ele é parte. Os testes ficam em `tests/opencode-config.test.ts`.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | `program: "opencode"` no implementer, de `roles` ou de `short`, é aceito só com `program` e `model`; cada caminho usa o seu | 1 | passou | 2 testes, "critério 1" |
| 2 | outro papel com o opencode dá a linha do papel; `ticket` tem `ticket: writer: ` e `ticket: reader: `; outro programa no implementer tem o texto novo | 2 | passou | 3 testes, "critério 2" |
| 3 | `model` que não começa por `opencode/` e um nome, `effort`, outro campo e `model` que falta têm o texto do ticket | 3 | passou | 3 testes, "critério 3" |
| 4 | `check`, `run` e `ticket` recusam o fluxo que usa o opencode, com uma linha só, antes de criar nada; a recusa vem junto com o erro do `project.json`; `usesOpencode` decide quando há recusa | — (vem do ticket) | passou, exceto os 2 testes "(abre a caixa)" | 12 testes, "critério 4" |
| 5 | uma configuração só com o Claude Code não muda o que é aceito, recusado nem os textos | 6 | passou, exceto o teste "(abre a caixa)" | 3 testes, "critério 5" |

Os testes marcados `(abre a caixa)` chegam até `válido` e abrem a caixa do Ovenbird com bwrap. A caixa da prova não abre outra, e neste ambiente eles falham com o erro do bwrap: não contam como passou. Rodam no CI e no computador, com `npm run limitado -- node --test tests/opencode-config.test.ts`.
