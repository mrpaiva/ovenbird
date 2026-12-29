verified_sha: 75c33c1b7e16326a5fca6c12394d2ee16f25fc1c
fix_pass_sha: 96ee08c6971ff643318dfd9f497baebc98d93458

# Revisão da fatia Paralelo

Cada issue da fatia tem a sua entrega e a sua revisão. Aqui estão a da [issue 38](https://github.com/mrpaiva/ovenbird/issues/38), a que se referem os dois commits do topo, a da [issue 50](https://github.com/mrpaiva/ovenbird/issues/50) e a da [issue 42](https://github.com/mrpaiva/ovenbird/issues/42).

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
