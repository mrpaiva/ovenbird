# Revisão da fatia Opencode

Quem revisou não construiu.

## Ticket A: ler a saída e decidir o desfecho

Revisado: `6bc4d88`, da execução `g22lnq`, sobre `5d5491f`, em 2026-12-30. Os critérios são os do ticket, e a coluna do meio diz de qual da spec cada um é parte.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 13 | passa | Vale a última resposta que terminou bem, também depois de erro, cota ou tempo esgotado |
| 2 | 16 | passa | `sessionID` ausente, vazio, nulo ou numérico não conta como outra conversa; `bash` recusado segue |
| 3 | 18 | passa | `retryAfterMs` negativo, nulo ou grande demais, e evento sem hora: sem `resets_at` e sem exceção |
| 4 | 23 | passa | Os textos são os do ticket, e o corte é em 1000 exatos |
| 5 | 14 e 23 | passa | Cancelado vem antes de tudo, e o tempo, antes dos erros |
| 6 | 15 | passa | Na maior saída real, 7 ciclos, iguais a uma contagem feita à parte |
| 7 | 24 | passa | Fala no trecho antigo e id no novo dá o novo; id com quebra de linha ou acento não vale |
| 8 | só do ticket | passa | Linha pela metade, sem `type` ou com `part` nulo: sem exceção |

37 saídas reais do opencode, guardadas do ensaio, passaram pelo código, e o desfecho, o gasto e o id fazem sentido em todas. De 36 sabotagens, os testes pegaram 33.

### Achados

- **Acertado.** Duas das três sabotagens que passaram quebravam regras do ticket: `provider` sem o ponto, e uma ferramenta apagar o erro. O código estava certo, e cada uma ganhou um teste.
- **Acertado.** `docs/criterios-opencode.md` falava de arquivos que só existem na caixa da execução.
- **Aceito.** Com duas ferramentas proibidas, o texto cita a primeira. O ticket não diz qual, e nenhum teste prende isso.
- **Aceito.** Um erro com tipo vazio dá `: boom`. O ticket só trata o tipo que não é texto.
- **Aceito.** O corte em 1000 pode partir um emoji ao meio, como já faz o do Claude Code.

## Ticket C1: a ponte e a saída

Revisado: `fba3b29`, da execução `kxbsdi`, sobre `b1bf4fb`, em 2026-12-30 e 2026-12-31. Os critérios são os do ticket, e juntos fazem parte do 8 da spec.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 1 | passa | 24 MB nos dois sentidos, com um lado lento, deixam no máximo 88 KB parados na saída |
| 2 | passa | Cerca de 25 pedidos estranhos: nenhum abriu outro endereço |
| 3 | passa | 500 conexões paradas foram soltas; erro numa ponta não derruba as outras |
| 4 | passa | Fechar a saída fecha também as ligações com um destino que nunca fecha a dele |
| 5 | passa | A ponte funciona no `bwrap` sem rede |
| 6 | passa | Código, sinal e programa que não abre |

De 27 sabotagens, os testes pegavam 22. Com os testes novos, pegam 26. A que sobra tira o acompanhamento do destino em `close()`, e o fechamento do cliente já o encerra.

### Achados

- **Acertado.** Um teste comparava 1 MB com `assert.deepEqual`. Quando os bytes não batiam, o Node montava a diferença e gastava gigabytes: 18 GB em menos de um minuto numa sabotagem. O código da saída não crescia. Agora o teste usa `equals`, e a mesma sabotagem falha com menos de 300 MB no total.
- **Acertado.** Quatro sabotagens passavam: a expressão do endereço sem o fim ou com o ponto solto, a ligação ao destino que lança um erro, e o cliente que some no meio da resposta. O código estava certo, e cada caso ganhou teste.
- **Acertado.** `docs/criterios-opencode.md` falava de arquivos que só existem na caixa da execução.
- **Para o C2.** Se a função `log` lançar um erro, ele sobe para o condutor. O C2 deve passar a de `openLog`, que não lança nem com o disco cheio.
- **Acertado depois do PR.** A saída e `src/commands.ts` não limitavam o número de conexões, e com 450 delas o condutor ficou sem arquivos para abrir. Os limites e os testes estão em [criterios-agente.md](../../../docs/criterios-agente.md#o-que-a-caixa-pode-ocupar-no-condutor).
- **Aceito.** Se o cliente some e o destino não fecha nem manda nada, a ligação fica aberta até `close()`.
- **Aceito.** Um pedido recusado muito grande pode perder o texto do `403` pela ponte. A recusa vale do mesmo jeito.
- **Aceito.** Um programa morto por um sinal de tempo real (testados o 34 e o 64) sai da ponte com código 0.
- **Aceito.** Um `SIGTERM` nos primeiros 40 ms encerra a ponte antes de ela abrir o programa.

## Ticket D: a cota gratuita no registro e nas telas

Revisado: `608c86e`, da execução `rcl6ll`, sobre `b1bf4fb`, em 2026-12-31, e depois com a `main` em `745de23`. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 21 | passa | Os textos são os da spec; sem `resets_at`, a linha da hora não sai |
| 2 | 21 | passa | `pending` e `stats` leem a lista de paradas; `resume` não libera gasto nem minutos |
| 3 | 22 | passa | O quadro usa a mesma linha da hora do limite do plano |
| 4 | 21 e 22 | passa | `src/plan-limit.ts` não mudou, e `free_limit` não pausa outra execução |

De 6 sabotagens, os testes pegaram as 6. Todos os lugares de `src/` que conhecem as outras paradas foram procurados: nenhum ficou sem `free_limit`.

### Achados

- **Acertado.** `docs/criterios-opencode.md` falava da lista de testes da caixa e repetia o começo do documento.
- **Para o G.** Se `resets_at` não for uma data, o `status` mostra a linha mesmo assim. Já era assim com o limite do plano. O G só deve gravar uma data válida.

## Ticket C2: a caixa do opencode

Revisado: `abb0256`, da execução `z25ek1`, sobre `6e19622`, em 2026-12-31, e depois com a `main` em `6f37ee6`. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 7 e 8 | passa | De dentro da caixa, a conexão direta falha, e pela ponte só `opencode.ai:443` responde |
| 2 | 7 | passa | Nada da pessoa entra, nem com `OPENCODE_API_KEY` exportada; `/etc`, `/tmp`, `/work` e os processos foram listados |
| 3 | 9 | passa | Com o opencode 2.7.0, plugin, servidor e agente plantados não agem; sem a variável e as regras, agem |
| 4 | 7 | passa | `programBox` e `commandBox` montam o mesmo de antes |

De 13 sabotagens, os testes pegaram as 13.

### Achados

- **Acertado.** Nenhum teste com o opencode de verdade plantava um agente. Agora planta um com o nome do agente que o programa usa, e o texto dele não chega ao modelo.
- **Acertado.** O teste que lista o que a caixa vê não conferia `/etc`, `/tmp`, `/work` nem os processos.
- **Acertado.** `docs/criterios-monolito-modular.md` falava de seis arquivos abertos pelo caminho, e agora são sete; o comentário de `closedBox` falava de duas caixas.
- **Para o F.** A saída deve receber a função `log` de `openLog`, como dito no C1.

## Ticket E1: a configuração aceita o opencode

Revisado: `1d4ef75`, da execução `jthl8o`, sobre `6f37ee6`, em 2026-12-31, e depois com a `main` em `0c5a57d`. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 1 | passa | Só `program` e `model`; cada caminho usa o seu |
| 2 | 2 | passa | Uma linha para cada papel errado, também em `ticket` |
| 3 | 3 | passa | Os 8 casos do ticket, refeitos fora da execução, dão o texto esperado |
| 4 | do ticket | passa | `check`, `run` e `ticket` recusam uma vez só, e nada é criado |
| 5 | 6 | passa | Os testes da configuração do Claude Code passam sem mudança |

De 14 sabotagens, os testes pegavam 13. Com o teste novo, pegam as 14.

### Achados

- **Acertado.** Nenhum teste punha o opencode só no caminho completo de um fluxo que também tem o curto. O código estava certo.
- **Acertado.** Faltava o teste da recusa junto com um erro do fluxo.
- **Aceito.** Um erro que o Ovenbird acha antes, como um campo desconhecido no `project.json`, sai sozinho, e a recusa só depois do conserto. Já é assim com os erros do `claude.json`.

## Ticket B: a resposta conferida na hora

Revisado: `3ce870b`, da execução `kx6w9g`, sobre `8d76a81`, em 2026-12-31. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 12 | passa | O formato oferecido é o mesmo que o implementador recebe no Claude Code |
| 2 | 12 | passa | Aceita na hora, também com 100 comandos esperando ou um rodando |
| 3 | 12 | passa | O motivo volta como erro, e a resposta seguinte é aceita |
| 4 | 11 | passa | `run` não muda; `tests/connection-limit.test.ts` passa sem mudança |
| 5 | 16 | passa | `listed()` só vira verdadeiro com `tools/list` |

De 13 sabotagens, os testes pegaram as 13. Com o opencode 2.7.0 de verdade e um provedor falso, duas respostas recusadas e uma aceita chegaram à saída como `src/opencode.ts` espera.

### Achados

- **Acertado.** O motivo da recusa repetia inteiro o veredito recebido: 900 mil caracteres voltavam ao modelo e gastavam o contexto dele. Agora são no máximo 2.000.
- **Aceito.** `answerTool` confere sempre como se a pessoa ainda não tivesse decidido nada. Para quem escreve o código não muda nada; importa se o opencode atender outros papéis.

## Ticket E2: a conferência da máquina e o aviso

Revisado: `a9bfcf5`, da execução `jbf6ti`, sobre `8d76a81`, em 2026-12-31, e depois com a `main` em `846a7e5`. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 4 | passa | Cada linha do ticket pelo `ovenbird check`, na caixa de verdade; com o opencode 2.7.0 de terminal, `válido` |
| 2 | 4 | passa | A lista de modelos e o código plantado saem da mesma chamada; sem a variável e as regras, o 2.7.0 roda os dois plantados |
| 3 | 5 | passa | Uma linha por modelo, `roles` antes de `short`; `ticket`, `status`, `answer` e `resume` calados |
| 4 | do ticket | passa | Só o `run` recusa, e nada é criado |
| 5 | 6 | passa | Sem o opencode no fluxo, nenhuma caixa dele abre |

De 22 sabotagens, os testes pegavam 19. Com os testes novos, pegam as 22.

### Achados

- **Acertado.** Faltavam três testes: a lista que falha e explica na saída comum; a caixa que não isola numa máquina sem o opencode; e o aviso do opencode junto com o do filtro do git. O código estava certo nos três.
- **Acertado.** `docs/criterios-opencode.md` dizia que faltava rodar os testes que abrem a caixa. Eles rodaram, no computador e na nuvem.
- **Aceito.** Os testes que abrem a caixa são pulados se o `bwrap` da máquina não funciona. No CI, os outros testes de caixa falhariam antes disso.

## Ticket F1: uma chamada do opencode

Revisado: `a987d6f`, da execução `ov04pv`, sobre `8d76a81`, em 2026-12-31, e depois com a `main` em `9dc21a1`. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 10 | passa | 300 KB pela entrada; a última linha sem quebra só conta se for um JSON completo; nenhum processo sobra |
| 2 | 13 | passa | Um `SIGINT` só; quem o ignora é encerrado em 10 s, e a resposta vale |
| 3 | 16 | passa | Os três desvios encerram, com as mesmas condições de `turnOutcome` |
| 4 | do ticket | passa | O cancelamento vale por cima de outro motivo; o tempo não apaga a resposta |

Com o opencode 2.7.0 de verdade e um provedor falso que se cala depois da resposta, a chamada terminou em 1,7 s, com `done`. Sem resposta nenhuma, terminou no limite de 8 s.

De 18 sabotagens, os testes pegavam 12, e uma travava, que é o próprio defeito dela: não encerrar à força. Com os testes novos, pegam mais 4. As 2 que sobram estão abaixo.

### Achados

- **Acertado.** Faltavam quatro provas: um sinal só para quem demora; pedir a lista e falar entre as duas leituras de uma volta; a saída da chamada anterior não valer na seguinte; e o log dela continuar. O código estava certo nas quatro.
- **Aceito.** Se a pessoa cancela mais de 7 s depois de a chamada já estar encerrando, o prazo que vale é o primeiro. Nenhum teste prende isso, porque esperaria os 10 s.
- **Aceito.** Num cancelamento por cima de outro motivo, `listed` fica como estava no primeiro. Nada muda para quem usa: o cancelamento vem antes.
- **Para outro PR.** `follow` guarda na memória uma linha que nunca termina, sem limite. Já era assim com o Claude Code, e é defeito.
- **Para o F2.** Com o tempo esgotado e sem resposta, `turnOutcome` sozinha diz `agent_broken`. Quem chama precisa olhar `stop` antes.

## Ticket F2: o opencode escreve o código de uma execução

Revisado: `435f1a7`, da execução `riuet3`, sobre `e7c6c11`, em 2026-12-31, e depois com a `main` em `8359767`. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 5 | passa | O `run` cria a execução e avisa que o código sai do computador |
| 2 | 8 e 10 | passa | O texto é o do Claude Code com uma parte a mais; vale o programa do caminho; nenhum id do Ovenbird nos argumentos |
| 3 | 11 e 12 | passa | O comando roda na caixa sem rede; a resposta corrigida vale |
| 4 | 13 e 16 | passa | Cada desfecho, com o tempo esgotado e o cancelamento no meio do passo |
| 5 | 15 | passa | O gasto fica no evento também quando a visita falha ou é cancelada |
| 6 | do ticket | passa | Nenhum pedido mínimo ao opencode |
| 7 | 20, em parte | passa | `paid_credits` de outra execução barra o Claude e não barra o opencode |

De 27 sabotagens, os testes pegavam 22. Com um teste a mais, pegam 24. As 3 que sobram estão abaixo.

### Achados

- **Acertado.** Seis testes da entrega falhavam fora da caixa da prova, por erro deles: quatro aprovavam antes de a execução parar, e dois procuravam em `step_finished` o gasto de uma visita que falhou. O código não mudou.
- **Acertado.** Faltava provar que a saída e a ferramenta de comando se fecham com o passo.
- **Aceito.** Três sabotagens não mudam o que se vê. Ler a saída antiga do opencode como se fosse do Claude não acha nada nela. Devolver a vaga só no fim não faz o implementador esperar outra. E tirar a primeira das duas conferências do limite do plano não muda o desfecho, porque a segunda, com a vaga na mão, barra do mesmo jeito: já era assim com o Claude Code.
- **Para o I.** Uma visita interrompida abre outra conversa, mesmo que a anterior já tenha uma resposta aceita na saída.

## Ticket G: a cota de um modelo vale para todas as execuções

Revisado: `a818d07`, da execução `111hqs`, sobre `25929d2`, em 2026-12-31. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 19 | passa | A pausa leva o modelo, a hora e a execução de onde veio, com qualquer login; quem esperou a vaga confere de novo; o opencode não abre |
| 2 | 19 | passa | A hora exata da volta, a resposta do mesmo modelo, a parada mais recente e a da própria execução |
| 3 | 18, menos a conversa | passa | O `resume` tenta uma vez, e a resposta libera a execução seguinte |
| 4 | 20 | passa | A cota não entra no limite do plano, nem o contrário |

De 21 sabotagens, os testes pegavam 17. Com um teste a mais, pegam 18. As 3 que sobram estão abaixo.

### Achados

- **Acertado.** Faltava provar que a parada da própria execução não a pausa numa visita seguinte. O código estava certo.
- **Acertado.** Um comentário de `quotaFacts` dizia que nenhuma pausa com gasto conta como resposta. Só a da cota não conta. Um teste do ticket D dizia no título que a cota não pausa outra execução, o que deixou de valer. E um teste retomava a execução sem esperar o condutor sair.
- **Aceito.** Três sabotagens não mudam o que se vê. Tirar a primeira das duas conferências não muda o desfecho, porque a segunda, com a vaga na mão, barra do mesmo jeito. Guardar também as respostas do Claude não libera nada, porque o nome do modelo é comparado inteiro. E contar a pausa da cota como resposta não a encerra, porque a visita começou antes dela.
- **Para o J.** `docs/fluxo.md` ainda só fala do limite do plano nas pausas causadas por outra execução.

## Ticket H: o provedor que não responde

Revisado: `5cdeed0`, da execução `tgmd0h`, sobre `43f1de7`, em 2026-12-31, e depois com a `main` em `df9ebac`. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 17 | passa | Os 600 s exatos, contados do último avanço; só os bytes que chegam do provedor contam; comando rodando não é silêncio |
| 2 | 17 | passa | A sequência de `retry` conta do primeiro dela, mesmo com bytes; outro evento a acaba |
| 3 | 17 | passa | O motivo é o da hora de encerrar, e uma resposta aceita depois do sinal ainda vale |
| 4 | 23 | passa | Os textos de cada erro, o gasto somado, e o `resume` que tenta de novo |

Com o opencode 2.7.0 de verdade, um provedor falso que só responde 500 e o limite em 8 s, a chamada terminou em 10 s, com o motivo do último `retry`.

De 26 sabotagens, os testes pegavam 23. Com três testes a mais, pegam as 26.

### Achados

- **Acertado.** Faltavam três provas: um evento no meio de uma leitura acaba a sequência que já corria; um `retry` escrito só depois do sinal não vira o motivo; e a hora do último byte é contada da abertura da chamada. O código estava certo nas três.
- **Acertado.** O nome de um teste falava da lista de ferramentas, e ele prova a troca de conversa.
- **Aceito.** Nenhum teste prende a ligação do silêncio ao `ovenbird run`, porque o limite não se troca de fora. Foi vista uma vez, com o limite em 3 s numa cópia do código.
- **Para o J.** `docs/fluxo.md` e `docs/design.md` só falam dos 15 minutos do Claude Code.

## Ticket I1: o lembrete na mesma conversa

Revisado: `9121fb4`, da execução `xm4y0k`, sobre `ece9a4b`, em 2026-12-31, já com a `main` em `51200dc`. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 14 | passa | Dois lembretes e a terceira falha; o motivo de cada recusa; sem id, o texto inteiro com o aviso; os outros desfechos encerram como hoje |
| 2 | 24 | passa | Outro `sessionID` é `agent_broken`; vazio não conta |
| 3 | 15 | passa | Um começo e um fim, o gasto somado, a vaga na mão, a saída e o log lidos só no trecho de cada chamada |
| 4 | 15 | passa | O `cancel`, os US$ e os minutos; entre duas chamadas, o `cancel` só foi lido |

De 30 sabotagens, os testes pegavam 27. Com um teste a mais, pegam 28. As duas que sobram estão em "Aceito".

### Achados

- **Acertado.** Faltava a prova do opencode que some do PATH entre a primeira chamada e o lembrete: `agent_broken`, com o gasto da primeira.
- **Aceito.** O `cancel` pedido entre duas chamadas não tem teste: a janela é curta demais, e o ticket já dizia isso.
- **Aceito.** Nenhum teste prende a caixa montada de novo antes do lembrete. Ela confere outra vez se o agente trocou por um link uma pasta do caminho de um arquivo protegido. Usar a caixa antiga passaria nos testes.
- **Aceito.** `src/prover.ts` mudou fora do Scope: `readTail` ganhou um começo opcional. Sem ele, nada muda.

## Ticket I2: a retomada na mesma conversa

Revisado: `508af1d`, da execução `km1zux`, sobre `5e59a9e`, em 2027-01-01, já com a `main` em `f48071b`. Os critérios são os do ticket.

| # | Da spec | Resultado | O que foi conferido |
| --- | --- | --- | --- |
| 1 | 24 e 18 | passa | A conversa continua depois de cota, limite, erro, desvio, troca e `kill -9`, com a mesma chave; sem fala, sem id ou sem pasta, abre outra |
| 2 | 24 | passa | O texto curto com o motivo do último trecho que falou, e sem ele quando o modelo só foi interrompido |
| 3 | 24 | passa | A resposta no disco vale sem chamar o programa, com o gasto contado uma vez |
| 4 | 18 | passa | O `cancel` encerra em até 5 s, com a caixa vazia |

De 27 sabotagens, os testes pegavam 23. Com quatro testes a mais, pegam as 27.

### Achados

- **Acertado.** Faltavam quatro provas, e o código estava certo nas quatro: a troca de conversa na própria retomada; os trechos de uma conversa perdida, que não contam na seguinte; a saída que falta; e o gasto da resposta no disco, que é só o da saída dela.
- **Aceito.** Depois de uma parada como `ticket_altered`, o total fica certo, mas o `status` segue com `ao menos`. Vem de `src/state.ts`, fora do ticket.
- **Fora do ticket.** O Claude Code também perde a resposta do disco depois de `ticket_altered`. Já era assim.
- **Para o J.** `docs/situacao.md` diz que nenhum modelo de verdade passou por uma execução. Um passou, em 2026-12-31, no exemplo da Entrega.

## Ticket J: a documentação

Revisado: `a493f5b`, da execução `6bpfh5`, sobre `5e7c49e`, em 2027-01-01. Os critérios são os do ticket.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 1 | passa | A versão, o endereço e a recusa de `check` são os de `opencodeProblems` |
| 2 | passa | O exemplo passa em `checkRuntime`, e o que sai do computador é o que `cloudWarnings` diz |
| 3 | passa | A cota por modelo, os dois lembretes, os 10 minutos e a sequência de recusas conferem com `plan-limit.ts` e `opencode.ts` |
| 4 | passa | As duas páginas dizem de quem são os 15 minutos e os 400 usos, e o que vale para o opencode |
| 5 | passa | Os quatro arquivos que faltavam têm linha, e um arquivo novo sem linha faz o teste falhar |
| 6 | passa | As três páginas dizem o que vale agora, sem ir além do que foi provado |

Onze trechos da documentação estragados de propósito: os testes pegaram os onze. Os seis casos do ticket passam.

### Achados

- **Acertado.** O teste que pede uma linha para cada arquivo lia só o primeiro nível de `src/`, e falharia quando um módulo virasse pasta, nas partes 14 a 23 da issue 76.
- **Acertado.** `docs/projeto.md` explica o `claude.json` e não apontava para a seção nova.
- **Fica como está.** As frases só a leitura confere: os testes prendem os números, os nomes, o exemplo e os endereços.
