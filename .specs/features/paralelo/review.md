verified_sha: 75c33c1b7e16326a5fca6c12394d2ee16f25fc1c
fix_pass_sha: 96ee08c6971ff643318dfd9f497baebc98d93458

# Revisão da fatia Paralelo

Cada issue da fatia tem a sua entrega e a sua revisão. Aqui estão a da [issue 38](https://github.com/mrpaiva/ovenbird/issues/38), a que se referem os dois commits do topo, a da [issue 39](https://github.com/mrpaiva/ovenbird/issues/39), a da [issue 40](https://github.com/mrpaiva/ovenbird/issues/40), a da [issue 41](https://github.com/mrpaiva/ovenbird/issues/41), a da [issue 50](https://github.com/mrpaiva/ovenbird/issues/50), a da [issue 42](https://github.com/mrpaiva/ovenbird/issues/42), a da [issue 43](https://github.com/mrpaiva/ovenbird/issues/43), a da [issue 45](https://github.com/mrpaiva/ovenbird/issues/45), a da [issue 44](https://github.com/mrpaiva/ovenbird/issues/44), a da [issue 46](https://github.com/mrpaiva/ovenbird/issues/46) e a da [issue 47](https://github.com/mrpaiva/ovenbird/issues/47).

## Issue 38: cópias, uma de cada vez (critério 9)

O código foi escrito pelo Ovenbird, na execução `8s4vjz`, cujo próprio revisor não confirmou defeito. Esta revisão é outra: um agente que não escreveu o código conferiu o commit contra o ticket e o critério 9 da spec. O que segue é o resumo do relatório dele. As sondas não ficaram no repositório.

**Veredito: aprovado, com ressalvas.** Nenhum achado bloqueia a entrega.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | criar e apagar no mesmo repositório esperam a vez, e as duas terminam sem erro | cumprido, fora o caso raro do achado 2 |
| 2 | a limpeza de execuções antigas não deixa resto | cumprido |
| 3 | repositórios diferentes não esperam um pelo outro | cumprido ao criar e apagar; a limpeza do início espera (achado 1) |
| 4 | depois de um `kill -9`, a seguinte continua em até 5 s | cumprido: 133 ms na sonda |
| 5 | criar no lugar de uma cópia antiga não espera por si mesmo | cumprido |
| 6 | nada novo fica no repositório da pessoa | cumprido |

- A trava não prende a si mesma: nada dentro dela a pede de novo, e nenhum outro lugar de `src/` escreve no registro de cópias do git.
- O caminho direto, um link e uma worktree ligada chegam à mesma trava.
- Em `locks` fica um arquivo vazio por repositório. Ele não pode ser apagado sem quebrar a trava.
- Três processos criando e apagando por 12 s: 249 voltas sem erro. No código antigo, 275 voltas e 1 `ENOENT`.

### Findings

#### 1. Uma execução pode esperar pela trava de outro repositório

- **Severidade:** baixa a média. Nova.
- **Onde:** `dropLeftovers`, em `src/ending.ts`, chamada por `src/conductor.ts` antes do primeiro passo.
- **Sonda:** uma sobra no repositório `dois` e um `git worktree add` parado nele.
- **Devolveu:** a limpeza ainda esperava aos 6 s. Em ab483af, terminava em 21 ms.
- **Destino:** [issue 50](https://github.com/mrpaiva/ovenbird/issues/50).

#### 2. O git que sobrevive ao `kill -9` ainda derruba quem apaga

- **Severidade:** baixa. Já existia.
- **Onde:** o `readdirSync` seguido de `rmdirSync`, em `finishDrop`, de `src/worktree.ts`.
- **Sonda:** quem criava foi morto com o git ainda vivo, e esse git terminou enquanto outro processo apagava.
- **Devolveu:** `ENOTEMPTY`, e sobrou `worktree-1.apagando`, igual nos dois códigos. A chamada seguinte limpou tudo.
- **Destino:** aceito, e escrito em "O que se sabe que falta", em `docs/criterios-paralelo.md`.

#### 3. Dois testes do critério 1 falhavam no código antigo pelo motivo errado

- **Severidade:** baixa. Só no teste.
- **Onde:** `criarEApagar`, em `tests/copies-at-once.test.ts`.
- **Devolveu:** em ab483af, o teste desistia depois de 15 s à espera de um processo `flock 3`, que só o conserto tem.
- **Destino:** corrigido à mão. A espera aceita também que o apagar já tenha terminado, e as afirmações são as mesmas. Em ab483af, os dois agora falham em 0,4 s pela ordem: veio `apagou, criou`, e o esperado é `criou, apagou`.

#### 4. Com a pasta `locks` estragada, cancelar grava `unsaved` sem haver nada a salvar

- **Severidade:** baixa. Gatilho novo de um comportamento que já existia.
- **Onde:** `endRun` e `dropLeftovers`, em `src/ending.ts`.
- **Sonda:** um arquivo no lugar da pasta `locks`, e uma execução só com uma cópia meio apagada.
- **Devolveu:** `unsaved`, e a sobra continuou depois de a pasta ser consertada. Em ab483af: `none`, e nada sobrava.
- **Destino:** [issue 50](https://github.com/mrpaiva/ovenbird/issues/50).

### Notes

- `docs/criterios-paralelo.md` chamava de "janela na limpeza" o teste da janela ao apagar. Corrigido.
- Um dono da trava vivo e parado prende as outras execuções do mesmo repositório. É a decisão "sem prazo" do ticket.
- Pela leitura, sem sonda: um condutor à espera da trava não atende a um pedido de cancelamento. Está na issue 50.

### O que não foi conferido

- Duas execuções inteiras, com agentes, no mesmo repositório.
- Os acertos do achado 3 e do documento não passaram por outra revisão. A prova no código antigo e a suíte inteira foram repetidas depois deles.

## Issue 50: a limpeza do início não espera

O código foi escrito pelo Ovenbird, na execução `zysv47`, cujo próprio revisor não confirmou defeito. Esta revisão é outra: um agente que não escreveu o código conferiu o commit 4502b5d contra o ticket. As sondas não ficaram no repositório.

**Veredito: aprovado, com ressalvas.** Nenhum achado bloqueia a entrega.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | com a trava de um repositório ocupada, a limpeza deixa as sobras dele, limpa as dos outros e não espera | cumprido: 184 ms com 8 sobras. Um `ovenbird run` inteiro parou na pergunta em 1,1 s; no código antigo, ainda estava preso aos 16,5 s |
| 2 | com a trava livre, limpa como antes | cumprido, também com 6 criações e 6 limpezas ao mesmo tempo |
| 3 | encerrar sem conseguir apagar uma cópia já salva grava `none` | cumprido |
| 4 | o que ainda falta salvar é salvo, e fica `saved` | cumprido |
| 5 | a mudança que não pôde ser salva fica `unsaved`, com a cópia | cumprido |
| 6 | criar e apagar a própria cópia continuam esperando | cumprido |

### Findings

#### 1. O teste do critério 1 media o prazo fora de `world.elapsed()`

- **Severidade:** baixa. Só no teste, contra o AGENTS.md.
- **Onde:** `tests/busy-leftovers.test.ts`. O prazo era só o que matava o processo, num mundo sem `uncached()`.
- **Destino:** corrigido à mão.

#### 2. Duas decisões do ticket não tinham teste

- **Severidade:** baixa. O código já estava certo.
- **Sonda:** tolerar só `BrokenCopy`, que cobre a trava e o git e não o disco, e pôr todas as cópias meio apagadas numa tolerância só. Os 13 testes continuavam passando.
- **Destino:** corrigido à mão, com dois testes: um registro sem permissão de escrita, e duas cópias em que só a primeira não sai. Cada conserto errado agora é pego.

#### 3. O documento dizia que a suíte ainda não tinha rodado

- **Severidade:** baixa. A linha do critério 3 também citava `saved`, que é do critério 4.
- **Destino:** corrigido à mão.

#### 4. Um registro vazio pode ficar em `.git/worktrees`

- **Severidade:** baixa. Já existia.
- **Onde:** `finishDrop`, em `src/worktree.ts`.
- **Sonda:** `.git/worktrees` sem escrita ao encerrar, e consertada antes da limpeza seguinte.
- **Devolveu:** sobra um registro vazio nos dois códigos. O antigo ainda deixava a pasta e gravava `unsaved`; o novo apaga a pasta e grava `none`.
- **Destino:** aceito, e escrito em "O que se sabe que falta", em `docs/criterios-paralelo.md`.

#### 5. Uma mudança levada para outra base poderia se perder ao encerrar

- **Severidade:** nenhuma hoje: não há caminho conhecido até ela. O comportamento é igual no código antigo.
- **Onde:** `goBack`, em `src/state.ts`, com `createCopy`, em `src/worktree.ts`.
- **Sonda:** eventos escritos à mão: a base muda, a cópia velha troca de nome, a nova não é criada, e depois os testes do projeto não rodam.
- **Devolveu:** `unsaved`, sem patch e sem cópia, nos dois códigos. Mas faltava aos eventos o `baseline`, que o Ovenbird grava antes de trocar a cópia e que impede a volta. Com ele, `saved`. Quem fez os ajustes repetiu as mesmas falhas numa execução de verdade, e a mudança foi salva nos dois códigos. O revisor procurou depois outro caminho até a perda, pela leitura, e não achou.
- **Destino:** não é desta issue. Já existia, e fica para uma issue própria, se o dono do projeto quiser uma trava contra essa ordem mudar.

#### 6. Tirar a espera só do `git worktree add` não é pego

- **Severidade:** baixa. Só no teste.
- **Onde:** `createCopy`, em `src/worktree.ts`. O apagar que vem logo antes já espera, e esconde a falta.
- **Destino:** aceito. O código está certo, e só uma trava tomada entre as duas esperas mostraria a diferença.

### O que não foi conferido

- Duas execuções inteiras, com agentes, no mesmo repositório.
- A parada com `copy_broken` quando a cópia de uma entrega provada não pode ser lida: só pela leitura do código.
- Os casos do ticket, que a execução `zysv47` rodou na caixa dela: o revisor não os recebeu.

Os ajustes dos achados 1 a 3 passaram por uma conferência curta do mesmo revisor, sem ressalva que mude o código ou os testes.

## Issue 42: o aviso de quem mexe nos mesmos arquivos (critério 14)

O código foi escrito pelo Ovenbird, na execução `irrmzn`, cujo próprio revisor não confirmou defeito. Esta revisão é outra: um agente que não escreveu o código conferiu o commit a7b517c contra o ticket. As sondas não ficaram no repositório.

**Veredito: aprovado, com ressalvas.** Nenhum achado bloqueia a entrega.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | avisa de cada execução não encerrada que prevê um arquivo deste ticket | cumprido |
| 2 | avisa de uma entrega não juntada que mudou um arquivo previsto | cumprido |
| 3 | lista até 3 arquivos em comum, na ordem do ticket, e conta o resto | cumprido |
| 4 | sem `## Scope` num dos dois, diz que não dá para saber | cumprido |
| 5 | não avisa de uma entrega que já foi juntada | cumprido, fora os casos raros dos achados 2 e 4 |
| 6 | deixa de fora a recusada, a de branch apagada e a de fluxo que não cria branch | cumprido |
| 7 | reconhece o mesmo repositório pela pasta do git ou pelo `origin` no GitHub | cumprido |
| 8 | avisa do que não pode ser lido e segue com as outras | cumprido, fora os casos raros dos achados 1 e 3 |
| 9 | é só um aviso: nada mais muda, e nada é gravado | cumprido |

### Findings

#### 1. Um registro alterado à mão derruba o `check`

- **Severidade:** média.
- **Onde:** `runLine`, em `src/overlap.ts`, que só segura `BrokenCopy`.
- **Sonda:** o `events.jsonl` de outra execução com `data.delivery` nulo, ou sem o `source` do ticket e sem `## Scope`. Só acontece com o JSON alterado à mão.
- **Devolveu:** o `check` saiu com 1. Com `data.delivery` nulo, a mensagem foi `Cannot read properties of null (reading 'branch')`. No `run`, não foi reproduzido.
- **Destino:** [issue 86](https://github.com/mrpaiva/ovenbird/issues/86).

#### 2. Um clone raso pode gerar um aviso a mais

- **Severidade:** baixa.
- **Onde:** `isJoined`, em `src/overlap.ts`, que descarta o projeto quando as duas pontas são iguais.
- **Sonda:** uma entrega num clone raso, com a `main` na mesma ponta da do projeto, e o squash marcado no histórico.
- **Devolveu:** `ainda não foi juntada`, de uma entrega que já foi.
- **Destino:** [issue 86](https://github.com/mrpaiva/ovenbird/issues/86).

#### 3. Uma entrega que não pode ser comparada some sem aviso

- **Severidade:** baixa.
- **Onde:** `deliveredLine` e `#store`, em `src/overlap.ts`.
- **Sonda:** uma entrega com objetos do git ilegíveis, e um `TMPDIR` que não existe.
- **Devolveu:** nenhum aviso da entrega, nos dois casos.
- **Destino:** [issue 86](https://github.com/mrpaiva/ovenbird/issues/86).

#### 4. A mesma mudança com outro recuo conta como juntada

- **Severidade:** baixa.
- **Onde:** `#hasChange`, em `src/overlap.ts`: o `git cherry` ignora espaços.
- **Sonda:** a `main` ganhou a linha da entrega com outro recuo.
- **Devolveu:** nenhum aviso.
- **Destino:** [issue 86](https://github.com/mrpaiva/ovenbird/issues/86).

#### 5. Dois testes não protegem o que dizem, e falta um

- **Severidade:** baixa. Só nos testes.
- **Onde:** `tests/overlap.test.ts`.
- **Sonda:** pela leitura, o teste do `--attr-source` passaria sem o git falso, porque a linha da execução resolve antes, e o da entrega já no commit de partida não protege essa forma sozinha. A entrega que renomeia um arquivo previsto não tem teste.
- **Devolveu:** a renomeação, conferida à mão, está certa: o nome antigo gera o aviso.
- **Destino:** [issue 86](https://github.com/mrpaiva/ovenbird/issues/86).

#### 6. O `check` fica mais lento com muitas entregas

- **Severidade:** nota.
- **Onde:** `src/overlap.ts`.
- **Sonda:** 40 entregas.
- **Devolveu:** de 3 a 6 s no `check`, contra 0,2 a 0,3 s sem o aviso. O tempo do `status` não mudou.
- **Destino:** [issue 86](https://github.com/mrpaiva/ovenbird/issues/86).

### O que não foi conferido

- Um git anterior ao 2.41.
- Arquivos sem permissão de leitura.
- Um repositório SHA-256, e submódulos.
- Vários `run` ao mesmo tempo.

## Issue 43: a prova que ficou velha (critérios 15 e 16)

O código foi escrito pelo Ovenbird, na execução `9llkur`, cujo próprio revisor não confirmou defeito. Esta revisão é outra: um agente que não escreveu o código conferiu o commit 8991b94 contra o ticket. As sondas não ficaram no repositório.

**Veredito: aprovado, com ressalvas.** Nenhum achado bloqueia a entrega.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | mostra as outras entregas não juntadas que mudaram os mesmos arquivos, até 3 e o resto contado | cumprido |
| 2 | deixa de fora a recusada, a de branch apagada e a já juntada, e reconhece o mesmo repositório pelo `origin` | cumprido |
| 3 | com commit além do provado, a linha termina com o comando para apagar a branch | cumprido |
| 4 | diz quantos commits a base andou e em que arquivos desta entrega mexeu, também no `publish`, antes do envio | cumprido |
| 5 | diz que a base foi reescrita, ou que a branch de partida não existe mais | cumprido |
| 6 | a lista tem uma linha por entrega cuja base andou | cumprido |
| 7 | compara com a branch deste computador, não com a cópia do remoto | cumprido |
| 8 | uma entrega já juntada não mostra nenhuma dessas linhas | cumprido, fora os casos dos achados 1 e 3 |

### Findings

#### 1. Num clone atrasado, entregas já juntadas continuam a avisar

- **Severidade:** média. Segue a spec, que compara com a branch deste computador.
- **Onde:** `sinceProof` e `isJoined`, em `src/overlap.ts`.
- **Sonda:** 18 entregas de verdade, com branch, em clones atrasados e em clones em dia.
- **Devolveu:** 28 linhas novas, 1 na lista e 27 no `status` de cada entrega, todas em entregas já juntadas no GitHub. Num clone em dia, nenhuma.
- **Destino:** [issue 88](https://github.com/mrpaiva/ovenbird/issues/88).

#### 2. Um registro alterado à mão derruba mais comandos

- **Severidade:** média. É a [issue 86](https://github.com/mrpaiva/ovenbird/issues/86), que chegou a mais comandos.
- **Onde:** `deliveryWarnings` e `outdatedWarnings`, em `src/overlap.ts`.
- **Sonda:** o `events.jsonl` de uma execução com `data.delivery` ou `delivery.from` nulo. Só acontece com o JSON alterado à mão.
- **Devolveu:** `status`, `status <execução>` e `publish` saíram com 1. Antes saíam com 0.
- **Destino:** [issue 88](https://github.com/mrpaiva/ovenbird/issues/88).

#### 3. Uma entrega sem `from`, já juntada, ainda mostra as outras

- **Severidade:** baixa.
- **Onde:** `sinceProof`, em `src/overlap.ts`, que sem `from` não confere se ela já foi juntada.
- **Sonda:** uma entrega sem `from`, já juntada, e outra que muda o mesmo arquivo.
- **Devolveu:** o aviso da outra entrega, que não devia aparecer.
- **Destino:** [issue 88](https://github.com/mrpaiva/ovenbird/issues/88).

#### 4. `em outros arquivos` sem arquivo mudado

- **Severidade:** baixa.
- **Onde:** `baseLine`, em `src/overlap.ts`.
- **Sonda:** a base andou com um commit vazio, ou com uma mudança depois desfeita.
- **Devolveu:** `em outros arquivos`, quando nenhum arquivo mudou.
- **Destino:** [issue 88](https://github.com/mrpaiva/ovenbird/issues/88).

#### 5. Uma pasta que deixou de ser git avisa, mesmo de outro projeto

- **Severidade:** baixa.
- **Onde:** `crossingLine`, em `src/overlap.ts`.
- **Sonda:** outra entrega cuja pasta existe, mas deixou de ser um repositório do git.
- **Devolveu:** `não deu para comparar com a entrega da execução <id>`, mesmo quando ela é de outro projeto.
- **Destino:** [issue 88](https://github.com/mrpaiva/ovenbird/issues/88).

#### 6. Um clone raso diz que a base foi reescrita

- **Severidade:** baixa.
- **Onde:** `sinceProof`, em `src/overlap.ts`.
- **Sonda:** um clone raso, depois de outro `git fetch --depth 1`.
- **Devolveu:** `foi reescrita depois desta prova`, sem que a base tenha sido reescrita.
- **Destino:** [issue 88](https://github.com/mrpaiva/ovenbird/issues/88).

#### 7. Faltam testes, e um não monta o que diz

- **Severidade:** baixa. Só nos testes.
- **Onde:** `tests/outdated-proof.test.ts`.
- **Sonda:** pela leitura. Não há teste para a partida de `refs/remotes/origin/main`, o repositório com espaço no caminho, a entrega sem `from`, o `status --json` sem as linhas novas e a linha `não deu para comparar com a entrega da execução <id>`. O primeiro teste do critério 2 diz cobrir a entrega já juntada, e não monta nenhuma.
- **Devolveu:** os cinco casos, conferidos à mão, funcionam. O `AGENTS.md` pede um teste para todo caso de borda da spec: a regra não foi cumprida por inteiro.
- **Destino:** [issue 88](https://github.com/mrpaiva/ovenbird/issues/88).

#### 8. O `status` fica mais lento com muitas entregas

- **Severidade:** nota.
- **Onde:** `src/overlap.ts`.
- **Sonda:** 22 entregas de verdade num computador, e 40 em repositórios de teste.
- **Devolveu:** com 22, o `status` foi de 0,2 para 0,5 s, e o `status <execução>`, de 0,2 para até 1,1 s. Com 40, o `status` levou de 0,3 a 6 s, e o `status <execução>`, de 3 a 7 s.
- **Destino:** [issue 88](https://github.com/mrpaiva/ovenbird/issues/88).

### O que não foi conferido

- O envio de verdade ao GitHub.
- Versões do git além da 2.43 e da 2.53.
- Um repositório SHA-256, e submódulos.
- Execuções que mudam durante a leitura.

## Issue 45: o ticket diz de que depende (critério 22, primeira parte)

O código foi escrito pelo Ovenbird, na execução `blivnn`, cujo próprio revisor não confirmou defeito na última volta. Esta revisão é outra: um agente que não escreveu o código conferiu o commit 9b20a63 contra o ticket, e depois leu a correção três vezes. As sondas não ficaram no repositório.

**Veredito: aprovado, com ressalvas.** Os achados 1 a 3 foram corrigidos à mão antes do PR. Os outros não bloqueiam a entrega.

A primeira versão da correção recusava o ticket por causa de uma execução de outro repositório, já apagado. A revisão achou, e isso foi acertado antes do commit.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | mostra uma linha por dependência, na ordem do ticket, com o texto da tabela | cumprido |
| 2 | diz `já está na <branch>` quando a entrega já está na branch de partida | cumprido |
| 3 | a execução de uma issue é a mais nova, não cancelada, do mesmo repositório, pelo nome do arquivo | cumprido, depois da correção do achado 1 |
| 4 | recusa o item que não é uma issue nem uma execução daqui, o de outro repositório e a issue do próprio ticket | cumprido, depois da correção do achado 2 |
| 5 | recusa quando não dá para saber quando a dependência é juntada | cumprido |
| 6 | confere `after` em qualquer fluxo | cumprido |
| 7 | mostra as mesmas linhas no `status` da aprovação, com o estado de agora | cumprido |
| 8 | confere o `after` de um ticket novo, e recusa sem gravar a versão | cumprido |
| 9 | não avisa de arquivos em comum com o que está em `after` | cumprido |
| 10 | sem `after`, segue como antes | cumprido |

### Findings

#### 1. Uma dependência já juntada sumia com o clone apagado

- **Severidade:** média-baixa.
- **Onde:** `sameRepo`, em `src/after.ts`.
- **Sonda:** uma entrega feita em outro clone, já na `main`, e a pasta desse clone apagada.
- **Devolveu:** `nenhuma execução foi iniciada`, no lugar de `já está na main`.
- **Destino:** corrigido antes do PR, com teste.

#### 2. Um `after` escrito de outro jeito passava calado

- **Severidade:** média-baixa.
- **Onde:** `strayAfter`, em `src/ticket.ts`.
- **Sonda:** num fluxo sem caminho curto, `- after #25` e outras seis formas, como `- **after**: #25` e `1. after: #25`.
- **Devolveu:** nenhum aviso e nenhuma linha de dependência.
- **Destino:** corrigido antes do PR, com teste.

#### 3. O nome da branch de partida ia cru para a tela

- **Severidade:** baixa.
- **Onde:** `describe`, em `src/after.ts`.
- **Sonda:** uma branch de partida com um caractere de controle no nome.
- **Devolveu:** o caractere, sem limpeza, na linha da dependência.
- **Destino:** corrigido antes do PR, com teste.

#### 4. Um `after` num bloco cercado é lido

- **Severidade:** baixa.
- **Onde:** `readFields`, em `src/ticket.ts`.
- **Sonda:** `- after: x` dentro de um bloco de código, em `## Scope`.
- **Devolveu:** a recusa de um ticket que só mostra um exemplo. `files` e `risk` já eram lidos assim.
- **Destino:** [issue 91](https://github.com/mrpaiva/ovenbird/issues/91).

#### 5. Um registro alterado à mão recusa o ticket

- **Severidade:** baixa.
- **Onde:** `latestOf`, em `src/after.ts`.
- **Sonda:** o `events.jsonl` de uma execução qualquer com `source` numérico. Só acontece com o JSON alterado à mão.
- **Devolveu:** a recusa de um ticket com `after: #25`.
- **Destino:** [issue 91](https://github.com/mrpaiva/ovenbird/issues/91).

#### 6. Faltavam testes

- **Severidade:** baixa. Só nos testes.
- **Onde:** `tests/after.test.ts`.
- **Sonda:** pela leitura.
- **Devolveu:** nenhum teste cobria a recusa do critério 5 na resposta com um ticket novo, nem outros casos de borda.
- **Destino:** o da resposta entrou antes do PR; o resto está na [issue 91](https://github.com/mrpaiva/ovenbird/issues/91).

### Tempo

Com 40 entregas, o `check` levou 2,9 s antes e 3,0 s agora. O `status` da aprovação levou 0,22 s e, com `after`, 0,57 s.

### O que não foi conferido

- Fluxos com agente.
- O envio de verdade ao GitHub.

## Issue 45, segunda parte: o `ovenbird ticket` escreve `after` (critério 22)

O código foi escrito pelo Ovenbird, na execução `dsenmz`, cujo próprio revisor não confirmou defeito. Esta revisão é outra: um agente que não escreveu o código conferiu o commit bba1a8d contra o ticket, com 25 situações no comando inteiro e o Claude de mentira. As sondas não ficaram no repositório.

**Veredito: aprovado, com ressalvas.** Nenhum achado bloqueia a entrega.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | `after` sai como última linha de `## Scope`, e sem dependência o ticket não muda | cumprido |
| 2 | a resposta pede a lista, que pode ser vazia | cumprido |
| 3 | o papel diz quando declarar uma dependência | cumprido |
| 4 | um `after` que não vale volta a quem escreveu, dentro das voltas | cumprido, fora o caso raro do achado 3 |

### Findings

#### 1. Com o repositório fora de uma branch, a dependência sai sem aviso

- **Severidade:** média-baixa.
- **Onde:** `draftErrors` e `draftTicket`, em `src/drafting.ts`.
- **Sonda:** `git checkout --detach`, e uma resposta com `after`.
- **Devolveu:** o erro volta a quem escreve, que só resolve tirando o item. O ticket é gravado sem a dependência, e nada avisa a pessoa.
- **Destino:** [issue 103](https://github.com/mrpaiva/ovenbird/issues/103).

#### 2. Na segunda leitura, uma correção sem `after` tira a dependência

- **Severidade:** média-baixa.
- **Onde:** `converse`, em `src/drafting.ts`.
- **Sonda:** quem escreve corrige os casos e responde sem o `after` que tinha posto.
- **Devolveu:** o ticket sem a dependência. A tela só diz o que mudou nos casos.
- **Destino:** [issue 103](https://github.com/mrpaiva/ovenbird/issues/103).

#### 3. Com o `origin` fora do GitHub, a própria issue passa

- **Severidade:** baixa.
- **Onde:** `source`, em `src/drafting.ts`.
- **Sonda:** `ovenbird ticket loja dono/loja#25`, e uma resposta com `after` igual a `#25`.
- **Devolveu:** `dono-loja-25.md` gravado com `after: #25`, que aponta a própria issue.
- **Destino:** [issue 103](https://github.com/mrpaiva/ovenbird/issues/103).

#### 4. Um rascunho com a própria issue passa no `check`

- **Severidade:** baixa.
- **Onde:** `issueOf`, em `src/after.ts`.
- **Sonda:** as voltas acabam com `after: #25`, e o `check` lê `25.rascunho.md`.
- **Devolveu:** `válido`.
- **Destino:** [issue 103](https://github.com/mrpaiva/ovenbird/issues/103).

#### 5. Uma issue de outro repositório cita um número de lá

- **Severidade:** baixa.
- **Onde:** `roles/writer.md`.
- **Sonda:** pela leitura: uma issue de outro repositório que diz depender da `#6`.
- **Devolveu:** o número seria lido como o da issue 6 daqui.
- **Destino:** [issue 103](https://github.com/mrpaiva/ovenbird/issues/103).

#### 6. Os testes deixam passar mudanças erradas

- **Severidade:** baixa. Só nos testes.
- **Onde:** `tests/c5-ticket.test.ts`.
- **Sonda:** 8 mudanças erradas no código, uma de cada vez.
- **Devolveu:** 5 delas escapam, como exigir ao menos um item na lista.
- **Destino:** [issue 103](https://github.com/mrpaiva/ovenbird/issues/103).

### O que não foi conferido

- O Claude de verdade reconhecer a dependência no texto de uma issue.
- Ctrl+C com `after` na resposta.

## Issue 39: cada passo espera a vez dele (critérios 1, 2, 3, 5, 6, 8 e 21)

O código foi escrito pelo Ovenbird, na execução `jnqatb`, cujo próprio revisor não confirmou defeito. Esta revisão é outra: um agente que não escreveu o código conferiu o `src/` do commit a3b05d3 contra o ticket, fora da caixa, com processos de verdade e o Claude de mentira. As sondas não ficaram no repositório.

**Veredito: aprovado, com ressalvas.** Nenhum achado bloqueia a entrega. O ponto fraco são os testes: dois critérios não têm nenhum no projeto.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | um passo só começa com uma vaga, por ordem de chegada | cumprido: três execuções com uma vaga de cada tipo chegam ao fim, e 20 ao mesmo tempo não passam do total |
| 2 | os totais vêm de `machine.json`, e a mudança vale para quem espera | cumprido: de 3 para 1, ninguém foi interrompido |
| 3 | `machine.json` inválido é recusado, e quem está na fila espera o conserto | cumprido; em `resume`, só pela leitura |
| 4 | a queda do condutor solta a vaga | cumprido: `kill -9`, também com a caixa de um agente aberta, e a próxima entrou em até 0,3 s |
| 5 | cancelar na fila encerra em até 5 s | cumprido: 0,5 s |
| 6 | execução parada não ocupa vaga | cumprido: pergunta, pausa por custo e falha da base |
| 7 | o `status` mostra o que se espera e a posição | cumprido |

### Findings

#### 1. Faltam testes no projeto

- **Severidade:** média. Só nos testes.
- **Onde:** `tests/slots.test.ts`.
- **Sonda:** 14 mudanças erradas no código, uma de cada vez.
- **Devolveu:** 12 escapam, como não soltar a vaga no fim do passo e inverter a ordem de chegada. Os casos do ticket cobrem parte delas, mas não ficam no repositório.
- **Destino:** [issue 105](https://github.com/mrpaiva/ovenbird/issues/105).

#### 2. A pasta das vagas estragada derruba a execução sem dizer por quê

- **Severidade:** baixa.
- **Onde:** `takeSlot` e `queueOf`, em `src/slots.ts`.
- **Sonda:** um arquivo no lugar de `slots`, e depois no lugar de `slots/proof`.
- **Devolveu:** `failed (interrupted)`, com `o condutor morreu`; e um `status <execução>` que sai com 1 e só um `ENOTDIR`.
- **Destino:** [issue 105](https://github.com/mrpaiva/ovenbird/issues/105).

#### 3. `hold` não espera a trava ficar presa

- **Severidade:** baixa. Só nos testes.
- **Onde:** `tests/slots.test.ts`.
- **Sonda:** 16 rodadas com a máquina carregada; depois, o `flock` do teste atrasado em 0,6 s.
- **Devolveu:** nenhuma falha com carga; com o atraso, 4 dos 8 testes falham.
- **Destino:** [issue 105](https://github.com/mrpaiva/ovenbird/issues/105).

#### 4. O tempo na fila troca de linha

- **Severidade:** baixa.
- **Onde:** a espera pelos testes na base, em `src/state.ts`.
- **Sonda:** uma execução na fila antes dos testes na base.
- **Devolveu:** o tempo aparece em `testes do projeto` e, com a vaga dada, passa para o passo seguinte. O total está certo.
- **Destino:** a [issue 40](https://github.com/mrpaiva/ovenbird/issues/40) separa esse tempo.

### O que não foi conferido

- Falta de permissão na pasta das vagas, e pastas em rede ou em contêiner.
- Um passo de script isolado, e uma base que muda na entrega, com fila.
- O tempo do `status` com execuções na fila.
- O Claude de verdade esperando uma vaga.

## Issue 40: uma vaga de cada vez, e o ticket na fila (critérios 1, 3, 4, 6 e 7)

O código foi escrito pelo Ovenbird, na execução `wogvyb`, que parou no teto de gasto antes de entregar. Um agente que não escreveu o código conferiu a mudança contra o ticket, fora da caixa, com processos de verdade e o Claude de mentira. Achou um defeito raro, corrigido à mão no commit 9d33822, e conferiu também a correção. As sondas não ficaram no repositório.

**Veredito: aprovado, com ressalvas.** Nenhum achado bloqueia a entrega.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | cada modelo espera uma vaga de agente, e quem espera uma vaga não ocupa outra | cumprido: duas e três execuções com revisor e uma vaga de cada tipo chegam ao fim, também com um achado novo e um defeito confirmado na fila ao mesmo tempo |
| 2 | `machine.json` inválido recusa `ovenbird ticket` | cumprido |
| 3 | `ovenbird ticket` diz a posição e sai da fila com Ctrl+C | cumprido: 12 interrupções em instantes variados, e nenhum modelo chamado |
| 4 | a fila fica fora dos tempos e dos tetos | cumprido; o prazo da prova, só pela leitura e pelo teste do projeto |

### Findings

#### 1. `ovenbird run` começava sem a trava da execução

- **Severidade:** baixa. Só se algo mata o `flock` sozinho.
- **Onde:** `run`, em `src/cli.ts`.
- **Sonda:** um `flock` que morre com `kill -9`.
- **Devolveu:** a execução começou sem trava, e o `status` a mostrou como interrompida enquanto rodava.
- **Destino:** corrigido em 9d33822, com teste: `run` sai com 1 e não deixa nada.

#### 2. Os testes deixam passar mudanças erradas

- **Severidade:** baixa. Só nos testes.
- **Onde:** `tests/one-slot.test.ts`.
- **Sonda:** 12 mudanças erradas no código, uma de cada vez.
- **Devolveu:** 5 escapam, como conferir um defeito confirmado sem vaga de prova. Uma delas só muda uma linha de `0 s`.
- **Destino:** [issue 107](https://github.com/mrpaiva/ovenbird/issues/107).

#### 3. A prova alterada durante a fila só é vista depois

- **Severidade:** baixa.
- **Onde:** `runAgent`, em `src/agent.ts`.
- **Sonda:** mudar um programa da prova enquanto o passo espera a vaga.
- **Devolveu:** uma chamada paga à toa; a mudança não foi entregue.
- **Destino:** [issue 107](https://github.com/mrpaiva/ovenbird/issues/107).

### O que não foi conferido

- Um erro lançado no meio da conferência dos achados, e uma cópia de trabalho quebrada com a vaga na mão: só pela leitura.
- Uma base que muda na entrega, com fila, numa execução inteira.
- O Claude de verdade esperando uma vaga.

## Issue 41: o limite do plano para todas (critérios 10 a 13)

O código foi escrito pelo Ovenbird, na execução `0jhyk4`. Um agente que não escreveu o código conferiu os quatro arquivos de `src/` do commit 94757b4 contra o ticket, com o condutor e o `bwrap` de verdade e o Claude de mentira. Passaram também 224 testes ligados à mudança, na máquina dele. As sondas não ficaram no repositório.

**Veredito: aprovado, com ressalvas.** Nenhum achado bloqueia a entrega.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | uma bate no limite, e as outras param | cumprido: a segunda planeja com outra família e pausa antes do modelo parado, sem gasto a mais; também com crédito pago, e com o limite que acaba durante a fila |
| 2 | o pedido mínimo deixa de fora a família parada | cumprido: só o modelo da outra família foi pedido |
| 3 | `paused` grava `model` e `from_run` | cumprido: no pedido mínimo, grava o modelo que falhou, não o do passo |
| 4 | quando o limite voltou | cumprido: com duas paradas, vale a mais recente; `resets_at` vencido e cancelamento, só pela leitura |
| 5 | `resume` tenta uma vez | cumprido, na sequência inteira, com uma retomada que bate de novo no limite |
| 6 | uma execução ilegível não para as outras | cumprido: JSON quebrado, `runtime.json` nulo ou ausente, e pasta vazia |
| 7 | o aviso do `ovenbird ticket` | cumprido: sai antes de `teto:` |

- O outro login também foi conferido só pela leitura. Os casos do ticket cobrem os três: outro login, `resets_at` vencido e cancelamento. O cancelamento ganhou depois um teste no projeto.
- Ler as outras execuções custou 61 ms com 300 delas, de 100 KB cada, e 307 ms com 1.000, de 200 KB.

### Findings

#### 1. Um `resume` pode terminar sem chamar modelo

- **Severidade:** baixa. Segue a letra do ticket, mas não a intenção.
- **Onde:** `isRetry`, em `src/plan-limit.ts`.
- **Sonda:** planejador e revisor da mesma família, e um defeito confirmado que continua quando o revisor retomado o roda de novo.
- **Devolveu:** o fluxo volta ao planejador, que pausa outra vez. A pessoa precisa de um segundo `resume`.
- **Destino:** [issue 125](https://github.com/mrpaiva/ovenbird/issues/125).

#### 2. Uma hora estragada numa execução vizinha não perde a comparação

- **Severidade:** baixa. Só com o arquivo editado à mão.
- **Onde:** `planFacts` e `activeStop`, em `src/plan-limit.ts`.
- **Sonda:** uma parada com um `at` que não é data.
- **Devolveu:** a pausa cita a execução errada.
- **Destino:** [issue 125](https://github.com/mrpaiva/ovenbird/issues/125).

#### 3. Um arquivo solto em `runs/` derruba o condutor

- **Severidade:** baixa. Já era assim antes desta issue.
- **Onde:** `listRuns`, em `src/store.ts`.
- **Sonda:** um arquivo, ou link quebrado, com nome de seis letras ou algarismos.
- **Devolveu:** a execução para antes do primeiro passo.
- **Destino:** [issue 125](https://github.com/mrpaiva/ovenbird/issues/125).

#### 4. `stats` conta cada pausa

- **Severidade:** baixa. É a regra de hoje.
- **Onde:** `ovenbird stats`.
- **Sonda:** um limite só, com duas execuções paradas por ele.
- **Devolveu:** duas pausas.
- **Destino:** [issue 125](https://github.com/mrpaiva/ovenbird/issues/125).

### O que não foi conferido

- O README e `docs/criterios-paralelo.md`, que o revisor não leu.
- O aviso de limite do Claude de verdade.
- Dois condutores batendo no limite no mesmo instante.
- A suíte inteira, que roda no CI do PR.

## Issue 44: provar de novo uma entrega (critérios 3 e 16 a 20)

O código foi escrito pelo Ovenbird, na execução `q7vebd`, com ajustes à mão depois: a conferência do `reprove` só com a trava da execução, um teste corrigido e dois novos. Um agente que não escreveu o código revisou o commit 6fa425c contra o ticket.

**Veredito: aprovado.** Um defeito raro foi confirmado, e corrigido antes do PR.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | o `status` e o `publish` dizem o comando depois do aviso da base | cumprido |
| 2 | `reprove` junta, prova de novo, revisa e entrega | cumprido |
| 3 | as recusas, sem gravar evento | cumprido; parte delas o revisor só conferiu pela leitura, e todas têm teste no projeto |
| 4 | `machine.json` inválido recusa antes de gravar | cumprido; o revisor só conferiu pela leitura, e há teste no projeto |
| 5 | a entrega nova sai em outra branch | cumprido |
| 6 | cancelar volta à entrega de antes | cumprido, com o defeito abaixo corrigido |

- O ticket pedia a conferência antes da trava e outra com ela. Ficou só a segunda: a primeira escrevia nos objetos da execução, que outro condutor podia estar usando. A revisão aceitou.

### Findings

#### 1. Uma queda no meio do `cancel` misturava as duas entregas

- **Severidade:** baixa. Só com a entrega nova já escrita, e a queda entre a volta dos textos antigos e o evento.
- **Onde:** `cancelReopened`, em `src/ending.ts`, e `resume`, em `src/cli.ts`.
- **Sonda:** nessa queda, rodar `resume` em vez de repetir o `cancel`.
- **Devolveu:** a segunda branch saía com a `entrega.md` e o `pr.md` da primeira, sem aviso.
- **Destino:** corrigido. `resume` recusa e manda terminar com `ovenbird cancel`. O teste falha no código antigo.

#### 2. Pontos menores

- **Severidade:** baixa. São cinco, e nenhum impede o uso.
- **Destino:** [issue 131](https://github.com/mrpaiva/ovenbird/issues/131).

### O que não foi conferido

- A suíte inteira, que roda no CI do PR.
- `reprove` com o Claude de verdade.

## Issue 46, primeira parte: esperar por outra execução (critérios 23, 25, 26, 28 e 29)

O Ovenbird escreveu o código, na execução `ihd3xr`, que parou no limite de gasto antes de entregar. O fim foi à mão: o que o `status` e o `--now` contam, o estado de quem não cria branch, o `change_ticket` com o mesmo texto, e o tempo. Um agente que não escreveu o código revisou o commit 1ecda77 contra o ticket e a spec.

**Veredito: corrigir antes.** Dois defeitos confirmados, nenhum grave, e os dois foram corrigidos antes do PR. A correção tem testes, e não passou por outra revisão.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | esperar antes da vaga, dos testes do projeto e do primeiro modelo | cumprido |
| 2 | continuar sozinha em até 10 s, da base de hoje | cumprido; o fim da fila, só pela leitura |
| 3 | mostrar de quem ela espera, e o tempo | cumprido, com o achado 1 corrigido |
| 4 | `resume --now` segue em até 5 s | cumprido |
| 5 | queda, `resume` e `cancel` | cumprido |

A revisão também sondou a base que anda durante a espera, duas dependências nas duas ordens, uma entrega reaberta, `--now`, `cancel` e quedas ao mesmo tempo, e registros antigos. Não achou defeito neles. Com cerca de 200 entregas, o `status` ficou tão rápido quanto na `main`.

### Findings

#### 1. Uma queda transformava a espera inteira em tempo da pessoa

- **Severidade:** média.
- **Onde:** `lastWrite`, em `src/store.ts`. Quem espera não escrevia nada, e a hora da queda virava a do começo da espera.
- **Sonda:** esperar 12 s, matar o condutor e retomar.
- **Devolveu:** `fora 1 min 14 s esperando você e 2 s esperando outra execução`.
- **Destino:** corrigido. O condutor que espera marca a hora no `events.jsonl`, sem gravar evento. O teste falha no código antigo.

#### 2. Um commit que consertava o repositório não destravava o ticket

- **Severidade:** média-baixa.
- **Onde:** `nextTicket`, em `src/cli.ts`, conferia o ticket com a base do fim da espera, e não com a de agora.
- **Sonda:** um ticket recusado por um nome que sumiu; devolver o nome com um commit na `main`; `change_ticket` com o mesmo texto.
- **Devolveu:** `somar não existe`, com o nome já na `main`.
- **Destino:** corrigido. A conferência usa a branch de partida de agora, e a execução passa a partir dela. O teste falha no código antigo.

#### 3. Pontos menores

- **Severidade:** baixa. Nenhum impede o uso.
- Com a cópia do ticket estragada durante a espera, `resume --now` diz que vai seguir, e a execução para em `ticket_altered`.
- Se a junção é vista antes do pedido, `--now` diz `vai seguir sem esperar`, e o evento diz `ready`.
- Quem cai na fila de uma vaga tem o mesmo problema de tempo do achado 1. Já era assim antes desta issue.

### O que não foi conferido

- A suíte inteira, que roda no CI do PR.
- A máquina que reinicia no meio da espera, e o Claude de verdade.
- `reprove` de verdade numa dependência: a revisão escreveu os eventos à mão.
- O caminho curto aprovado cujos arquivos passam a ser de risco na base nova.

## Issue 46, segunda parte: quando a espera precisa da pessoa (critérios 22 e 27)

O código foi escrito pelo Ovenbird, na execução `l082ec`, cujo próprio revisor não confirmou defeito. À mão entraram duas frases da documentação e a correção do achado 1. Um agente que não escreveu o código revisou o commit fdfd2e3 contra o ticket e a spec, e depois conferiu a correção, no commit 3702707.

**Veredito: corrigir antes; depois da correção, aprovado.**

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | aceitar um nome que a dependência ainda vai criar, e recusar sem espera | cumprido |
| 2 | conferir o nome quando a espera acaba, também com `resume --now` | cumprido |
| 3 | `precisa de você` e o motivo, no `status`, no `--json` e na lista | cumprido, com o achado 1 corrigido |
| 4 | avisar uma vez por motivo, e seguir a execução nova da mesma issue | cumprido, fora o caso raro do achado 2 |

A revisão não achou caminho em que um nome que falta chegue ao trabalho sem conferência. Com o `notify-send` travado e 7 motivos, `cancel` levou 1,5 s, `resume --now`, 1,8 s, e a continuação, 6,0 s. Sem `after`, a saída de 7 comandos é igual à da `main`.

### Findings

#### 1. O círculo aparecia em só uma das execuções

- **Severidade:** média.
- **Onde:** `circleOf`, em `src/after.ts`, seguia a lista gravada no começo da espera. A espera conta também uma issue já juntada que ganha outra execução.
- **Sonda:** `bbbbbb` com `after: #25, #26` começa a esperar com a #25 já juntada; depois começa outra execução da #25, que espera `bbbbbb`.
- **Devolveu:** `bbbbbb` mostrava o círculo, e a outra, `stuck: null`, sem aviso.
- **Destino:** corrigido. A busca usa o `after` do ticket, menos o que a pessoa soltou. O teste falha no código antigo, e o mesmo revisor conferiu com condutores de verdade.

#### 2. Num fluxo sem aprovação, o aviso pode dizer algo que o `status` não mostra

- **Severidade:** baixa.
- **Onde:** `missingOf`, em `src/dependency.ts`, usa a lista do começo da espera quando não há ticket aprovado.
- **Sonda:** num fluxo sem aprovação, a #25 já juntada ganha outra execução durante a espera.
- **Devolveu:** o aviso cita o círculo, e o `status` só mostra a #26. A espera em si está certa.
- **Destino:** aceito por enquanto.

#### 3. Pontos menores

- **Severidade:** baixa. Nenhum impede o uso.
- Com 200 execuções, 40 delas esperando, a lista do `status` leva de 4,0 a 5,1 s, contra 1,5 a 1,8 s na `main`. Com 12 esperando, de 3,4 a 3,7 s, contra 2,1 a 2,2 s. O `status` de uma execução não mudou.
- Se a branch de uma entrega foi apagada, o `status` diz que ela não existe mais e, na linha seguinte, manda juntá-la.
- Uma execução ilegível, procurada pela issue, aparece como `nenhuma execução foi iniciada`. A busca já era assim.
- Com a cópia do ticket estragada, o círculo do achado 1 ainda aparece em só uma ponta.
- De 13 erros postos de propósito no código, os testes pegaram 8. Um dos outros 5, o aviso repetido com dois motivos, ganhou teste.

### O que não foi conferido

- A suíte inteira, que roda no CI do PR.
- O `notify-send` e o Claude de verdade.
- `reprove` numa dependência: só pela leitura.
- O caminho curto num fluxo completo, com agente.

## Issue 47, primeira parte: a espera apontada por um agente aparece (critérios 24 e 25)

O código foi escrito pelo Ovenbird, na execução `m4z6d7`, cujo próprio revisor não confirmou defeito. À mão entrou só um comentário em `src/state.ts`. Um agente que não escreveu o código revisou o commit 92b3ed1 contra o ticket e a spec.

**Veredito: aprovado.** Nenhum defeito confirmado.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | entender a espera de um agente; a visita não conta como tentativa, e o gasto conta | cumprido, também com duas visitas seguidas, depois de uma queda e depois de uma falha |
| 2 | mostrar o papel e o motivo, com quem ela espera saindo do evento | cumprido, também com um `after` diferente no ticket e com o motivo em várias linhas |

- As esperas que o ticket pede continuam como antes: os 75 testes anteriores de `tests/dependency.test.ts` passam.
- `src/times.ts` não estava na lista do ticket. A mudança é necessária: sem ela, o trabalho da visita que apontou contaria como espera.
- Um círculo entre uma espera de agente e uma do ticket aparece nas duas.

### Findings

Nenhum achado. Os pontos menores:

- Nenhum teste confere que o motivo do agente sai numa linha só, nem que a visita que apontou limpa a recusa anterior. O código está certo nos dois. De 15 erros postos de propósito, os testes pegaram 12.
- `tempo por etapa` conta a visita que apontou, e depois mostra `(2 vezes)`.
- Um evento malformado, que nada grava hoje, pode derrubar o `status`: sem `reason`, ele sai com 1, também na lista.

### O que não foi conferido

- A suíte inteira, que roda no CI do PR.
- Um agente apontando de verdade: é da terceira parte.

## Issue 47, segunda parte: o trabalho recomeça quando a espera acaba (critérios 26 e 28)

O código foi escrito pelo Ovenbird, na execução `qdxgec`, cujo próprio revisor o devolveu uma vez, por dois testes fracos. Um agente que não escreveu o código revisou o commit c98e08c contra o ticket e a spec, e depois o conserto, em d69a53c.

**Veredito: aprovado, depois de corrigir dois defeitos de gravidade baixa.** Nenhum dos dois perdia código.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | seguir sozinha em até 10 s, sem vaga, também depois de uma queda, com o gasto contado uma vez | cumprido, também com três quedas seguidas |
| 2 | com a base nova, recomeçar do primeiro passo depois da aprovação; o ticket que não passa volta à aprovação | cumprido, também até a entrega, com o Claude de mentira |
| 3 | guardar o código antes de a base mudar, comparado com a antiga | cumprido depois do conserto, também com `kill -9` em quatro pontos e com arquivo binário, link e renomeado na cópia |
| 4 | `--now` com a mesma base roda só o passo que apontou | cumprido |
| 5 | cancelar durante a espera salva o `changes.patch` | cumprido depois do conserto |

O estado das execuções antigas não muda: em 238 execuções e 2.548 prefixos de eventos, ele sai igual ao da `main`.

### Findings

1. **Baixa, corrigido.** Depois de uma queda entre o fim da espera e a limpeza, uma segunda espera na mesma base apagava a marca de que a cópia antiga já estava salva. Com um ticket novo, saía um `changes-1.patch` que desfazia a mudança da outra execução. A marca agora fica.
2. **Baixa, corrigido.** Quem cancelava enquanto o código era guardado recebia `changes: none`, sem `changes.patch`; o código ficava só em `changes-1-espera-1.patch`. O pedido agora é visto de novo antes de gravar o fim da espera.

Os testes dos dois falham no código antigo. Dois outros cobrem o que nenhum teste pegava: apagar a cópia antes de gravar o fim da espera, e a marca de já salva numa cópia ainda em uso. O revisor sorteou 4.000 execuções em memória sobre o conserto: nenhuma perdeu código nem comparou a cópia antiga com a base nova.

Os pontos menores:

- Depois de um recomeço, nenhuma tela diz onde o código antigo ficou. Quem cancela em seguida vê `mudança: nenhuma`.
- Se os testes do projeto já falhavam na base antiga e a pessoa mandou seguir, uma falha diferente na base nova não para a execução.
- `--now` com a mesma base e o ticket recusado também recomeça. O código fica guardado no arquivo da espera.

### O que não foi conferido

- A suíte inteira, que roda no CI do PR.
- Disco cheio de verdade: só a falta de permissão.
- A pausa por limite do plano depois de um recomeço: só pela leitura.

## Issue 47, terceira parte: um agente aponta de qual execução depende (critério 24)

O código foi escrito pelo Ovenbird, na execução `pftdkh`, cujo próprio revisor não confirmou defeito. Um agente que não escreveu o código revisou o commit d91bc25 contra o ticket e a spec, e depois o conserto, em 1ef8dd9.

**Veredito: aprovado, depois de corrigir dois pontos.** O que os critérios pedem estava certo em todos os casos provados.

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | aceitar `stop.waits_for` na pergunta dos três papéis, e recusar um incompleto | cumprido |
| 2 | gravar a espera no lugar da pergunta, com o gasto da visita | cumprido, também com squash, com a branch apagada, com a pasta da outra sumida e depois de `kill -9` |
| 3 | levar a pergunta à pessoa, com o motivo, quando não dá para esperar | cumprido: os oito motivos, com o texto exato, também com nomes malformados |

### Findings

1. **Média, corrigido.** O teste de quem escreve a prova olhava a pasta de trabalho logo depois do evento, mas o código só a apaga em seguida. Ele falhou numa de nove rodadas. O código estava certo; o teste agora espera.
2. **Baixa, corrigido.** A espera de quem implementa perdia o aviso de que o código mudou depois da revisão e as decisões da visita, no `status` e na conversa seguinte com a mesma base. O `waiting_on` agora leva `changed` e `decisions`.

Entraram também testes para quatro erros que nenhum pegava: a outra recusada e já juntada quando o agente aponta, a ordem entre `já está na main` e `você mandou seguir sem ela`, o nome da branch de partida na linha, e a pasta temporária da conferência.

Os pontos menores:

- `done` sem mais mudança, depois de `--now` com a mesma base, vira `no_change`, mesmo com código já escrito. Já era assim depois de uma pergunta respondida com `continue`.
- `stop.waits_for` num veredito que não pergunta é ignorado em silêncio.
- O nome da execução não tem limite de tamanho: um muito longo vai inteiro para o resumo.

### O que não foi conferido

- A suíte inteira, que roda no CI do PR.
- O formato da resposta com o Claude de verdade.
- Um agente que aponta durante um `reprove`, ou no caminho curto.

## Issue 47, quarta parte: os agentes recebem a lista das outras execuções (critérios 24 e 28)

O código foi escrito pelo Ovenbird, na execução `g2abjl`, cujo próprio revisor o devolveu uma vez, por um teste que falhava com o código certo. Um agente que não escreveu o código revisou o commit 58998a8 contra o ticket e a spec.

**Veredito: aprovado, sem achados.**

### Critérios do ticket

| # | Critério | Resultado |
| --- | --- | --- |
| 1 | mostrar as outras execuções a quem escreve a prova, planeja e implementa, com a instrução de quando apontar uma, e à parte as que a pessoa mandou não esperar | cumprido em todas as linhas |

- Toda execução da lista que um agente aponta é aceita: a lista e a conferência usam a mesma conta.
- Nenhum título ou nome de arquivo saiu do bloco `dado`, com quebra de linha, cercas ou texto que imita uma instrução.
- Com `--now`, na mesma base e na base nova, a conversa seguinte recebe a ordem de seguir sem a outra.

### Findings

Nenhum achado. Os pontos menores:

- Os arquivos de cada execução da lista não têm limite: uma entrega de 20.000 arquivos levou o texto da conversa a 831 mil caracteres.
- Uma execução que a pessoa soltou e que depois entrou na base continua na seção à parte, com a ordem de seguir sem ela.
- Com 300 execuções canceladas, a lista leva 0,3 s antes de cada conversa. Com mais 100 juntadas por squash, sem a linha `Ovenbird-Run` no commit, leva 4,7 s.
- De 29 erros postos de propósito, os testes sem o Claude de mentira pegaram 21, e os outros, mais 3. Faltam testes para o desempate entre duas criadas no mesmo instante, a entrega cujo commit sumiu, a entrega de outro clone e as palavras da instrução.

### O que não foi conferido

- A suíte inteira, que roda no CI do PR.
- Se um modelo de verdade aponta quando deve: só a primeira execução real mostra.
- Uma execução criada ou apagada durante a leitura da lista: só pela leitura do código.

## Issue 47: os testes que falhavam às vezes no CI da `main`

Dois testes com `apontar` no nome falharam uma vez cada no CI da `main` (rodadas 52785372295 e 52789289980): o `resume` saiu com 1. A correção é só de teste, em `tests/dependency.test.ts`. Um agente que não a escreveu revisou o commit 3ea82b0.

**Veredito: aprovado, sem achados.**

- **Causa:** o teste escrevia à mão os eventos de uma visita logo após o `failed`, que o condutor grava antes de soltar a trava. Nesse meio a execução parece viva, e o `resume` a recusa. Agora o preparo espera o condutor sair.
- **Prova:** com um atraso de 700 ms posto de propósito antes de soltar a trava, 43 dos 167 testes do arquivo falham sem a correção, e nenhum falha com ela.
- **O Ovenbird está certo:** um `resume` logo depois de uma falha de verdade espera a trava por até 1 s.
- Nenhuma conferência ficou mais frouxa, e o mesmo erro não apareceu em outro teste.
