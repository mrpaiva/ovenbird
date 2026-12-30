# Os critérios da fatia Teste rápido

Estão aqui os critérios 1 a 8 da [spec](../.specs/features/teste-rapido/plan.md), a S1: o CI mostra os testes lentos e registra o tempo de cada um. Os outros, do 9 ao 25, ficam para o segundo PR, que precisa de 3 rodadas da `main` com estes tempos.

Resultado de 2026-12-30, com Node 24.18.0, num Linux de mesa. Rodaram `npm run typecheck`, os 20 testes novos, os três arquivos fixos do `AGENTS.md` e `shards.test.ts`. A suíte inteira roda no CI: a `main` tinha 1.468 testes na rodada 52700357498, e devem ser 1.488.

Todos os testes estão em `tests/tempos.test.ts`, com `teste rápido, critério N` no nome. Nenhum espera 5 s: um reporter em volta do verdadeiro troca o tempo que o Node mediu.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | cada parte escreve no registro e na página da rodada as contagens e os testes acima de 5 s, com o motivo | passou no computador; a página do GitHub está em [O que não deu para testar](#o-que-não-deu-para-testar) | `critério 1` (9 testes) |
| 2 | sem teste acima de 5 s, só as duas primeiras linhas | passou | `critério 2` |
| 3 | com um teste que falha, o resumo sai do mesmo jeito | passou | `critério 3` |
| 4 | o reporter não muda a saída do `node --test`, nem quando não lê os motivos ou não escreve a página | passou, e também quando não lê os tempos | `critério 4` (6 testes) |
| 5 | o resumo termina com os testes que o filtro do Node pode tirar junto com outro | passou | `critério 5` |
| 6 | o registro tem uma linha `tempo` por teste, e nenhuma para grupo ou arquivo | passou | `critério 6` |
| 7 | a divisão em partes, o job `test` e os testes que já existiam ficam como estavam | passou | `critério 7`, que confere o comando do CI, e `shards.test.ts`, que não mudou |
| 8 | os testes do reporter não escrevem na página do CI | passou; a parte de `rapido.ts` vale a partir da S3 | `critério 8` |

## S2: o tempo de cada teste fica no repositório

`tests/tempos/tempos.json` nasceu das rodadas 52774730623, 52770602373 e 52768315130 da `main`, com 1.736 testes: 737 até 0,3 s, 85 acima de 5 s e 8 que o CI pula. O comando olhou também as duas anteriores e as pulou, porque elas ainda não tinham as linhas `tempo`.

O `gh` dos testes é um programa falso. O de verdade foi usado uma vez para gerar o arquivo. Os testes estão em `tests/tempos-atualizar.test.ts`, menos os do critério 15, que ficam em `tests/tempos.test.ts`.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 9 | `npm run test:tempos` lê as 5 últimas rodadas boas da `main`, ou só as que a pessoa der | passou | `critério 9` (3 testes) |
| 10 | uma rodada só serve se terminou bem e se tem uma linha `tempo` por teste; menos de 3 é recusa | passou | `critério 10` (10 testes) |
| 11 | ficam os testes da rodada mais recente, com o menor tempo entre todas | passou | `critério 11` (3 testes) |
| 12 | o arquivo é trocado de uma vez, e uma recusa o deixa como estava | passou; uma queda no meio da troca não foi testada | `critério 12` (2 testes) e as recusas dos outros |
| 13 | nome repetido no mesmo arquivo é recusado | passou | `critério 13` |
| 14 | motivo de teste que não existe, ou vazio, vira aviso | passou | `critério 14` (2 testes) |
| 15 | o resumo separa os que só passaram de 5 s nesta rodada | passou | `critério 15` (4 testes) |

Alguns testes da S1 abrem o reporter de verdade. Com os tempos ao lado dele, a linha esperada ganhou `(sem tempo guardado)`, como o critério 15 pede; nada saiu do que eles exigiam.

## Um aviso do Node que não é defeito

Com três reporters, o Node escreve no registro de cada parte `MaxListenersExceededWarning: Possible EventEmitter memory leak detected`. O aviso vem do número de reporters, e não do nosso: aparece igual com o `dot` do Node no lugar dele. Não muda a saída nem o resultado.

## O que não deu para testar

- **O resumo na página da rodada do GitHub (1).** O teste confere o texto que vai para o arquivo de `GITHUB_STEP_SUMMARY`. Falta uma pessoa abrir uma rodada e ver os quatro resumos, um por parte.
