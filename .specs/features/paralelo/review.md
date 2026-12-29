verified_sha: 75c33c1b7e16326a5fca6c12394d2ee16f25fc1c
fix_pass_sha: 96ee08c6971ff643318dfd9f497baebc98d93458

# Revisão da fatia Paralelo

Cada issue da fatia tem a sua entrega e a sua revisão. Por enquanto, só a da [issue 38](https://github.com/mrpaiva/ovenbird/issues/38).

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
