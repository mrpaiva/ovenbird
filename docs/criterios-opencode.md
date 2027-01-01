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

O motivo `free_limit` existe e é mostrado pelo `status`, pelo `pending`, pelo `stats` e pelo quadro. Desde o F2 o passo do opencode grava essa parada; desde o G ela pausa as outras execuções antes de elas chamarem o mesmo modelo do opencode, e não conta como limite do plano do Claude; o `resume` não libera gasto nem minutos para ele.

Os critérios 1 a 4 são os do ticket, e provam os critérios 21 e 22 da spec.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | `status` mostra `estado: waiting (free_limit)`, o detalhe, `o limite volta em:` com a hora de `resets_at`, e o `resume`; sem `resets_at`, a linha da hora não aparece | passou | `critério 1` (2 testes) em `tests/opencode-limit.test.ts` |
| 2 | `pending` lista a parada como um limite, sem o campo `releases`; `resume` não libera gasto nem minutos; `stats` conta `cota gratuita do opencode` | passou | `critério 2` (3 testes) em `tests/opencode-limit.test.ts` |
| 3 | o quadro pergunta `A cota gratuita do opencode acabou no meio de <etapa>. Continuo?`, com a hora da volta em `why`; antes da etapa, diz `antes`; sem hora, ou com uma que não é data, não há `why` | passou | `critério 3` (3 testes) em `tests/board.test.ts` |
| 4 | as outras quatro paradas mantêm o texto; `isPlanLimit` não reconhece `free_limit`; a regra do limite do plano não conta essa parada; quem pausa as outras por ela é a regra da cota, do ticket G | passou | `critério 4` (3 testes) em `tests/opencode-limit.test.ts` e (1 teste) em `tests/board.test.ts` |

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

No teste, `critério N` é o número do critério deste ticket (1 a 5), e a coluna da spec diz de qual critério da spec ele é parte. Os testes ficam em `tests/opencode-config.test.ts`.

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

No teste, `critério N` é o número do critério deste ticket (1 a 4). Os testes ficam em `tests/opencode-call.test.ts`. Os que abrem a caixa, com um opencode de mentira, precisam de `bwrap`: rodam com `npm run limitado -- node --test tests/opencode-call.test.ts` numa máquina com `bwrap`.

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

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | `run` cria a execução com o opencode no implementer, com o aviso na saída de erro, sem recusar | 5 | passou | 1 teste, "critério 1" |
| 2 | o texto e os argumentos do opencode; de `run` a `delivered` nos dois caminhos; a saída como único caminho para fora, o que ela recusa no log do passo; e o programa que saiu do PATH | 8 e 10 | passou | 9 testes, "critério 2" |
| 3 | o comando vai para a caixa de comandos; a resposta recusada volta com o motivo, e a corrigida vale | 11 e 12 | passou | 3 testes, "critério 3" |
| 4 | `no_change`, arquivo protegido, sem as ferramentas, ferramenta indevida, tempo, cancelamento, cota gratuita com o modelo na pausa, e a recusa guardada que vai no pedido seguinte | 13 e 16 | passou | 9 testes, "critério 4" |
| 5 | o gasto soma custo, tempo, ciclos e modelo; o gratuito soma 0, sem `ao menos` no `status` e no quadro; a queda do condutor; e o limite gasto pelo Claude | 15 | passou | 7 testes, "critério 5" |
| 6 | o pedido mínimo só pede modelos do Claude Code, e o completo vem antes do curto | — (vem do ticket) | passou | 1 teste, "critério 6", e o do caminho completo |
| 7 | a parada do plano do Claude não barra o opencode, e a resposta do opencode não a encerra | 20, a parte do limite do Claude | passou | 2 testes em `tests/opencode-run.test.ts` e os de `tests/plan-limit.test.ts` |

Os testes que abrem a caixa precisam de `bwrap`: `npm run limitado -- node --test tests/opencode-run.test.ts`.

### O que não deu para testar

- Nos testes, o opencode é o programa de mentira `tests/fake-opencode.mjs`; fora dos testes, em 2026-12-31, o exemplo da Entrega foi até o fim com o DeepSeek gratuito, uma vez.

## Ticket G: a cota de um modelo vale para todas as execuções

A cota gratuita de um modelo do opencode que acaba numa execução pausa as outras antes de elas chamarem esse modelo, com a hora em que ela volta. A regra fica em `src/plan-limit.ts`, separada da do limite do plano do Claude: a da cota compara o nome inteiro do modelo e não olha o login, porque o opencode não usa conta. O `limitWarnings` do `ovenbird ticket` continua só com o plano do Claude.

No teste, `critério N` é o número deste ticket (1 a 4). Os critérios 1 e 2 são da spec 19; o 3, da 18 (a conversa retomada é do I2); o 4, da 20. Os testes ficam em `tests/plan-limit.test.ts`, com `parte G` no nome, e em `tests/opencode-quota.test.ts`, que abre a caixa.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | a pausa leva o modelo, a hora de volta e a execução de onde veio; vale para outro login; quem esperou a vaga confere outra vez; nada é cobrado nem o opencode abre | 19 | passou (2 testes em `plan-limit`, "critério 1") e (3 em `opencode-quota`, "critério 1") | `critério 1` |
| 2 | a hora que passou, ou a resposta do mesmo modelo, não pausa; outro modelo e o Claude não liberam; a parada mais recente decide; a da própria execução não pausa; uma pausa de outra execução não é parada nova; a visita que começou antes da parada não a encerra | 19 | passou (9 testes em `plan-limit`, "critério 2") e (2 em `opencode-quota`, "critério 2") | `critério 2` |
| 3 | o `resume` tenta uma vez; se a cota ainda bate, pausa de novo com a hora nova; a execução seguinte passa depois da resposta do modelo | 18 | passou (1 teste em `plan-limit`, "critério 3") e (1 em `opencode-quota`, com três execuções) | `critério 3` |
| 4 | a cota não entra no limite do plano, e o limite do plano não entra na cota; a resposta do Claude não encerra a cota; o testador, o planejador e o revisor das outras começam; o opencode como primeiro agente | 20 | passou (3 testes em `plan-limit`, "critério 4") e (2 em `opencode-quota`, "critério 4") | `critério 4` |

Comando para rodar tudo, numa máquina com `bwrap`: `npm run limitado -- node --test tests/opencode-quota.test.ts tests/plan-limit.test.ts`.

### O que não deu para testar

- A cota do `opencode.ai` de verdade: a prova não tem rede, e o valor da cota não é público. Os testes usam o opencode de mentira, que responde `provider.free-limit` com a hora que o roteiro pede.

## Ticket H: o provedor que não responde

Um opencode que não responde encerra o passo em 10 minutos, com o motivo. O silêncio conta do último avanço: um evento que não é `retry`, um byte que chega do `opencode.ai` (a saída anota a hora do último byte, e não olha o conteúdo), ou um comando do agente rodando. Uma sequência de `retry` encerra no primeiro `retry` 10 minutos depois do primeiro dela, mesmo com bytes no meio. As contas são funções puras em `src/opencode.ts` (`beat`, `isStuck`, `callEnd`, `turnOutcome`, `silencedTurn`); `src/opencode-call.ts` só dá a elas o que lê em cada volta. Quando o silêncio encerra, o motivo é o da hora de encerrar: o que o programa escreve depois do sinal não muda o motivo nem vira desvio, e uma resposta aceita ainda vale, mesmo que um desvio tenha vindo junto.

No teste, `critério N` é o número deste ticket (1 a 4). Os testes ficam em `tests/opencode-errors.test.ts`, com `issue 171, parte H` no nome, inclusive os que abrem a caixa com `runOpencode`. `tests/opencode-call.test.ts` ganha só o argumento novo (`heardAt`, e `stuck` em `callEnd`).

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | o silêncio de 10 minutos encerra com o motivo; bytes do provedor contam e os do programa não; a saída anota só o último byte do provedor; um comando rodando não é silêncio | 17 | passou (10 testes, "critério 1") e (5, com `(abre a caixa)`) | `critério 1` |
| 2 | a sequência de `retry` encerra 10 minutos depois do primeiro dela, com bytes ou sem | 17 | passou (9 testes, "critério 2") e (2) | `critério 2` |
| 3 | o motivo: o último `retry`, a mensagem cortada, `free_limit`; a ordem entre resposta, desvio, silêncio e tempo; o que vale depois do sinal | 17 | passou (18 testes, "critério 3") e (5) | `critério 3` |
| 4 | o erro do provedor vira `agent_unavailable` ou `agent_broken`, com o texto de hoje, e o `resume` tenta de novo | 23 | passou (4 testes, com `(abre a caixa)`) | `critério 4` |

Comando para rodar tudo, numa máquina com `bwrap`: `npm run limitado -- node --test tests/opencode-errors.test.ts tests/opencode-call.test.ts`. Sem `bwrap`, os testes com `(abre a caixa)` pulam, e os de `tests/opencode-call.test.ts` falham ao abrir a caixa.

### O que não deu para testar

- A espera de 10 minutos de verdade: nenhum teste espera isso. O limite de 600 s é conferido pelos números escritos nos testes puros, e os de caixa trocam o limite para 1.5 s.
- A ligação por `ovenbird run` até o silêncio: o limite não se troca de fora da chamada, e nenhum teste a prende. Foi vista uma vez na revisão, com o limite trocado para 3 s numa cópia do código: o programa calado encerrou, e um comando de 5 s segurou a chamada.
- O `opencode.ai` de verdade fora do ar. Na revisão, o opencode 2.7.0 de verdade, com um provedor falso que só responde 500 e o limite em 8 s, encerrou com `provider.internal: boom do servidor`.

## Ticket I1: o lembrete na mesma conversa

Um modelo que termina sem chamar `ovenbird_answer`, ou que responde com uma resposta que não serve, recebe um lembrete na mesma conversa: até duas vezes por abertura do passo. Na terceira falha, o passo grava `failed` com `invalid_verdict`, e a pessoa decide pelo `resume`. A chamada com lembrete leva `--session` com o id da conversa que veio da saída; sem id que sirva, abre outra com o texto inteiro, o aviso de que a conversa se perdeu e o motivo. O gasto do passo é a soma das chamadas, e o lembrete não passa por cima do cancelamento nem dos limites.

As contas são funções puras em `src/opencode.ts`: `afterTurn` (lembrete ou fim, com `MAX_REMINDERS`), `sumUsage` e `leftAfter`, além de `emptyTurn` com o id da conversa continuada. O laço fica em `talkToOpencode`, em `src/agent.ts`, e `runOpencode` (em `src/opencode-call.ts`) acrescenta à saída com `--- ovenbird: lembrete N ---` e lê só o que a chamada escreveu. `readTail`, `follow` e `exitProblem` ganham o ponto de partida, opcional: sem ele, nada muda.

No teste, `critério N` é o número deste ticket (1 a 4). Os testes ficam em `tests/opencode-reminder.test.ts`, com `issue 171, parte I1` no nome. Os de texto, que não abrem a caixa, rodam em qualquer máquina; os que abrem a caixa pulam sem `bwrap` com o namespace.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | o lembrete duas vezes, o motivo da recusa, o texto da terceira falha; os outros desfechos encerram como hoje; na caixa, a conversa continua com `--session`, o lembrete sem id vai com o texto inteiro, e a cota na chamada do lembrete pausa | 14 | passou (12 testes, 9 com a caixa) | `critério 1` |
| 2 | um evento com outro `sessionID` é `agent_broken`, também contra a conversa que a chamada levou em `--session`; um id vazio não conta | 24 | passou (4 testes, 2 com a caixa) | `critério 2` |
| 3 | um `step_started` e um fim só para o passo, com a soma das chamadas, inclusive na falha e na pausa; a vaga fica na mão; as linhas de aviso; o motivo do segundo lembrete; a linha que cada chamada escreveu no log | 15 | passou (10 testes, 6 com a caixa) | `critério 3` |
| 4 | o que sobra é o de antes menos o gasto, nunca menos que zero; o `cancel` e o limite de US$ ou de minutos, na chamada do lembrete | 15 | passou (4 testes, 3 com a caixa) | `critério 4` |

Comando para rodar tudo, numa máquina com `bwrap` que cria o namespace: `npm run limitado -- node --test tests/opencode-reminder.test.ts`. Fora dela, os testes com `(abre a caixa)` pulam.

### O que não deu para testar

- O `cancel` e os minutos que acabam **entre** duas chamadas: a janela é curta demais para um teste controlar, porque uma chamada em andamento já para sozinha nos dois casos. Os testes pegam o `cancel` durante a chamada do lembrete, e uma segunda chamada que para no tempo que sobrou, com o texto de hoje, `no meio do passo`.
- O opencode de verdade: o lembrete foi testado só com o opencode de mentira de `tests/fake-opencode.mjs`. Se o programa de verdade repete o id em cada evento, ou escreve a resposta de um jeito que o de mentira não escreve, isso não foi visto.
- A caixa montada de novo antes do lembrete, que confere outra vez os links: nenhum teste falha se a antiga for usada.

## Ticket I2: a retomada na mesma conversa

Uma visita do opencode retomada continua a conversa dela com `--session`, com a mesma chave `session` do passo, quando um trecho da conversa já terminou uma fala, o id serve e a pasta `opencode/` existe e não está vazia. Sem isso, abre outra conversa, com o texto inteiro, o aviso de que a conversa se perdeu e uma chave nova, como antes. A retomada manda só o texto curto de `writeContinue`, com o motivo da última recusa se ela existia. Uma resposta aceita que ficou na saída vale sem chamar o programa, e o gasto dela é o das chamadas da saída.

As contas são funções puras em `src/opencode.ts`: `readPiece` (a saída, com os lembretes), `resumeTalk` (continuar, responder do disco ou abrir outra), `lastRefusal` (o motivo do texto curto), `outcomeOnDisk`, que `resumeTalk` e `lastRefusal` dividem, `spentTold`, que diz se um evento já trouxe o gasto da saída, e `outputUnread`, que diz se a última saída ainda não foi lida. O gasto da resposta do disco é zero só quando um evento depois do começo do passo já o disse; uma parada antes de ler a resposta, como a cópia que sumiu, não o perde. Uma parada que o condutor grava sem ler a saída, como `ticket_altered` ou `checks_broken`, também não perde a resposta nem o gasto dela. `src/agent.ts` lê os trechos do disco em `readOpencodeTalk` e confere a pasta em `hasOpencodeData`; `readLines`, de `src/claude.ts`, é exportada para isso. `src/opencode-call.ts` escreve o lembrete com `reminderLine`, a mesma linha que `readPiece` reconhece.

No teste, `critério N` é o número deste ticket (1 a 4). Os testes ficam em `tests/opencode-resume.test.ts`, com `issue 171, parte I2` no nome. Os que só leem texto rodam em qualquer máquina; os que abrem a caixa pulam sem `bwrap` com o namespace.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | a conversa continua com `--session` depois de `free_limit`, de limite, de falha, de condutor morto, de desvio e de troca; sem fala ou com id ruim, outra conversa; a visita nova abre outra | 24 | passou (2 puros e 16 com a caixa) | `critério 1` |
| 2 | o texto curto leva a recusa do último trecho que falou; sem recusa, o texto de hoje; a conversa nova leva o motivo no texto inteiro | 24 | passou (1 puro e 4 com a caixa) | `critério 2` |
| 3 | a resposta aceita no último trecho vale sem o programa: com o gasto da saída, o tempo até a última escrita, e zero quando já foi lida; `copy_broken` e `proof_altered` valem de novo; a de input vazio não vale; vale também depois de uma parada que não leu a saída, como `ticket_altered` e `checks_broken` | 24 | passou (3 puros, 7 com a execução montada à mão e 7 com a caixa) | `critério 3` |
| 4 | `cancel` no meio da chamada que continua a conversa para em até 5 s, com `changes.patch` e a caixa vazia; com o opencode que ignora o SIGINT também | 18 | passou (1 puro e 2 com a caixa) | `critério 4` |

Os 29 que abrem a caixa pulam numa máquina em que o `bwrap` não cria o namespace. Comando para rodar tudo: `npm run limitado -- node --test tests/opencode-resume.test.ts`.

### O que não deu para testar

- O opencode de verdade: a retomada foi testada só com o opencode de mentira de `tests/fake-opencode.mjs`. Se o programa de verdade repete o id em cada evento, ou escreve a resposta de um jeito que o de mentira não escreve, isso não foi visto.
- Uma pasta `opencode/` com coisas, mas sem a conversa: o opencode cria em silêncio uma conversa vazia quando o id não existe, e essa pasta não é percebida. Só acontece se alguém mexer nela à mão.
- `proof_altered` depois de uma resposta: só visto com o motivo trocado à mão em `events.jsonl`, com a execução parada. O implementador não chega a esse motivo sozinho depois de responder.
- Depois de uma parada sem gasto, como `copy_broken` ou `ticket_altered`, o `status` continua dizendo `ao menos`, mesmo com o total já completo depois que a resposta é lida. A marca vem de `src/state.ts`, que ficou fora deste ticket; o total está certo.
- `checks_broken` depois de uma resposta só foi visto com o evento gravado à mão, num fluxo sem prova.

## Ticket J: a documentação

A documentação diz como ligar o opencode para escrever o código, o que ele pede, o que sai do computador e o que acontece quando a cota acaba; um teste exige uma linha em `docs/arquivos.md` para cada arquivo de `src/`.

Os testes ficam em `tests/opencode-docs.test.ts`, com `issue 171, parte J, critério N` no nome. No teste, `critério N` é o número deste ticket (1 a 6).

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | `docs/instalacao.md` diz a versão 2.6.7, que é a de `src/preflight.ts`, e o endereço `https://opencode.ai` | — (vem do ticket) | passou | 1 teste, "critério 1" |
| 2 | a Seção de `docs/fluxo.md` tem um bloco `json` que `checkRuntime` aceita, só o implementador usa o opencode, e o aviso de saída traz só endereços que a Seção diz | — (vem do ticket) | passou | 1 teste, "critério 2" |
| 3 | os 10 minutos, os dois lembretes, `invalid_verdict`, `agent_unavailable` e `ovenbird resume` estão na Seção, com os números do código; o `Quanto gasta` aponta para ela | — (vem do ticket) | passou | 1 teste, "critério 3" |
| 4 | 15 minutos e 400 usos de ferramenta são do Claude Code, e as linhas que os dizem também dizem o que vale para o opencode | — (vem do ticket) | passou | 1 teste, "critério 4" |
| 5 | cada arquivo de `src/` tem uma linha em `docs/arquivos.md`; um arquivo novo sem linha faz o teste falhar com o nome dele; a conversa fica na pasta `opencode/` | — (vem do ticket) | passou | 3 testes, "critério 5" |
| 6 | visão, design e situação apontam para a Seção, e o Contrato do design diz `opencode.ai` | — (vem do ticket) | passou | 1 teste, "critério 6" |

Comando para rodar: `npm run limitado -- node --test tests/opencode-docs.test.ts`.

### O que não deu para testar

- Se o texto basta para uma pessoa ligar o opencode sozinha, e se cada frase é fiel ao código. Os testes conferem o exemplo, os números, os nomes e a lista de arquivos; as frases só a leitura confere.
