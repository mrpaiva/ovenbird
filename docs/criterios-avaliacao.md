# Os 15 critérios da fatia Avaliação

Resultado de 2026-12-26, com Node 24.24.0, bubblewrap 0.9.0, util-linux 2.39.3 e git 2.43.0, no Linux em uma máquina na nuvem. A suíte tem 558 testes: os 491 que já estavam na `main`, um deles ajustado porque uma entrega ganhou o campo `review`, e 67 desta fatia. No nome dos testes, `V8` é o critério 8 desta spec: `node --test --test-name-pattern='V8\b' 'tests/*.test.ts'`.

Nenhum modelo foi chamado e nada foi gasto: onde há agente, é o Claude de mentira da fatia Agente.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 1 | `aceitaria` grava o aceite e mostra a sequência | passou | 2 em `v1-review.test.ts`, como "aceitaria grava o aceite, com o texto dado, e imprime a sequência" |
| 2 | entrega sem avaliação aparece assim, e nunca soma | passou | 2 em `v1-review.test.ts`, como "entrega sem avaliação aparece como não avaliada e não conta" |
| 3 | `status` mostra a avaliação, os itens e o comando que falta | passou | 2 em `v1-review.test.ts`, como "status de uma entrega mostra a avaliação e o comando que falta" |
| 4 | argumento errado sai com 2, sem gravar | passou | 14 em `v2-items.test.ts`, como "review recusaria sem o motivo sai com 2 e diz o que falta" |
| 5 | só entrega é avaliada, e avaliar não muda a execução nem a lista | passou | 3 em `v1-review.test.ts`, como "execução que não é uma entrega não mostra avaliação e não pode ser avaliada" |
| 6 | `stats` separa os projetos pelo nome e pelo repositório | passou | 4 em `v1-review.test.ts`, como "cada projeto tem a sua conta, e o mesmo nome em outro repositório é outro projeto" |
| 7 | recusa e defeito abrem um item e zeram | passou | 2 em `v2-items.test.ts`, como "recusa abre um item, zera a sequência e diz como fechá-lo" |
| 8 | a sequência só conta entrega de depois do último item, até a primeira sem avaliação | passou | 7 em `v2-items.test.ts`, `v4-review.test.ts`, como "só conta a entrega que terminou depois do último item" |
| 9 | `engano` retira um registro só, e nada se apaga | passou | 3 em `v2-items.test.ts`, como "recusa retirada devolve o que havia antes, e a sequência volta" |
| 10 | `aceitaria` não apaga recusa nem defeito; repetir não grava | passou | 2 em `v2-items.test.ts`, como "aceitaria não apaga recusa nem defeito, e mostra como retirar cada um" |
| 11 | item sem caso segura a sequência em 0 | passou | 2 em `v2-items.test.ts`, como "recusa abre um item, zera a sequência e diz como fechá-lo" |
| 12 | `caso` só aceita arquivo com commit, novo ou mudado desde a partida | passou | 11 em `v2-items.test.ts`, `v4-review.test.ts`, como "caso aceita arquivo novo ou mudado desde a partida, e guarda o commit" |
| 13 | execução ilegível vira aviso junto do número | passou | 2 em `v2-items.test.ts`, `v4-review.test.ts`, como "uma execução ilegível não esconde as outras, e o aviso vem junto do número" |
| 14 | quantas execuções pararam, nas últimas 10 e nas 10 de antes | passou | 5 em `v3-stops.test.ts`, `v4-review.test.ts`, como "cinco entregues sem parar e cinco esperando dão 5 das últimas 10" |
| 15 | cada parada tem o motivo certo | passou | 9 em `v3-stops.test.ts`, `v4-review.test.ts`, como "tentativas esgotadas levam o nome do passo que tem o limite, e não o do último que rodou" |

## Depois da fatia: a sequência geral

Estes critérios são do ticket `A sequência de 10 soma os projetos`, e os testes estão em `tests/stats-overall.test.ts`.

| # | Critério | Testes |
| --- | --- | --- |
| 1 | uma sequência geral, com as entregas de todos os projetos na ordem em que terminaram | `sequência geral, critério 1: aceitas em loja, site e loja dão 3, com a lista passada fora de ordem`; `sequência geral, critério 1: uma entrega sem avaliação de site entre duas aceitas de loja dá 1, e segura essa`; `sequência geral, critério 1: com a lista da mais antiga para a mais nova, a conta começa pela mais nova e para na não avaliada`; `sequência geral, critério 1: o mesmo nome em dois repositórios conta como dois projetos` |
| 2 | recusa ou defeito em projeto real zera a geral, até o caso ser registrado | `sequência geral, critério 2: recusa em site sem caso dá 0, e segura pelo item 5 dela`; `sequência geral, critério 2: defeito em site depois do aceite dá 0, e segura pelo item 6`; `sequência geral, critério 2: com o caso registrado, só conta a entrega de loja que terminou depois da recusa`; `sequência geral, critério 2: as aceitas de site que terminaram antes da recusa de loja não contam, mesmo com o caso registrado` |
| 3 | os projetos de exemplo, `demo` e os que começam por `exemplo`, ficam fora | `sequência geral, critério 3: demo recusada e exemplo-frete sem avaliação não mudam a sequência de loja e site`; `sequência geral, critério 3: demonstra e loja-exemplo são projetos reais e contam` |
| 4 | `stats` abre com a linha geral, com dois ou mais projetos reais | `sequência geral, critério 4: com uma aceita em cada projeto, stats abre com a linha geral, e cada projeto mantém a sua`; `sequência geral, critério 4: com loja e demo, nem stats nem review mostram a linha geral, e o JSON traz null`; `sequência geral, critério 4: sem dois projetos reais não há linha geral, e uma execução sem entrega já conta como projeto` |
| 5 | `review` mostra a linha geral logo depois da de `sequência` | `sequência geral, critério 5: aceitaria em site, com loja aceita, termina com as duas linhas`; `sequência geral, critério 5: recusaria em site termina com as duas linhas em 0, e a linha geral é a primeira de stats` |
| 6 | cada projeto mantém a sua sequência | `sequência geral, critério 6: com a de site recusada, a segunda linha de stats loja é a sequência dela` |

## Depois da fatia: o aceite com ajuste

Estes critérios são do ticket `A entrega aceita com ajuste fica separada da aceita sem mexer`, e os testes estão em `tests/adjusted.test.ts`. Quando o critério cita um teste, o número é o do ticket, não o da spec.

| # | Critério | Testes |
| --- | --- | --- |
| 1 | `review ... aceitaria` imprime a linha `comparação:` com os arquivos que diferem do que foi provado; o que a main ganhou não conta | `ajuste, critério 1: um commit a mais na branch da entrega aparece como diferença, e a linha mostra os arquivos`; `ajuste, critério 1: a branch que recebeu a main não conta o que veio dela como ajuste`; `ajuste, critério 1: um squash com a linha da execução conta como a entrega, e o ajuste dentro dele aparece`; `ajuste, critério 1: um merge com ajuste mostra o arquivo que só o ajuste criou`; `ajuste, critério 1: com 11 arquivos a linha mostra 10 e diz quantos ficaram de fora`; `ajuste, critério 1: com 10 arquivos a linha mostra todos, sem "e mais"`; `ajuste, critério 1: a branch que recebeu a main do remoto não conta o que veio dela como ajuste`; `ajuste, critério 1: com a main local atrasada, a entrega que já entrou pelo remoto não vira ajuste`; `ajuste, critério 1: depois de a main local avançar até a entrega, a comparação continua igual`; `ajuste, critério 1: com a main local e a do remoto divergentes, o que cada uma trouxe não vira ajuste`; `ajuste, critério 1: com a main local e a do remoto divergentes, o ajuste aparece mesmo assim`; `ajuste, critério 1: a main que recebeu a entrega por avanço direto, e depois outro trabalho, não vira ajuste`; `ajuste, critério 1: dois avanços diretos da entrega, com ajuste entre eles, mostram o ajuste`; `ajuste, critério 1: dois merges com ajuste no meio, e a branch apagada, mostram o ajuste`; `ajuste, critério 1: ajuste depois de a branch receber a main, e um avanço direto, mostram o ajuste`; `ajuste, critério 1: um merge sem ajuste na main, com a entrega dentro, não vira ajuste`; `ajuste, critério 1: um conflito com a main mostra os arquivos em conflito, e os que o ajuste mudou`; `ajuste, critério 1: a comparação não escreve nada no repositório da pessoa`; `ajuste, critério 1: o merge de fix/frete-aaaaaa-2, que só contém o nome da branch, não vira ajuste`; `ajuste, critério 1: o merge de colega/fix/frete-aaaaaa, que só contém o nome da branch, não vira ajuste`; `ajuste, critério 1: o avanço direto de uma branch que só termina com o nome da entrega não vira ajuste`; `ajuste, critério 1: um segundo merge do GitHub, com ajuste, continua a aparecer com a branch apagada`; `ajuste, critério 1: um segundo merge da cópia do remoto, com ajuste, continua a aparecer com a branch apagada`; `ajuste, critério 1: um segundo merge do GitLab, com ajuste, continua a aparecer com a branch apagada`; `ajuste, critério 1: a branch posta de volta no primeiro commit do repositório mostra a mudança que sumiu`; `ajuste, critério 1: a branch posta na main de hoje mostra só a mudança que sumiu, e não o outro trabalho`; `ajuste, critério 1: a branch posta numa main que depois andou mostra só a mudança que sumiu`; `ajuste, critério 1: a entrega refeita sem a linha da execução, com ajuste, e juntada por avanço direto mostra o ajuste` |
| 2 | um arquivo que não é documentação grava o aceite como `com ajuste`, no aceite e no `status` | `ajuste, critério 2: um ajuste fora da documentação grava o aceite como com ajuste, no aceite e no status`; `ajuste, critério 2: com ajuste e defeito depois, o status diz as duas coisas, e o stats conta o defeito` |
| 3 | só documentação diferente grava sem ajuste, com `só a documentação difere` | `ajuste, critério 3: só a documentação mudada sai sem ajuste, com a linha que diz isso` |
| 4 | sem como comparar, o aceite conta e a execução aparece em `aceitas sem comparação:` | `ajuste, critério 4: sem como comparar, o aceite conta e aparece em "aceitas sem comparação"`; `ajuste, critério 4: um git que não aceita --attr-source diz que não deu para comparar, e o aceite conta` |
| 5 | a sequência para na aceita com ajuste mais nova, e as contas separam as duas | `ajuste, critério 5: a sequência para na aceita com ajuste mais nova, e as contas separam as duas`; `ajuste, critério 5: o stats --json separa a aceita com ajuste, e o status --json traz o que foi comparado`; `ajuste, critério 5: na sequência geral, a aceita com ajuste de loja para a conta, e a de site conta` |
| 6 | um aceite de antes da comparação conta como antes; repetir compara, e o mesmo resultado diz `nada mudou` | `ajuste, critério 6: um aceite de antes da comparação conta como antes, e repetir o aceite o compara`; `ajuste, critério 6: repetir sem texto mantém o texto, e o registro anterior fica em events.jsonl`; `ajuste, critério 6: retirar o aceite com ajuste deixa a entrega não avaliada` |

As linhas de `V1`, `V2`, `V3` e `V7` em `tests/v1-review.test.ts` e `tests/v2-items.test.ts` ganharam a linha `comparação:` de uma execução sem branch, que diz que não deu para comparar.

## O que não deu para testar

- **Se as medidas ajudam a decidir.** Os números estão certos para os eventos dos testes. Se dez seguidas é o alvo certo, e se os motivos dizem algo útil, só aparece com entregas de verdade.
- **Motivo de parada dado por um modelo de verdade (15).** O formato é o da fatia Agente, conferido com o Claude de mentira.
- **Relógio atrasado entre duas execuções (8).** A ordem vem do horário dos eventos. Se o relógio da máquina voltar, uma entrega pode parecer anterior a uma recusa que veio antes dela, e a sequência sai errada enquanto as duas contarem.
- **Um limite antigo num fluxo só de scripts (15).** Se um limite desvia o caminho e scripts rodam até outra pergunta, o motivo contado é o limite, mesmo que um deles tenha parado por outra coisa. É o que a spec manda, e a pergunta na tela segue a mesma regra. No fluxo de `examples/agente` o limite vai direto para a pergunta.
