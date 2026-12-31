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

## Ticket B: a resposta conferida na hora

A ferramenta `answer` é atendida em `serveCommands`, em `src/commands.ts`. O formato e a conferência vêm de `answerTool`, em `src/claude.ts`, a mesma conferência de `readAnswer`. Ninguém pede a ferramenta ainda. No teste, `critério N` é o número deste ticket (1 a 5), que prova os critérios 11 e 12 da spec.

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

## Ticket C2: a caixa do opencode

Prova os critérios 7 e 9 da spec e a parte do 8 que é da caixa. Nada usa a caixa ainda: o `opencodeBox` é chamado só pelos testes. Os números são os deste ticket.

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

A configuração do projeto aceita o opencode para escrever o código, e diz com clareza o que está errado nela. Nada procura o programa `opencode` ainda: isso é do E2. Por enquanto `check`, `run` e `ticket` recusam, com 1, um fluxo que o usa, antes de criar qualquer coisa. Quem usa só o Claude Code não vê diferença.

No teste, `critério N` é o número do critério deste ticket (1 a 5), e a coluna da spec diz de qual critério da spec ele é parte. Os testes ficam em `tests/opencode-config.test.ts`.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | `program: "opencode"` no implementer, de `roles` ou de `short`, é aceito só com `program` e `model`; cada caminho usa o seu | 1 | passou | 2 testes, "critério 1" |
| 2 | outro papel com o opencode dá a linha do papel; `ticket` tem `ticket: writer: ` e `ticket: reader: `; outro programa no implementer tem o texto novo | 2 | passou | 3 testes, "critério 2" |
| 3 | `model` que não começa por `opencode/` e um nome, `effort`, outro campo e `model` que falta têm o texto do ticket | 3 | passou | 3 testes, "critério 3" |
| 4 | `check`, `run` e `ticket` recusam o fluxo que usa o opencode, com uma linha só, antes de criar nada; a recusa vem junto com o erro do `project.json` e do fluxo; `usesOpencode` decide quando há recusa | — (vem do ticket) | passou | 13 testes, "critério 4" |
| 5 | uma configuração só com o Claude Code não muda o que é aceito, recusado nem os textos | 6 | passou | 3 testes, "critério 5" |

Os testes marcados `(abre a caixa)` chegam até `válido` e precisam do `bwrap`; rode `npm run limitado -- node --test tests/opencode-config.test.ts`.

## Ticket F1: uma chamada do opencode

`src/opencode-call.ts` abre o opencode na caixa dele, entrega o pedido pela entrada, acompanha a saída e o encerra quando a resposta é aceita, quando há desvio, quando a pessoa cancela ou quando o tempo acaba. As decisões são funções puras em `src/opencode.ts` (`callEnd` e `opencodeArgs`); `follow`, em `src/claude.ts`, serve às duas chamadas, a do Claude Code e a do opencode. Nada usa essa chamada ainda: ligá-la ao passo do implementador é do F2. Prova os critérios 10, 13 e 16 da spec na parte de uma chamada só.

No teste, `critério N` é o número do critério deste ticket (1 a 4). Os testes ficam em `tests/opencode-call.test.ts`. Os que abrem a caixa, com um opencode de mentira, precisam de `bwrap`: rodam com `npm run limitado -- node --test tests/opencode-call.test.ts` numa máquina com `bwrap`.

| # | Critério | Critério da spec | Resultado | Onde olhar |
| --- | --- | --- | --- | --- |
| 1 | uma chamada com os argumentos de `opencodeArgs`; o pedido de 300 KB chega pela entrada; a saída é lida inteira; a chamada termina sem processo vivo | 10 | 3 de função passaram; 8 que abrem a caixa faltam rodar fora dela | 11 testes, "critério 1" |
| 2 | resposta aceita manda `SIGINT` uma vez, e a resposta vale mesmo com encerramento à força | 13 | 2 de função passaram; 4 que abrem a caixa faltam rodar fora dela | 6 testes, "critério 2" |
| 3 | desvio encerra com `agent_broken`; a lista de ferramentas vale como estava na hora de encerrar | 16 | 9 de função passaram; 6 que abrem a caixa faltam rodar fora dela | 15 testes, "critério 3" |
| 4 | cancelamento e tempo encerram; a resposta aceita vale por cima do tempo | — (vem do ticket) | 4 de função passaram; 4 que abrem a caixa faltam rodar fora dela | 8 testes, "critério 4" |

### O que não deu para testar

- Os 22 testes que abrem a caixa não rodaram nesta máquina: precisam de `bwrap` e de uma máquina que não seja a caixa do Ovenbird, que não abre outra. Falta rodar `npm run limitado -- node --test tests/opencode-call.test.ts` fora dela.
- O opencode de verdade e um modelo de verdade não foram usados: o programa de mentira só segue o roteiro escrito no teste. Como o programa de verdade reage ao `SIGINT` fica para o F2.
