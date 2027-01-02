# Revisão da fatia Monólito modular

Quem revisou não construiu.

## Parte 1: um teste acusa quem fura o limite

Revisado: `b41e1fa`, da execução `f2q5cf`, sobre `7e3d4dd`, em 2026-12-30, e de novo depois de juntar a `main`. Só o teste e os textos mudam.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 1 | passa | Seis jeitos de importar `cli.ts` em `src/errors.ts` são acusados com a frase da spec, até o tipo `import('./cli.ts').Z` e o import depois de um texto com `//` |
| 2 | passa | Os casos do teste, lidos um a um: `src/`, `app/`, a própria porta e a porta do arquivo direto |
| 3 | passa | A conta foi refeita com o leitor do TypeScript, e não com a busca do teste: os mesmos 24 pares |
| 4 | passa | Um arquivo novo em `src/` é acusado |
| 5 | passa | O mapa do teste é igual à tabela da spec, módulo por módulo, menos `notify`, abaixo |
| 6 | passa | A regra e o motivo estão no `AGENTS.md`, e a AD-010, no `STATE.md` |

### Achados

- **Acertado.** `notify` está inteiro em `conductor` no mapa, e a tabela da spec o divide com `system`. Só assim a conta dá 24 antes da parte 7. A spec agora diz isso no critério 3.
- **Acertado.** O nome de um teste trazia o número 24, e cada parte que tira exceções teria de renomeá-lo. Agora ele não traz o número.
- **Aceito.** Se `src/relay.ts` importar um arquivo do motor, este teste não acusa. Hoje ele não importa nenhum, e o critério 22, na parte 23, passa a vigiar.
- **Aceito.** Um texto como `import(nome)` fora de uma linha de comentário é acusado mesmo sem ser código. Erra para o lado seguro, e nenhum arquivo cai nisso.

## Parte 2: uma execução de antes continua valendo

Revisado: `750433e`, sobre `7e3d4dd`, em 2026-12-30. Só testes: `src/` é igual ao de `f708152`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 7 | passa | O mesmo teste, copiado para o motor de `f708152`, passa: o `expected.json` é o que ele mostra. Passa também em outro fuso |
| 8 | passa | O commit de partida é o gravado, e os eventos antigos ficam como estavam |
| 9 | passa | O segundo passo volta marcado como interrompido, e o primeiro não roda de novo |
| 10 | passa | Com `relay.ts` em outra pasta, caem os critérios 8, 10 e 11 |
| 11 | passa | O resto de `src/` sai do disco com o condutor aberto, e o implementador roda um comando depois disso |
| 12 | já provado | `tests/board-feed.test.ts`, nos testes `quadro, critério 7` do leitor aberto: 142 de 142 no arquivo |

Quebras feitas nesta revisão: `step_finished` com outro nome derruba 7, 9 e 11; `run_created` com outro nome derruba 7, 8 e 9; `relay.ts` fora do lugar, acima.

Os dados gravados foram lidos à procura de nome, e-mail, caminho e ambiente da máquina: só há a pessoa inventada do teste e os caminhos de dentro da caixa.

### Achados

- **Acertado.** O critério 7 compara a saída inteira. Uma mudança de texto feita de propósito, por outra frente, o derruba, e nada dizia o que fazer. `docs/criterios-monolito-modular.md` agora diz.
- **Aceito.** Dezesseis dos 59 campos gravados podem mudar de nome sem que estes testes avisem, segundo a conta de quem construiu, que não foi refeita aqui.
- **Aceito.** Os critérios 8 e 11 levam cerca de 2 s no computador de quem construiu e 5,6 s na máquina desta revisão, porque percorrem o fluxo inteiro.

## Parte 9: as contas saem do terminal

Revisado: `c2826d6`, da execução `iqmfhk`, sobre `6a633fa`, em 2026-12-31, e de novo com a `main` em `5d5491f`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 13 | em parte, como previsto | O leitor abre numa cópia sem `report.ts` nem `cli.ts`. A conta refeita com o leitor do TypeScript dá 23 pares fora da regra, os mesmos da lista. Faltam as partes 3 a 8 e a 12 |
| 24 | passa | Comparado linha a linha: as cinco funções são as de antes, e só muda o tipo que `toUsage` devolve. Nenhum teste antigo mudou, salvo o mapa, a exceção e o máximo em `tests/modules.test.ts` |
| 25 | passa | Antes de começar, só `ihd3xr` e `wogvyb`, paradas no limite de custo, listavam `report.ts` ou `cli.ts`. Elas ficaram como estavam, sem cancelar: as issues delas já foram entregues por outro caminho. Uma retomada delas não encaixaria mais no código |

### Achados

- **Acertado.** A tabela de critérios contava 21 testes que falham dentro da caixa como se faltasse prova. Fora dela, todos passam, e o texto agora diz isso.

## Parte 8: os formatos da resposta ficam com o agente

Revisado: `ce5ac74`, da execução `dtsgkh`, sobre `6ffb5c6`, em 2026-12-31, e de novo com a `main` em `6e19622`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 13 | em parte, como previsto | `src/claude.ts` abre numa cópia sem `draft.ts`. A conta refeita com o leitor do TypeScript dá 22 pares fora da regra, os mesmos da lista. Faltam as partes 3 a 7 e a 12 |
| 24 | passa | Comparadas todas as linhas: as de `draft.ts` de antes são as de `draft.ts` e `answers.ts` de agora, e só entrou o import. Dos testes antigos, mudaram o mapa, a exceção e o máximo de `tests/modules.test.ts` e o caminho de um import de `tests/c5-ticket.test.ts` |
| 25 | passa | `wogvyb`, parada no limite de custo, lista `drafting.ts`, e ficou como estava, sem cancelar: a issue dela já foi entregue por outro caminho. Nenhum PR aberto mexia nestes arquivos |

Quebras feitas nesta revisão, com `npm run mutante`: `claude.ts` importando `draft.ts` de novo, e `answers.ts` importando `draft.ts`, derrubam os critérios 13 e 1 a 5; `draft.ts` repassando `toDraft` derruba o 24.

### Achados

- **Acertado.** A tabela de critérios contava como falta de prova os testes que só falham dentro da caixa. Fora dela, todos passam, e o texto agora diz isso.
- **Acertado.** A linha de `src/answers.ts` na tabela dos arquivos foi do README para `docs/arquivos.md`, que ficou com essa tabela enquanto a execução estava parada.

## Parte 3: os textos e o caminho de base não dependem da prova

Revisado: `d6b7cac`, da execução `emyq4j`, sobre `e97ac8e`, em 2026-12-31, e de novo com a `main` em `4cfcd83`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 13 | em parte, como previsto | `text.ts` e `paths.ts` abrem numa cópia só com `errors.ts`. A conta refeita com o leitor do TypeScript dá 18 pares fora da regra, os mesmos da lista. Faltam as partes 4 a 7 e a 12 |
| 24 | passa | Comparadas todas as linhas de `src/`: fora os imports, são as mesmas de antes. Nos testes antigos, só mudaram caminhos de import, e o mapa, as exceções e o máximo de `tests/modules.test.ts` |
| 25 | em parte | `ihd3xr` e `wogvyb`, paradas no limite de custo, listam arquivos desta parte e ficaram como estavam: as issues delas já foram entregues por outro caminho. A execução da #168, em andamento, mexe em `adjusted.ts`, onde aqui só muda um import. A parte não esperou por ela, combinado com quem a conduz |

Quebras feitas nesta revisão, com `npm run mutante`: `text.ts` ou `sandbox.ts` importando `proof.ts`, `proof.ts` repassando `shorten`, `shorten` cortando no limite exato, e `joinSome` dizendo "e mais 0". Os testes pegaram as cinco.

### Achados

- **Acertado.** A spec falava em seis arquivos abertos pelo caminho. Com a caixa do opencode são sete: `src/bridge.ts` também não sai de `src/`. Mudaram a porta 1, os critérios 10, 21 e 22 e a AD-010. `tests/saved-runs.test.ts` já conferia os sete.
- **Acertado.** `CUT` aparecia com crases na tabela de imports da spec, e a tabela de critérios dizia não ter rodado testes que rodaram fora da caixa.

## Parte 4: os resultados gravados são da execução

Revisado: `bbfad35`, da execução `gxfq4y`, sobre `1d1c5cb`, em 2026-12-31, e de novo com a `main` em `ee9b85f`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 13 | em parte, como previsto | `results.ts` abre sozinho numa cópia, e não tem nenhum import, nem de tipo. A conta refeita com o leitor do TypeScript dá 11 pares fora da regra, os mesmos da lista. Faltam as partes 5 a 7 e a 12 |
| 24 | passa | Comparadas todas as linhas de `src/`: fora os imports e linhas em branco, são as mesmas de antes. Nos testes antigos, só mudaram caminhos de import, e o mapa, as exceções e o máximo de `tests/modules.test.ts` |
| 25 | em parte | `ihd3xr` e `wogvyb`, paradas no limite de custo, listam arquivos desta parte e ficaram como estavam: as issues delas já foram entregues por outro caminho. A execução da #66 começou depois desta e também mexe em `report.ts`, onde aqui só muda um import. Quem entrar por último ajusta essa linha, combinado com quem a conduz |

Quebras feitas nesta revisão, com `npm run mutante`: `results.ts` importando um tipo de `proof.ts`, `state.ts` voltando a importar de `proof.ts`, `rules.ts` repassando `PlanRule`, `junit.ts` declarando `Comparison` outra vez, e `itemsBy` sem as conferências do projeto. Os testes pegaram as cinco.

### Achados

- **Acertado.** A tabela de critérios dizia que nenhuma das falhas dentro da caixa era de asserção. Uma era, por não conseguir abrir outra caixa. O texto agora traz o resultado de fora da caixa.
- **Junção com a `main`.** A correção das saídas do agente (PR 216) mudou os imports de `src/claude.ts` ao mesmo tempo. Ficaram os dois: os tipos, de `results.ts`, e `readTail`, de `prover.ts`.

## Parte 5: o nome da branch e o que pede atenção não dependem da entrega

Revisado: `7564d40`, da execução `gzcbrt`, sobre `939185e`, em 2026-12-31, e de novo com a `main` em `6ce21c1`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 13 | em parte, como previsto | A conta refeita com o leitor do TypeScript dá 7 pares fora da regra, os mesmos da lista. Faltam as partes 6, 7 e 12 |
| 24 | passa | Comparadas todas as linhas de `src/`: fora os imports, só mudou a assinatura de `deliveryLanguage`, que declara os dois campos que lê, como a spec pede. Nos testes antigos, só mudaram caminhos de import, o arquivo de quatro sabotagens, e o mapa, as exceções e o máximo de `tests/modules.test.ts` |
| 25 | em parte | A parte esperou a #168 e o ticket F2 da #171, que mudavam arquivos dela, entrarem na `main`. `ihd3xr`, parada no limite de custo, lista `after.ts` e `intake.ts` e ficou como estava: a issue dela já foi entregue por outro caminho. `wogvyb` não lista arquivo desta parte |

Quebras feitas nesta revisão, com `npm run mutante`: `short-path.ts` voltando a importar a entrega, `habits.ts` importando um tipo do ticket, `delivery.ts` repassando `shortName`, `shortName` sem conhecer branch remota, e a marca de dados sem a pasta `migrations`. Os testes pegaram as cinco. As quatro sabotagens que mudaram de arquivo também foram pegas.

### Achados

- **Acertado.** A tabela de critérios dizia que oito arquivos de teste não rodaram por importarem nomes movidos. Só quatro importam, e os oito passaram fora da caixa. O texto agora traz esse resultado.
- **Fica como está.** `docs/criterios-entrega.md` ainda põe a sabotagem `entrega-13` em `src/delivery.ts`. Pela spec, os critérios já escritos dizem onde a coisa estava naquele dia.

## Parte 6: a conferência do ticket sai da entrada da execução

Revisado: `b751af2`, da execução `b57iwa`, sobre `df9ebac`, em 2026-12-31, com a `main` em `ff22376` junta.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 13 | em parte, como previsto | A conta refeita com o leitor do TypeScript dá 5 pares fora da regra, os mesmos da lista. Faltam as partes 7 e 12 |
| 24 | passa | Comparadas todas as linhas de `src/`: fora os imports e comentários novos, só mudou a assinatura de `overlapWarnings`, que declara os campos que lê, como a spec pede. Nos testes antigos, só mudaram um caminho de import, o arquivo de uma sabotagem, e o mapa, as exceções e o máximo de `tests/modules.test.ts` |
| 25 | em parte | O ticket H da #171 andava ao mesmo tempo e não muda arquivo desta parte. `ihd3xr` lista `intake.ts`, e `wogvyb` lista `drafting.ts`: as duas pararam no limite de custo e ficaram como estavam, porque as issues delas já foram entregues por outro caminho |

Quebras feitas nesta revisão, com `npm run mutante`: `dependency.ts` voltando a importar a entrada, `overlap.ts` importando o tipo `Request`, `intake.ts` repassando `Blocked`, `Blocked` deixando de ser uma recusa, e `checkUnwritten` com a condição trocada. Os testes pegaram as cinco. A sabotagem que mudou de arquivo também foi pega.

### Achados

- **Acertado.** A tabela de critérios dizia que `tests/dependency.test.ts` não rodou. Ele rodou fora da caixa, inteiro, e passou. O texto agora traz esse resultado.

## Parte 7: o aviso, o log e o lançamento não dependem de quem vem depois

Revisado: `0d0144a`, da execução `ektajw`, sobre `ece9a4b`, em 2026-12-31.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 13 | passa, no que cabe às partes 3 a 9 | A conta refeita com o leitor do TypeScript dá 1 par fora da regra, o de `cli` com `roles`, como o critério prevê. Falta a parte 12 |
| 24 | passa | Comparadas todas as linhas de `src/`: fora os imports, só mudaram `launchConductor`, que recebe a pasta, como a spec pede, as duas chamadas dela, e `ENDING`, que passou a ser exportada. Nos testes antigos, só mudaram caminhos de import, o arquivo de uma sabotagem, e o mapa, as exceções e o máximo de `tests/modules.test.ts` |
| 25 | em parte | A execução `xm4y0k`, da #171, anda ao mesmo tempo e também muda `agent.ts`, onde aqui só muda um import. Quem entrar por último ajusta essa linha, combinado com quem a conduz. `ihd3xr`, `wogvyb` e `2miohn`, paradas, listam arquivos desta parte e ficaram como estavam: as issues delas já foram entregues por outro caminho |

Quebras feitas nesta revisão, com `npm run mutante`: o condutor aberto em outra pasta, o log sem o corte no limite, `notify.ts` importando um tipo do estado, `stats.ts` repassando `isExample`, e `isExample` aceitando qualquer nome com "exemplo". Os testes pegaram as cinco. As três sabotagens do aviso e a da queda também foram pegas.

### Achados

- **Acertado.** A tabela de critérios dizia que cinco arquivos de teste não rodaram. Eles rodaram fora da caixa e passaram. Também dizia que `store.ts` deixou de importar `stats.ts`, o que nunca fez.
- **Acertado.** `notice.ts` terminava com uma linha em branco a mais.

## Parte 10, primeira metade: todo caminho da máquina num arquivo só

Revisado: `ddd3b4c`, da execução `m19np5`, sobre `f080d7e`, em 2026-12-31, com a `main` em `51200dc` junta.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 15 | passa | Lidas as linhas que mudaram nos treze arquivos: cada caminho tem o mesmo valor de antes, e a pasta pessoal é lida a cada chamada. Fora de `src/paths.ts`, nenhuma linha de código traz os três textos, e o teste acusa quem os trouxer |
| 25 | em parte | O ticket I1 da #171 andava ao mesmo tempo e não muda arquivo de `src/` desta parte. `ihd3xr`, `wogvyb` e `2miohn`, paradas, listam arquivos dela e ficaram como estavam: as issues delas já foram entregues por outro caminho |

Quebras feitas nesta revisão, com `npm run mutante`: a pasta pessoal lida uma vez só, a pasta do estado com outro nome, o repasse no lugar da ponte, a regra sem o `process.execPath`, e `times.ts` lendo a pasta pessoal por conta própria. Os testes pegaram as cinco.

### Achados

- **Acertado.** A tabela de critérios dizia que cinco arquivos de teste não rodaram. Eles rodaram fora da caixa e passaram.
- **Acertado.** O comentário sobre as instruções dos papéis tinha ficado em cima de outra constante de `roles.ts`. Ele foi para `ROLES_DIR`, em `paths.ts`.
- **Fica como está.** Uma linha de comentário de bloco sem espaço depois do `*` seria acusada pela regra nova. É a leitura de comentário que o teste já tinha, erra para o lado seguro, e nenhum arquivo tem uma linha assim.

## Parte 10, segunda metade: a conferência da máquina e a trava das cópias ficam no sistema

Revisado: `f739418`, da execução `zeuuo4`, sobre `f02fb64`, em 2026-12-31, com a `main` em `f37fe4a` junta.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 14 | passa | Comparadas todas as linhas de `src/`: os corpos movidos são os mesmos. `waitForLock` faz o que `waitTurn` fazia, com o mesmo erro e fechando o arquivo quando falha. O `flock` é procurado no `PATH` do ambiente que ela recebe, só com pastas absolutas, e é o mesmo programa de antes. Fora de `system`, nenhuma linha de código traz os cinco textos nem abre um `sh` |
| 25 | em parte | Os tickets I1 e I2 da #171 andavam ao mesmo tempo e não mudam arquivo de `src/` desta parte. `wogvyb` e `2miohn`, paradas, listam arquivos dela e ficaram como estavam: as issues delas já foram entregues por outro caminho |

Quebras feitas nesta revisão, com `npm run mutante`: `waitForLock` sem fechar o arquivo no erro, `waitForLock` nunca esperando, `waitForLock` esperando sempre, `preflight.ts` procurando o `bwrap` por conta própria, `conductor.ts` abrindo um `sh`, e a regra sem o `/proc/`. Os testes pegaram as seis; a espera que não acaba foi encerrada pelo prazo.

### Achados

- **Acertado.** A tabela de critérios dizia que os testes ligados não rodaram, e citava um passo de um plano que não está no repositório. Eles rodaram fora da caixa e passaram.
- **Fica como está.** A regra do `sh` não vê um primeiro argumento que traz parênteses ou colchetes antes do `'sh'`, como `spawnSync(nome(x) ?? 'sh')`. Nenhum arquivo usa essa forma, e cobrir todas pediria um leitor de código no teste.

## Parte 12: começar, retomar, cancelar e provar de novo fora do terminal

Revisado: `0c69a27`, da execução `46qr3r`, sobre `5e59a9e`, em 2026-12-31.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 13 | passa | A lista de exceções está vazia, com o máximo em 0, e `cli.ts` não importa mais `roles.ts` |
| 18 | passa, no que cabe à parte 12 | Um programa à parte começa, retoma e cancela uma execução, sem nada na saída nem no erro. Responder e ir até `delivered` são da parte 13 |
| 19 | passa, no que cabe à parte 12 | Cinco recusas comparadas com o que o comando de hoje mostra: o mesmo texto, todas `Refused` |
| 20 | passa, no que cabe à parte 12 | Comparadas todas as linhas de `cli.ts`: saíram só as frases de sucesso, que ficaram no comando, e as declarações que mudaram de arquivo. Os testes dos comandos não mudaram e passam |
| 24 | passa, com a spec acertada | Nos testes antigos, mudaram o mapa, a exceção e o máximo, o arquivo de quatro trechos de sabotagem e o texto da `fluxo-7`, que a spec não previa e agora diz |
| 25 | em parte | O ticket I2 da #171 andava ao mesmo tempo e não muda `cli.ts` nem `launch.ts`. `ihd3xr`, parada, lista `cli.ts` e ficou como estava, com `wogvyb` e `2miohn`: as issues delas já foram entregues por outro caminho |

Quebras feitas nesta revisão, com `npm run mutante`: a trava sem fechar em `relaunch`, em `startRun`, em `cancelRun` e em `reproveRun`; a hora do pedido valendo 0 quando não vem; `launch.ts` sem ouvir o erro; e `cli.ts` importando `roles.ts`. Os testes pegaram as sete.

### Achados

- **Acertado.** O comentário de `relaunch` podia levar alguém a fechar a trava duas vezes.
- **Acertado.** A tabela de critérios dizia que onze arquivos de teste não rodaram. Eles rodaram fora da caixa e passaram.
- **Fica para a parte 13.** Nenhum teste confere a trava em `resumeNow` quando ele volta sem abrir um condutor. Pela leitura, ele a fecha.
- **Fica como está.** `check` e `run` agora juntam todos os avisos antes de mostrar o primeiro. Se a conta dos arquivos em comum der um erro inesperado, os avisos anteriores não aparecem, e o erro, sim.

## Parte 13, primeiro ticket: responder fora do terminal

Revisado: `952a7ef`, da execução `y07qqo`, sobre `edc7f6d`, em 2027-01-01. A parte 13 foi dividida em três tickets: responder, avaliar e publicar.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 18 | passa | Um programa à parte começa, responde e acompanha até `delivered`, sem nada na saída nem no erro |
| 19 | passa, no que cabe a este ticket | Quatro recusas comparadas com o que o comando de hoje mostra: o mesmo texto, todas `Refused` |
| 20 | passa, no que cabe a este ticket | Comparadas todas as linhas de `cli.ts` e `control.ts`: fora a trava, `askedAt` e `conversation`, só mudaram de arquivo. Os testes do comando não mudaram e passam |
| 24 | passa | Dos testes antigos, só mudou o arquivo da sabotagem `prova-1c` |
| 25 | em parte | O I2 da #171, parado à espera de uma resposta, não muda arquivo de `src/` deste ticket. `ihd3xr`, parada, lista `cli.ts` e ficou como estava: a issue dela já foi entregue por outro caminho |

Quebras feitas nesta revisão, com `npm run mutante`: a trava sem fechar na recusa, a trava fechada duas vezes, `conversation` solta no evento, a hora do pedido valendo 0, o texto da resposta perdido, e a trava sem fechar em `resumeNow`, que faltava na parte 12. Os testes pegaram as seis.

### Achados

- **Acertado.** A tabela de critérios dizia que nove arquivos de teste não foram provados. Eles rodaram fora da caixa e passaram.
- **Fica como está.** Nenhum teste cai se `resumeRun` deixar a trava aberta quando gravar o evento falha. O caminho pede um disco que falha só nessa hora, e a leitura mostra que ele a fecha.

## Parte 13, segundo ticket: avaliar fora do terminal

Revisado: `4bf8b3b`, da execução `4h2veo`, sobre `f48071b`, em 2027-01-01.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 18 | passa | Um programa à parte avalia uma entrega e recebe o resultado em dados, sem nada na saída nem no erro |
| 19 | passa, no que cabe a este ticket | As recusas têm o texto do comando de hoje, e todas são `Refused`. Um motivo vazio, que o comando recusa ao ler os argumentos, também é recusado para quem chama direto |
| 20 | passa, no que cabe a este ticket | Lidas as seis formas: cada frase sai com o mesmo texto e na mesma ordem. Os testes do comando não mudaram e passam |
| 24 | passa | Nenhum teste antigo mudou |
| 25 | em parte | O I2 da #171 andava ao mesmo tempo e não muda arquivo deste ticket. `ihd3xr` e `2miohn`, paradas, listam arquivos deste ticket e ficaram como estavam: o trabalho delas já foi entregue por outro caminho |

Quebras feitas nesta revisão, com `npm run mutante`: a trava sem fechar, `conversation` solta no evento, a hora do pedido valendo 0, o texto vazio aceito, a comparação fora do resultado, e os avisos do caso perdidos. Os testes pegaram as seis.

### Achados

- **Acertado.** A tabela de critérios dizia que dez arquivos de teste não rodaram. Eles rodaram fora da caixa e passaram.
- **Acertado.** O nome de um teste falava em seis recusas, e ele confere nove.
- **Fica como está.** `reviewRun` não tira os espaços das pontas do texto, como o comando faz ao ler os argumentos. Quem o chamar direto entrega o texto já pronto.

## Parte 13, terceiro ticket: publicar fora do terminal

Revisado: `65ec548`, da execução `s709fy`, sobre `5e7c49e`, em 2027-01-01.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 18 | passa | Um programa à parte vê o que iria num PR e publica uma entrega, sem nada na saída dele. No erro, só o que o `git` e os ganchos da pessoa escrevem durante o envio, como no comando |
| 19 | passa | As recusas têm o texto do comando de hoje, e todas são `Refused`. Uma resposta do `gh` que não é JSON passa como estava |
| 20 | passa | Com destino, cada linha sai na hora, e a ordem e os textos são os de antes. Sem destino, elas saem juntas no fim, e a spec passou a dizer isso |
| 24 | passa | Nenhum teste antigo mudou |
| 25 | em parte | `ihd3xr`, `wogvyb` e `2miohn`, paradas, listam arquivos deste ticket e ficaram como estavam: o trabalho delas já foi entregue por outro caminho. A documentação do opencode, feita ao mesmo tempo, só divide `docs/arquivos.md` |

Quebras feitas nesta revisão, com `npm run mutante`: a trava sem fechar, a hora do pedido valendo 0, a descrição mostrada só depois do envio, o evento gravado de novo, `opened` perdido, o remoto escolhido ignorado, e a prévia sem os PRs já abertos. Os testes pegaram todas, menos a última, que ganhou uma conferência.

### Achados

- **Acertado.** Nenhum teste caía se a prévia deixasse de mostrar os PRs já abertos. O teste que publica agora confere isso.
- **Acertado.** A tabela de critérios dizia que os testes ligados não rodaram. Eles rodaram fora da caixa e passaram.
- **Fica como está.** Se a descrição falhar no meio, a prévia não mostra as linhas que já estavam prontas. Nada foi enviado, e o erro aparece inteiro.

## Parte 11, primeiro ticket: a caixa do Claude Code

Revisado: `1916b43`, da execução `461e7w`, sobre `c701959`, em 2027-01-01.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 16 | em parte | A caixa, as variáveis, a montagem do login e a pasta padrão ficam em `src/claude-box.ts`. Cada linha que saiu de `src/sandbox.ts` está lá, igual. `src/sandbox.ts` só passou a exportar quatro nomes. A regra que acusa o nome fora de `agent` fica para o segundo ticket, depois da #114 |
| 24 | passa | Nos testes antigos só mudou o lugar de onde se importa |
| 25 | passa | `wogvyb`, parada, também prevê mudar `src/agent.ts` e `src/drafting.ts`, e ficou como estava: o trabalho dela já foi entregue por outro caminho |

Quebras feitas nesta revisão, com `npm run mutante`: a atualização automática ligada, um arquivo do login sem cobertura, as conversas sem montar, o comando de entrar trocado, o nome `claude` de volta em `src/machine.ts`, e a pasta própria errada nas duas conferências da caixa. Os testes pegaram as cinco primeiras.

### Achados

- **Acertado.** A tabela de critérios dizia que testes ligados não rodaram, e que as variáveis desligam o programa.
- **Fica como está.** Nenhum teste cai se `src/preflight.ts` passar outra pasta como própria da caixa. Já era assim. Só faria diferença para quem tem a pasta pessoal em `/home/agent`.

## Parte 11, segundo ticket: os nomes dos programas de agente

Revisado: `61d8677`, da execução `snkyun`, sobre `688685d`, em 2027-01-02.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 16 | em parte | `src/runtime.ts` e `src/panel.ts` não trazem mais o nome. As declarações que saíram estão em `src/programs.ts`, iguais. A regra que acusa o nome fora de `agent` é do terceiro ticket |
| 17 | passa | `checkRuntime` usa só a função que recebe, e os textos de recusa são os de antes, comparados com os do código antigo. O critério foi acertado na spec: desde o opencode, `implementer` tem outro texto |
| 24 | passa | Nos testes antigos só mudaram o lugar de onde se importa e o argumento novo de `checkRuntime` |
| 25 | passa | `2miohn`, `l1lfng`, `vggnaq` e `wogvyb`, paradas, também mexem nestes arquivos, e ficaram como estavam: o trabalho delas já foi entregue por outro caminho |

Dez quebras feitas nesta revisão, com `npm run mutante`: quem escreve código trocado nos papéis e no ticket, `short` e `reader` sem conferência, o painel sem um dos dois casos em que a conversa não continua, o texto do `implementer` nos outros papéis, um modelo que começa por `-`, o opencode contado num fluxo sem `implementer`, e o nome de volta em `src/runtime.ts`. Os testes pegaram as dez.

### Achados

- **Acertado.** Um comentário de `src/runtime.ts` não dizia de onde vem a função que confere um papel, e um teste importava duas vezes do mesmo arquivo.

## Parte 11, terceiro ticket: um teste acusa o nome fora do agente

Revisado: `d2d1368`, da execução `qgqhzt`, sobre `6033c3e`, em 2027-01-02.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 16 | passa | Nenhuma linha de código de `src/` fora de `agent` traz o nome, menos `claude.json`, `claude.md` e `.claude`, os arquivos da pessoa. O teste acusa também os arquivos sem módulo, como `src/relay.ts` |
| 24 | passa | Nos testes antigos só mudou o nome da função, `callProgram`. O corpo dela e a frase do programa que sumiu são os mesmos |
| 25 | passa | `2miohn`, `vggnaq` e `wogvyb`, paradas, também mexem nestes arquivos, e ficaram como estavam: o trabalho delas já foi entregue por outro caminho |

Nove quebras feitas nesta revisão, com `npm run mutante`: o nome de volta em `src/times.ts`, `src/drafting.ts`, `src/agent.ts` e `src/relay.ts`, a frase trocada, e a regra afrouxada de quatro jeitos. Os testes pegaram oito. Os nomes de arquivos da pessoa continuam passando.

### Achados

- **Acertado.** A regra podia deixar de exigir que `.claude` estivesse sozinho entre aspas, e nenhum teste caía. Entrou o exemplo `'.claude-box'`.
- **Fica como está.** `docs/criterios-onda.md` ainda diz `runClaude`, porque conta o que havia naquele dia.

## Parte 14: `system` na pasta

Revisado em 2027-01-02, por quem não construiu, com as dez partes de mover juntas, sobre `9fc5d2d`.

Os doze arquivos do módulo `system` foram para `src/system/`. Em `paths.ts`, os caminhos ganharam um nível. `tests/crash-window.test.ts` passou a falhar se o condutor de mentira não abrir, e a sabotagem `modulos-26` o prova.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 26 | passa | A sabotagem `modulos-26` derruba o teste da queda. Com o caminho velho do `runner`, o teste também cai, em vez de passar sem provar nada |
| 2 | passa | Nenhuma porta exporta um nome que ninguém de fora usa, e cada uma carrega sozinha, sem efeito |
| 24 | passa | Cada arquivo movido foi comparado com o de antes, sem os imports: sobraram só os caminhos |
| 25 | passa | `2miohn`, `azgh22`, `ihd3xr`, `wogvyb`, `l1lfng` e `vggnaq`, paradas, partem dos caminhos antigos e ficaram como estavam: o trabalho delas já foi entregue por outro caminho. Nenhum PR estava aberto |

A busca de `tests/run-feed.test.ts` que prova que o leitor do painel só lê passou a seguir os nomes pela porta. Quatro quebras foram feitas nela, e os testes pegaram as quatro.

## Parte 15: `run` na pasta

Revisado em 2027-01-02, por quem não construiu, com as dez partes de mover juntas, sobre `9fc5d2d`.

Os dez arquivos do módulo `run` foram para `src/run/`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 2 | passa | Nenhuma porta exporta um nome que ninguém de fora usa, e cada uma carrega sozinha, sem efeito |
| 24 | passa | Cada arquivo movido foi comparado com o de antes, sem os imports: sobraram só os caminhos |
| 25 | passa | `2miohn`, `azgh22`, `ihd3xr`, `wogvyb`, `l1lfng` e `vggnaq`, paradas, partem dos caminhos antigos e ficaram como estavam: o trabalho delas já foi entregue por outro caminho. Nenhum PR estava aberto |

Dois acertos: um teste deixaria `results.ts` repassar um nome de outro módulo, e um comentário citava um caminho antigo.

## Parte 16: `repository` e `ticket` na pasta

Revisado em 2027-01-02, por quem não construiu, com as dez partes de mover juntas, sobre `9fc5d2d`.

Os arquivos dos módulos `repository` e `ticket` foram para as pastas deles. Os testes que conferem quem não importa quem passaram a valer também para as pastas que ainda vão nascer.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 2 | passa | Nenhuma porta exporta um nome que ninguém de fora usa, e cada uma carrega sozinha, sem efeito |
| 24 | passa | Cada arquivo movido foi comparado com o de antes, sem os imports: sobraram só os caminhos |
| 25 | passa | Nenhuma execução aberta: as seis paradas foram canceladas em 2027-01-02, com o sim do dono do projeto, e a mudança das quatro que tinham código ficou em `changes.patch`. Nenhum PR estava aberto |

## Parte 17: `proof` e `delivery` na pasta

Revisado em 2027-01-02, por quem não construiu, com as dez partes de mover juntas, sobre `9fc5d2d`.

Os arquivos dos módulos `proof` e `delivery` foram para as pastas deles.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 2 | passa | Nenhuma porta exporta um nome que ninguém de fora usa, e cada uma carrega sozinha, sem efeito |
| 24 | passa | Cada arquivo movido foi comparado com o de antes, sem os imports: sobraram só os caminhos |
| 25 | passa | Nenhuma execução aberta: as seis paradas foram canceladas em 2027-01-02, com o sim do dono do projeto, e a mudança das quatro que tinham código ficou em `changes.patch`. Nenhum PR estava aberto |

## Parte 18: `parallel` e `evaluation` na pasta

Revisado em 2027-01-02, por quem não construiu, com as dez partes de mover juntas, sobre `9fc5d2d`.

Os arquivos dos módulos `parallel` e `evaluation` foram para as pastas deles.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 2 | passa | Nenhuma porta exporta um nome que ninguém de fora usa, e cada uma carrega sozinha, sem efeito |
| 24 | passa | Cada arquivo movido foi comparado com o de antes, sem os imports: sobraram só os caminhos |
| 25 | passa | Nenhuma execução aberta: as seis paradas foram canceladas em 2027-01-02, com o sim do dono do projeto, e a mudança das quatro que tinham código ficou em `changes.patch`. Nenhum PR estava aberto |

## Parte 19: `agent` na pasta

Revisado em 2027-01-02, por quem não construiu, com as dez partes de mover juntas, sobre `9fc5d2d`.

Os catorze arquivos do módulo `agent` foram para `src/agent/`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 2 | passa | Nenhuma porta exporta um nome que ninguém de fora usa, e cada uma carrega sozinha, sem efeito |
| 24 | passa | Cada arquivo movido foi comparado com o de antes, sem os imports: sobraram só os caminhos |
| 25 | passa | Nenhuma execução aberta: as seis paradas foram canceladas em 2027-01-02, com o sim do dono do projeto, e a mudança das quatro que tinham código ficou em `changes.patch`. Nenhum PR estava aberto |

## Parte 20: `preparation` e `control` na pasta

Revisado em 2027-01-02, por quem não construiu, com as dez partes de mover juntas, sobre `9fc5d2d`.

Os arquivos dos módulos `preparation` e `control` foram para as pastas deles.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 2 | passa | Nenhuma porta exporta um nome que ninguém de fora usa, e cada uma carrega sozinha, sem efeito |
| 24 | passa | Cada arquivo movido foi comparado com o de antes, sem os imports: sobraram só os caminhos |
| 25 | passa | Nenhuma execução aberta: as seis paradas foram canceladas em 2027-01-02, com o sim do dono do projeto, e a mudança das quatro que tinham código ficou em `changes.patch`. Nenhum PR estava aberto |

## Parte 21: `conductor` na pasta

Revisado em 2027-01-02, por quem não construiu, com as dez partes de mover juntas, sobre `9fc5d2d`.

O condutor, a queda e o motivo do aviso foram para `src/conductor/`. `src/conductor.ts` e `src/after-crash.ts` ficaram onde estavam, com uma chamada só cada um.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 2 | passa | Nenhuma porta exporta um nome que ninguém de fora usa, e cada uma carrega sozinha, sem efeito |
| 24 | passa | Cada arquivo movido foi comparado com o de antes, sem os imports: sobraram só os caminhos e as funções que a parte pede |
| 25 | passa | Nenhuma execução aberta: as seis paradas foram canceladas em 2027-01-02, com o sim do dono do projeto, e a mudança das quatro que tinham código ficou em `changes.patch`. Nenhum PR estava aberto |

Os corpos viraram função, com os efeitos na mesma ordem.

## Parte 22: `board` e `window` na pasta

Revisado em 2027-01-02, por quem não construiu, com as dez partes de mover juntas, sobre `9fc5d2d`.

O quadro e o painel foram para `src/board/` e `src/window/`. `src/board-feed.ts`, `src/run-feed.ts` e `src/run-order.ts` ficaram onde estavam, com uma chamada só cada um. O aplicativo importa os tipos pelas portas.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 2 | passa | Nenhuma porta exporta um nome que ninguém de fora usa, e cada uma carrega sozinha, sem efeito |
| 24 | passa | Cada arquivo movido foi comparado com o de antes, sem os imports: sobraram só os caminhos e as funções que a parte pede |
| 25 | passa | Nenhuma execução aberta: as seis paradas foram canceladas em 2027-01-02, com o sim do dono do projeto, e a mudança das quatro que tinham código ficou em `changes.patch`. Nenhum PR estava aberto |

Os corpos viraram função, com os efeitos na mesma ordem. O leitor que recomeça abre de novo o arquivo de `src/`. Com a porta, ele carrega o módulo inteiro: sem execuções, o quadro foi de 154 para 202 ms, e o painel, de 185 para 225 ms.

## Parte 23: `terminal` na pasta

Revisado em 2027-01-02, por quem não construiu, com as dez partes de mover juntas, sobre `9fc5d2d`.

O terminal foi para `src/terminal/`, e `src/cli.ts` ficou onde estava, com uma chamada só. `src/` tem agora nove portas do programa e quinze pastas. `docs/arquivos.md` mostra os módulos, e o `AGENTS.md` cita os caminhos novos.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 21 | passa | Um arquivo solto e uma pasta nova em `src/` derrubam o teste |
| 22 | passa | `src/cli.ts` importando `run`, e `src/relay.ts` importando `system`, derrubam o teste |
| 23 | passa | Um arquivo que falta no documento e um "Pode usar" errado derrubam o teste |
| 2 | passa | Nenhuma porta exporta um nome que ninguém de fora usa, e cada uma carrega sozinha, sem efeito |
| 24 | passa | Cada arquivo movido foi comparado com o de antes, sem os imports: sobraram só os caminhos e as funções que a parte pede |
| 25 | passa | Nenhuma execução aberta: as seis paradas foram canceladas em 2027-01-02, com o sim do dono do projeto, e a mudança das quatro que tinham código ficou em `changes.patch`. Nenhum PR estava aberto |

Um acerto: o teste que proíbe o leitor do painel de alcançar o terminal passou a citar também `src/terminal/cli.ts`. Vinte chamadas dos programas, com pedidos certos e errados, deram a mesma saída, o mesmo erro e o mesmo código de antes da parte 14, fora a hora e o rastro de pilha.
