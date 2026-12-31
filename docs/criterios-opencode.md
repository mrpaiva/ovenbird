# Os critérios da fatia Opencode

Estão aqui os critérios da [spec](../.specs/features/opencode/plan.md) que já têm resultado, por parte da entrega.

## C1: a ponte e a saída

Prova o critério 8 da spec, menos a caixa sem rede, que fica no C2. Nada usa a ponte nem a saída ainda: o comando `ovenbird` não muda.

Resultado de 2026-12-30, com Node 24.18.0, numa caixa Linux. Rodaram `npm run typecheck` (sem erro) e `node --test tests/opencode-exit.test.ts`: 28 testes, todos passaram, em cerca de 6 s no total, e cada um abaixo de 0,5 s. Os testes sobem a saída e a ponte de verdade, numa pasta temporária, sem rede. Também rodaram `tests/modules.test.ts` e `tests/deadlines.test.ts`, com os demais arquivos da lista de testes da caixa (`c2-suggest`, `called-at`, `compile-cache`, `flow`, `journal`, `junit`, `proof`, `state`): 105 testes, todos passaram. Os sete casos da prova saíram como o esperado. Não rodaram `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`: a caixa não tem o Claude Code instalado nem internet. Para rodar no computador: `node --test tests/a3-claude.test.ts tests/a7-tickets.test.ts`.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a saída liga `opencode.ai:443` e repassa os bytes nos dois sentidos; a resposta `200` só sai depois de o destino aceitar | passou | `critério 1` (6 testes) |
| 2 | outro pedido recebe `403`, não abre nada e grava o endereço no log; o limite de 8192 bytes vale como escrito | passou | `critério 2` (8 testes) |
| 3 | destino que não aceita recebe `502`; erro numa conexão não derruba as outras | passou | `critério 3` (2 testes) |
| 4 | fechar a saída encerra todas as conexões e apaga o socket | passou | `critério 4` (1 teste) |
| 5 | a ponte abre o programa com `HTTPS_PROXY` na porta de `127.0.0.1`, com o resto como recebeu | passou | `critério 5` (4 testes) |
| 6 | a ponte termina com o código do programa; sinal vira 128 mais o número; não abriu, 127; `SIGINT` e `SIGTERM` chegam ao programa; conexão aberta não segura a ponte | passou | `critério 6` (7 testes) |

Os testes ficam em `tests/opencode-exit.test.ts`, com `issue 171, parte C1, critério N` no nome.

### O que não deu para testar

- O `opencode.ai` de verdade: a prova não tem rede. O teste da saída confere só a que endereço ela ligaria.
- Que o programa não alcança nada por fora da ponte: é da caixa, no C2.
