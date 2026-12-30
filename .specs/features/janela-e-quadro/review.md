# Revisão da fatia Janela e quadro

## Issue #94, terceira parte: o que está preso e o que não pode ser lido

2026-12-30, sobre `6b7524e`, a entrega da execução `ncnka5`, já junta com a `main`. Quem revisou não construiu.

**Resultado:** nada impede o PR, depois do acerto abaixo.

| Critério do ticket | Veredito | Como foi conferido |
| --- | --- | --- |
| 1, a fila e a dependência presas | passa | código lido contra `readMachine` e `awaitedNow`; testes rodados; sabotagens |
| 2, a ilegível com condutor vivo e o estado desconhecido | passa | código lido, testes rodados, sabotagens |

### Achados

1. **Severidade baixa, corrigido.** A tabela de critérios dizia que os testes desta parte ainda não tinham rodado.

## Issue #95, primeira parte: a página do quadro

2026-12-30, sobre `e02d4fa`, a entrega da execução `irazkc`. Quem revisou não construiu.

**Resultado:** nada impede o PR, depois dos acertos abaixo.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 2, as seis colunas | passa | código lido, testes rodados, página desenhada no Chromium |
| 8, sem quadro e sem projeto | passa | testes rodados |
| 9 e 10, desenho e cores | passa, com o achado 2 | comparado com as imagens das telas aprovadas, no claro e no escuro |
| 12, a coluna que rola sozinha | passa | 30 cartões a 1440 × 900 e a 960 × 600: só a lista rola |
| 17, texto de fora | passa, com o achado 1 | código lido, testes rodados |
| 31, "Sua vez" vazia | passa | testes rodados, página desenhada no Chromium |

### Achados

1. **Severidade média, corrigido.** Um título com um caractere que inverte a direção do texto aparecia invertido no cartão, e o comentário do código dizia que a limpeza era a do motor. Agora é, com teste.
2. **Severidade baixa, corrigido.** Nenhum teste conferia a quebra de palavra longa, a cor do sinal de certo, a altura das colunas nem o raio dos círculos.
3. **Severidade baixa, corrigido.** A tabela de critérios dizia que testes que rodaram não tinham rodado.

## Issue #94, segunda parte: entregas, ordem e o que fica fora do quadro

2026-12-30, sobre `23c0667`, a entrega da execução `t0gamf`, já junta com a `main`. Quem revisou não construiu.

**Resultado:** nada impede o PR, depois dos dois acertos abaixo.

| Critério do ticket | Veredito | Como foi conferido |
| --- | --- | --- |
| 1, as entregas que ficam e o texto da avaliação | passa | código lido contra `reviewState`, `isAdjusted` e `isExample`; testes rodados |
| 2, a conta do que fica fora | passa | testes rodados, e a soma com as pastas de um computador de verdade |
| 3, a ordem da tela | passa, com o achado 1 | código lido, testes rodados |

### Achados

1. **Severidade baixa, corrigido.** Nenhum teste conferia a ordem de uma execução que falhou em "Sua vez": sem essa parte da regra, a suíte passava. Entrou um teste que falha sem ela.
2. **Severidade baixa, corrigido.** A tabela de critérios dizia que os casos do ticket não tinham rodado, e citava um arquivo que não fica no projeto.
3. **Severidade baixa, fica para a #97.** Numa execução cujo condutor morreu, a ordem conta do último evento. O critério 30 pede a última escrita do condutor, que é da issue que mostra a espera.

## Issue #94, primeira parte: o leitor e a coluna de cada execução

2026-12-30, sobre `fe3bd7a`, a entrega da execução `fdktdh`, já junta com a `main` em `b306e96`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério do ticket | Veredito | Como foi conferido |
| --- | --- | --- |
| 1, uma linha com o quadro | passa | código lido e testes rodados |
| 2, a coluna pelo tipo e pelo papel | passa | código lido contra `needsBaseline` e `canStopAt`, em `src/proving.ts`; testes rodados |
| 3, só lê | passa | o leitor só importa funções de leitura; testes rodados |

Rodaram aqui, com Node 24.24.0, o typecheck, `tests/board.test.ts`, `tests/board-feed.test.ts` e `tests/deadlines.test.ts`: 58 passam, nenhum pulado. Nove erros postos de propósito, um por vez, em `src/board.ts` e `src/board-feed.ts` derrubaram algum teste.

### Achados

1. **Severidade baixa, aceito.** Um `project.json` legível com o nome em branco aparece como `projeto desconhecido`. O ticket reserva esse nome para o arquivo que não pode ser lido. Só acontece se alguém mudar o arquivo à mão, e um cartão sem nome de projeto seria pior.
2. **Severidade baixa, fica para a #99.** O leitor confere a evidência dos testes também quando ela não muda a coluna, como num passo de pessoa. Numa leitura só não pesa; com o leitor aberto, pode pesar.
3. **Severidade baixa, corrigido.** A tabela de critérios dizia que os testes com o Claude Code não tinham rodado. Rodaram no computador, sem nenhum pulado.

## Issue #93, primeira parte: a janela vazia e isolada

2026-12-30, sobre `1a3b839`. Quem revisou não construiu: leu a spec e o diff inteiro numa cópia própria, sem ver a construção.

**Resultado:** nada impede o PR. O merge espera a tarefa `janela` do CI, que é a primeira prova do perfil do AppArmor.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 12, o tamanho inicial | passa | `initialSize` lida, teste rodado; na janela, leitura do teste |
| 14 | passa | teste rodado; o CI repete com um Node 22 de verdade |
| 15, a recusa e as mensagens | passa | testes rodados; `start.ts` não repassa opção nem variável que desligue o isolamento |
| 15, o script do administrador | passa | lido linha a linha, testes rodados; a soma fixa é igual à do `checksums.json` do pacote `electron` 45.8.2 |
| 15, o perfil | falta provar | tarefa `janela` do CI, em Ubuntu 24.04, e o computador do dono do projeto, em 26.04 |
| 16 | passa | `main.ts` e `package.ts` lidos; os testes sem janela rodados; os que abrem o Electron, só lidos |
| 20 | passa | testes rodados |
| 21 | passa | `tests/app-boundary.test.ts` rodado |

Rodaram aqui, com Node 24.24.0: `npm run check` em `app/` (25 passam e 1 é pulado, porque a revisão rodou como administrador), o typecheck da raiz e `tests/app-boundary.test.ts`, `tests/shards.test.ts` e `tests/deadlines.test.ts` (12 passam). O `npm audit` de `app/` não achou nada.

### Achados

1. **Severidade baixa.** A spec ainda dizia que a issue B depende da #76. Corrigido nesta revisão: a B só cria arquivos novos em `src/`.
2. **Severidade baixa, aceito.** Em `app/instalar-electron.sh`, `desfazer` para com erro se o perfil está ativo e o arquivo dele em `/etc/apparmor.d` já foi apagado à mão. Rodar a instalação e depois `desfazer` resolve.
3. **Severidade alta, corrigido.** O primeiro CI recusou o perfil: o AppArmor do Ubuntu 24.04 não conhece a variável `@{exec_path}`, que o do 26.04 conhece. A leitura não pegou. O caminho agora vem por extenso, e o teste da versão confere as duas linhas que o citam.

### O que não foi conferido

- `npm run check:window`: a máquina da revisão não tem AppArmor, e o Chromium não se isola rodando como administrador.
- A janela numa tela de verdade, em Wayland.

## Issue #93, segunda parte: a barra, o tamanho mínimo e a segunda abertura

2026-12-30, sobre `458634d`, já junta com a `main` em `b306e96`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 11 | passa | código lido, e os testes com o mouse rodados |
| 12, o tamanho mínimo e a rolagem do quadro | passa | o mesmo |
| 13 | passa | o mesmo, e `app/tests/start.test.ts` rodado |
| 16, o canal novo | passa | a página recebe três funções e um aviso, e nunca o `ipcRenderer`; o processo principal confere a janela, o quadro, o endereço e a ordem |

Rodaram aqui, com Node 24.24.0: `npm run check` em `app/`, o typecheck da raiz, `tests/app-boundary.test.ts` e `tests/shards.test.ts`.

### Achados

1. **Severidade baixa, aceito.** Se a segunda abertura acontece antes de a primeira criar a janela, ela avisa e sai, e nada precisa vir para a frente. O resultado é o certo.
2. **Severidade baixa, corrigido.** O teste da segunda abertura falhou no CI: ele exigia a saída padrão vazia, e o `xvfb-run` do Ubuntu 24.04 junta nela a saída de erro, com as três recusas que o próprio teste provoca. O aplicativo estava certo. O teste agora lê as duas juntas, e confere também as três recusas.

### O que não foi conferido

- Dois testes de `npm run check:window`, um da rede e um do Electron sem perfil. Eles não passam na máquina da revisão, um contêiner sem AppArmor, e passam no CI. Os de 11, 12 e 13 rodaram nela e passaram, com cliques de verdade, num Ubuntu 24.04.
- A janela numa tela de verdade, em Wayland.

## Issue #95, segunda parte: o leitor na janela

2026-12-30, sobre `eb70c6d`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 1 | passa | código lido e testes rodados, na janela também: 60 execuções em 327 ms |
| 8 | passa | o mesmo, sem execução; a frase "Lendo as execuções…" apareceu com o leitor preso |
| 10 | passa | o tema trocado com a janela aberta, no teste |
| 16 | passa, menos a rede do leitor | o ambiente e o Node do leitor lidos no código e testados; a rede só foi conferida no computador e no CI |
| 18 e 19 | passa | testes rodados, com a janela fechada e com `kill -9` |

Rodaram aqui, com Node 24.24.0: `npm run check` em `app/` (63 passam e 1 é pulado, porque a revisão rodou como administrador), o typecheck da raiz, `tests/app-boundary.test.ts`, `tests/deadlines.test.ts` e `npm run check:window` (30 passam, 3 falham e 2 são pulados). Cinco sabotagens, uma por vez, derrubaram os testes: ignorar o erro do leitor, aceitar coluna herdada do objeto, deixar passar as variáveis do Node, não fechar a entrada do leitor e mostrar o erro sem limpar.

### Achados

1. **Severidade baixa, corrigido.** A spec só tinha a frase de erro com "Tentando de novo.", que é da issue #99. Agora ela diz como a frase fica até lá.
2. **Severidade baixa, corrigido.** O documento dizia que só a alça da barra de rolagem aparece. A setinha da ponta também aparece.
3. **Para a issue #96.** A janela aceita campos do cartão que ela ainda não conhece, sem conferir o tipo. Quando a página desenhar esses campos, `app/src/reader.ts` precisa conferi-los.

### O que não foi conferido

- Os três testes de janela que falham na máquina da revisão, um contêiner sem AppArmor e sem IPv6: os dois que olham a rede e o do Electron sem perfil. No computador passaram.
- A janela numa tela de verdade.

## Issue #96, primeira parte: a frase do cartão

2026-12-30, sobre `2c1a15f`, entrega da execução `rqj8xm`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 23, no que toca o leitor | passa | código lido linha a linha contra a tabela da spec, e testes rodados |

Rodaram aqui, com Node 24.24.0: o typecheck e 120 testes, dos dois arquivos do quadro, `tests/deadlines.test.ts` e `tests/app-boundary.test.ts`. Nove sabotagens, uma por vez, derrubaram os testes: a prova e a tentativa na frase do testador, a conta da tentativa antes e depois de começar, o número do plano refeito, a limpeza do título e do nome do passo, a conta de "e mais N", a base nova, o identificador no lugar do título e a primeira dependência que falta.

### Achados

1. **Severidade baixa, corrigido.** O documento dizia que parte dos testes não rodou, um comentário citava uma pasta que não fica no projeto, e o README não dizia que `src/board.ts` decide a frase.
2. **Severidade baixa, aceito.** O `machine.json` é lido uma vez para a coluna e outra para a posição na fila. Se ficar inválido entre as duas, a frase sai sem a posição, e a leitura seguinte acerta.

### O que não foi conferido

- As frases de fila e de espera com uma execução de verdade.

## Issue #96, segunda parte: os casos de cada tentativa

2026-12-30, sobre `a66d1a0`, entrega da execução `v9rp2u`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 24, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro: o typecheck da raiz e de `app/`, e 139 testes, dos dois arquivos do quadro, `tests/deadlines.test.ts` e `tests/app-boundary.test.ts`. No computador, com a entrega, rodaram 152 testes da raiz e `npm run check` em `app/`, sem nenhum pulado, e a última linha das 34 entregas de verdade bateu com o `ovenbird status`. Oito sabotagens, uma por vez, derrubaram os testes: o fluxo sem prova, o número da tentativa, a prova sem caso, `rows` em `you`, um resultado herdado do objeto, `inconclusive` como falha, `Hoje` junto das tentativas e um caso fora da forma tirado da lista.

### Achados

1. **Severidade baixa, aceito.** Se uma tentativa provada é provada de novo numa base nova e nenhum caso roda, a linha dela some, e `Hoje` pode voltar. É o que a spec diz, e vale o último resultado.
2. **Severidade baixa, corrigido, de antes desta entrega.** O CI falhou em `tests/called-at.test.ts`, da issue 18: o teste reescrevia `events.jsonl` no lugar, e o programa, já aberto, o leu vazio. Aberta de propósito a pausa entre esvaziar e escrever, o teste falha com a mesma mensagem. Agora ele troca o arquivo de uma vez.

### O que não foi conferido

- Um caso que falhou numa tentativa de verdade: todas as que estão no computador passaram. Só os testes cobrem isso.

## Issue #96, terceira parte: o motivo da volta

2026-12-30, sobre `2b47a38`, entrega da execução `sb5qsi`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 25, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro: o typecheck da raiz e de `app/`, e 219 testes, dos dois arquivos do quadro, `deadlines`, `app-boundary`, `p8-review` e `p10-review`. No computador, com a entrega, rodaram 231 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `npm run check` em `app/` (56), sem nenhum pulado. Dez sabotagens, uma por vez: nove derrubaram os testes, e a outra é o achado 1.

### Achados

1. **Severidade baixa, corrigido.** Nenhum teste punha um caso que não deu para testar antes do que falhou. Trocar "falhou" por "não passou" na busca do motivo não derrubava nada, e o cartão perderia o motivo. Entrou um teste.
2. **Severidade baixa, aceito.** Se a pessoa aceita entregar com um defeito da revisão e a entrega recomeça numa base nova, o cartão volta a mostrar aquele "Voltou" fora do passo de entrega, até a revisão dar outro resultado. É o que a spec diz.
3. **Severidade baixa, aceito.** Num fluxo com dois revisores que devolvem, vale o primeiro no `flow.json`, e não o último que devolveu. O fluxo de exemplo tem um só.
4. **Severidade baixa, aceito.** Dois testes de `board-feed.test.ts` montam as mesmas três execuções. Um poderia sair.
5. **Para a parte que desenha o cartão.** Sem defeito confirmado, o motivo é a primeira linha do resumo do revisor, e pode ter centenas de caracteres. O desenho precisa caber isso.

### O que não foi conferido

- Uma volta pela prova numa execução de verdade.

## Issue #96, quarta parte: o tempo e o gasto

2026-12-30, sobre `3a3e67c`, entrega da execução `fvfghw`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 26, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro: o typecheck da raiz e de `app/`, e 208 testes, dos dois arquivos do quadro, `deadlines`, `app-boundary`, `c1-times` e `t5-status`. No computador, com a entrega, rodaram 368 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `npm run check` em `app/` (56), sem nenhum pulado; e o tempo e o gasto de 40 cartões de verdade bateram com o `ovenbird status`. Dez sabotagens, uma por vez: nove derrubaram os testes, e a outra é o achado 2.

### Achados

1. **Severidade baixa, corrigido.** Uma queda com menos de um minuto de trabalho escrevia "ao menos menos de 1 min", a soma ao pé da letra de duas regras da spec. Agora escreve "menos de 1 min", e a spec diz isso.
2. **Severidade baixa, aceito.** Ler o tempo de todas as execuções, e não só das que têm pé, não derruba nenhum teste: o quadro sai igual, e só o trabalho aumenta.
3. **Severidade baixa, aceito.** O leitor lê os eventos de cada cartão três vezes. O resultado está certo, e a issue #99 trata das leituras repetidas.

### O que não foi conferido

- "ao menos" com uma execução de verdade.

## Issue #97, primeira parte: a pergunta e o limite

2026-12-30, sobre `10566ff`, entrega da execução `hqzelc`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 29, nas seis primeiras linhas da tabela, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro: o typecheck da raiz e de `app/`, e 224 testes, dos dois arquivos do quadro, `deadlines`, `app-boundary`, `c1-times` e `t5-status`. No computador, com a entrega, rodaram 236 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `npm run check` em `app/` (56), sem nenhum pulado; e as duas execuções paradas de verdade deram a mesma parada e o mesmo limite do `ovenbird status`. Dez sabotagens, uma por vez: oito derrubaram os testes, e as outras duas são o achado 1.

### Achados

1. **Severidade baixa, aceito.** Duas conferências são repetidas, e tirar uma delas não muda o quadro: a coluna, antes de montar a espera, e o motivo da parada, antes de contar os casos do ticket.
2. **Severidade baixa, corrigido.** A spec não dizia o texto de um ticket lido sem nenhum caso. Agora diz: "O ticket está pronto. Aprova?".
3. **Severidade baixa, aceito.** Uma hora de volta como "amanhã 5", que só um `events.jsonl` alterado à mão traz, seria lida como data. O motor sempre grava a hora em ISO.

### O que não foi conferido

- As paradas por tempo, por limite do plano e por créditos pagos com uma execução de verdade.

## Issue #97, segunda parte: a queda e a falha

2026-12-30, sobre `7b45f2d`, entrega da execução `xkne62`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 29, na queda, nos testes do projeto, na outra falha e na falha ao encerrar, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro: o typecheck da raiz e de `app/`, e 248 testes, dos dois arquivos do quadro, `deadlines`, `app-boundary`, `c1-times` e `t5-status`. No computador, com a entrega, rodaram 238 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `npm run check` em `app/` (56), sem nenhum pulado; e uma queda montada em três cópias de uma execução de verdade deu o mesmo que o `ovenbird status`. Dez sabotagens, uma por vez: oito derrubaram os testes, e as outras duas são os achados 1 e 2.

### Achados

1. **Severidade baixa, corrigido.** Nenhum teste tinha uma falha gravada num passo com outro passo atual, ainda sem começar. O código já acertava; agora o teste também confere.
2. **Severidade baixa, aceito.** A leitura do passo gravado pula a queda, e quem monta a espera também a separa. Tirar a primeira conferência só faria ler à toa.
3. **Severidade baixa, corrigido.** A spec não dizia o texto da mudança alterada depois da prova. Agora diz: sempre "em <etapa>".

### O que não foi conferido

- Uma falha com uma execução de verdade.

## Issue #97, terceira parte: o que prende e o que não se lê

2026-12-30, sobre `961a43c`, entrega da execução `zo02da`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 29, na fila presa, na espera presa, na ilegível e no estado desconhecido, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro: o typecheck da raiz e de `app/`, e 248 testes, dos dois arquivos do quadro, `deadlines` e `app-boundary`. No computador, com a entrega, rodaram 260 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `npm run check` em `app/` (56), sem nenhum pulado; o leitor deu 47 cartões e 1 cancelada para 48 pastas, sem cartão de `you` sem pergunta; e uma execução ilegível, montada numa cópia, deu o mesmo erro do `ovenbird status`. Dez sabotagens, uma por vez, derrubaram os testes.

### Achados

1. **Severidade baixa, aceito.** Um `flow.json` igual a `null` mostra no motivo um erro do Node, em inglês. O texto nasce em `src/store.ts`, e o `ovenbird status` mostra o mesmo.
2. **Severidade baixa, aceito.** A última linha de `waitOf` lê o estado fora do `try`. Um estado ausente já saiu antes, no começo da função.

### O que não foi conferido

- A fila presa por `machine.json` com erro e a espera presa por outra execução, com execuções de verdade.

## Issue #97, quarta parte: há quanto tempo

2026-12-30, sobre `02bd039`, entrega da execução `tenitj`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 30, e a ordem do 28, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a terceira parte já dentro: o typecheck da raiz e de `app/`, e 264 testes, dos dois arquivos do quadro, `deadlines` e `app-boundary`. No computador, com a entrega, rodaram 276 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `npm run check` em `app/` (56), sem nenhum pulado; e as três execuções de verdade em `you` saíram na ordem certa, com o tempo do `ovenbird status`. Dez sabotagens, uma por vez: nove derrubaram os testes, e a outra é o achado 1.

### Achados

1. **Severidade baixa, aceito.** O leitor só procura a hora da queda numa execução que caiu, e `diedAt` já faz a mesma conferência. Tirar a primeira não muda o quadro.
2. **Severidade baixa, corrigido.** O nome de um teste dizia que o tempo vai até meses. Ele vai até dias, como a spec.
3. **Severidade baixa, aceito.** Uma hora como "lixo 1", que só um `events.jsonl` alterado à mão traz, seria lida como data. É o achado 3 da primeira parte.

### O que não foi conferido

- A fila presa com uma execução de verdade.

## Issue #97, quinta parte: "Sua vez" na tela

2026-12-30, sobre `9b7b2e1`, entrega da execução `xih27w`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 27 a 30 e 32, no desenho | passa | código e CSS lidos linha a linha contra a spec e as medidas, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a primeira parte da #98 já dentro: o typecheck da raiz e `npm run check` em `app/` (103 testes, 1 pulado por falta do que a máquina não tem). No computador, com a entrega, rodaram `npm run check` (103), `npm run check:window` (35) e 20 testes da raiz, com `app-boundary` e os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. Também no computador, com a janela aberta e cartões de exemplo, no claro e no escuro: os cortes com reticências, o cartão sem hora e sem motivo, e a seleção que pega só o comando. Dez sabotagens, uma por vez: oito derrubaram os testes, e as outras duas são o achado 1.

### Achados

1. **Severidade baixa, corrigido.** Nenhum teste via o identificador da execução com caracteres estranhos no comando, nem a quebra que faz um projeto comprido cortar com reticências. O código já acertava; agora os testes conferem os dois.
2. **Severidade baixa, corrigido.** O documento de critérios ainda dizia que "Sua vez" mostra só o projeto e o título.

### O que não foi conferido

- A comparação com `captures/`, que só uma pessoa faz, e a janela com as execuções de verdade.

## Issue #96, quinta parte: o cartão na tela

2026-12-30, sobre `f3295dd`, entrega da execução `wyiuur`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 22 a 26, no desenho, e 27, no título e no motivo | passa | código e CSS lidos linha a linha contra a spec e as medidas, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro: `npm run check` em `app/` (79 testes, 1 pulado por falta do que a máquina não tem). No computador, com a entrega, rodaram `npm run check` (79) e `npm run check:window` (35), sem nenhum pulado, e 20 testes da raiz. Também no computador, com a janela aberta: um motivo de 583 caracteres ocupou 3 linhas, com reticências e o texto inteiro no `title`; doze casos quebraram em duas linhas; nenhum cartão passou da largura; e "Sua vez" não mudou. Dez sabotagens, uma por vez, derrubaram os testes: detalhes em "Sua vez", o singular pelo número de certos, "não testado" contado como certo, o `title` do motivo, a limpeza do texto, três conferências do leitor, as 3 linhas do corte e a quebra dos casos.

### Achados

1. **Severidade baixa, aceito.** Um `rows` com rótulo vazio deixaria um elemento vazio no cartão. O motor nunca manda isso.

### O que não foi conferido

- A comparação com `captures/`, que só uma pessoa faz.

## Issue #96, sexta parte: a coluna Entregue

2026-12-30, sobre `469d11a`, entrega da execução `eyktyq`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 5 e 6, no desenho, e a avaliação no 22 | passa | código e CSS lidos linha a linha contra a spec e as medidas, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a quinta parte já dentro: `npm run check` em `app/` (89 testes, 1 pulado por falta do que a máquina não tem). No computador, com a entrega, rodaram `npm run check` (89), `npm run check:window` (35) e 20 testes da raiz, com `app-boundary` e os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. Também no computador, com a janela aberta e doze entregas de exemplo: a lista rolou, e o pé ficou parado embaixo dela. Dez sabotagens, uma por vez, derrubaram os testes.

### Achados

1. **Severidade baixa, corrigido.** O nome de um teste dizia que a avaliação não aparece fora de "Sua vez". Ele confere o contrário: ela não aparece em "Sua vez".

### O que não foi conferido

- O pé com as execuções de verdade.

## Conserto: o teste dos botões da janela

2026-12-30. O CI falhou duas vezes em "Minimizar minimiza" e "o quadro para em 1160 px", sem mudança no aplicativo. A página só muda de tamanho depois que o processo que desenha responde, e o teste media e clicava antes disso. Parar esse processo por 3,5 s repetiu as mesmas duas falhas; com o conserto, os dois testes passam mesmo assim. Agora o teste espera a página ter o tamanho da janela, por até 5 s, e falha se ela não chegar lá. Com a máquina carregada apareceu outra falha: o gerenciador de janelas às vezes pegava o arrasto no segundo passo, e a janela movia 40 px em vez de mais de 50. O arrasto agora tem uma pausa entre os passos. Depois disso, 60 rodadas seguidas passaram com a máquina carregada.

Nenhuma conferência saiu nem ficou mais larga. Outra conversa leu a mudança e não achou nada que impeça o PR. Dois pontos dela entraram: conferir que a página chegou ao tamanho, e esperar também antes da primeira medida.

## Issue #98, primeira parte: um projeto por origem

2026-12-30, sobre `8394013`, entrega da execução `0wuqgr`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 35, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a quarta parte da #97 já dentro: o typecheck da raiz e de `app/`, e 288 testes, dos dois arquivos do quadro, `deadlines` e `app-boundary`. No computador, com a entrega, rodaram 300 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `npm run check` em `app/` (56), sem nenhum pulado; e, nas execuções de verdade, os projetos caíram de 21 para 6, e a leitura inteira levou 0,3 s. Dez sabotagens, uma por vez: nove derrubaram os testes, e a outra é o achado 1. A chave e os textos nunca levam usuário, senha nem porta do endereço.

### Achados

1. **Severidade baixa, corrigido.** Nenhum teste tinha uma origem na configuração global da pessoa. O código já a ignorava; agora um teste confere.
2. **Severidade baixa, corrigido.** O comentário de `projects`, em `src/board.ts`, estava partido em dois, e o primeiro ficava sem efeito.
3. **Severidade baixa, aceito.** Quatro formas raras de origem dão um projeto a mais, ou a origem do repositório de fora: um caminho relativo aberto por atalho simbólico; uma pasta fora do git dentro de um repositório com `:` no caminho; um `origin` com dois endereços; e um apelido de ssh na forma `ssh://git@github.com-trabalho/…`.

### O que não foi conferido

- Origens fora do `github.com` com projetos de verdade.

## Issue #98, segunda parte: o menu

2026-12-30, sobre `0826150`, entrega da execução `x51w63`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 33, menos o rodapé | passa | código lido linha a linha contra a spec, e testes rodados |
| 35, no desenho | passa | idem |
| 38, no menu | passa | idem |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro: o typecheck da raiz e `npm run check` em `app/`, com 114 testes e 1 pulado, por falta do Electron. No computador, com a entrega, rodaram `npm run check` (114) e `npm run check:window` (35) em `app/`, e 20 testes da raiz, com os três arquivos fixos do `AGENTS.md`, sem nenhum pulado. Com a janela aberta e 36 projetos de exemplo, só a lista de projetos rolou. Doze sabotagens, uma por vez: onze derrubaram os testes, e a outra é o achado 1.

### Achados

1. **Severidade baixa, corrigido.** Nenhum teste tinha dois projetos que só diferem na maiúscula, em que quem decide a ordem é o `beside`.
2. **Severidade baixa, corrigido.** O comentário da cor de `Sua vez`, em `board-page.tsx`, dizia que a variável só vale dentro da coluna. Ela vale na página; quem limita é um teste do critério 9.
3. **Severidade baixa, aceito.** Quando a lista de projetos rola, os números dela ficam cerca de 10 px à esquerda dos de `Sua vez` e `Quadro`, por causa da barra de rolagem.

### O que não foi conferido

- O menu com as execuções de verdade, e o corte de um nome comprido na tela.

## Issue #98, terceira parte: o filtro e o menu que recolhe

2026-12-30, sobre `ada27be`, feita em sessão, sem execução do Ovenbird. Quem revisou não construiu, menos a espera do achado 1.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 31, com um projeto escolhido | passa | código lido linha a linha contra a spec, e testes rodados |
| 34, 36 e 37 | passa | idem, com cliques e teclas de verdade no Electron |
| 18, ao filtrar | passa | idem |

Rodaram aqui, com Node 24.24.0 e a segunda parte já dentro: o typecheck da raiz e `npm run check` em `app/`, com 125 testes e 1 pulado; e `npm run check:window`, com 46, em que só falharam 3 casos que a nuvem não consegue rodar, dois por falta de IPv6 e um por falta do perfil do AppArmor. O teste do filtro rodou 12 vezes, dez delas com os quatro processadores ocupados, e mais 5 depois do achado 1, sem falha. No computador, com a entrega, rodaram `npm run check` (125) e `npm run check:window` (46), sem nenhum pulado, 20 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `board.test.ts` (189). Dez sabotagens, uma por vez: todas derrubaram os testes.

### Achados

1. **Severidade baixa, corrigido.** O teste do filtro esperava 200 ms depois de cada clique ou tecla, e uma máquina lenta podia passar disso. Agora ele espera a página dizer que recebeu.
2. **Severidade baixa, aceito.** Os itens do menu e as abas mudam de fundo sob o ponteiro, o que as telas não mostram. São botões, e o teste do critério 2 só aceita isso neles.
3. **Severidade baixa, aceito.** O botão que recolhe o menu está no lugar das telas, com um espaço vazio à esquerda, onde elas têm o menu do aplicativo, que ainda não existe.
4. **Severidade baixa, corrigido, e anterior a esta parte.** No CI do PR, o arrasto do critério 11 não moveu a janela: ela abriu antes de o gerenciador de janelas do teste estar de pé. Atrasar o `openbox` em 1,5 s repetiu a mesma falha, 3 vezes em 3. Agora o teste só abre a janela depois que ele responde: com o atraso de 1,5 s e de 4 s, 8 rodadas sem falha.

### O que não foi conferido

- O filtro com o quadro mudando sozinho: o quadro novo foi mandado pelo teste.
- Um leitor de tela, e a janela em Wayland.

## Issue #99, primeira parte: o leitor que acompanha

2026-12-30, sobre `8394013`, entrega da execução `75fa40`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 39, 40, 42 e 46, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |
| 41, menos não reler o que não mudou | passa | idem |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro: o typecheck da raiz e de `app/`, e 366 testes, dos dois arquivos do quadro, `deadlines`, `app-boundary`, `rapido` e os dois de `tempos`, sem nenhum pulado. No computador, com a entrega, rodaram 309 testes da raiz, com os três arquivos fixos do `AGENTS.md`, os 20 de `tests/tempos` e `npm run check` em `app/` (56), sem nenhum pulado; e o leitor ficou aberto por 30 s nas execuções de verdade. Doze sabotagens, uma por vez: onze derrubaram os testes, e a outra é o achado 1.

### Achados

1. **Severidade baixa, aceito.** Nenhum teste cobre um erro na entrada, só o fechamento dela.
2. **Severidade baixa, aceito.** Quando uma execução espera outra, a origem no git ainda é lida a cada segundo. O quadro sai certo; é só custo.
3. **Severidade baixa, aceito.** Também sem `--follow`, uma pasta que some durante a leitura deixa de virar cartão ilegível. O ticket pede assim.

### O que não foi conferido

- O leitor aberto por horas.

## Issue #99, segunda parte: só relê o que mudou

2026-12-30, sobre `12aef62`, entrega da execução `lbqn33`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 41, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro, o typecheck da raiz e de `app/` e os testes que o PR diz. No computador, com a entrega, rodaram 311 testes, com os três arquivos fixos do `AGENTS.md`, os dois do quadro e `app-boundary`, mais 197 ligados a `src/store.ts`, e `npm run check` em `app/` (56), sem nenhum pulado. O leitor ficou aberto por 30 s nas execuções de verdade: 1,26 s de processador, contra 2,15 s na primeira parte. Nove sabotagens, uma por vez: seis derrubaram os testes, uma é o achado 1, e as outras duas não mudam nada que se veja. Fora do leitor aberto, `readEvents` faz o mesmo de antes.

### Achados

1. **Severidade baixa, corrigido.** O registro estragado do teste contava como incompleto, e não como ilegível, então nada provava que um ilegível também fica guardado. Agora ele tem linhas estragadas no meio, e o teste falha sem isso.
2. **Severidade baixa, corrigido.** O teste do tempo que anda dava 1,5 s para o texto novo aparecer, e o critério dá 2 s. Numa máquina ocupada, ele falharia sem defeito.
3. **Severidade baixa, aceito.** Quem espera outra execução muda a data do próprio arquivo o tempo todo, e é relido a cada segundo. A spec agora diz isso.

### O que não foi conferido

- O leitor aberto por horas.

## Issue #99, terceira parte: recomeçar com o motor do disco

2026-12-30, sobre `db9c99b`, entrega da execução `0arufh`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 7, a linha em que o leitor recomeça | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a `main` já dentro: o typecheck da raiz e de `app/`, e 366 testes, dos dois arquivos do quadro, `deadlines`, `app-boundary`, `tempos` e os do registro e do estado, sem falha. No computador, com a entrega, rodaram 317 testes, com os três arquivos fixos do `AGENTS.md`, mais 282 ligados a `src/journal.ts` e `src/store.ts`, os 20 de `tests/tempos` e `npm run check` em `app/` (56), sem nenhum pulado; e o recomeço de verdade, com o motor atualizado no disco. Dez sabotagens, uma por vez: todas derrubaram os testes.

### Achados

1. **Severidade baixa, corrigido.** A linha de `src/board-feed.ts` no README não falava do recomeço.
2. **Severidade baixa, aceito.** Uma execução que já fez o leitor recomeçar não o faz de novo. Se o motor só é atualizado depois, ela continua ilegível até outra execução com um evento desconhecido aparecer, ou até a janela reabrir. O ticket pede assim, para o leitor não recomeçar sem parar.
3. **Severidade baixa, aceito.** Um motor do disco que não abre, no meio de uma atualização, derruba o leitor. A issue #100 faz a janela abrir outro.

### O que não foi conferido

- O leitor aberto por horas.

## Issue #101, primeira parte: as vagas no leitor

2026-12-30, sobre `ddf8ad2`, entrega da execução `7lbntm`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 47 e 48, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a terceira parte da #99 já dentro: o typecheck da raiz e de `app/`, e 374 testes, dos dois arquivos do quadro, `slots`, `deadlines`, `app-boundary` e `tempos`, sem nenhum pulado. No computador, com a entrega, rodaram 359 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `npm run check` em `app/` (56), sem nenhum pulado; e, nas execuções de verdade, as vagas saíram iguais às do `ovenbird status`. Oito sabotagens, uma por vez: sete derrubaram os testes, e a outra é o achado 1.

### Achados

1. **Severidade baixa, corrigido.** Nenhum teste cobria a entrada que some entre a lista e a leitura. Tratada como erro, ela esconderia as vagas por um segundo.
2. **Severidade baixa, corrigido.** A linha de `src/board.ts` no README não citava as vagas.

### O que não foi conferido

- Um `ovenbird ticket` de verdade ocupando uma vaga.

## Issue #99, quarta parte: a janela acompanha

2026-12-30, sobre `337e6d2`, feita em sessão. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 13, 39, 40 e 46, na janela | passa | código lido contra a spec, e quatro rodadas no Electron de verdade: cada mudança apareceu em até 1,1 s |

Rodaram aqui, com Node 24.24.0 e a `main` com a #101 dentro: o typecheck da raiz e `npm run check` em `app/` (130 testes, um pulado), e `npm run check:window` (53 testes: 48 passaram, dois foram pulados e três falharam, os três porque a nuvem não tem IPv6 nem o perfil do AppArmor). No computador, com a entrega, rodaram `npm run check` (130), `check:window` (53) e 21 testes da raiz, sem nenhum pulado. Doze sabotagens em `app/src/reader.ts`, uma por vez: onze derrubaram os testes, e a outra é o achado 2.

### Achados

1. **Severidade baixa, corrigido.** O teste do 46 contava como vivo um processo que já terminou e ainda não foi recolhido. Num contêiner, onde o processo 1 não recolhe ninguém, ele falhava sempre.
2. **Severidade baixa, aceito.** Nenhum teste confere que só o fim do que o leitor escreve de erro é guardado. É proteção de memória, e não muda o que a pessoa vê.
3. **Severidade baixa, aceito.** Sem a linha que encerra o leitor quando a janela fecha, nenhum teste falha: o aplicativo termina junto, e a entrada que fecha já encerra o leitor.

### O que não foi conferido

- O leitor que troca de programa no mesmo processo, com a janela aberta. Um quadro repetido, que é o que a janela recebe nesse caso, foi testado.
- A janela aberta por horas: foram 10 min.

## Issue #100: o quadro velho

2026-12-30, sobre `08b82d8`, feita em sessão. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 43, 44, 45 e 46 | passa | código lido contra a spec, e os casos no Electron de verdade, com o leitor falso preso, morto, de volta e de outra versão |

Rodaram aqui, com Node 24.24.0 e a quarta parte da #99 dentro: o typecheck da raiz, `npm run check` em `app/` (139 testes, um pulado) e `npm run check:window` (59 testes: 54 passaram, dois foram pulados e três falharam, os três porque a nuvem não tem IPv6 nem o perfil do AppArmor). No computador, com a entrega, rodaram `npm run check` (139), `check:window` (59) e 21 testes da raiz, sem nenhum pulado. Onze sabotagens, uma por vez, em `news.ts`, `watch.ts` e na página, contra os testes que não abrem a janela: sete derrubaram algum, uma é o achado 1 e as outras são o achado 3.

### Achados

1. **Severidade baixa, corrigido.** O aviso podia trazer a hora do fim do leitor, e não a da última notícia, e nenhum teste via: as duas caíam no mesmo minuto.
2. **Severidade baixa, corrigido.** O teste do 44 trocava o modo do leitor falso assim que ele anotava que abriu, e às vezes antes de ele ler o modo. Agora espera ele terminar.
3. **Severidade baixa, aceito.** Três sabotagens não derrubam os testes sem janela. A do intervalo em que a janela volta a olhar o silêncio é vista só no Electron. A do sinal de vida sem quadro não muda nada na tela. A que deixa o relógio do silêncio correr depois de a janela fechar também não: o aplicativo termina junto.

### O que não foi conferido

- O computador que dorme e acorda.
- Um leitor de tela de verdade.

## Issue #101, segunda parte: o gasto de hoje no leitor

2026-12-30, sobre `2ff4f97`, entrega da execução `rh64m9`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 49 e 50, no que toca o leitor | passa | código lido linha a linha contra a spec, e testes rodados |

Rodaram aqui, com Node 24.24.0 e a #99 e a #100 já dentro: o typecheck da raiz e de `app/`, e 389 testes, dos dois arquivos do quadro, `slots`, `deadlines`, `app-boundary` e `tempos`, sem nenhum pulado; depois do achado 1, de novo os dos critérios 49 e 50. No computador, com a entrega, rodaram 368 testes da raiz, com os três arquivos fixos do `AGENTS.md`, e `npm run check` em `app/` (56), sem nenhum pulado; e, nas execuções de verdade, o total saiu igual à soma feita por outro caminho. Doze sabotagens, uma por vez: dez derrubaram os testes, e as outras são os achados 1 e 2.

### Achados

1. **Severidade baixa, corrigido.** Um gasto negativo entrava na soma, e nenhum teste cobria um infinito. Um total assim chegaria à janela como um valor que ela recusa, e ela esconderia o quadro inteiro. Agora os dois ficam fora da soma e dão `at_least`.
2. **Severidade baixa, aceito.** Nenhum teste cobre a execução apagada entre a leitura e a conta. O erro duraria um segundo.
3. **Severidade baixa, aceito.** O leitor aberto refaz a conta de todas as execuções a cada segundo, também das antigas. Hoje não pesa: 1,71 s de processador em 30 s, contra 1,69 s antes. O custo cresce com o histórico.

4. **Severidade baixa, corrigido no teste.** O leitor agora abre os eventos de uma execução mais de uma vez na mesma leitura, e o teste da janela que os entrega por uma fila do sistema ficava preso na segunda. O CI o pegou. Com um arquivo comum, a segunda leitura vem da memória; o teste passa a pôr um no lugar da fila.

### O que não foi conferido

- A virada da meia-noite com o leitor aberto. A conta é refeita a cada segundo, com a meia-noite do instante.

## Issue #101, terceira parte: o rodapé do menu

2026-12-30, sobre `a21f8a1`, entrega da execução `3fizyv`. Quem revisou não construiu.

**Resultado:** nada impede o PR.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 33 e 47 a 50, na janela | passa | código lido linha a linha contra a spec, testes rodados, e a janela vista nos dois temas, em 1440 × 900 e em 960 × 600, com 27 projetos no menu |

Rodaram aqui, com Node 24.24.0 e a segunda parte dentro: o typecheck da raiz, `npm run check` em `app/` (150 testes, um pulado) e `npm run check:window` (59 testes: 54 passaram, dois foram pulados e três falharam, os três porque a nuvem não tem IPv6 nem o perfil do AppArmor). No computador, com a entrega, rodaram `npm run check` (150), `check:window` (59) e 21 testes da raiz, sem nenhum pulado; e, com as execuções de verdade, as vagas saíram iguais às do `ovenbird status`, e o gasto, igual à soma dos registros. Doze sabotagens, uma por vez: onze derrubaram os testes, e a outra só mudaria o texto com total 0, que o `machine.json` não aceita.

### Achados

1. **Severidade baixa, corrigido.** No escuro, com a janela estreita, a barra de rolagem do quadro era uma faixa cinza que as telas não têm. Vinha de antes desta parte. Ganhou as cores das outras.
2. **Severidade baixa, corrigido.** `app/README.md` não citava o rodapé.

### O que não foi conferido

- O texto ao parar o ponteiro, e o erro do `machine.json` na janela de verdade.
