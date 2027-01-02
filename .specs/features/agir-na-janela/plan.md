# Agir na janela: abrir o cartão, aprovar, responder, retomar e cancelar

**Approved**: 2027-01-01 - pelo dono do projeto. Pergunta: "Aprovar a spec de aprovar e responder pela janela, com as três escolhas recomendadas?"; escolha: "Aprovar como recomendado": as 5 issues e as 15 partes, um PR por parte, com revisão e CI verde
**Settled mid-build:** parte 1-5: o painel cobre só a área do quadro (1); a conta de "Sua vez" é de todos os cartões da coluna (4); a tabela das provas rola para o lado quando não cabe (6); o cartão do quadro diz se a pessoa aprova ou responde, em `act` (2)
**Review:** cada parte foi revisada por quem não a construiu, de 2027-01-01 a 2027-01-02 ([review.md](review.md))
**Fix pass:** feito em cada parte, antes do PR dela; o grave foi o clique duplo em "Ver o que mudou", que respondia ao que ninguém leu (21)
**Break the plan:** round 1 - critical: 1, high: 2, todos aceitos - "Enviar" gravaria uma objeção como "Aceitar sem prova", e agora só usa resposta que leva a quem planeja ou a quem escreve a prova (29); uma pausa de 1 s deixaria aprovar uma versão que a pessoa não leu, e agora a caixa antiga fica travada até ela clicar em "Ver o que mudou" (8, 17, 21, 39); cancelar nunca funcionaria com o condutor vivo à espera, e essas duas paradas mostram o comando do terminal (35, 36)

Escrita sobre a `main` em `9d2341d`. É a fatia 4 do plano da interface, com o mínimo da fatia 2 de que ela depende. Não cria código. O que muda na spec [janela-e-quadro](../janela-e-quadro/plan.md) está em [Changes underneath](#shape).

## Problem

A janela mostra que uma execução espera a pessoa, e o que ela pergunta, mas a resposta só pode ser dada no terminal. Para aprovar um ticket, a pessoa lê o cartão, copia `ovenbird status <execução>`, lê os casos em texto corrido e digita `ovenbird answer` com o nome da resposta em inglês. Até lá a execução fica parada. A fonte não traz medida desse custo.

Quando isto ficar pronto, a pessoa clica no cartão, vê o que está decidindo e decide ali, sem terminal. Fechar a janela depois não para nada.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Uma resposta, um retomar ou um cancelar valer para algo que a pessoa não viu | todo pedido leva o número do último evento mostrado, e o motor o confere com a trava na mão; se a execução muda por fora, a caixa trava até a pessoa pedir para ver o que mudou | 15, 16, 21, 39 |
| Texto de ticket ou de agente virar ordem | a página só escreve texto; o processo principal só aceita execução, número e opção que ele mesmo entregou à página | 10, 17 |
| Fechar ou derrubar a janela parar uma execução, ou perder um pedido já feito | o pedido roda num processo solto da janela, e o condutor é solto dele | 22, 23 |
| Uma objeção escrita virar um aceite | "Enviar" nunca usa uma resposta que aceita, aprova, entrega ou leva ao revisor | 29 |
| Um clique duplo gravar duas respostas | um pedido por execução de cada vez, e o número do evento recusa o segundo | 19 |
| A pessoa achar que aprovou, e não ter aprovado | só o "sim" do motor mostra que o pedido valeu; recusa e falta de resposta ficam à vista | 18, 20 |
| Aprovar sem poder ver o que vai aos agentes | o painel diz que há mais no ticket e mostra o arquivo inteiro | 7 |
| Cancelar por engano | uma confirmação, com o foco em "Voltar" | 36, 37 |
| Um programa que só lê passar a gravar | quem lê e quem manda são dois programas, e um teste vigia o que o leitor importa | 11 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| Um processo solto, neto do Electron instalado, continua vivo e com a trava depois de um `kill -9` no Electron | sandbox | 2027-01-01, com o Electron 45.8.2 de `/opt` no modo Node: o neto ganhou sessão própria, e `flock -n` na trava dele saiu com 1. Não foi o condutor de verdade: é o critério 22 |
| Um filho solto que já recebeu o pedido o termina, mesmo que a janela receba Ctrl+C no meio | sandbox | 2027-01-01: 40 KB escritos na entrada, sinal INT no grupo da janela 0,7 s depois; o filho leu tudo, gravou e recebeu `EPIPE` ao responder |
| O condutor aberto pela janela herda o nome do AppArmor do Electron, e o `bwrap` troca para o dele, como num terminal | sandbox | 2027-01-01, no Ubuntu 26.04: neto com `ovenbird-electron (unconfined)`; dentro do `bwrap`, `bwrap//&unpriv_bwrap (enforce)` |
| `npm start` põe pastas `node_modules/.bin` na frente do `PATH` e cria variáveis `npm_*` | sandbox | 2027-01-01: duas pastas na frente, e 22 variáveis `npm_*` ou `INIT_CWD` |

## Shape

Reaproveita `answerRun` e `resumeRun` como estão, e `cancelRun` com um campo a mais. Do quadro, reaproveita os textos das paradas e o jeito de acompanhar. As regras que decidem o que a pessoa vê e pode fazer ficam numa função pura do motor, com teste em `tests/`. No aplicativo ficam o desenho, a conferência do pedido e os avisos, com teste em `app/tests/`.

1. `page` (exists) - a pessoa clica num cartão, e a página pede a execução pelo identificador
2. `main` (exists) - confere o pedido e abre o leitor do painel com o Node da pessoa; só há um por vez
3. `run-feed` (door 1) - lê só aquela execução, sem importar nada que grava
4. `panel` (door 3) - decide passos, casos, textos e opções; o leitor escreve a linha, e `main` a entrega à página
5. `page` (exists) - a pessoa clica num botão; vão a execução, o número do último evento, a opção e o texto
6. `main` (exists) - confere tudo contra a última linha entregue e abre o programa do pedido, solto da janela
7. `run-order` (door 2) - lê um pedido da entrada e chama `control` (exists)
8. `control` (exists) - confere, grava o evento e abre o condutor por `launch` (exists)
9. out: uma linha com o sim ou a recusa; o painel muda quando o leitor vê o evento novo

```mermaid
sequenceDiagram
    participant P as page
    participant M as main
    participant L as run-feed, com panel
    participant O as run-order
    participant C as control
    participant D as launch
    P->>M: 1. abrir a execução
    M->>L: 2. Node da pessoa, só leitura
    L->>L: 3. lê a execução
    L-->>P: 4. o que panel decidiu, pelo main
    P->>M: 5. opção, número e texto
    M->>O: 6. processo solto da janela
    O->>C: 7. answerRun, resumeRun ou cancelRun
    C->>D: 8. evento gravado, abre o condutor
    O-->>P: 9. sim ou recusa, pelo main
    L-->>P: 9. o painel novo
```

**Por que um programa pequeno, e não os comandos de `src/cli.ts`**

| | Comandos de `src/cli.ts` | `src/run-order.ts`, sobre `src/control.ts` |
| --- | --- | --- |
| recusa | texto misturado com o modo de usar, e códigos 1 e 2 | as linhas da recusa, num campo |
| texto da pessoa | argumento, que pode ser lido como opção (`--seen`, `--said`) e aparece na lista de processos | entrada padrão |
| cancelar | não aceita `--seen` (`src/cli.ts:46`), e teria de mudar | usa o campo novo de `cancelRun` |
| hora do pedido | `calledAt()` (`src/process.ts:64`) | a mesma |
| trava e condutor | iguais: `relaunch` (`src/control.ts:260`) passa a trava ao condutor e fecha a sua, e `launchConductor` (`src/launch.ts:5`) o solta. O condutor abre com o programa que está rodando (`src/paths.ts`), que aqui é o Node da pessoa | iguais |

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | nada muda de sentido. O nome e o efeito das respostas são os do fluxo |
| stored data | nada a migrar. Os eventos são os de hoje: `answered`, `resumed` e `ended` |
| readers | `status`, `pending` e o quadro mostram o que a janela gravou como mostram o que o terminal gravou |
| shared code | `cancelRun` (`src/control.ts:326`) ganha `{ seen, askedAt }`, opcionais. Com `seen`, passa por `checkSeen` e `takeOver`, como `resumeRun`; sem ele, nada muda. Quem chama (`grep -rn "cancelRun"`): `src/cli.ts`, que não muda, e `tests/control.test.ts` |
| shared code | `stageOf` e `waitOf`, de `src/board.ts`, passam a ser exportadas, sem mudar; a `waitOf`, só na parte que mostra a parada. De `backOf` sai `returnReason`, também exportada: o motivo de um resultado, numa conta só para o quadro e o painel. Quem usa as exportadas fora de `board.ts` é só `src/panel.ts` |
| shared code | `followBoard` (`app/src/reader.ts`) e `watch` (`app/src/watch.ts`) passam a servir a dois leitores. Quem chama: `app/src/main.ts` e os testes deles. O quadro continua igual. A frase do erro do leitor, no painel, é "Não consegui ler a execução: <erro>. Tentando de novo." |
| shared code | o cartão do quadro (`Card`, em `src/board.ts`) ganha `act`, opcional: `approve` numa aprovação, `answer` numa pergunta, e ausente no resto. É o que escolhe o nome do botão do critério 2. Quem lê: a página e a conferência da linha, em `app/src/reader.ts` |
| módulos | `tests/modules.test.ts` ganha o módulo `window`, depois de `control` e `board` (door 3) |
| spec janela-e-quadro, 11 | a página, além das três ordens da barra, pode abrir um painel e fazer um pedido |
| spec janela-e-quadro, 18 | continua para a janela, para o leitor do quadro e para o do painel. Só `run-order` grava |
| spec janela-e-quadro, 22 | o cartão passa a ser clicável |
| spec janela-e-quadro, 32 | o cartão de "Sua vez" troca a linha do terminal por um botão (critério 2). A linha fica no painel, onde a janela não sabe agir (critério 35) |
| spec janela-e-quadro, 38 | continua: "Conversar", "Entregas", "Avaliar" e os outros seguem fora |
| partes que não podem agir | cartão, menu, abas, lista de passos, casos e texto do ticket só abrem, fecham ou filtram. Só a caixa de "Sua vez" e a confirmação fazem pedidos |

```mermaid
erDiagram
    EXECUCAO ||--|{ EVENTO : "é calculada de"
    EXECUCAO ||--o| TICKET : "aprova uma versão de"
    TICKET ||--|{ CASO : "traz"
    EXECUCAO ||--o| PEDIDO : "recebe um de cada vez"
    PEDIDO ||--o| EVENTO : "vira"
```

New: nothing stored. O pedido vive na memória da janela e vira um evento que já existe.

```mermaid
stateDiagram-v2
    [*] --> Pronta : o painel mostra a caixa
    Pronta --> Enviando : clique num botão
    Enviando --> Gravado : o motor disse sim
    Enviando --> Recusado : o motor recusou
    Enviando --> SemResposta : o programa terminou calado
    Gravado --> [*] : o leitor mostra o passo seguinte
    Recusado --> Pronta : o texto da pessoa fica
    SemResposta --> Pronta : o leitor mostra como ficou
    Pronta --> Travada : a execução mudou por fora
    Recusado --> Travada : a execução mudou por fora
    SemResposta --> Travada : a leitura traz outra pergunta
    Travada --> Pronta : a pessoa clicou em Ver o que mudou
```

## Surface

None - nothing consumed outside. Nenhum comando do `ovenbird` muda. Os dois contratos são entre o motor e a janela, em Landing.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. O leitor do painel, `src/run-feed.ts <execução> [--follow]`, com uma linha JSON por mensagem | `{"v":1,"type":"run","at","run","seen","project","title","summary","chips":[],"steps":[{"name","kind","state","time","back","to"}],"heading","intro","ticket":{"version","path","whole","cases":[{"id","action","expected"}],"outside","limits","source","warnings":[]},"proof":{"labels":[],"rows":[{"id","expected","cells":[{"mark","text"}]}]},"usage":{"minutes","of_minutes","usd","of_usd","at_least"},"stop":{"since","ago","question","why","reason","tried":[],"act","options":[{"verdict","title","help"}],"paths":{"chosen","locked","line","why"},"errors":[],"textGoesTo","resume":{"label","line"},"hint","cancel":{"title","line","points":[],"button"}}}`, mais as mensagens `alive` e `problem` do quadro; `problem` traz `text` e, quando a execução não pode ser lida, também `why`, com o erro do motor. `act` é `approve`, `answer`, `resume` ou `terminal`. Campo que não se aplica não vem; em `steps`, `kind` é `person`, `agent` ou `script`; `state` é `you` no atual que está em "Sua vez", `now` no atual nos outros casos, `done` no que já deu resultado nesta versão do ticket e `todo` no resto; `back`, no passo a que se voltou, é o motivo, e pode ser vazio; `to`, no passo que mandou voltar, é a posição do outro em `steps`, a partir de 0 | aumentar a linha do quadro: cada ticket, de até 27 KB hoje, iria a cada mudança de qualquer execução. Ler `status --json`: traz nomes crus, e a regra do texto iria para a página, fora dos testes do motor |
| 2. O programa do pedido, `src/run-order.ts`, com uma linha na entrada e uma na saída | entrada: `{"v":1,"run","seen","verb","option","text"}`, com `verb` igual a `answer`, `resume` ou `cancel`; `option` e `text` só em `answer`. Saída: `{"v":1,"done":true}`, com `"kept":"<branch>"` quando só a nova prova foi abandonada, ou `{"v":1,"refused":["<linha>"]}` | os comandos de `src/cli.ts`, pela tabela acima. Um serviço sempre aberto: seria mais um processo com estado, e o pedido morreria com ele |
| 3. O módulo `window` | arquivos `panel`, `run-feed` e `run-order`; usa `system`, `run`, `repository`, `ticket`, `proof`, `delivery`, `parallel`, `preparation`, `evaluation`, `control` e `board`. Como em AD-010, `src/run-feed.ts` e `src/run-order.ts` nunca saem de `src/` | pôr no módulo `board`: o leitor do quadro ganharia licença para usar `control` |

- Nothing else in this change is hard to reverse

## Criteria

Os textos entre aspas são os da tela, letra por letra. `N` é um número, e `<…>` é o que muda. "Etapa" é o nome que o quadro já usa: "Escrever a prova", "Provar o código de hoje", "Planejar", "Implementar", "Provar a mudança", "Revisar", "Entregar".

### S1: Clicar num cartão abre o painel (P1)

A pessoa vê o ticket, os casos, os passos e a parada sem sair da janela. Nada ainda age.

**Acceptance Criteria**

1. WHEN a pessoa clica num cartão de qualquer coluna, ou aperta Enter com o foco nele, THEN the system SHALL abrir o painel dessa execução sobre o quadro, que escurece, em até 1 s
   - enquanto a leitura não chega: "Lendo a execução…"
   - o painel cobre só a área do quadro: o menu e a barra continuam a responder, e escolher um projeto no menu fecha o painel
   - o processo principal só abre uma execução que o quadro já mostrou, e só a pedido da página
   - o título do ticket vai para a barra da janela e volta a "Ovenbird" ao fechar
2. The system SHALL terminar cada cartão de "Sua vez" com um botão que abre o painel, no lugar da linha do terminal: "Ler e aprovar" numa aprovação, "Ler e responder" numa pergunta, "Ver a parada" no resto
3. WHEN a pessoa clica em "Fechar o painel", aperta Esc ou clica no quadro escurecido THEN the system SHALL fechar o painel, com o filtro e a rolagem do quadro como estavam, e o foco no cartão
4. WHILE o painel mostra uma execução de "Sua vez" the system SHALL mostrar "Sua vez, N de N" e ir à anterior e à próxima por "Pergunta anterior" e "Próxima pergunta", na ordem da coluna e com o filtro do quadro
   - a conta é de todos os cartões da coluna, também os de "Ver a parada"
   - nas pontas, o botão fica desligado; fora de "Sua vez", o lugar mostra o nome da coluna, sem os botões
5. The system SHALL mostrar na coluna da esquerda o primeiro parágrafo de `## Problem`, as etiquetas e "Passos"
   - etiquetas: "Ticket novo" na primeira versão sem aprovação, "Ticket, versão N" nas seguintes, "Nª tentativa" depois que há uma; o tempo e o gasto do pé do cartão
   - passos: "Aprovar" e as etapas do fluxo, na ordem em que ele as escreve. Um passo de pergunta só aparece quando é o atual, logo depois do que o chamou, como "Decidir o que apareceu"
   - feito, com o tempo somado das visitas: "1 min 12 s"; atual, realçado, com ponto magenta se espera a pessoa; por fazer, tracejado
   - a última volta aparece embaixo da etapa a que se voltou, com o motivo do critério 25 do quadro sem o "Voltou:", e a seta tracejada entre as duas
6. The system SHALL mostrar os casos numa tabela: "Caso" e "Tem que dar" antes da primeira prova; depois, mais "Hoje" e uma coluna por tentativa provada, com ✓, ✕ ou – e o que se viu
   - "Caso" é o identificador, com a ação embaixo; um texto com mais de 4 linhas é cortado, e o clique nele o abre inteiro
   - mais de 3 tentativas → "Hoje" e as 3 últimas; quando não cabem, cada coluna de prova fica com 100 px, e a tabela rola para o lado
   - o que o programa mostrou e o "Tem que dar" saem numa linha só, com as quebras de linha trocadas por espaço; um texto com mais de 2.000 letras sai cortado, com ` [cortado]` no fim
7. The system SHALL mostrar "Fica de fora", "Limite" e "De onde veio", e "Ler o ticket inteiro", que abre o texto guardado do ticket, sem formatar
   - "Fica de fora" traz a seção `## Out of scope` ou `## Fora do escopo`; sem ela, não aparece
   - "US$ 5,00 e 30 min de trabalho. Se passar, eu paro e pergunto."; "Do arquivo <caminho>."
   - só um limite configurado → a frase traz só ele; nenhum → "Sem limite de gasto nem de tempo." (os limites passam a ser opcionais na parte 114-3)
   - o ticket tem outras seções → "O ticket também diz: <nomes>. Os agentes leem tudo."
   - o arquivo mudou depois da versão guardada → "O arquivo do ticket mudou. Aqui está a versão N."
8. WHILE o painel está aberto the system SHALL mostrar cada mudança da execução em até 2 s, sem perder a rolagem; a caixa de "Sua vez" aberta segue o critério 21
   - sem notícia do leitor por mais de 10 s: "Sem notícias do Ovenbird desde HH:MM. O painel pode estar velho."
9. IF a execução some ou não pode ser lida THEN the system SHALL mostrar "Esta execução não existe mais." ou "Não consigo ler esta execução.", com o erro do motor, e nenhum botão de pedido
10. IF um texto de ticket, de agente ou de erro traz HTML, link ou o nome de um botão THEN the system SHALL mostrá-lo só como texto, em que o clique não pede nada
11. The system SHALL não gravar nada ao abrir, ler e fechar o painel
    - um teste falha se `run-feed.ts`, direto ou por outro arquivo, importa `control.ts`, `launch.ts` ou `cli.ts`
12. WHEN a janela tem 960 × 600 THEN the system SHALL mostrar o painel inteiro na largura, com as duas colunas rolando cada uma e a caixa de "Sua vez" alcançável

### S2: Aprovar o ticket (P1)

A pessoa lê os casos, clica, e a execução anda. É aqui que nasce o caminho do pedido, que as outras partes usam.

**Acceptance Criteria**

13. WHEN a pessoa abre uma aprovação num fluxo sem caminho curto THEN the system SHALL mostrar `captures/aprovar-claro.png` (no escuro, `captures/aprovar-escuro.png`), menos o que Differences listar
    - "Aprova estes N casos?"; com 1, "Aprova este caso?"; sem nenhum caso, ou sem a cópia do ticket, "Aprova este ticket?"
14. WHEN o fluxo oferece o curto THEN the system SHALL mostrar o bloco "Caminho", com o sugerido pelo motor já marcado: `captures/aprovar-caminho-claro.png` (`captures/aprovar-caminho-escuro.png`); se o motor o tranca, o curto fica desligado, como em `captures/aprovar-sem-caminho-curto-claro.png` (`captures/aprovar-sem-caminho-curto-escuro.png`)
    - se o arquivo do ticket mudou depois da versão guardada, no lugar dos caminhos e de aprovar aparece "O arquivo do ticket mudou depois desta versão, e eu só aprovo a que está nele."; com o arquivo apagado, dá para aprovar
    - "Sugiro o curto: <motivos>."; "Sugiro o completo: <motivos>."; trancado, "Só o completo: <motivos>.". Os motivos são os do motor
    - sem sugestão legível → sem o bloco, e vai o completo
15. WHEN a pessoa clica em "Aprovar e começar" THEN the system SHALL gravar a aprovação do caminho marcado, para o último evento que o painel mostrou, e o passo seguinte aparecer em até 2 s depois do sim do motor
    - o evento é igual ao de `ovenbird answer <execução> approved --seen N`, ou `approved_short`
16. IF a execução mudou entre a tela e o clique THEN the system SHALL não gravar nada e mostrar a recusa do motor
    - vale para aprovar, responder, retomar e cancelar; quem confere é o motor, com a trava na mão
17. IF um pedido chega ao processo principal com execução que não é a do painel, número que não é o da última linha entregue (numa caixa travada a página não pede nada), verbo ou opção que ela não traz, texto que não é texto ou passa de 10.000 caracteres, ou de outra página ou quadro, THEN the system SHALL recusá-lo sem abrir programa nenhum
    - a página é só a primeira barreira: o campo também para em 10.000 caracteres
    - `run-order` confere de novo a forma e a versão, e recusa uma entrada que termina no meio
18. IF o motor recusa THEN the system SHALL mostrar na caixa "O Ovenbird não aceitou:" e o texto dele, linha por linha, manter o que a pessoa escreveu e liberar os botões
19. WHILE um pedido anda the system SHALL desligar todos os botões da caixa e mostrar "Enviando…" no que foi clicado; um segundo clique não abre outro programa
    - depois do sim, "Gravado. O Ovenbird segue daqui.", até o leitor mostrar a mudança
    - passados 10 s sem resposta: "Ainda estou esperando o motor. Não precisa clicar de novo."
    - outro painel pode ser aberto, e fazer o pedido dele, enquanto isso
20. IF o programa termina sem responder THEN the system SHALL mostrar "Não sei se o pedido foi gravado: <motivo>. Confira abaixo como a execução ficou." e liberar os botões depois da próxima leitura
    - a resposta chega com o painel fechado ou em outra execução → a recusa, ou esta frase, aparece no alto da janela com o título do ticket, até a pessoa a fechar; o sim não mostra nada
    - se a leitura seguinte traz outra pergunta, vale o critério 21: a pessoa clica em "Ver o que mudou" antes de responder
21. IF a execução muda por fora enquanto a caixa está aberta, por outro terminal por exemplo, THEN the system SHALL manter a caixa antiga com os botões desligados e mostrar "A execução mudou." e o botão "Ver o que mudou"; só o clique nele traz a caixa nova
    - a caixa nova começa desligada por meio segundo: o segundo clique de um clique duplo não responde ao que a pessoa não leu
    - não há tempo que a destrave: a versão 2 do ticket não pode ser aprovada por quem ainda lê a 1
    - a confirmação de cancelar que estava aberta fecha, sem pedir nada
    - o texto não enviado não passa para o campo novo: fica acima dele, em "Você tinha escrito:", para copiar
22. WHEN a pessoa fecha a janela, aperta Ctrl+C no terminal do `npm start` ou a janela morre com `kill -9`, depois de aprovar, THEN a execução SHALL continuar com o mesmo condutor vivo, e chegar ao passo seguinte
    - o teste usa o condutor de verdade, aberto pela janela de verdade, com um agente de mentira
23. IF a janela fecha ou morre no meio de um pedido THEN o pedido SHALL terminar sozinho, gravado ou recusado, sem deixar trava presa; ao abrir de novo, a janela mostra como ficou
    - um pedido que não chegou inteiro ao programa não grava nada
24. The system SHALL abrir o programa do pedido com o Node da pessoa e o ambiente do terminal dela, sem o que o `npm` e o Electron acrescentaram
    - saem `NODE_*`, `npm_*`, `INIT_CWD`, `ELECTRON_*`, `OVENBIRD_APP_*`, `CHROME_DESKTOP`, as pastas do `PATH` que terminam em `node_modules/.bin` ou em `node-gyp-bin` e, só quando há `npm_*`, `NODE` e `COLOR`; o condutor e os agentes herdam o resto
25. WHILE espera a aprovação the system SHALL mostrar "Para mudar o ticket, edite <caminho> e clique aqui." com o botão "Ler o ticket de novo", que pede a versão nova ao motor
    - aceito, o painel mostra a versão nova, à espera da aprovação; sem mudança no arquivo, ou com erro, vale o critério 18
    - o ticket não passa mais na conferência → os erros do motor no lugar de "Aprovar e começar"

### S3: Responder a uma pergunta (P1)

**Acceptance Criteria**

26. WHEN a pessoa abre uma execução parada numa pergunta THEN the system SHALL mostrar `captures/pergunta-claro.png` (`captures/pergunta-escuro.png`), menos o que Differences listar
    - embaixo do título, "N de N casos passaram na Nª tentativa.", se houve prova da mudança
    - depois, o resumo do último passo e, se o agente parou, o motivo e "Já tentei:", com cada item
    - com um caso só, a frase é "N de 1 caso passou na Nª tentativa."; o motivo sai com a primeira letra maiúscula e um ponto no fim
27. The system SHALL mostrar uma opção por resposta que o motor aceita, na ordem do fluxo, com título e apoio fixos

    | A resposta | Título | Apoio |
    | --- | --- | --- |
    | `accept`, na pergunta do que ficou sem prova | "Aceitar sem prova" | "a entrega registra o que não foi provado" |
    | `as_is`, na pergunta da base | "Entregar na base de antes" | "a prova vale para ela" |
    | leva à aprovação | "Mudar o ticket" | "edite <caminho> antes de clicar; você aprova de novo" |
    | leva à entrega, ou ao fim entregue | "Entregar assim" | "sem corrigir o que foi apontado" |
    | leva a uma prova | "Provar de novo" | "roda a prova outra vez, sem mudar nada" |
    | leva a quem escreve a prova | "Escrever a prova de novo" | "quem a escreve lê o seu texto" |
    | `continue`, ou leva a quem planeja | "Continuar" | "o próximo passo é <etapa>" |
    | qualquer outra | "Seguir para <etapa>" | o nome da resposta no fluxo |

    - vale a primeira linha que serve, com uma exceção: `continue` vem antes de "quem escreve a prova"
    - dois títulos iguais na mesma pergunta → os dois ganham o nome da resposta no apoio; em "Seguir para <etapa>", o nome da resposta já é o apoio, e não se repete
    - a que leva ao cancelamento não é opção: é "Cancelar a execução", do critério 36
28. WHEN a pessoa clica numa opção THEN the system SHALL gravar essa resposta, com o texto do campo, se houver, e mostrar o passo seguinte em até 2 s depois do sim do motor
    - as teclas de 1 a 9 levam o foco à opção, e só Enter ou Espaço responde; no campo, são texto
29. WHEN a pessoa escreve em "Ou escreva do seu jeito" e clica em "Enviar", ou aperta Ctrl+Enter, THEN the system SHALL gravar o texto com a primeira opção que leva a quem planeja ou a quem escreve a prova
    - nunca `accept`, `as_is`, aprovação, entrega ou revisor: em "Isto ficou sem prova. Aceita assim?", "Enviar" usa `fix`, que leva a quem planeja
    - embaixo do campo: "O texto vai junto com a opção que você clicar. Enviar usa “<título>”."
    - vazio ou só espaços → "Enviar" desligado; nenhuma opção dessas → sem o campo; Enter sozinho quebra a linha
30. IF a resposta não aceita texto, ou pede um THEN the system SHALL mostrar a recusa do motor, sem perder o que foi escrito
    - "Mudar o ticket" com texto no campo → recusada; "Escrever a prova de novo" sem texto, quando a prova serviu no código de hoje → recusada

### S4: Retomar depois de limite, queda ou falha (P1)

**Acceptance Criteria**

31. WHEN a pessoa abre uma parada por gasto ou por tempo THEN the system SHALL mostrar `captures/parada-limite-claro.png` (`captures/parada-limite-escuro.png`), menos o que Differences listar, com o botão que diz o que libera
    - tempo: "Parei no limite de tempo. O que já foi feito está guardado.", "Retomar com mais 30 min"; gasto: "Parei no limite de gasto. O que já foi feito está guardado.", "Retomar com mais US$ 2,00"
    - "Tempo de trabalho" e "Gasto" contra o limite já liberado: depois de um retomar, "31 min de 60 min"; com gasto perdido numa queda, "ao menos". O `usage` conta o trabalho dos agentes, que é o que o limite mede; a etiqueta de tempo do painel conta também as provas, e pode ser maior
    - a frase: "Retomar continua a mesma conversa, de onde parou, com um limite igual ao primeiro." se um agente do Claude Code parou no meio; senão, "Retomar segue de <etapa>, com um limite igual ao primeiro." Para quem planeja, a frase da mesma conversa só vale se essa conversa ainda não teve uma resposta, porque depois dela o motor pode abrir outra
    - sem um dos limites, a linha dele mostra só o que foi gasto, sem o "de"
    - limites ilegíveis → "Retomar", sem número
32. WHEN a parada é do limite do plano, da cota gratuita ou de crédito pago THEN the system SHALL mostrar a pergunta do quadro, a hora da volta, quando há, "Retomar" e "Retomar tenta de novo. Se o limite ainda valer, eu paro outra vez."
33. WHEN a pessoa abre uma execução que caiu THEN the system SHALL mostrar `captures/parada-falha-claro.png` (`captures/parada-falha-escuro.png`), menos o que Differences listar, com "O Ovenbird caiu às HH:MM" e "Retomar deste passo"
    - em outro dia: "O Ovenbird caiu em DD/MM, às HH:MM"
    - as outras falhas mostram no aviso a frase do quadro, como "A execução falhou em Implementar.", e o detalhe do motor; a caixa pergunta "Retomo?"
    - na queda e nas outras falhas, o botão vem com a linha "Retomar não abre limite novo: o gasto e o tempo continuam de onde estavam."
34. WHEN a pessoa clica no botão de retomar THEN the system SHALL retomar a execução uma vez e liberar só o que o botão disse
    - mesmo evento de `ovenbird resume <execução> --seen N`; numa queda ou falha, nenhum limite novo
35. IF a janela não sabe resolver a parada THEN the system SHALL mostrar a pergunta e o motivo do quadro e "No terminal: ovenbird status <execução>", sem botão de pedido, nem o de cancelar
    - espera de outra execução que precisa da pessoa; fila presa por `machine.json`: nas duas, o condutor está vivo, o pedido com número seria sempre recusado, e aparece também "Para cancelar: ovenbird cancel <execução>"
    - motivo desconhecido
    - nova prova abandonada pela metade → a pergunta é "A nova prova estava sendo abandonada e parou no meio.", sem retomar, com o botão "Abandonar a nova prova", do critério 38, a única exceção à falta de botão de pedido

### S5: Cancelar (P2)

**Acceptance Criteria**

36. WHEN a pessoa clica em "Cancelar a execução", na caixa de uma aprovação, pergunta, limite, queda ou falha THEN the system SHALL mostrar a confirmação de `captures/cancelar-claro.png` (`captures/cancelar-escuro.png`), menos o que Differences listar, com o foco em "Voltar", sem pedir nada ainda
    - sem gasto gravado, a linha do gasto não aparece
37. WHEN a pessoa clica em "Voltar", aperta Esc ou clica fora THEN the system SHALL fechar só a confirmação; WHEN clica em "Cancelar a execução", na confirmação, THEN a execução SHALL terminar cancelada, o painel fechar e o cartão sair do quadro
    - o segundo clique de um clique duplo que fecha a confirmação não vale: por meio segundo, nada do que está embaixo dela recebe cliques
38. IF a execução é a nova prova de uma entrega THEN the system SHALL trocar a confirmação por "Abandonar a nova prova?", "“<título>” volta a valer como foi entregue, na branch <branch>. O que a nova prova fez não fica guardado." e o botão "Abandonar a nova prova"
    - depois, o cartão volta a "Entregue"
39. IF a execução mudou entre a tela e o clique de cancelar, ou outro terminal a retomou THEN the system SHALL não cancelar nada nem deixar um pedido de cancelamento para o condutor vivo, e mostrar a recusa
    - com `seen`, `cancelRun` pega a trava por `takeOver`, que recusa um condutor vivo, e não escreve o arquivo `cancel`
    - sem `seen`, `ovenbird cancel` faz o que faz hoje, também com a execução rodando
40. The system SHALL usar violeta nos botões de ação, vermelho só no que cancela, e magenta só em "Sua vez"
    - `app/README.md`, o `README.md` e as fotos dizem que a janela também responde

## Issues

Cada parte é um PR e um ticket pequeno. A ordem serve para uma vaga só. "Sessão" é a parte que abre o Electron, que a caixa da prova não deixa abrir; as outras o Ovenbird constrói. Nenhum componente novo aparece na janela antes da parte de sessão que o faz funcionar (AD-001).

| Ordem | Issue | Parte | Critérios | Quem |
| --- | --- | --- | --- | --- |
| 1 | 1. Abrir o cartão | 1-1 `panel` e `run-feed`, uma leitura: cabeçalho, passos, tempo e gasto | 5, 9, 11, door 3 | Ovenbird |
| 2 | 1 | 1-2 ticket, casos, provas, fora, limite e origem | 6, 7 | Ovenbird |
| 3 | 1 | 1-3 `--follow` | 8 | Ovenbird |
| 4 | 1 | 1-4 no aplicativo: conferir a linha e desenhar o painel, sem ligá-lo | 5, 6, 7, 9, 10 | Ovenbird |
| 5 | 1 | 1-5 ligar: clique, fechar, anterior e próxima, 960 × 600 | 1 a 4, 6, 8, 12 | sessão |
| 6 | 2. Aprovar | 2-1 `panel`: a caixa de aprovação e o caminho | 13, 14, 25 | Ovenbird |
| 7 | 2 | 2-2 `run-order` com `answer` | 15, 16, 17, 23 | Ovenbird |
| 8 | 2 | 2-3 no aplicativo: conferir o pedido, abrir o programa e os estados da caixa | 17 a 21, 24 | Ovenbird |
| 9 | 2 | 2-4 ligar: aprovar de verdade, fechar e matar a janela | 13 a 25 | sessão |
| 10 | 3. Responder | 3-1 `panel`: a pergunta, as opções e o destino do texto | 26, 27, 29 | Ovenbird |
| 11 | 3 | 3-2 desenhar e ligar | 26, 28, 29, 30 | sessão |
| 12 | 4. Retomar | 4-1 `panel`: as paradas; `run-order` com `resume` | 31 a 35 | Ovenbird |
| 13 | 4 | 4-2 desenhar e ligar | 31, 33, 34, 35 | sessão |
| 14 | 5. Cancelar | 5-1 `cancelRun` com `seen`; `run-order` com `cancel`; os textos | 38, 39 | Ovenbird |
| 15 | 5 | 5-2 a confirmação, as cores, os documentos e as fotos | 36, 37, 38, 40 | sessão |

- Só a parte 5-1 mexe em `src/control.ts`, e nenhuma mexe em `src/cli.ts`. Ela vem quase no fim e espera a 114-3 entrar na `main`, pelo critério 25 da [monolito-modular](../monolito-modular/plan.md)
- Entre a parte 1-5 e a que liga cada caixa, o painel mostra a linha "No terminal: ovenbird status <execução>" no lugar dela
- As partes de sessão provam com `npm --prefix app run check:window`, no computador e na tarefa `janela` do CI, e comparam com as fotos em 1440 × 900, no claro e no escuro. Um condutor e um agente de verdade, com a janela fechada no meio, são vistos uma vez por uma pessoa

## Out of scope

| Excluded | Why |
| --- | --- |
| Ler o código, avaliar a entrega, lista de entregas e abrir o PR | fatia 3, que vem depois |
| Opções escritas pelo agente, como "Duas linhas" e "Uma linha só" | mudam o que os agentes respondem; ficam para depois (Q1) |
| Responder direto no cartão | ver Q3 |
| Cancelar uma execução com o condutor vivo: rodando, na fila ou à espera de outra | as telas só o desenham numa parada, e o número do último evento muda a todo momento; `ovenbird cancel` continua |
| Seguir sem esperar outra execução (`resume --now`) e refazer a prova (`reprove`) | o pedido é retomar depois de limite, queda ou falha; o painel mostra o comando |
| Ler o registro de um passo | é texto cru de programa; pede uma tela própria |
| "Conversar", "Novo pedido", "Buscar" e "Ajustes" | outras fatias (AD-001) |
| Celular, Windows e macOS | Linux primeiro, no computador |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| A1. Nomes dos passos | os do quadro: "Provar o código de hoje" e "Provar a mudança" | já estão no ar nos cartões; dois nomes para a mesma etapa confundem | y |
| A2. Botão no cartão de pergunta e de parada | "Ler e responder" e "Ver a parada" | a tela só desenha "Ler e aprovar" | y |
| A3. Tamanho do texto | até 10.000 caracteres | cabe de uma vez na entrada do programa; o terminal continua sem teto | y |

**Open questions:** none

## Answers

- O que fazer a seguir: "Vamos aprovar e responder pela janela" - criteria 1 a 40
- Q1, aceitar as diferenças em relação às telas, da tabela abaixo; Q2, mudar o ticket editando o arquivo e clicando em "Ler o ticket de novo", no lugar do campo de texto; Q3, o cartão só abre o painel, e a resposta é dada nele: "Aprovar como recomendado" - criteria 2, 5 a 7, 13 a 15, 18 a 21, 25 a 29, 31, 33, 35, 36 e 38

## Differences from the source

Aprovadas em 2027-01-01. As decisões estão em `.specs/STATE.md`, de AD-011 a AD-013. A AD-013 troca a AD-002, que punha a linha do terminal no cartão.

| Source shows | Product shows | Confirmed |
| --- | --- | --- |
| na pergunta, opções do agente: "Vira outro pedido", "Corrige junto", "Deixa assim"; no quadro, "Duas linhas", "Uma linha só" | as respostas do fluxo, com os títulos do critério 27 | y - Q1 |
| a pergunta com as palavras do agente, e tópicos escritos sobre o que houve | a pergunta fixa do fluxo; o resumo do último passo, o motivo e o que foi tentado | y - Q1 |
| imagem da loja na 2ª tentativa | nada: a prova não guarda imagem | y - Q1 |
| casos com nome, como "Compra de R$ 100" | o identificador, com a ação embaixo | y - Q1 |
| resumo do ticket numa frase | o primeiro parágrafo de `## Problem` (como AD-005) | y - Q1 |
| "Provar no código antigo", "Provar no código novo" | "Provar o código de hoje", "Provar a mudança" | y - Q1 |
| "Da sua frase: “…”", "Da issue 25 do repositório da loja." | "Do arquivo <caminho>.": o motor não guarda a origem | y - Q1 |
| "Só o completo: o ticket mexe em dinheiro." e "O risco veio do que o ticket prevê mudar: …, que calcula o frete…" | os motivos do motor, numa linha só | y - Q1 |
| na parada, tópicos sobre o plano e os arquivos prontos | nada: o motor não mede isso | y - Q1 |
| "Retomar com mais 30 min e US$ 2" | só o que acabou: "Retomar com mais 30 min" ou "Retomar com mais US$ 2,00". É o que o motor libera | y - Q1 |
| "O computador reiniciou às 14h32" | "O Ovenbird caiu às 14:32": o motor sabe a hora, e não a causa | y - Q1 |
| linhas do registro, "Fim do registro deste passo" e "Abrir o registro inteiro" | nada, nesta fatia | y - Q1 |
| "O ticket aprovado, o registro e a cópia do projeto ficam guardados." | "O ticket, o registro e a mudança feita até aqui ficam guardados.": o motor guarda a mudança e apaga a cópia | y - Q1 |
| "O gasto até aqui, US$ 0,47, continua na conta do dia." | "O gasto até aqui, US$ 0,47, continua contado.": ele pode ser de outro dia | y - Q1 |
| "Nenhuma branch é criada.", sempre | o mesmo item, menos quando a execução já gravou uma branch, como numa queda no meio da entrega: cancelar não apaga a que existe | y - ticket da parte 5-1 |
| "Conversar" no painel, e os controles que AD-001 já tira | nada | y - Q1 |
| o campo "Ou diga o que falta ou está errado", na aprovação | "Para mudar o ticket, edite <caminho> e clique aqui.", com "Ler o ticket de novo" | y - Q2 |
| botões de resposta e campo no cartão do quadro | um botão que abre o painel | y - Q3 |
| nada sobre pedido andando, recusa, resposta atrasada, ticket inteiro ou nova prova | os textos dos critérios 7, 18 a 21, 35 e 38 | y - Q1 |

## Sources

- Resposta do dono do projeto, 2027-01-01: "Vamos aprovar e responder pela janela" - binding - o que construir agora
- ![Aprovar](captures/aprovar-claro.png) - binding - aprovação sem escolha de caminho; no escuro, `captures/aprovar-escuro.png`
- ![Aprovar com caminho](captures/aprovar-caminho-claro.png) - binding - os dois caminhos; no escuro, `captures/aprovar-caminho-escuro.png`
- ![Aprovar sem o curto](captures/aprovar-sem-caminho-curto-claro.png) - binding - o curto trancado; no escuro, `captures/aprovar-sem-caminho-curto-escuro.png`
- ![Pergunta](captures/pergunta-claro.png) - binding - a pergunta e as opções; no escuro, `captures/pergunta-escuro.png`
- ![Parada no limite](captures/parada-limite-claro.png) - binding - o limite e o retomar; no escuro, `captures/parada-limite-escuro.png`
- ![Parada por falha](captures/parada-falha-claro.png) - binding - a queda e o retomar; no escuro, `captures/parada-falha-escuro.png`
- ![Cancelar](captures/cancelar-claro.png) - binding - a confirmação; no escuro, `captures/cancelar-escuro.png`
- `telas/` - binding - o HTML das sete telas. O logo quebrado nas fotos é da captura, e os tickets são inventados
- [janela-e-quadro](../janela-e-quadro/plan.md), [STATE.md](../../STATE.md) e [app/README.md](../../../app/README.md) - binding - a janela de hoje e as decisões
- O código da `main` em `9d2341d`: `control`, `cli`, `report`, `board`, `board-feed`, `launch`, `lock`, `process`, `pending`, `short-path`, `ending` e `app/src` - conferido por leitura. Nenhum teste do projeto foi rodado para escrever esta spec
