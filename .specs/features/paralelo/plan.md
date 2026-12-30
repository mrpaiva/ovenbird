# Várias execuções ao mesmo tempo

**Approved**: 2026-12-28 - user: "Construir com as cinco recomendações", em resposta a "Aprovar a spec, com a dependente esperando a outra entrar na main?"
**Settled mid-build:** 2026-12-28 - user: "spbre a execução em paralelo precisamos seguir o padrao das skills tlc. ou seja o trabalho precisa virar issue no github" - 10 issues, #38 a #47, com a skill `tlc-tickets`. 2026-12-28 - user: "a construção do trabalho paralelo precisa seguir também com o ovenbird" - cada issue vira um ticket, uma entrega e um PR, e não mais um PR só para a fatia (ver Issues)
**Review:** pendente
**Fix pass:** pendente
**Break the plan:** round 1 - critical: 1, high: 4, todos aceitos - crítico: `reprove` gravaria por cima do texto do PR que a pessoa editou, e desistir deixaria o patch da tentativa abandonada no lugar do entregue; agora os arquivos da entrega são guardados antes (door 5, critérios 19 e 20). Altos: três clones do mesmo repositório não se viam, e um repositório apagado derrubaria a comparação (14); o limite do plano era tratado como um só, mas há limites por família de modelo, e cada projeto pode ter o seu login (10 e 12); `ovenbird ticket` podia ficar recusado sem saída (11); uma entrega juntada com squash podia continuar como não juntada, quando a base mudou uma linha vizinha (15). Conferência à parte, de outro agente, sobre a espera entre execuções (22 a 29) e as correções acima: critical: 2, high: 4, todos aceitos - críticos: um ticket que usa um nome que a outra ainda vai criar era recusado no `run`, antes de poder esperar (22, 26); a que espera não via a outra juntada em outro clone, nem com um commit a mais, e mandava juntar o que já estava juntado (26, 27). Altos: uma dependência juntada entre o `run` e a aprovação deixava a execução na base velha (23, 24, 26); o gasto da visita que apontou não tinha onde ficar (door 7); o código antigo podia ser salvo contra a base errada ou apagado (26); e a pausa não dizia que modelo bateu no limite (10, 12, door 8)

## Problem

Cada execução já tem condutor, trava, cópia e registro próprios, então duas podem andar juntas. Mas nenhuma sabe da outra:

- nada limita quantos agentes e suítes rodam ao mesmo tempo;
- quando o limite do plano acaba, cada execução descobre sozinha, batendo nele;
- duas entregas que partiram da mesma base podem mexer nos mesmos arquivos sem que nada avise. Depois que a primeira é juntada, ninguém refaz a prova da segunda: ela diz "provada" sobre uma base que já não existe;
- se uma issue precisa do que outra ainda vai entregar, o agente só pode perguntar à pessoa, e nem sabe que há outra em andamento;
- duas execuções que criam e apagam cópias no mesmo instante, no mesmo repositório, podem derrubar uma à outra. Medido em 2026-12-28, num repositório temporário (ver External behavior).

O dono do projeto pôs esta fatia antes da Tela: "acho conveniente adiantar o trabalho paralelo ja que a tela é algo que vai gerar muitas issues e será útil entregar em paralelo".

Quando isto ficar pronto, a pessoa inicia três issues seguidas e vai embora. O que não cabe espera na fila, o `status` diz por quê, e ela sabe, antes de gastar e antes de juntar, quais mudanças mexem nos mesmos arquivos e qual prova ficou velha. A que depende de outra espera por ela, e continua sozinha quando ela fica pronta.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| A fila travar, com cada execução segurando o que a outra espera | quem espera uma vaga não tem nenhuma: a de agente é devolvida antes de pedir a de prova, e o contrário | 4 |
| Uma vaga ficar presa depois de uma queda | a vaga é uma trava do kernel, que some com o processo (door 1) | 5 |
| Uma execução perder tentativa, tempo ou dinheiro por esperar a vez ou o limite do plano | a espera acontece antes de o passo começar, e o prazo só conta o programa rodando | 7, 10 |
| Uma entrega com prova velha parecer pronta para juntar | `status` e `publish` comparam a base da prova com a branch de hoje, a cada chamada | 16 |
| Uma execução quebrar a cópia de outra | criar e apagar cópia num repositório é um de cada vez, com trava | 9 |
| Refazer uma prova apagar a entrega que já existia | a branch antiga não é tocada, os arquivos da entrega são copiados antes de reabrir (door 5), e desistir volta a ela | 19, 20 |
| Uma execução esperar outra para sempre, sem a pessoa saber | a cada conferência, `dependency` procura espera circular e o que só a pessoa resolve, avisa, e `resume --now` sempre a solta | 27, 28 |
| O texto de outro ticket mandar num agente, ou um agente parar outra execução | o agente recebe só título, estado e arquivos das outras, marcados como dado; ele aponta, e quem confere e espera é o condutor da dependente | 24 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| O kernel solta o `flock` de um processo morto por `kill -9`, mesmo com um filho dele ainda vivo | sandbox | 2026-12-28: trava pega com o jeito de `acquireLock`, dono morto, filho vivo, e a trava livre em seguida |
| Fila sem processo central, pela ordem de entradas numeradas e travadas | sandbox | 2026-12-28, protótipo com 8 processos e 2 vagas, um morto por `kill -9` com a vaga: a ordem das vagas foi a de chegada, e nunca houve mais de 2 |
| `git worktree add` falha se `.git/worktrees` some no meio, e apagar essa pasta falha se outra cópia nasce | sandbox | 2026-12-28, git 2.53, 3 processos por 15 s com `finishDrop`: 94 falhas do git e 70 do Ovenbird em cerca de 16 mil voltas. No ritmo de `createCopy`, 240 voltas sem falha: é raro, mas existe |
| Criar branches diferentes ao mesmo tempo no mesmo repositório funciona | sandbox | 2026-12-28: 120 `update-ref` em grupos de 3, nenhuma falha |
| Dá para saber, sem rede, se uma entrega foi juntada com squash | sandbox | 2026-12-28, git 2.53: `git cherry` a reconhece, mesmo que a linha mude depois, mas não se a base mudou uma linha a até 3 de distância. Esse caso, e o de um commit a mais em outra linha, aparecem porque juntá-la de novo com `merge-tree` não muda nada. Nenhum dos dois vê um commit a mais na mesma linha, nem linha vizinha mudada e depois editada |
| Um clone reconhece uma entrega feita em outro clone e juntada com squash | sandbox | 2026-12-28, git 2.53: sozinho, não, porque o commit não existe nele; lendo também os objetos do outro clone, sem copiar nada, sim |
| Partir da entrega de outra execução antes de ela ser juntada leva a mudança dela junto | sandbox | 2026-12-28, git 2.53: com a primeira não juntada, ou juntada com squash, o PR da segunda teria 2 commits, os das duas; com merge comum, só o dela. Se a primeira é refeita na mesma linha, dá conflito; em outra linha, a versão abandonada entra sem aviso |
| Há limites do plano comuns a todos os modelos, e outros só de uma família | doc | [erros](https://code.claude.com/docs/en/errors.md), lida em 2026-12-28: os de sessão e de semana valem para todos os modelos; os do Opus e do Sonnet, só para a família. O evento não diz com certeza qual acabou |
| Duas caixas fechadas podem abrir a mesma porta | sandbox | 2026-12-28: com `--unshare-all`, as duas abriram; com `--share-net`, a segunda deu `EADDRINUSE` |
| O Claude Code avisa que o limite do plano acabou, com a hora em que volta | doc | [referência do Agent SDK](https://code.claude.com/docs/en/agent-sdk/typescript): `rate_limit_event`, com `status: rejected` e `resetsAt` opcional. É o que a fatia Agente já lê. Nunca visto num limite real: sem a hora, vale o critério 12 |
| Várias sessões gastam o mesmo plano | doc | [agent view](https://code.claude.com/docs/en/agent-view): cada sessão gasta a cota, e várias juntas a gastam mais depressa |
| Até onde um uso contínuo é "comum e individual" | doc | [termos](https://code.claude.com/docs/en/legal-and-compliance), lidos em 2026-12-28: os limites supõem uso comum e individual, e a página não fala de retomar sozinho. Por isso a Q1 |

## Shape

Reaproveita a trava de `lock`, a troca de base que a entrega já faz e a pausa `usage_limit`, sem processo central nem dependência nova. O que decide um resultado (quem tem vaga, se o limite do plano ainda vale, que arquivos se cruzam, se a prova ficou velha) fica em funções puras.

1. `ovenbird run` -> `cli` (exists) - chama `overlap` (new), que compara `## Scope` com as outras execuções e entregas do mesmo repositório, e avisa
2. `conductor` (exists) - antes de cada passo, pede a vaga dele a `slots` (new, door 1), com os totais de `machine.json` (door 2). Se não há, grava `queued` e espera (door 3)
3. `dependency` (new) - antes da vaga, vê se a execução espera outra, pelo ticket (door 6) ou porque um agente apontou. Se espera, o condutor grava `waiting_on` (door 7), fica vivo e confere de novo a cada 5 s; ninguém mais precisa acordá-lo
4. `plan-limit` (new) - antes de cada agente, lê os eventos das outras execuções. Se o limite do plano acabou, a execução pausa sem chamar modelo
5. `agent` (exists) - conta a cada papel que outras execuções há; devolve a vaga de agente quando o modelo termina, e só então pede a de prova para conferir os defeitos do revisor
6. `worktree` (exists) - cria e apaga cópias com uma trava por repositório
7. `status` e `publish` -> `report` (exists) - mostram a fila, e por `overlap` (new) as entregas que se cruzam e a prova que ficou velha
8. `ovenbird reprove` -> `cli` (exists) - reabre a entrega na base de hoje (door 4), e o fluxo segue de `base_changed`, como já faz
9. out: uma branch nova, provada na base de hoje

```mermaid
flowchart TD
    A["1. cli (exists) e overlap (new): avisa o que se cruza"] --> W{"3. dependency (new): espera outra execução?"}
    W -->|"sim: waiting_on, sem vaga"| W
    W -->|"não, ou ela ficou pronta: base de hoje"| B{"2. conductor (exists) e slots (new): há vaga, pelos totais de machine.json (door 2)?"}
    B -->|não: queued| B
    B -->|sim| C{"4. plan-limit (new): ainda cabe no limite do plano?"}
    C -->|não| P["plan-limit (new): pausa, sem gastar"]
    C -->|sim| D["5. agent (exists): modelo com vaga de agente, programas com vaga de prova"]
    D -->|"o agente apontou outra"| W
    D --> E["6. worktree (exists): uma cópia por vez em cada repositório"]
    E --> F["7. report (exists) e overlap (new): entregue, e o que mudou depois"]
    F -->|"a base andou"| G["8. cli (exists): reprove"]
    G --> H["9. worktree (exists): branch nova"]
```

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | `running` passa a incluir quem está na fila, com o motivo `agent_slot` ou `proof_slot`. `delivered` deixa de ser definitivo: `reprove` o reabre. Quem trata fim como definitivo: `cli`, `ending`, `report`, `state`. `waiting` deixa de querer dizer sempre "espera a pessoa, sem condutor": com `dependency`, espera outra execução, com condutor vivo. Quem trata assim: `cli`, `notify`, `report`, `store`, `times` |
| stored data | nada a migrar: uma execução antiga não tem os eventos novos |
| readers | `status`, `status --json` e `publish` ganham a fila e os avisos; `stats` não conta a fila como parada; `README` e `docs/design.md` (ordem, situação da fatia, vaga de tela e porta) mudam |
| shared code | `finishDrop`, `dropCopy` e `createCopy` ganham a trava do repositório - callers: `ending`, `worktree`. `measureTimes` e `timeLines` separam a fila - caller: `report`. `runClaude` passa a exigir vaga - callers: `agent`, `drafting`. `prepareBaseline` e `runProof` - caller: `conductor`. `checkFindings` e `recheck` - caller: `agent`. `readTicket` lê `after` - callers: `intake` e `draft`, que o usam; `agent`, `conductor` e `report`, que não mudam. As respostas de `tester`, `planner` e `implementer` ganham um campo opcional, e `prompt` ganha a lista das outras - callers: `agent`. `git grep` em 2026-12-28 |

```mermaid
erDiagram
    RUN ||--o| SLOT : "ocupa ou espera"
    RUN ||--o{ EVENT : "registra"
    RUN ||--o{ DELIVERY : "entrega"
    RUN }o--o{ RUN : "espera"
```

New: `SLOT`, que só existe enquanto o processo vive. A execução pode ter mais de uma entrega, e a última vale. A espera entre execuções sai dos eventos da que espera.

```mermaid
stateDiagram-v2
    [*] --> trabalhando
    trabalhando --> na_fila : falta vaga
    na_fila --> trabalhando : chegou a vez
    na_fila --> cancelada : cancel
    na_fila --> falhou : o condutor caiu
    trabalhando --> aguardando : depende de outra
    aguardando --> na_fila : a outra ficou pronta, ou resume --now
    aguardando --> cancelada : cancel
    aguardando --> falhou : o condutor caiu, ou a máquina reiniciou
    falhou --> aguardando : resume, se ainda depende
    trabalhando --> pausada : limite do plano, dela ou de outra
    pausada --> trabalhando : resume
    falhou --> trabalhando : resume
    trabalhando --> entregue
    entregue --> trabalhando : reprove
    trabalhando --> entregue : desistiu de reprove, vale a de antes
```

## Surface

None - nenhuma rota de rede. Comandos:

- `ovenbird reprove <execução>`: refaz a prova de uma entrega na base de hoje (Q2)
- `ovenbird resume <execução> --now`: segue sem esperar a outra execução
- `ovenbird run`, `check`, `status` e `publish`: ganham avisos; a saída continua 0
- `ovenbird ticket`: também espera vaga de agente

Saída 0: feito. Saída 1: recusado, com o motivo no stderr. Saída 2: argumentos errados.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Vaga | `~/.local/state/ovenbird/slots/agent/000000012-<execução>`, travado com `flock` por quem espera ou ocupa; `slots/proof/` para prova. As N primeiras entradas com dono vivo têm vaga. O número é dado com `slots/lock` na mão | um arquivo por vaga: o kernel não promete a ordem de quem espera. Um processo central: seria mais um para cair |
| 2. Totais | `~/.config/ovenbird/machine.json`: `{ "version": 1, "slots": { "agent": 3, "proof": 2 } }` | no `project.json`: dois projetos dariam dois totais para a mesma máquina |
| 3. Fila nos eventos | `{"type":"queued","step":"plan","slot":"agent"}` e `{"type":"slot_granted","step":"plan","slot":"agent"}`, só quando houve espera | calcular pela pasta de vagas: ela não guarda quanto tempo passou |
| 4. Reabrir | `{"type":"reopened","step":"deliver","base":"<commit>","tree":"<árvore>"}`, depois de `ended` com `delivered` | uma execução nova: pagaria de novo a prova, o plano e a implementação |
| 5. Entregas anteriores | `<execução>/deliveries/1/` com `entrega.md`, `pr.md` e `changes.patch`, gravados antes do evento da door 4 | deixar só a branch: o texto que a pessoa editou e o patch entregue sumiriam |
| 6. Dependência no ticket | em `## Scope`, `- after: #25`, opcional; aceita `dono/repo#25`, o nome de uma execução, ou uma lista com vírgulas | em `## Delivery`: vai para a branch e o PR, e a espera só interessa aqui |
| 7. Espera nos eventos | `{"type":"waiting_on","step":"plan","by":"planner","reason":"<texto>","on":[{"run":"<execução>"}],"usage":{...}}`, com `{"issue":"#25"}` quando veio de uma issue, e `usage` com o gasto da visita que apontou; e `{"type":"wait_over","step":"plan","how":"ready","on":[...],"base":"<commit>","found":{...}}`, com os nomes do ticket achados na base nova, `on` com as dependências que faltavam, `errors` só quando o ticket já não passa na base nova, e `"how":"released"` com `--now`; o `answered` que troca um ticket recusado assim traz `base`, o commit de hoje | um arquivo na execução esperada: ela teria de saber de quem a espera, e uma queda dela perderia o aviso |
| 8. Quem bateu no limite | `paused` ganha `"model":"<modelo>"` e, numa pausa por causa de outra execução, `"from_run":"<execução>"` | deduzir pelo passo: o pedido mínimo do começo chama os modelos de todos os papéis |

- Um Ovenbird antigo não lê uma execução com os eventos das doors 3, 4 e 7
- Nothing else in this change is hard to reverse

## Criteria

### S1: Três execuções dividem a máquina (P1)

**Acceptance Criteria**

1. WHEN um passo vai começar e todas as vagas do tipo dele estão ocupadas THEN the system SHALL esperar, e dar a vaga na ordem de chegada
   - 3 agentes rodando e o quarto chega → espera; um termina → o quarto começa
   - ocupa vaga de agente: cada chamada de modelo, também a de `ovenbird ticket`, com os comandos que o agente roda dentro dela
   - ocupa vaga de prova, do primeiro ao último programa: os testes do projeto na base, a prova no código antigo e no novo, os programas do revisor e um passo de script do fluxo
   - perguntar, entregar e encerrar não ocupam vaga
2. WHERE existe `machine.json` the system SHALL usar os totais dele, e sem ele 3 de agente e 2 de prova
   - cada total é um inteiro de 1 a 10; um campo que falta vale o padrão
   - aumentar vale para quem já está na fila, em até 2 s; diminuir não interrompe ninguém
3. IF `machine.json` não é válido THEN the system SHALL recusar `run`, `resume`, `answer`, `reprove` e `ticket` com 1, antes de gravar ou gastar
   - `<caminho>: slots.agent precisa ser um inteiro de 1 a 10, e é 0`
   - quem já está na fila espera o conserto, e o `status` mostra `esperando: <a mesma mensagem>`
4. WHILE uma execução espera uma vaga the system SHALL não ocupar nenhuma outra
   - com 1 vaga de agente e 1 de prova, duas execuções com revisor chegam ao fim
5. IF o condutor morre, até com `kill -9`, com uma vaga ou na fila THEN the system SHALL dar a vez a outra execução em até 2 s, sem comando da pessoa
   - a que caiu fica `failed`, como hoje, e depois do `resume` vai para o fim da fila
6. WHILE uma execução está na fila the system SHALL mostrar `running (agent_slot)` ou `running (proof_slot)` na lista e no detalhe
   - `esperando: vaga de agente, 2ª na fila (3 de 3 ocupadas)`; ou `vaga de prova`
   - `--json`: `"queue": { "slot": "agent", "position": 2, "busy": 3, "total": 3 }`
   - `ovenbird ticket` diz a mesma linha uma vez, no terminal, e Ctrl+C sai da fila
7. The system SHALL deixar a fila fora do tempo dos passos, do limite de tempo da execução, do prazo da prova e do teto de `ovenbird ticket`
   - `  total: 15 min 54 s, fora 4 min na fila e 41 min esperando você`; sem fila, a linha de hoje
   - `--json`: `times.queued`, em segundos
8. WHEN a pessoa cancela uma execução na fila THEN the system SHALL encerrá-la em até 5 s, sem começar o passo
9. WHEN várias execuções criam e apagam cópias no mesmo repositório ao mesmo tempo THEN the system SHALL terminar todas sem `copy_broken`, inclusive com a limpeza de execuções antigas no meio
   - o teste força a janela medida em External behavior, e falha no código de hoje

21. WHEN uma execução para à espera da pessoa, numa pergunta, pausa ou falha, THEN the system SHALL deixá-la sem vaga e fora da fila, e dar a vaga à próxima em até 2 s
    - depois de `answer` ou `resume`, ela entra no fim da fila, como quem chega agora; o `status` mostra `running (agent_slot)` e a posição, ou o passo, se havia vaga
    - 3 vagas e 4 execuções: a primeira pergunta → a quarta começa; a resposta chega → a primeira é a 1ª na fila

### S2: O limite do plano para todas de uma vez (P1)

**Acceptance Criteria**

10. IF uma execução parou em `usage_limit` THEN the system SHALL pausar as outras com o mesmo motivo quando forem começar um agente da mesma família de modelo e do mesmo login, sem chamar modelo, gastar nem contar tentativa
    - `detalhe: o limite de uso do plano acabou na execução <id>`, com a mesma `o limite volta em:`
    - outra família → tenta, e pausa sozinha se o limite for comum. Outro login → não é afetado
    - o pedido mínimo do começo não chama uma família que se sabe parada; ela é conferida quando o primeiro agente dela for começar
    - em `paid_credits` → pausa toda família daquele login, porque tentar poderia gastar crédito
    - um agente que já roda não é interrompido; provas e entregas continuam
11. IF o limite do plano acabou THEN the system SHALL avisar em `ovenbird ticket` antes de tentar, porque é a pessoa que pede naquela hora: `aviso: o limite de uso do plano acabou na execução <id>, e volta em: <data>`; sem a hora, `..., e não se sabe quando volta`
    - se o limite continua, o comando para como hoje
12. The system SHALL considerar que o limite voltou quando passa a hora informada, ou quando responde um agente da mesma família e login que começou depois da parada
    - um agente que já rodava e termina depois → não conta
    - uma pausa por causa de outra execução não é uma parada nova: só vale a de quem bateu no limite
    - depois de `paid_credits` → qualquer família do login, sem usar crédito
    - sem a hora → as outras ficam paradas até uma retomada pela pessoa dar certo; retomar uma não libera as demais antes disso
    - a execução que bateu no limite foi cancelada → a regra é a mesma
13. WHEN a pessoa dá `resume` THEN the system SHALL tentar uma vez, mesmo que o limite ainda não tenha voltado; nenhuma execução volta sozinha (Q1)

### S3: Mudanças nos mesmos arquivos aparecem antes (P1)

**Acceptance Criteria**

14. WHEN `run` ou `check` recebe um ticket com `## Scope` THEN the system SHALL avisar no stderr, e seguir (Q3), para cada execução não encerrada e cada entrega ainda não juntada do mesmo repositório que mexe num arquivo dele
    - `aviso: a execução <id> também mexe em src/a.ts, e ainda não terminou; a que for entregue depois pode dar conflito ou precisar de outra prova`
    - `aviso: a entrega <branch>, da execução <id>, já mexe em src/a.ts e ainda não foi juntada; este trabalho parte sem ela`
    - mais de 3 arquivos → `src/a.ts, src/b.ts, src/c.ts e mais 2`
    - não encerrada é a que não foi entregue nem cancelada; vale a versão mais nova do ticket dela, aprovada ou não
    - a entrega também conta como juntada se a branch de partida, ou o commit de que este trabalho parte, tem um commit com a linha `Ovenbird-Run: <id>` sozinha
    - ficam de fora a recusada, a de branch apagada e a de fluxo que não cria branch
    - arquivos de uma execução não encerrada que não podem ser lidos geram `aviso: não deu para comparar com a execução <id>: <motivo>`; uma entrega cujos objetos do git não podem ser lidos fica sem aviso, por ora ([issue 86](https://github.com/mrpaiva/ovenbird/issues/86))
    - de uma entrega valem os arquivos que ela mudou; das outras, os de `## Scope`
    - um dos dois sem `## Scope` → `aviso: não dá para saber se este ticket e a execução <id> mexem nos mesmos arquivos: falta ## Scope em <ticket>`
    - a que o ticket já põe em `after` não gera este aviso; mexer nos mesmos arquivos não é depender, e não faz esperar
    - é o mesmo repositório se a pasta do git é a mesma, ou se o `origin` é o mesmo no GitHub: três clones contam como um
    - o repositório de uma entrega não existe mais → ela deixa de contar. O de uma execução não encerrada → `aviso: não deu para comparar com a execução <id>: o repositório dela não existe mais`, e as outras seguem
15. WHEN a pessoa vê uma entrega com `status <execução>`, ou roda `publish`, THEN the system SHALL mostrar as outras entregas não juntadas que mudaram os mesmos arquivos
    - `atenção: a entrega <branch>, da execução <id>, também muda src/a.ts; depois de juntar uma, a prova da outra não vale mais`
    - uma entrega está juntada se o commit dela ou um com a mesma mudança está na branch de onde partiu, ou se juntá-la de novo não mudaria nada; a conferência não grava no repositório
    - se ela ganhou outros commits antes de ser juntada, pode não dar para ver → o aviso termina com `se ela já foi juntada, apague a branch: git -C <repositório> branch -D <branch>`
    - deixa de contar também se a branch foi apagada ou se a pessoa recusou a entrega
    - as linhas saem em ordem alfabética dos arquivos, até 3 e o resto contado (`a.txt, b.txt, c.txt e mais 1`); o fim `apague a branch` só aparece se a branch tem commit além do provado
    - se a pasta de outra entrega existe mas o git não a lê: `atenção: não deu para comparar com a entrega da execução <id>: <motivo>`; uma pasta que não existe mais não gera linha
16. WHEN a branch de onde a entrega partiu andou depois da prova THEN the system SHALL dizer isso no `status <execução>` e no `publish`, antes de enviar, e na lista do `status`
    - `atenção: a main andou 2 commits depois desta prova, e mexeu em src/a.ts, que esta entrega também muda`
    - sem arquivo em comum → `atenção: a main andou 2 commits depois desta prova, em outros arquivos`
    - com o histórico reescrito → `atenção: a main foi reescrita depois desta prova`
    - a branch de partida que não existe mais → `atenção: a velha, de onde esta entrega partiu, não existe mais; não dá para saber se esta prova ainda vale`
    - na lista do `status`, uma linha por entrega: `aviso: <execução>: a main andou depois da prova desta entrega`, `aviso: <execução>: a main foi reescrita depois da prova desta entrega` ou `aviso: <execução>: a velha, de onde esta entrega partiu, não existe mais`
    - se o git não consegue conferir a entrega: `atenção: não deu para conferir se esta prova ainda vale: <motivo>`, e a lista não a cita
    - depois de qualquer uma, na linha seguinte, quando a base andou ou foi reescrita → `para provar na main de hoje: ovenbird reprove <execução>`; ela não aparece se a branch de partida não existe mais
    - a branch comparada é a do clone daquela execução, neste computador: o que foi juntado no GitHub conta depois que a pessoa a atualiza, e o README diz isso; um clone atrasado continua a avisar de entregas já juntadas no GitHub ([issue 88](https://github.com/mrpaiva/ovenbird/issues/88))
    - entrega já juntada → nenhuma dessas linhas

### S4: Quem depende de outra espera por ela (P1)

Pedido do dono do projeto em 2026-12-28. Continuar sozinha aqui não contradiz a Q1: foi ele quem iniciou a execução e pediu esta espera.

**Acceptance Criteria**

22. WHERE o ticket tem `after` em `## Scope` the system SHALL conferi-lo em `run` e `check`, em qualquer fluxo, e mostrar cada dependência
    - `depende de #25: execução <id> (<título>), em implement`; ou `depende de #25: nenhuma execução foi iniciada`; ou `depende de #25: já está na main`
    - uma issue é a execução mais nova, não cancelada, cujo ticket foi gravado para ela (`25.md` ou `25-2.md`), no mesmo repositório do critério 14; um ticket com outro nome é apontado pelo nome da execução
    - a pasta do repositório da execução não existe mais → `já está na main`, se a entrega já foi juntada; senão, só se não há outra execução da issue, `nenhuma execução foi achada neste repositório; a <id> (<título>) é de um que não existe mais`; apontada pelo nome, `execução <id> (<título>), de um repositório que não existe mais`
    - `linha 12: ## Scope: after precisa de uma issue, como #25, ou de uma execução que existe, e tem "x"` → recusa, com 1; também se aponta a issue do próprio ticket
    - um nome que o ticket usa e que ainda não existe não o recusa em `run`, `check`, `ticket` nem `change_ticket`, se há dependência a esperar; a aprovação diz `calcularFrete ainda não existe na main; será conferido quando #25 ficar pronta`
    - o fluxo não cria branch, ou a execução não parte de uma branch → recusa `after`, com 1: `não dá para saber quando #25 é juntada: <esta execução não parte de uma branch|a execução <id> não cria uma branch>`
    - `ovenbird ticket` escreve `after` quando a issue ou um comentário diz que ela depende de outra, e a aprovação o mostra
23. WHEN a pessoa aprova um ticket com uma dependência que não está na base desta execução THEN the system SHALL esperar antes dos testes do projeto e do primeiro modelo
    - ela foi juntada entre o `run` e a aprovação → a espera acaba na hora, e a execução parte da base de hoje
24. WHEN quem escreve a prova, quem planeja ou quem implementa aponta uma execução de que o trabalho depende THEN the system SHALL conferir, e esperar por ela
    - cada um dos três recebe, no máximo, as 10 execuções mais novas do mesmo repositório que não terminaram ou cuja entrega não está na base desta execução: nome, título, estado e arquivos, marcados como dado de outros tickets
    - a resposta aponta o nome de uma delas e o motivo, junto da pergunta que o papel já sabe fazer; nenhum fluxo muda
    - foi juntada depois que esta começou → não espera: troca de base na hora, como no critério 26
    - esta execução não parte de uma branch, ou o fluxo dela não cria uma → a pergunta vai à pessoa, como hoje, sem a linha `o agente quis esperar <execução>, e não dá: …`
    - não existe neste repositório, já está na base, a pessoa já mandou não esperar por ela, ou não há como ela ficar pronta → a pergunta vai à pessoa, como hoje, com `o agente quis esperar <execução>, e não dá: <não existe neste repositório|já está na main|você mandou seguir sem ela|foi cancelada|você a recusou|não cria uma branch|não pode ser lida|é esta execução>`; uma execução fora da lista também pode ser esperada, desde que nenhum desses motivos a impeça
    - a visita não conta como tentativa; o que ela gastou conta
25. WHILE uma execução espera outra the system SHALL mostrar `waiting (dependency)`, sem ocupar vaga, gastar nem contar tempo
    - `aguardando: execução <id> (<título>), em implement; continua sozinha quando ela for juntada na main`
    - `motivo: o ticket pede (after: #25)`; ou `motivo: quem planeja diz: <motivo>`
    - `para seguir sem esperar: ovenbird resume <execução> --now`
    - `--json`: `"waits_for": [{ "issue": "#25", "run": "<id>", "state": "running", "by": "ticket", "reason": "after: #25", "stuck": null }]`; em `stuck`, o texto do critério 27
    - `tempo por etapa` termina com `fora 2 h esperando outra execução`
    - na lista, vem depois das que esperam a pessoa, menos no caso do critério 27
26. WHEN todas as dependências estão prontas (Q5) THEN the system SHALL continuar sozinha em até 10 s, da base de hoje, no fim da fila
    - pronta é juntada na branch de partida, no clone da que espera, pela regra do critério 15; uma branch apagada não conta como juntada. Se a entrega é de outro clone, os objetos são lidos dele; se ele não existe mais, vale o `changes.patch` dela
    - esperava desde a aprovação → nada a refazer
    - um agente apontou no meio → a prova, o plano e o código são refeitos do começo, porque foram escritos sem a outra mudança; o código antigo é salvo, comparado com a base antiga, antes de a base mudar, num arquivo que não substitui outro: `changes-<versão>-espera-<n>.patch`, as respostas da pessoa e a aprovação valem, e as tentativas recomeçam, dentro do mesmo limite de gasto
    - uma cópia de uma versão anterior do ticket também é salva antes de a base mudar; uma queda no meio não perde nenhuma das duas
    - o ticket não passa na conferência com a base nova, ou um nome continua sem existir → pergunta à pessoa, com os erros e `change_ticket`
27. IF a espera só acaba com a pessoa THEN the system SHALL dizer isso no `status`, notificar uma vez por motivo, e continuar esperando
    - `precisa de você: a entrega de <id> está pronta em <branch>; junte-a na main deste repositório, ou atualize-a, se já foi juntada no GitHub; se a main daqui já a tem: ovenbird resume <execução> --now`
    - `precisa de você: a execução <id> <espera você|falhou em <passo>|foi cancelada>`; `você recusou a entrega de <id>`; `nenhuma execução da #25 foi iniciada`
    - `precisa de você: <id> e <outra> esperam uma pela outra`, com todas as do círculo, em cada uma delas
    - a pessoa resolve a causa na outra, ou inicia outra execução da mesma issue → a espera segue por ela, sem comando aqui
28. WHEN a pessoa roda `resume <execução> --now` numa que espera THEN the system SHALL seguir em até 5 s, da base de hoje, sem esperar de novo pelas mesmas
    - `a execução <id> vai seguir sem esperar <outra>`
    - a base não andou desde que o agente apontou → o mesmo passo roda de novo, sabendo que a pessoa mandou seguir; se andou, vale o critério 26
    - não está esperando → `a execução <id> não espera outra execução`, com 1
    - `resume` sem `--now` numa que espera → `a execução <id> continua sozinha; para seguir sem esperar: ovenbird resume <id> --now`, com 1
29. IF o condutor da que espera cai, ou a máquina reinicia, THEN the system SHALL mostrá-la como `failed (interrupted)`, e `resume` SHALL voltar à espera, ou continuar, se a outra já ficou pronta
    - a queda avisa, como hoje; depois de reiniciar a máquina não há aviso, como hoje
    - `cancel` a encerra em até 5 s; cancelar a que espera não muda a outra

### S5: Uma entrega é provada na base de hoje (P2)

**Acceptance Criteria**

17. WHEN a pessoa roda `reprove <execução>` numa entrega cuja base andou THEN the system SHALL juntar a mudança com a base de hoje, provar de novo no código antigo e no novo, chamar o revisor e entregar, sem chamar quem escreve, planeja ou implementa enquanto a prova passa
    - `a execução <id> vai ser provada na main de hoje (<commit>)`
    - se a prova falha, o fluxo segue como numa execução comum
    - o gasto conta no limite da mesma execução; sem saldo, ela pausa como hoje
18. IF não há o que refazer ou não dá para juntar THEN the system SHALL sair com 1, sem gravar evento
    - não é `delivered` → `só dá para refazer a prova de uma entrega; a execução <id> está <estado>`
    - a base não andou → `a prova desta entrega já é da main de hoje`
    - já juntada → `esta entrega já está na main`
    - recusada → `você recusou esta entrega`
    - conflito → `a mudança dá conflito com main em src/a.ts; junte você mesmo, ou rode o ticket outra vez`
    - sem branch de partida → `esta entrega não partiu de uma branch, e não há uma base de hoje para provar`
    - a branch de partida sumiu → `a main, de onde esta entrega partiu, não existe mais`
    - o fluxo não tem `base_changed` no passo que entrega → `o fluxo da execução <id> não refaz a prova: o passo deliver não tem base_changed em next`
    - o que o passo de entrega já recusa ao trocar de base, como uma base com a pasta da prova, também recusa aqui, com o mesmo texto
19. WHEN a nova prova termina em entrega THEN the system SHALL criar outra branch, sem tocar na antiga, e `publish` abre outro PR
    - `feature/x` existe → `feature/x-2`; o `status` mostra `branch anterior: feature/x`
    - se havia PR → `o PR <url> é da entrega anterior; feche-o se este o substitui`
    - a avaliação da primeira entrega não vale para a segunda
    - o texto do PR é escrito de novo → `o texto do PR da entrega anterior, com o que você editou, está em <caminho>`, se ele tinha sido editado
20. IF a pessoa cancela antes de a nova prova virar entrega THEN the system SHALL voltar a `delivered`, com a branch, os textos, o patch e a avaliação de antes
    - `a nova prova foi abandonada; continua valendo a entrega <branch>`
    - vale também se a queda ou o cancelamento vier depois de os textos novos serem gravados; `review <execução> caso` compara com o patch da entrega que vale

## Issues

Os critérios não mudaram. A divisão segue o que a caixa da prova alcança: o comando, o condutor, `flock`, `kill -9` e git funcionam nela; rede, modelo e outra caixa, não. O que precisa de uma execução inteira ganha um teste em `tests/`, que roda fora da caixa, com a suíte, antes de cada PR.

| Issue | Critérios | Depende de | Fora da caixa |
| --- | --- | --- | --- |
| #38 cópias, uma de cada vez | 9 | nenhuma | nada, além da suíte |
| #39 vagas e fila | 1, 2, 3, 5, 6, 8, 21 | nenhuma | três execuções até o fim |
| #40 troca de vaga, `ovenbird ticket` e tempo | 1, 3, 4, 6, 7 | #39 | dois revisores até o fim |
| #41 limite do plano | 10 a 13 | nenhuma | a sequência com o Claude de mentira |
| #42 mesmos arquivos | 14 | nenhuma | nada, além da suíte |
| #43 prova velha | 15, 16 | #42 | nada, além da suíte |
| #44 `reprove` | 3, 16 a 20 | #39, #43 | a prova nova, o revisor e a segunda branch |
| #45 `after` no ticket | 14, 22 | #43 | se o modelo segue o texto novo |
| #46 esperar outra execução | 22, 23, 25 a 29 | #39, #45 | o que vem depois da espera |
| #47 o agente aponta | 24 a 26, 28 | #46 | o agente apontando, com o Claude de mentira |

## Out of scope

| Excluded | Why |
| --- | --- |
| Vaga de tela e porta exclusiva (`Slot.port`) | ninguém as usa ainda: as caixas de comando e de prova têm rede própria, e portas iguais não se chocam. Voltam com a Tela |
| Porta igual em scripts sem `isolated` | usam a rede da máquina, mas são da pessoa, e o fluxo de exemplo não tem nenhum |
| Prioridade menor | medido em 2026-12-28: `nice` 10 cede a CPU a programas do mesmo grupo do systemd (de 50% para 10%), e bem menos aos de outro grupo (37%), que é onde ficam os outros aplicativos. O que resolve é `CPUWeight`, pelo `systemd-run`, uma exigência nova. As vagas já limitam a carga |
| Teto de memória | medido no mesmo dia: `systemd-run --user --scope -p MemoryMax` funciona, e mata o processo que passa. Também exige o systemd da pessoa, e um teto errado viraria prova reprovada. Com os totais padrão, 5 suítes de 680 MB cabem em 3,4 GB |
| Retomar sozinho quando o limite do plano volta | Q1: a pessoa escolheu só o `resume` |
| Começar da entrega de outra execução, antes de ela ser juntada | Q5: a pessoa escolheu esperar a junção. O PR da segunda levaria a primeira junto |
| Iniciar sozinho a issue de que outra depende | gastaria sem a pessoa pedir; o `status` diz que falta iniciá-la |
| Descobrir uma dependência que nem o ticket nem o agente apontou | sobra o que já existe: o aviso de arquivos em comum e a prova refeita na base nova |
| O revisor apontar dependência | a mudança já está pronta e provada na base dela |
| Um agente resolver conflito com a base | a pessoa decide, como hoje; volta se os avisos mostrarem que acontece muito |
| Rodar em paralelo os casos de uma mesma prova | não é preciso para três issues, e mudaria a evidência |
| Segurar uma execução até a outra ser juntada | Q3: a pessoa escolheu só avisar |
| Pôr os avisos em `entrega.md` e no texto do PR | eles mudam depois de escritos; `status` e `publish` calculam na hora |
| Buscar a base no GitHub | o Ovenbird não usa a rede sem a pessoa pedir |
| Dividir uma issue em várias, ou escolher a ordem delas | é prioridade, que é da pessoa |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Quando o limite do plano volta (Q1) | só o `resume` da pessoa continua, um por execução | hoje o login só é usado em execuções que ela inicia, e os termos não falam de retomar sozinho | y |
| Entrega pronta cuja base andou (Q2) | avisar e oferecer `reprove` | com três issues juntas, juntar a primeira deixa velha a prova das outras duas; só o aviso deixaria a pessoa sem saída barata | y |
| Dois tickets nos mesmos arquivos (Q3) | avisar e começar | `## Scope` é uma previsão, e mexer no mesmo arquivo nem sempre dá conflito | y |
| O que é "pronta", para quem espera (Q5) | juntada na branch de partida, no clone da que espera | a base passa a ser código que a pessoa já aceitou, e o PR leva só a própria mudança | y |
| Quantas vagas (Q4) | 3 de agente e 2 de prova | é o default do design, e cabe: no pior caso são 3 sessões de 225 MB e 5 suítes de 680 MB (3 dentro dos agentes e 2 provas), uns 4,1 GB, e havia 14,8 GB disponíveis em 2026-12-28, com a máquina em uso. Só aperta com uma suíte de mais de 2,8 GB; muda em `machine.json` | y |
| `ovenbird ticket` na fila (D1) | ocupa vaga de agente, e só avisa quando o limite do plano acabou | também chama modelos, no mesmo login e na mesma máquina | y |
| Comandos do agente (D2) | contam na vaga de agente, mesmo quando rodam a suíte | com vaga própria, um agente seguraria uma enquanto espera outra | y |

**Open questions:** none - all resolved or logged above. As opções que não foram escolhidas estão em Answers e em Out of scope.

## Answers

- Q1 quando o limite do plano volta: "Construir com as cinco recomendações" - só o `resume` da pessoa continua; criterion 13 / Assumptions
- Q2 entrega pronta cuja base andou: "Construir com as cinco recomendações" - avisar e oferecer `reprove`; criteria 16 a 20 / Assumptions
- Q3 dois tickets nos mesmos arquivos: "Construir com as cinco recomendações" - avisar e começar; criterion 14 / Assumptions
- Q4 quantas vagas: "Construir com as cinco recomendações" - 3 de agente e 2 de prova; criterion 2 / Assumptions
- Q5 o que é "pronta": "Construir com as cinco recomendações" - juntada na main do clone da que espera; criterion 26 / Assumptions
- D1 e D2 `ovenbird ticket` e os comandos do agente na vaga de agente: "Construir com as cinco recomendações" - criterion 1 / Assumptions
- Pedido sem pergunta, 2026-12-28: "não vi o que ocorre quando o agente percebe que a entrega de uma task/issue depende de outra . o ideal para mim é que a dependente entre em status aguardando até que a outra fique pronta" - criteria 22 a 29 / Q5, para o que é "pronta"

## Differences from the source

None - a ordem Tela → Paralelo do design foi trocada pelo próprio dono do projeto; prioridade, memória, vaga de tela e porta estão em Out of scope, com o motivo

## Sources

- dono do projeto, 2026-12-28: "outra coisa acho conveniente adiantar o trabalho paralelo ja que a tela é algo que vai gerar muitas issues e será útil entregar em paralelo" - binding - a fatia vem antes da Tela
- dono do projeto, 2026-12-28: "não vi o que ocorre quando o agente percebe que a entrega de uma task/issue depende de outra . o ideal para mim é que a dependente entre em status aguardando até que a outra fique pronta" - binding - a dependente espera sozinha (S4)
- [docs/design.md](../../../docs/design.md#paralelo) - binding - vagas, fila, limite do plano, D5, D6 e D7
- specs [Agente](../agente/plan.md), [Prova](../prova/plan.md), [Entrega](../entrega/plan.md) e [Fluxo](../fluxo/plan.md) - binding - o que cada uma deixou para esta fatia
