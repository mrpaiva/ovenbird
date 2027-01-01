# Os critérios da S1, da S2, da S3, da S4, da S5, da S6 e da S7 da Conversa

Este arquivo cobre a S1 de [.specs/features/conversa/plan.md](../.specs/features/conversa/plan.md), o `ovenbird pending` (critérios 1 a 6), a S2, a resposta que só vale para o que a pessoa viu (critérios 7 a 9), a S3, o que o `status <execução> --json` explica de uma parada (critérios 10 a 12), a S4, as palavras da pessoa no registro e no `status` (critérios 13 a 16), a S5, a instrução que um agente segue e a página que a liga (critérios 17 a 21), a S6, o final do aviso (critérios 22 e 23), e três critérios da S7: o estado certo de dentro de uma caixa (critério 24), o aviso de quem roda numa caixa (critério 25) e a recusa quando a pasta da execução não aceita escrita (critério 26). Falta o [roteiro à mão](teste-conversa.md) inteiro, com um agente de verdade.

## S1: ovenbird pending

Resultado de 2026-12-29, com Node 24.18.0, num Linux de mesa. A suíte inteira passou, com 1.344 testes: os 1.322 que já estavam na `main` e 22 desta parte, dois deles escritos depois da revisão. Os 22 estão em `tests/pending.test.ts`, com o número do critério no nome.

Os 9 casos do ticket também passaram na execução que entregou esta mudança: falhavam no código antigo, onde o comando não existia. Os programas desses casos ficam na pasta da execução, e não no repositório.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 1 | `pending` lista um item para cada linha de Quem entra, e nada mais | passou | 6: "cada linha de Quem entra vira um item, e só ela", "uma recusa com dois itens sem caso dá dois casos e nenhuma avaliação", "uma avaliação retirada com engano volta como avaliação", "uma entrega aceita com o caso já registrado fica fora", "uma execução sem ninguém na trava aparece como falha; com a trava segurada, não aparece", "pending só lê; events.jsonl fica igual" |
| 2 | ordem: parados, casos, avaliações; do mais recente para o mais antigo, e o identificador no empate | passou | 1: "parados antes, depois casos, depois avaliações; do mais recente para o mais antigo" |
| 3 | entregas de exemplo sem avaliação são contadas, sem item | passou | 2: "entrega de exemplo sem avaliação só conta; pergunta de exemplo entra; loja-exemplo não é de exemplo", "uma entrega de exemplo sem avaliação diz 1, e duas dizem 2" |
| 4 | execução ilegível: as outras saem, saída 0, aviso no fim | passou | 1: "uma execução ilegível sai no fim, com saída 0, e não conta na primeira linha" |
| 5 | a tela: cabeçalho, uma linha por texto, corte em 300, sem ESC, `approved_short` só quando vale | passou | 9: "a tela é a do ticket, com as três execuções do exemplo", "com um item só, a primeira linha é "1 item espera você"", "um texto de fora com ESC e quebra de linha sai sem ESC e numa linha só", "um texto de 300 caracteres sai inteiro e um de 301 sai cortado, e --json não corta", "approved_short só aparece quando o ticket tem ## Scope, como no status", "um limite de tempo diz quantos minutos a retomada libera", "um runtime.json ilegível não mostra a linha de retomada", "releases é o limite inteiro, e só em limite de gasto ou de tempo", "argumento que não é --json sai com saída 2" |
| 6 | `--json` com a forma fixada, sem corte | passou | 3: "--json vazio é a forma fixada", "--json tem as chaves fixadas, e a espera da pergunta cabe em 305 a 330 s", "waiting_seconds, since e seen vêm do último evento e do relógio dado" |

## S2: a resposta só vale para o que a pessoa viu

Resultado de 2026-12-30, com Node 24, num Linux de mesa, com a `main` do dia. `npm run typecheck` passou, e os 1.357 testes ligados à mudança também, sem nenhum pulado. Os 23 novos estão em `tests/seen.test.ts`, com "issue 65" no nome. Os 9 casos do ticket passaram na execução que entregou esta mudança.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 7 | `answer`, `review` ou `resume` com `--seen` que não é o último evento saem com 1, antes de qualquer outra recusa, sem gravar; a mudança entre a leitura e a trava também recusa | passou | 7 em `tests/seen.test.ts`, com "issue 65, critério 1" no nome, e o de `resume --now` com o condutor vivo, que é "critérios 1 e 2" |
| 8 | sem `--seen`, ou com o último evento, a mesma saída e o mesmo registro de hoje | passou | 6 em `tests/seen.test.ts`, com "issue 65, critério 2" no nome, e mais o do condutor, de "critérios 1 e 2" |
| 9 | `status <execução> --json` traz `seen` e `dir`, e a lista e o texto não mudam | passou | 4 em `tests/seen.test.ts`, com "issue 65, critério 4" no nome |

O critério 3 da issue 65 é o que o ticket acrescenta à spec: um `--seen` que não serve sai com 2, com as três frases do ticket, e nada é gravado. Tem 5 testes em `tests/seen.test.ts`, com "issue 65, critério 3" no nome, e passou.

## S3: o status --json explica a parada

Resultado de 2026-12-31, com Node 24.18.0. Passaram `npm run typecheck`, os 9 arquivos da lista da caixa (76 testes, sem falha) e os 18 testes novos em `tests/status-explains.test.ts`, com "issue 66" no nome. Os seis casos do ticket passaram na execução que entregou esta mudança. Num registro mexido, nem o texto nem o `--json` mostram a parada: o `halt` some, e o texto não mostra `motivo:` nem `já tentou:`. Numa parada por limite do fluxo com esse registro, a execução deixa de sair como ilegível no `pending` e aparece como as outras.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 10 | o `status <execução> --json` traz `halt` numa parada com dúvida, ou só `tried` quando não há motivo da lista; não traz nada sem as duas linhas no texto, nem numa espera de outra execução | passou | `issue 66, critério 1`, em `tests/status-explains.test.ts` |
| 11 | `leads_to` traz, para cada resposta de `options`, o passo ou o fim a que ela leva, sem o desvio por visitas esgotadas | passou | `issue 66, critério 2`, em `tests/status-explains.test.ts` |
| 12 | `releases` traz o limite de `runtime.json` numa espera por limite de gasto ou de tempo, sem somar o que já foi liberado; a lista e o texto não mudam | passou | `issue 66, critério 3`, em `tests/status-explains.test.ts` |

## S4: o registro guarda o que a pessoa disse

Resultado de 2026-12-31, com Node 24, com a `main` do dia. `npm run typecheck` passou, e os 29 testes novos também, sem nenhum pulado. Eles estão em `tests/said.test.ts`, com "issue 68, parte 1" no nome. Os nove casos do ticket passaram na execução que entregou esta mudança.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 13 | `answer`, `review` e `resume` com `--said` gravam as palavras no próprio evento, com as quebras de linha e sem as pontas; sem `--said`, o evento não traz nada | passou | 12 em `tests/said.test.ts`, com "issue 68, parte 1, critério 1" no nome |
| 14 | `--said` que não serve sai com 2, e as palavras que passam de 2000 caracteres saem com 1, sem gravar nada | passou | 9 de "critério 2", e 5 de "critério 3" |
| 15 | `status <execução>` mostra, antes da pergunta, uma linha por evento com palavras, e o `--json` as traz inteiras em `conversations`; sem elas, a saída é a de hoje | passou | 11 em `tests/conversations.test.ts`: 5 de "issue 68, parte 2, critério 1" e 6 de "critério 2" |
| 16 | as palavras ficam só em `events.jsonl`; o passo seguinte e a entrega recebem só o texto da resposta | passou | 3 em "critério 4": o de `events.jsonl`, o do passo seguinte e o da entrega |

O caso `caso` de `review` tem teste próprio, entre as seis formas de "critério 1": o arquivo de caso é commitado antes do `review`, como a forma pede.

A parte 2 da issue 68, o critério 15, fica no `status`. Resultado de 2026-12-31, com Node 24, com a `main` do dia. `npm run typecheck` passou, e os 11 testes novos em `tests/conversations.test.ts`, com "issue 68, parte 2" no nome, também, sem nenhum pulado. Os cinco casos do ticket deram a saída esperada.

## S5: a instrução que um agente segue

Resultado de 2026-12-31, com Node 24, na caixa da prova. Passaram `npm run typecheck`, os nove arquivos da lista da caixa (76 testes, sem falha) e os testes novos em `tests/skill.test.ts`, com "issue 69, critério N" no nome. Os cinco programas da prova em `.ovenbird/` deram a saída esperada. Na cópia em `/tmp`, trocar `--seen` por `--visto` em `src/cli.ts` fez 3 testes falharem; trocar por `--seen-event` fez 2 falharem; trocar `ovenbird pending` e `'pending'` por `pending-list` fez 2 falharem. Desfeita cada troca, todos passaram de novo. Depois da revisão, entraram mais dois testes, e são 19. O `src/cli.ts` do projeto não mudou.

Os critérios 1 a 5 da issue 69 são os 17 a 21 da spec, nessa ordem. O `tests/readme.test.ts`, que confere o README alterado, passou fora da caixa.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 17 | `skills/ovenbird/SKILL.md` com `name: ovenbird` igual à pasta, `description` de 1 a 1024 caracteres, nenhum outro campo, menos de 500 linhas, e nenhum nome de programa de agente | passou | 2 em `tests/skill.test.ts`, com "issue 69, critério 1" no nome |
| 18 | só os comandos e opções que o `help` mostra; os seis que o agente roda aparecem como `ovenbird <comando>`; `run`, `ticket`, `cancel` e `publish` só na frase que os proíbe | passou | 7, com "issue 69, critério 2" no nome. Comandos e opções são comparados inteiros, e um nome trocado no help é acusado mesmo quando o novo começa pelo antigo (`stats-novo`, `--seen-event`); os usos errados também são testados |
| 19 | as 15 frases da spec, palavra por palavra e inteiras numa linha; os `kind` e os campos citados entre crases | passou | 3, com "issue 69, critério 3" no nome; o terceiro confere, palavra por palavra, as regras de segurança que não estão entre as 15 frases |
| 20 | a página que liga a instrução ao Claude Code e ao Codex, com o PATH, o que fazer sem agente, o sandbox, e que o roteiro não passou inteiro em nenhum dos dois; os links existem; o roteiro traz os 12 passos da spec | passou | 5, com "issue 69, critério 4" no nome |
| 21 | a regra de permissão, igual à do critério, que a pessoa cola, e as ressalvas: não é barreira, vale em todas as sessões, `dontAsk` | passou | 2, com "issue 69, critério 5" no nome |

## S6: o aviso diz onde continuar

Resultado de 2026-12-30, com Node 24, num Linux de mesa, com a `main` do dia. `npm run typecheck` passou, e os 329 testes ligados à mudança também, sem nenhum pulado. Os 12 novos estão em `tests/notice-ending.test.ts`. Os três casos do ticket passaram na execução que entregou esta mudança: `com-final`, `corte` e `sem-final`.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 22 | o aviso termina com `; veja com ovenbird pending`, e a entrega de projeto de exemplo continua sem ele | passou | 8 em `tests/notice-ending.test.ts`, os de "issue 70, critério 1" e "issue 70, critério 3"; "issue 44, critério 6: desistir não avisa que terminou" em `reprove`; e um em cada um destes, que já fixavam o final antigo: `a5-limits` (limite de gasto), `c6-failing` (itens que falham), `dependency` (queda na espera) e `s4-person` (pergunta) |
| 23 | o corte é em 300 e nunca alcança o final; sem ele, é no meio e guarda o fim; e a conta é antes de escapar | passou, em 2026-12-31 | 5 em `tests/notice-ending.test.ts`: "a pergunta de 251, 252, 253 e 600 letras...", "o corte é antes de escapar `&`", "um aviso sem o final também é cortado em 300, no meio", "um aviso longo sem o final guarda o comando do fim", "uma pergunta com quebra de linha perde a sobra antes do final" |

## S7: o estado certo de dentro de uma caixa

Resultado de 2026-12-30, com Node 24, num Linux de mesa, com a `main` do dia. `npm run typecheck` passou, e os 574 testes ligados à mudança também, sem nenhum pulado. Os 12 novos estão em `tests/boxed-reading.test.ts`. Dois deles precisam de um condutor de verdade, que abre um `bwrap`, e por isso não rodam dentro da caixa da prova. Os 8 casos do ticket passaram na execução que entregou esta mudança.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 24 | de onde `/proc/locks` não mostra a trava, uma execução viva aparece como `running`, e uma morta como `failed (interrupted)`, dentro e fora da caixa | passou | 12 em `tests/boxed-reading.test.ts`, com "issue 67, critério 1", "2" e "3" no nome, que são os do ticket |

## S7: o aviso de quem roda numa caixa

Resultado de 2026-12-31, com Node 24, dentro da caixa da prova, que é um `bwrap`, e fora dela, num Linux de mesa e na nuvem. `npm run typecheck` passou, e os sete casos do ticket deram a saída esperada. Os 16 testes novos estão em `tests/boxed-warning.test.ts`, com "issue 67, parte 2" no nome. O que abre um `bwrap` com `--unshare-pid` não roda na caixa da prova, porque lá não se cria outro isolamento; fora dela, ele passou. No computador, o comando é `npm run limitado -- node --test tests/boxed-warning.test.ts`.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 25 | com o processo 1 `bwrap` ou `SANDBOX_RUNTIME=1`, `pending --json` diz `"boxed":true`, e `pending`, `answer` e `resume` aceitos escrevem o aviso uma vez na saída de erro; uma recusa, outro comando ou `reprove` não o traz; a saída comum e o código não mudam | passou, dentro e fora da caixa | os 7 casos do ticket (`pendente`, `texto`, `responde`, `sem-esperar`, `recusa`, `recusa-tarde`, `outros`); 16 em `tests/boxed-warning.test.ts`, com "issue 67, parte 2" no nome |

## S7: a pasta que não aceita escrita

Resultado de 2026-12-30, com Node 24, num Linux de mesa, com a `main` do dia. `npm run typecheck` passou, e os 545 testes ligados à mudança também, sem nenhum pulado. Os 14 novos estão em `tests/unwritable-run.test.ts`.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 26 | a pasta, a trava ou o registro sem escrita: `answer`, `review`, `resume`, `cancel`, `reprove` e `publish` com destino recusam com a frase, sem gravar; a frase traz o motivo; o resto fica como está | passou | 14 em `tests/unwritable-run.test.ts`, com "issue 67, parte 3, critério 1" (critério 1 do ticket: a recusa, a trava e o registro, o `change_ticket`, o `review aceitaria`, o link da trava, o `EPERM` e o disco só de leitura) e "issue 67, parte 3, critério 2" (critério 2 do ticket: as recusas de antes da trava, também as de `change_ticket`, `status`, `stats` e `pending`, a escrita que continua valendo) |

O teste do disco só de leitura não roda dentro da caixa da prova: o `bwrap` não cria namespace de usuário nela. Ele rodou fora, no computador, e passou.

## O que não deu para testar

- **Duas partes não têm teste de comando no projeto.** São a ordem do critério 2, que a suíte só confere na função pura, e o número do registro (`item`) no `--json`. Os casos do ticket provaram as duas pelo comando, mas a suíte não as repete.
- **A tela no terminal de uma pessoa.** Os testes conferem o texto e a ausência de ESC, e não as quebras numa janela estreita.
- **O uso com execuções de verdade.** Os testes escrevem as execuções à mão.
- **O aviso na tela, com o final à vista numa pergunta longa.** Os testes conferem o que chega ao `notify-send`, e não o que a área de trabalho mostra. Numa sessão do GNOME 50.1 aberta só para o teste, 300 letras couberam com o final; falta uma pessoa ver na tela dela.
- **A sessão do Claude Code com o sandbox ligado.** Os critérios 24 e 25 foram testados com `bwrap` direto. O sinal do sandbox do Claude Code, a variável `SANDBOX_RUNTIME`, só foi testado com ela posta à mão, e o aviso ainda não foi visto numa sessão real. Uma pessoa ainda precisa ver a sessão real.
- **O `stats` e o estado de cada execução.** O `stats` não mostra o estado de cada execução, então o teste dele só confere que lê e sai com 0.
- **O sandbox do Claude Code de verdade.** Só uma pessoa consegue ver a recusa dentro dele. O teste do disco só de leitura usa `bwrap --ro-bind`, que monta o mesmo efeito.
- **O `EPERM` de verdade.** Ele pede um arquivo imutável e root. O teste usa um módulo que devolve o erro no `fs.accessSync`.
- **O comportamento de um agente de verdade, no Claude Code e no Codex.** No Claude Code, sem tela, o agente leu a instrução, mostrou a lista do `pending`, explicou com a evidência e esperou o sim; com tela, a resposta foi gravada depois de o pedido ser aprovado, sem que o registro diga por quem. Falta uma pessoa ver isso, o sandbox e o aviso na tela. No Codex, ninguém viu nada. O resultado fica em [teste-conversa.md](teste-conversa.md), e nenhum passo está marcado.
