# Os critérios da fatia Opencode

A spec da fatia está em [../.specs/features/opencode/plan.md](../.specs/features/opencode/plan.md).

## Ticket A: ler a saída e decidir o desfecho

As funções estão em `src/opencode.ts`. Desde o F2, o `run` as usa. No teste, `critério N` é o número do critério deste ticket (1 a 8), e a coluna da spec diz de qual critério da spec ele é parte.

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

## Ticket B: a resposta conferida na hora

A ferramenta `answer` é atendida em `serveCommands`, em `src/commands.ts`. O formato e a conferência vêm de `answerTool`, em `src/claude.ts`, a mesma conferência de `readAnswer`. Desde o F2, o passo do implementador a oferece ao opencode. No teste, `critério N` é o número deste ticket (1 a 5), que prova os critérios 11 e 12 da spec.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | com a opção, `run` e `answer`, com o formato do implementer; sem ela, só `run`, e `answer` como antes | 11 e 12 | passou | 3 testes, "critério 1" |
| 2 | resposta que vale recebe o texto de aceite, na hora, com 100 comandos esperando; com um comando rodando, não espera nem o interrompe | 11 e 12 | passou | 7 testes, "critério 2" |
| 3 | resposta que não vale devolve o motivo; a seguinte que vale é aceita; uma resposta muito aninhada vira erro sem derrubar o condutor; o motivo tem no máximo 2.000 caracteres | 11 e 12 | passou | 5 testes, "critério 3" |
| 4 | `run` igual a antes, com e sem a opção | 11 e 12 | passou | 8 testes, "critério 4" |
| 5 | `listed()` é falso até o primeiro `tools/list` | 11 e 12 | passou | 2 testes, "critério 5" |

Os testes ficam em `tests/opencode-answer.test.ts`. Os que levam `processo` no nome abrem a caixa de verdade: precisam do `bwrap`.

### O que não deu para testar

- Nenhum teste do projeto usa o opencode de verdade. Na revisão ele foi usado uma vez, com o 2.7.0 e um provedor falso: pediu a lista, teve duas respostas recusadas com o motivo e uma aceita, e `turnOutcome` leu `done`.
## Ticket C1: a ponte e a saída

Prova o critério 8 da spec, menos a caixa sem rede, que fica no C2. Desde o F2, a chamada do opencode usa a ponte e a saída.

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

O motivo `free_limit` existe e é mostrado pelo `status`, pelo `pending`, pelo `stats` e pelo quadro. Desde o F2, o passo do opencode grava essa parada; pausar outra execução por ela é do G. O `resume` não libera gasto nem minutos para ele, e ele não pausa outra execução, porque não é limite do plano do Claude.

Os critérios 1 a 4 são os do ticket, e provam os critérios 21 e 22 da spec.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | `status` mostra `estado: waiting (free_limit)`, o detalhe, `o limite volta em:` com a hora de `resets_at`, e o `resume`; sem `resets_at`, a linha da hora não aparece | passou | `critério 1` (2 testes) em `tests/opencode-limit.test.ts` |
| 2 | `pending` lista a parada como um limite, sem o campo `releases`; `resume` não libera gasto nem minutos; `stats` conta `cota gratuita do opencode` | passou | `critério 2` (3 testes) em `tests/opencode-limit.test.ts` |
| 3 | o quadro pergunta `A cota gratuita do opencode acabou no meio de <etapa>. Continuo?`, com a hora da volta em `why`; antes da etapa, diz `antes`; sem hora, ou com uma que não é data, não há `why` | passou | `critério 3` (3 testes) em `tests/board.test.ts` |
| 4 | as outras quatro paradas mantêm o texto; `isPlanLimit` não reconhece `free_limit`; a parada não pausa outra execução | passou | `critério 4` (3 testes) em `tests/opencode-limit.test.ts` e (1 teste) em `tests/board.test.ts` |

## Ticket C2: a caixa do opencode

Prova os critérios 7 e 9 da spec e a parte do 8 que é da caixa. Desde o E2, a conferência da máquina também abre essa caixa, para `--version` e `models`; desde o F2 o `run` a usa. Os números são os deste ticket.

Os testes ficam em `tests/opencode-box.test.ts`. No teste, `critério N` é o número do critério deste ticket (1 a 4). Os que só leem os argumentos do `bwrap` rodam em qualquer máquina. Os que abrem a caixa precisam de `bwrap` com namespaces de usuário; rode `npm run limitado -- node --test tests/opencode-box.test.ts`.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a caixa do opencode não tem rede, e a do Claude tem; o programa roda pela ponte, e o começo do comando é a ponte, o socket da saída e o programa | passou | `critério 1` (4 testes) |
| 2 | nada da pessoa entra; entram só a cópia, o programa, a ponte, os sockets, a configuração e a pasta da execução; são 7 montagens a mais que a caixa de comandos | passou | `critério 2` (5 testes) |
| 3 | a configuração do Ovenbird fica em `/etc/opencode`, só para leitura, com as variáveis e as regras do ticket; o único servidor é o `ovenbird`; plugin e servidor plantados não rodam, e um agente plantado não chega ao modelo, com o opencode de verdade | passou, com o opencode 2.7.0 de verdade | `critério 3` (6 testes) |
| 4 | a caixa do Claude Code e as de comandos e de script não mudam | passou | `critério 4` (2 testes) |

Na 2.6.7, as regras de plugin e de servidor da configuração também barram o que foi plantado, mesmo sem a variável. Por isso, os dois testes que medem a variável rodam sem elas.

### O que não deu para testar

- Um comando plantado em `.opencode/command` não tem teste com o opencode de verdade. A variável promete barrar a configuração do projeto inteira, e o teste mostra isso com plugin, servidor e agente.
- Onde o `opencode` do PATH não é o de terminal, como no CI, os três testes com ele são pulados, e o teste diz por quê. O aplicativo de janela tem o mesmo nome e não serve: ponha o de terminal antes dele no PATH.

## Ticket E1: a configuração aceita o opencode

A configuração do projeto aceita o opencode para escrever o código, e diz com clareza o que está errado nela. Quem usa só o Claude Code não vê diferença. Desde o E2, só o `run` recusava um fluxo que usa o opencode. Desde o F2, nenhum comando recusa por isso: `check` e `ticket` conferem a máquina, e o `run` cria a execução.

No teste, `critério N` é o número deste ticket (1 a 5), e a coluna da spec diz de qual critério da spec ele é parte. Os testes ficam em `tests/opencode-config.test.ts`.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | `program: "opencode"` no implementer, de `roles` ou de `short`, é aceito só com `program` e `model`; cada caminho usa o seu | 1 | passou | 2 testes, "critério 1" |
| 2 | outro papel com o opencode dá a linha do papel; `ticket` tem `ticket: writer: ` e `ticket: reader: `; outro programa no implementer tem o texto novo | 2 | passou | 3 testes, "critério 2" |
| 3 | `model` que não começa por `opencode/` e um nome, `effort`, outro campo e `model` que falta têm o texto do ticket | 3 | passou | 3 testes, "critério 3" |
| 4 | `run` recusava o fluxo que usa o opencode, com uma linha só. Desde o F2, a recusa saiu: `usesOpencode` ainda diz quando o opencode é usado, e o erro do `project.json` e do fluxo sai sozinho | — (vem do ticket) | passou | 13 testes, "critério 4" |
| 5 | uma configuração só com o Claude Code não muda o que é aceito, recusado nem os textos | 6 | passou | 3 testes, "critério 5" |

Os testes marcados `(abre a caixa)` chegam até `válido` e precisam do `bwrap`; rode `npm run limitado -- node --test tests/opencode-config.test.ts`.

## Ticket E2: a conferência da máquina e o aviso

`check` e `ticket` conferem o opencode da máquina, sem rede e sem cota: se o programa está no PATH, a versão, os modelos que o fluxo usa e se nada do projeto roda dentro dele. Quem escreve o código com o opencode recebe um aviso, uma linha por modelo, de que o código sai do computador. Desde o F2, o `run` não recusa mais: o opencode escreve o código.

No teste, `critério N` é o número deste ticket (1 a 5), e a coluna da spec diz de qual critério da spec ele é parte. Os testes ficam em `tests/opencode-check.test.ts`. Os que abrem o `bwrap` pulam com o motivo escrito quando o `bwrap` da máquina não cria o namespace.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | `check` e `ticket` conferem o programa, a versão, os modelos e a caixa do opencode, uma linha por problema, com os textos do ticket | 4 | passou | 17 testes, "critério 1"; 1 com o opencode de terminal |
| 2 | plugin ou servidor plantado que roda recusa o opencode 2.8.0 com uma linha; com versão antiga, só a linha da versão | 4 | passou | 6 testes, "critério 2"; 1 com o opencode de terminal |
| 3 | o aviso sai uma vez por modelo, com o texto do ticket, e não sai em `ticket`, `status`, `answer` nem `resume`; `check` recusado não avisa | 5 | passou | 7 testes, "critério 3" |
| 4 | `run` recusava com a linha e sem criar nada (o F2 tira a recusa); `check` e `ticket` não recusam por isso | — (vem do ticket) | passou | 3 testes, "critério 4" |
| 5 | sem opencode usado, nenhuma caixa dele é aberta e nenhum programa é procurado; uma configuração só com o Claude Code não avisa | 6 | passou | 3 testes, "critério 5" |

Para rodar tudo, com o `bwrap` de verdade e um opencode de terminal no PATH: `npm run limitado -- node --test tests/opencode-check.test.ts`.

### O que não deu para testar

- O CI não tem o opencode de terminal: os 2 testes que o usam são pulados lá, e rodaram em 2026-12-31 com o opencode 2.7.0, no computador e na nuvem.
- O teste de `status`, `answer` e `resume` confere que os três comandos saem com 0 e sem o aviso. Ele não prova o que o `answer` faz depois de aprovar.

## Ticket F1: uma chamada do opencode

`src/opencode-call.ts` abre o opencode na caixa dele, entrega o pedido pela entrada, acompanha a saída e o encerra quando a resposta é aceita, quando há desvio, quando a pessoa cancela ou quando o tempo acaba. As decisões são funções puras em `src/opencode.ts` (`callEnd` e `opencodeArgs`); `follow`, em `src/claude.ts`, serve às duas chamadas, a do Claude Code e a do opencode. Desde o F2, o passo do implementador usa essa chamada. Prova os critérios 10, 13 e 16 da spec na parte de uma chamada só.

No teste, `critério N` é o número deste ticket (1 a 4). Os testes ficam em `tests/opencode-call.test.ts`. Os que abrem a caixa, com um opencode de mentira, precisam de `bwrap`: rodam com `npm run limitado -- node --test tests/opencode-call.test.ts` numa máquina com `bwrap`.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | uma chamada com os argumentos de `opencodeArgs`; o pedido de 300 KB chega pela entrada; a saída é lida inteira; a chamada termina sem processo vivo | 10 | passou | 12 testes, "critério 1" |
| 2 | resposta aceita manda `SIGINT` uma vez, e a resposta vale mesmo com encerramento à força | 13 | passou | 6 testes, "critério 2" |
| 3 | desvio encerra com `agent_broken`; a lista de ferramentas vale como estava na hora de encerrar | 16 | passou | 16 testes, "critério 3" |
| 4 | cancelamento e tempo encerram; a resposta aceita vale por cima do tempo | — (vem do ticket) | passou | 8 testes, "critério 4" |

### O que não deu para testar

- Um modelo de verdade não foi usado: nos testes, o opencode é um programa de mentira que segue um roteiro. Fora deles, em 2026-12-31, o opencode 2.7.0 de verdade, com um provedor falso, saiu logo depois do `SIGINT`, tanto com a resposta aceita como com o tempo esgotado.

## Ticket F2: o opencode escreve o código de uma execução

O implementador pode ser o opencode: `run` cria a execução, o opencode escreve na caixa dele, e o Claude Code planeja, prova e revisa. Os critérios 10, 13, 15 e 16 da spec são deste ticket. Os 7 critérios abaixo são os deste ticket; o 7 cobre a parte do critério 20 da spec que trata do limite do Claude.

No teste, `critério N` é o número deste ticket (1 a 7). Os testes do passo ficam em `tests/opencode-run.test.ts`; os da parada do Claude, em `tests/plan-limit.test.ts`, com `parte F2` no nome.

| # | critério | critério da spec | resultado | onde olhar |
|---|---|---|---|---|
| 1 | `run` cria a execução com o opencode no implementer, com o aviso na saída de erro, sem recusar | 5 | escrito, falta rodar fora da caixa da prova (1 teste, abre a caixa) | `tests/opencode-run.test.ts`, "critério 1" |
| 2 | o texto do opencode, com as ferramentas do Ovenbird no fim, e os argumentos sem id do Ovenbird (puros): passou; o fluxo até `delivered` nos dois caminhos, o `probing` só com o Claude, a saída como único caminho para fora e o PATH: escrito, falta rodar fora da caixa da prova | 8 e 10 | texto e argumentos: passou (2 testes); o resto: escrito, falta rodar fora da caixa da prova (7 testes) | `tests/opencode-run.test.ts`, "critério 2" |
| 3 | a conferência da ferramenta de resposta, com o motivo: passou; o comando na caixa de comandos e a resposta recusada e depois corrigida: escrito, falta rodar fora da caixa da prova | 11 e 12 | conferência: passou (1 teste); o resto: escrito, falta rodar fora da caixa da prova (2 testes) | `tests/opencode-run.test.ts`, "critério 3" |
| 4 | o desfecho vem de `turnOutcome`, com o texto de tempo e a conversa sem ferramentas: passou; `no_change`, arquivo protegido, sem ferramenta, ferramenta indevida, tempo, cancelamento, cota gratuita e recusa guardada: escrito, falta rodar fora da caixa da prova | 13 e 16 | `turnOutcome`: passou (1 teste); o resto: escrito, falta rodar fora da caixa da prova (8 testes) | `tests/opencode-run.test.ts`, "critério 4" |
| 5 | o gasto soma custo, tempo, ciclos e modelo; `callUsage`: passou; o evento do passo, o gratuito e o quadro, o status em andamento, a queda do condutor e os limites de US$ e de minutos gastos pelo Claude: escrito, falta rodar fora da caixa da prova | 15 | `callUsage`: passou (1 teste); o resto: escrito, falta rodar fora da caixa da prova (6 testes) | `tests/opencode-run.test.ts`, "critério 5" |
| 6 | o pedido mínimo só pede modelos do Claude Code, e o completo vem antes do curto: passou (`claudeModels`); o `probing` com os modelos do Claude no fluxo de `delivered`: escrito, falta rodar fora da caixa da prova | 4 | `claudeModels`: passou (1 teste); o `probing`: dentro do teste do critério 2 | `tests/opencode-run.test.ts`, "critério 6" |
| 7 | a resposta de um modelo do opencode não encerra a parada do plano do Claude: passou (4 testes puros em `tests/plan-limit.test.ts` e 1 em `tests/opencode-run.test.ts`); a parada por `paid_credits` barrando o passo do Claude numa execução de verdade: escrito, falta rodar fora da caixa da prova | 20 (parte do limite do Claude) | passou para o que é puro; o resto: escrito, falta rodar fora da caixa da prova (1 teste) | `tests/plan-limit.test.ts`, "critério 7"; `tests/opencode-run.test.ts`, "critério 7" |

### O que não deu para testar

- Os testes que abrem a caixa (`bwrap`) não rodam na caixa da prova: esta máquina não cria o namespace, e eles pulam com o motivo escrito. Para rodar fora da caixa, numa máquina com `bwrap`: `npm run limitado -- node --test tests/opencode-run.test.ts tests/opencode-check.test.ts tests/opencode-config.test.ts tests/plan-limit.test.ts tests/opencode-call.test.ts tests/opencode-box.test.ts tests/a2-preflight.test.ts tests/a5-limits.test.ts tests/a6-resume.test.ts tests/a10-review.test.ts tests/c3-short.test.ts tests/one-slot.test.ts tests/deadlines.test.ts tests/a3-claude.test.ts tests/a7-tickets.test.ts`.
- O opencode dos testes que abrem a caixa é de mentira (`tests/fake-opencode.mjs`): nenhum modelo de verdade foi usado. O `fake-opencode.mjs` foi conferido só com `node --check` e `--version`.
- O teste de `run` a `delivered` no caminho completo e os dois do caminho curto passam de 5 s, porque rodam a execução inteira. O motivo está em `tests/tempos/motivos.json`.
