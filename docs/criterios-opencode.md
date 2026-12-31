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

## Ticket C2: a caixa do opencode

Prova os critérios 7 e 9 da spec e a parte do 8 que é da caixa. Nada usa a caixa ainda: o `opencodeBox` é chamado só pelos testes. Os números são os deste ticket.

Os testes ficam em `tests/opencode-box.test.ts`. No teste, `critério N` é o número do critério deste ticket (1 a 4). Os que só leem os argumentos do `bwrap` rodam em qualquer máquina. Os que abrem a caixa precisam de `bwrap` com namespaces de usuário; rode `node --test tests/opencode-box.test.ts`.

| # | Critério | Resultado | Onde olhar |
| --- | --- | --- | --- |
| 1 | a caixa do opencode não tem rede, e a do Claude tem; o programa roda pela ponte, e o começo do comando é a ponte, o socket da saída e o programa | passou: 2 testes. Não rodou: 2 testes, que abrem a caixa (conexão direta; pela ponte) | `critério 1` (4 testes) |
| 2 | nada da pessoa entra; entram só a cópia, o programa, a ponte, os sockets, a configuração e a pasta da execução; são 7 montagens a mais que a caixa de comandos | passou: 3 testes. Não rodou: 2 testes, que abrem a caixa (o que a caixa vê; escrita) | `critério 2` (5 testes) |
| 3 | a configuração do Ovenbird fica em `/etc/opencode`, só para leitura, com as variáveis e as regras do ticket; o único servidor é o `ovenbird`; plugin e servidor plantados não rodam com o opencode de verdade | passou: 2 testes (um lê os argumentos; o outro reconhece o opencode de terminal). Passou sem a caixa, com o opencode 2.6.7 e sem `bwrap`: 3 testes com o opencode. Não rodou: 1 teste, que abre a caixa (servidor) | `critério 3` (6 testes) |
| 4 | a caixa do Claude Code e as de comandos e de script não mudam | passou: 2 testes | `critério 4` (2 testes) |

Na 2.6.7, as regras de plugin e de servidor da configuração também barram o que foi plantado, mesmo sem a variável. Por isso, os dois testes que medem a variável rodam sem elas.

### O que não deu para testar

- Os testes que abrem a caixa não rodaram no ambiente de quem escreveu o código: a caixa de comandos não deixa criar namespace (`bwrap: No permissions to create a new namespace`). Eles estão escritos e precisam de `node --test tests/opencode-box.test.ts` numa máquina com `bwrap`.
- Os três testes com o opencode rodaram sem `bwrap`, com links no lugar das montagens da caixa. Conferem a lógica deles e a configuração, não a caixa.
- Agente e comando plantados no projeto não têm teste próprio com o opencode de verdade: o teste só planta plugin e servidor.
- Onde o `opencode` do PATH não é o de terminal, os três testes com ele são pulados, e o teste diz por quê. O aplicativo de janela tem o mesmo nome e não serve: ponha o de terminal antes dele no PATH.
