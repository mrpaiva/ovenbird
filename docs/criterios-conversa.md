# Os critérios da S1, da S6 e da S7 da Conversa

Este arquivo cobre a S1 de [.specs/features/conversa/plan.md](../.specs/features/conversa/plan.md), o `ovenbird pending` (critérios 1 a 6), a S6, o final do aviso (critérios 22 e 23), e a S7, o estado certo de dentro de uma caixa (critério 24). Os critérios 25 e 26 não estão construídos, e o resto da fatia também não.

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

## S6: o aviso diz onde continuar

Resultado de 2026-12-30, com Node 24, num Linux de mesa, com a `main` do dia. `npm run typecheck` passou, e os 329 testes ligados à mudança também, sem nenhum pulado. Os 12 novos estão em `tests/notice-ending.test.ts`. Os três casos do ticket passaram na execução que entregou esta mudança: `com-final`, `corte` e `sem-final`.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 22 | o aviso termina com `; veja com ovenbird pending`, e a entrega de projeto de exemplo continua sem ele | passou | 8 em `tests/notice-ending.test.ts`, os de "issue 70, critério 1" e "issue 70, critério 3"; "issue 44, critério 6: desistir não avisa que terminou" em `reprove`; e um em cada um destes, que já fixavam o final antigo: `a5-limits` (limite de gasto), `c6-failing` (itens que falham), `dependency` (queda na espera) e `s4-person` (pergunta) |
| 23 | o corte é em 500 e nunca alcança o final, e a conta é antes de escapar | passou | 4 em `tests/notice-ending.test.ts`: "a pergunta de 451, 452, 453 e 600 letras...", "o corte é antes de escapar `&`", "um aviso sem o final é cortado em 500, como antes", "uma pergunta com quebra de linha perde a sobra antes do final" |

## S7: o estado certo de dentro de uma caixa

Resultado de 2026-12-30, com Node 24.18.0, na caixa em que o Ovenbird foi construído. Ela não deixa criar namespace de usuário, e o `bwrap` falha nela. Os dois testes que precisam de um condutor de verdade, que roda passos dentro de `bwrap`, não rodaram aqui por isso; a falha é do ambiente, e não do código. A suíte da lista da caixa passou (76 testes, saída 0), e o typecheck também.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 24 | de onde `/proc/locks` não mostra a trava, uma execução viva aparece como `running`, e uma morta como `failed (interrupted)`, dentro e fora da caixa | passou em 10; 2 não rodaram na caixa | 12 em `tests/boxed-reading.test.ts`, com "issue 67, critério 1", "2" e "3" no nome. Não rodaram: "um condutor de verdade visto de dentro de uma caixa..." (com `bwrap`) e "uma resposta com `answer`..." (precisa de um passo de script). Comando fora da caixa: `node --test tests/boxed-reading.test.ts`. Os 8 casos do ticket ficam em `.ovenbird/` e não foram rodados por este agente. |

## O que não deu para testar

- **Duas partes não têm teste de comando no projeto.** São a ordem do critério 2, que a suíte só confere na função pura, e o número do registro (`item`) no `--json`. Os casos do ticket provaram as duas pelo comando, mas a suíte não as repete.
- **A tela no terminal de uma pessoa.** Os testes conferem o texto e a ausência de ESC, e não as quebras numa janela estreita.
- **O uso com execuções de verdade.** Os testes escrevem as execuções à mão.
- **O aviso na tela, com o final à vista numa pergunta longa.** Os testes conferem o que chega ao `notify-send`, e não o que a área de trabalho mostra; falta uma pessoa ver.
- **A sessão do Claude Code com o sandbox ligado.** O critério 24 foi testado com `bwrap` direto; uma pessoa ainda precisa ver a sessão real.
- **O `stats` e o estado de cada execução.** O `stats` não mostra o estado de cada execução, então o teste dele só confere que lê e sai com 0.
