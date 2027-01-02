# Ovenbird: design do projeto

| | |
|---|---|
| **Status** | confirmado pelo dono do projeto, 2026-12-23, com TypeScript, worktrees e várias execuções simultâneas |
| **Pronto para planejar?** | 8 fatias claras (2 com defaults assumidos), 1 em spike, 1 bloqueada por ela. A primeira fatia pode começar |
| **Uso real** | o caminho até `delivered` já rodou com o Claude de verdade. Em 2026-12-26, em `examples/prova` e `examples/entrega`, que chegou até a branch: casos mínimos, de US$ 0,31 cada um. Em 2026-12-28, em tickets do próprio Ovenbird, como a [primeira execução pelo caminho curto](criterios-caminho-curto.md#a-primeira-execução-pelo-caminho-curto). Nos exemplos e nela não houve plano refeito, prova recusada nem limite estourado, o `publish` ainda não abriu um PR de verdade, e o [roteiro da Agente](teste-agente.md) não foi rodado |
| **Revisão** | depois das duas primeiras issues do banco de prova - dono do projeto |
| **Horizonte** | o que vem depois da entrega dos tickets está na [visão de futuro](visao.md), que não muda o escopo nem a ordem das fatias daqui |

**Nome.** Ovenbird é o projeto e o comando `ovenbird`. No texto, "a fábrica" é ele. O nome vem do joão-de-barro, que constrói a própria casa.

**Como ler.** De Resumo até Em aberto está o que precisa ser aprovado. Fatias corta o trabalho: cada uma vira uma spec do TLC (as skills `tlc-spec-lean` e `tlc-spec-driven`, que escrevem especificações). As decisões D1 a D9 fazem o papel de ADRs. Se uma mudar depois de construída, a mudança ganha um arquivo em `docs/adr/`.

## Resumo

Hoje uma pessoa acompanha cada sessão de agente e decide sozinha se o resultado presta. A fábrica recebe um ticket aprovado, trabalha sem supervisão e entrega uma mudança com a prova de que funciona, ou para e pergunta. Ela não escolhe o que construir, não publica versões e, no começo, não faz merge.

1. **O processo é um arquivo.** Ele lista os passos e para onde cada resultado leva, como no zeroshot.
2. **Código conduz, agente trabalha.** Um modelo forte planeja, um modelo barato executa, e nenhum dos dois pula etapa.
3. **Pronto é provado.** O que se espera é aprovado antes do código e conferido por fora, no programa rodando quando for o caso.
4. **Errar tem limite.** Na segunda ou terceira falha, a fábrica chama uma pessoa.

**O que é caro errar:** o formato do fluxo (D1) e a separação entre quem faz e quem prova (D3). Tudo se apoia neles, e uma prova fraca só aparece quando o defeito chega à produção.

## Contexto e problema

**Onde o projeto está.** Em construção. Existe um rascunho em Python, feito antes deste design, que serve de referência e não de base.

**O que ainda não dá para fazer.** Entregar um ticket a um agente, sair de perto e confiar no resultado. O substituto atual é a própria pessoa fazendo o papel de condutor: pede, confere, devolve e pede de novo.

**O que trava sem isso.** O ritmo fica limitado à atenção de uma pessoa.

**Por que confiança vem primeiro.** Em um estudo com mantenedores, a taxa de merge de PRs de IA ficou cerca de 24 pontos abaixo da taxa do avaliador automático. "Os testes passaram" não basta.

**Por que uma equipe de agentes não resolve.** Com o mesmo modelo, arquiteturas com vários agentes ficaram de 2% a 15% abaixo de um agente só, gastando de 58% a 515% mais tokens.

**O que se reaproveita.** O TLC para escrever o ticket, o método `delivery-test` do Saíde para provar, o ai-memory para lembrar e as ideias de fluxo do zeroshot. Fontes em [Referências](#referências).

## Como saberemos que funcionou

| O que observar | Alvo | Como medir |
|---|---|---|
| Issues já resolvidas do projeto de referência que a fábrica refaz sem ajuda no código | 2 de 2 (A e B) na primeira rodada do banco de prova | testes escritos na correção real, mais o roteiro da issue |
| Entrega dada como pronta que o gabarito reprova | zero | comparação entre o resultado da `Run` e o gabarito |
| Entregas que a pessoa aceitaria sem mexer | 10 seguidas, somando os projetos, antes de discutir merge automático | resposta dela registrada em cada entrega; a sequência geral junta todos os projetos, menos os de exemplo |
| Custo por ticket | até US$ 5 | estimativa do Claude Code a preço de API; na assinatura não é uma cobrança |

**Sinais de que está indo mal:**

- a fábrica para em quase todo ticket para perguntar;
- casos marcados como "não deu para testar" viram rotina;
- a pessoa passa mais tempo consertando a fábrica do que usando as entregas.

## Escopo

**Dentro**

- várias execuções ao mesmo tempo, em Linux, em uma máquina pessoal; a primeira versão começa com uma
- programa separado, em TypeScript
- fluxo em arquivo com três tipos de passo: agente, script e pessoa
- prova por comando, por API e pela tela de aplicações web e Electron
- entrega como branch ou PR, com evidências
- memória própria da fábrica
- banco de prova com issues já resolvidas de um projeto de referência, uma aplicação Electron

**Fora**

| Fica de fora | Por quê, ou quando volta |
|---|---|
| Merge automático | depois de 10 entregas aceitas seguidas |
| Publicar versão | uma versão ruim alcança todo mundo, e lançar custa pouco tempo humano |
| Acoplar a uma aplicação de desktop | a fábrica é um programa à parte; volta quando uma aplicação precisar controlar as execuções |
| Votação, passos paralelos, agentes conversando, fluxos aninhados e espera por horário | quando um ticket real precisar; o formato aceita novos tipos de passo |
| Editor visual de fluxo | o arquivo basta para uma pessoa |
| Aplicações nativas de desktop | quando um projeto precisar; o candidato no Linux é o `agent-workspace-linux`, ainda não testado |
| Rodar em Windows | o isolamento é outro; volta com o primeiro projeto que exija |

**Não muda:**

- o ai-memory pessoal de quem usa a fábrica
- a `main` do projeto de referência
- o jeito de escrever tickets com o TLC, que continua valendo ao lado do `ovenbird ticket`

## Como funciona

### Visão geral

```mermaid
flowchart TD
  T[Ticket: esperado e roteiro] --> A{Pessoa aprova?}
  A -- não --> X[Cancelada]
  A -- sim --> W[Agente testador escreve a prova]
  W --> B[Script roda a prova no código antigo]
  B -- defeito não aparece --> PR{Pessoa: roteiro errado?}
  PR -- refazer a prova --> W
  PR -- mudar o ticket --> A
  B -- prova quebrada, uma vez --> W
  B -- ok --> L[Modelo forte planeja]
  L -- plano --> I[Modelo barato implementa na sua worktree]
  L -- dúvida de produto --> P{Pessoa: como seguir?}
  I -- terminou --> V[Script prova]
  I -- nada mudou --> V
  I -- travou --> L
  V -- falhou, ainda há tentativa --> L
  V -- falhou no limite --> P
  P -- mais uma tentativa --> L
  P -- mudar o ticket --> A
  V -- não deu para testar --> U{Pessoa: aceita sem prova?}
  U -- testar de novo --> V
  U -- aceita --> R
  V -- passou --> R[Agente revisor, se ligado]
  R -- defeito reproduzido --> L
  R -- ok ou desligado --> D[Script entrega com evidência]
  D -- base mudou --> V
  D -- conflito --> P
```

1. O ticket chega com o que se espera e o roteiro que vai provar. Uma aprovação vale para os dois.
2. O testador transforma o roteiro em casos executáveis antes de existir código.
3. O código antigo passa pelos casos. Em correção de defeito, o defeito precisa aparecer.
4. O modelo forte lê o código e escreve um plano curto. O barato o executa na worktree daquela `Run`. Quem julga é um script, e uma falha volta primeiro para o modelo forte.
5. A entrega leva junto o que foi provado e o que ficou sem prova.

Toda parada humana também permite cancelar.

O condutor é o programa que lê o fluxo, chama cada passo e grava o que aconteceu. Ele nunca pede opinião a um modelo para decidir o caminho.

### Ciclo de vida da Run

```mermaid
stateDiagram-v2
  [*] --> running
  running --> waiting: precisa de uma pessoa
  waiting --> running: resposta
  waiting --> cancelled: pessoa cancela
  running --> delivered: provado, ou aceito sem prova
  running --> failed: a própria fábrica quebrou
  failed --> running: retomar
  delivered --> running: provar de novo na base de hoje
  delivered --> [*]
  cancelled --> [*]
```

Só `running` gasta tokens. `waiting` não expira e nunca vira aprovação sozinho.

### Modelo de dados

```mermaid
erDiagram
  PROJECT ||--o{ TICKET : tem
  TICKET ||--o{ RUN : gera
  FLOW ||--o{ RUN : conduz
  RUNTIME_PLAN ||--o{ RUN : executa
  RUN ||--o{ EVENT : registra
  TICKET ||--|{ CASE : exige
  CASE ||--o{ CASE_RESULT : tem
  RUN ||--o{ CASE_RESULT : produz
  RUN ||--o{ PLAN : segue
  RUN ||--o{ LESSON : ensina
  RUN ||--o{ SLOT : ocupa
```

| Registro | Papel | Novo? | Detalhe em |
|---|---|---|---|
| `Flow` | os passos e para onde cada veredito leva | novo | [Fluxo](#fluxo) |
| `Run` e `Event` | uma execução e tudo o que aconteceu nela, inclusive a avaliação da pessoa | novo | [Fluxo](#fluxo) |
| `RuntimePlan` | qual programa e modelo faz cada papel, e os limites, quando houver | novo | [Agente](#agente) |
| `Project` | repositório, comandos, arquivos protegidos e escolhas do projeto | novo | [Fluxo](#fluxo) |
| `Ticket` e `Case` | o esperado e os casos do roteiro | novo | [Ticket](#ticket) |
| `CaseResult` | resultado e evidência de um caso | novo | [Prova](#prova) |
| `Plan` | o plano de como fazer, revisado a cada falha | novo | [Agente](#agente) |
| `Lesson` | página da wiki da fábrica | novo | [Lição](#lição) |
| `Slot` | quem ocupa cada vaga agora | novo | [Paralelo](#paralelo) |

### Vocabulário

| Termo | Significa |
|---|---|
| **Veredito** | resposta de um passo, escolhida em uma lista fechada declarada no fluxo |
| **Roteiro** | os casos que provam o ticket, cada um com ação e resultado esperado |
| **Código antigo** | o código como estava antes da mudança |
| **Modelo forte / barato** | o mais capaz disponível / o que custa uma fração dele; quais são fica no `RuntimePlan` |
| **Vaga** | licença para usar um recurso disputado; quem não tem espera |
| **Falha de ambiente** | a ferramenta ou a máquina quebrou, e o código não chegou a ser julgado |
| **Gabarito** | os testes da correção real, que a fábrica nunca vê |

### Alternativa mais leve

Usar o próprio zeroshot como condutor e construir só ticket, prova e memória por cima, como passos de script. Ele tem licença MIT.

- **Por que não agora:** a decisão foi construir uma própria e usar o zeroshot como inspiração. Um fluxo com três tipos de passo é uma parte pequena do que ele oferece.
- **Quando ela vence:** se o condutor próprio passar a consumir mais tempo que a prova. O login que pesou contra ele era de um teste nosso com ele dentro do Docker; a documentação diz que o modo local usa os logins já existentes, sem conta própria. Isso não foi testado aqui.
- **O que este design não sobrevive:** vários agentes editando a mesma worktree, ou execução em várias máquinas. Qualquer um dos dois pede outro condutor.

## Decisões-chave

São as decisões difíceis de desfazer. As fatias as citam pelo código.

| | Decisão | Fatias que afeta |
|---|---|---|
| D1 | O fluxo é um arquivo, separado de quem o executa | Fluxo, Agente |
| D2 | Código escolhe o próximo passo | Fluxo, Agente, Prova |
| D3 | Quem faz não prova | Prova, Tela, Banco de prova |
| D4 | O esperado congela na aprovação | Ticket, Prova |
| D5 | Cada agente trabalha preso na sua worktree | Agente, Entrega, Banco de prova, Paralelo |
| D6 | Falhar tem limite e chama uma pessoa | Fluxo, Prova |
| D7 | Cada Run é independente e retomável | Fluxo, Entrega, Paralelo |
| D8 | Só vira lição o que tem prova | Lição |
| D9 | Modelo forte planeja, modelo barato executa | Fluxo, Agente, Banco de prova |

**Origem.** Vieram do dono do projeto: o que conta como prova (D3), a aprovação única (D4), chamar a pessoa na segunda ou terceira tentativa (D6), a memória em wiki com ai-memory próprio (D8), as worktrees (D5), as várias execuções simultâneas (D7) e a divisão entre modelo forte e barato (D9). O restante é proposta deste documento.

### D1 — O fluxo é um arquivo, separado de quem o executa

**Regra.** O `Flow` diz os passos, os vereditos e quantas tentativas cabem. O `RuntimePlan` diz qual programa e modelo faz cada papel, e o teto de custo e tempo, quando houver. Nenhum dos dois contém segredo.

**Consequência.** Trocar de modelo ou de fornecedor não mexe no processo. O fluxo é conferido por inteiro antes de gastar o primeiro token.

**Cuidado.** O zeroshot guarda o fluxo junto do código do projeto. Aqui ele fica na pasta da fábrica: assim o agente não o alcança, e projetos de outras pessoas não recebem arquivos nossos.

**Alternativa.** Fluxo escrito em código, como no rascunho. Vence se existir um único fluxo para sempre.

### D2 — Código escolhe o próximo passo

**Regra.** Um passo devolve um veredito da lista declarada, e só o condutor decide o caminho. Resposta fora da lista é erro, nunca aprovação. Esgotar custo, tempo ou uso da assinatura não é veredito: o condutor suspende a `Run` e depois retoma o mesmo passo.

**Consequência.** Nenhum agente convence a fábrica a pular a prova.

### D3 — Quem faz não prova

**Regra.** Os casos são escritos antes do código, por outra sessão, e rodados por script. O implementador pode lê-los, mas não alterá-los. Testes dele somam à suíte, sem contar como prova.

**Consequência.** Em defeito, o caso precisa falhar no código antigo e passar no novo. "Não deu para testar" é um resultado próprio e só vira entrega se uma pessoa aceitar aquele caso. Caso que falhou não pode ser aceito.

**Cuidado.** O zeroshot deixa agentes rodarem os testes no fluxo padrão dele. Aqui, o relato do agente não é evidência.

### D4 — O esperado congela na aprovação

**Regra.** Uma única aprovação cobre o ticket e o roteiro. Depois dela, qualquer mudança no esperado volta à aprovação, na mesma `Run`, e a prova é refeita.

**Consequência.** Se o esperado estiver errado ou contraditório, o caminho certo é parar e perguntar. Adaptar o teste ao código deixa de ser opção.

### D5 — Cada agente trabalha preso na sua worktree

**Regra.** Cada `Run` tem uma worktree só dela. A branch nasce na Entrega, junto com o commit. O agente enxerga apenas os arquivos dessa worktree: sem o repositório principal, sem histórico, sem credenciais do projeto e sem a pasta pessoal. Os comandos que ele roda não têm rede. Só o condutor usa git.

**Consequência.** Dez execuções não se atropelam, e uma ruim é descartada sem tocar no trabalho em andamento. Dependências são compartilhadas só para leitura. A mudança é gravada em arquivo antes de a worktree ser apagada, e a evidência fica.

**Cuidado.** Uma worktree comum enxerga todo o histórico, inclusive uma correção futura. Por isso o repositório principal nunca entra no isolamento. Testado no Linux: dentro dele o git não abre, e fora dele o condutor continua vendo as mudanças.

### D6 — Falhar tem limite e chama uma pessoa

**Regra.** São no máximo três tentativas. A mesma falha duas vezes seguidas chama na segunda; falhas diferentes permitem a terceira. Dúvida de produto chama na hora.

**Consequência.** Falha de ambiente não gasta tentativa, mas chama se persistir. A exceção é a chamada de modelo que trava: ela gasta uma visita do passo, e só a segunda seguida chama a pessoa. Cada resposta "continuar" libera exatamente mais uma tentativa além do limite.

### D7 — Cada Run é independente e retomável

**Regra.** Cada `Run` tem seu próprio processo condutor, sua worktree e seu registro. Cada acontecimento vira um `Event` que só se acrescenta, e o estado é calculado a partir deles. O que é disputado entre execuções, como memória e portas, só se usa com uma `Vaga`.

**Consequência.** Uma execução que cai não derruba as outras e continua de onde parou. Encerrar um passo encerra todos os processos que ele abriu, inclusive os destacados.

**Cuidado.** Encerrar só o processo filho, como o Node faz por padrão, deixa netos vivos. Quem garante o encerramento é o isolamento do sistema operacional.

### D8 — Só vira lição o que tem prova

**Regra.** Uma `Lesson` aponta para a `Run` e a evidência que a sustentam. A memória fica numa instância local do ai-memory, só da fábrica.

**Consequência.** Palpite de agente não contamina as próximas execuções. Lição é contexto para o agente e nunca muda fluxo, limite ou prova.

### D9 — Modelo forte planeja, modelo barato executa

**Regra.** O modelo forte lê o ticket e o código e escreve o plano, sem editar nada. O barato executa o plano em sessão própria. Quando a prova falha ou o executor trava, o plano volta ao forte antes da próxima tentativa.

**Consequência.** O trecho que mais gasta tokens roda no modelo barato. A prova e a revisão ficam com o forte, porque prova fraca é o erro mais caro daqui. O plano diz como fazer e não muda o esperado, então não cria outra parada humana.

**No caminho curto,** de um ticket pequeno e sem risco que a pessoa escolheu, a prova e o plano saem de um modelo do meio, e a revisão continua com o forte, olhando só o que a mudança tocou. A prova fraca é barrada por outros dois: ela precisa falhar no código antigo, e o revisor a confere. A [spec](../.specs/features/caminho-curto/plan.md) diz o que tira uma execução desse caminho.

**Cuidado.** Só planejar no início não basta. Em um estudo, um modelo fraco foi de 18% para 24% com uma consulta inicial, e a 41% com consultas em momentos definidos; o forte sozinho fez 62%. Em outro, o par empatou com o forte sozinho (62% e 60%), e a economia depende de o executor custar menos de cerca de 39% do forte. Plano errado foi pior que nenhum.

**Alternativa.** Um modelo forte em tudo. Vence se o par custar mais por entrega aceita no banco de prova.

## Em aberto

O que precisa de alguém para avançar.

| Item | Situação | Trava | Onde |
|---|---|---|---|
| Abrir a aplicação de referência em tela oculta no Linux e mostrar um item com dados falsos | spike | a spec de Tela e a issue B no Banco de prova | [Tela](#tela) |
| A assinatura cobre execução automática pessoal? | lida em 2026-12-25: `claude -p` com o login do plano sai dos limites do plano, e isso está documentado; até onde um uso contínuo ainda é "comum e individual", não. O dono do projeto decidiu usar o login dele, em execuções que ele mesmo inicia | nada nas execuções iniciadas à mão; volta em Paralelo, com o uso contínuo | [Agente](#agente) |
| Dez entregas seguidas é o número certo para discutir merge automático? | proposta, pendente com o dono do projeto | nada na primeira versão | [Avaliação](#avaliação) |

## Fatias

| Fatia | Entrega | Status |
|---|---|---|
| [Fluxo](#fluxo) | um fluxo só com scripts e perguntas roda, para e continua | clara |
| [Ticket](#ticket) | ticket e roteiro conferidos e aprovados de uma vez | clara — 1 default assumido |
| [Agente](#agente) | um agente trabalha preso na sua worktree, com os limites configurados, se houver | construída; falta rodar o [roteiro de teste](teste-agente.md) com o Claude de verdade |
| [Avaliação](#avaliação) | a pessoa diz se aceitaria a entrega, e um comando mostra as medidas do projeto | clara |
| [Prova](#prova) | casos rodados no código antigo e no novo, com evidência | clara |
| [Entrega](#entrega) | uma branch com o que foi provado, um texto que diz o que mudou, e o PR quando a pessoa pede | clara |
| [Caminho curto](../.specs/features/caminho-curto/plan.md) | da issue ao ticket num comando, e modelos mais rápidos para o que é pequeno e sem risco | construída; medida com o Claude de verdade [uma vez](criterios-caminho-curto.md#a-primeira-execução-pelo-caminho-curto) |
| [Conversa](../.specs/features/conversa/plan.md) | a pessoa vê tudo o que espera o seu retorno num comando só, e responde sem decorar nada | em construção; todos os critérios estão [construídos](criterios-conversa.md), e falta o [roteiro](teste-conversa.md) inteiro com um agente de verdade |
| [Janela e quadro](../.specs/features/janela-e-quadro/plan.md) | a pessoa vê num aplicativo, sem digitar nada, em que etapa está cada execução e qual espera por ela | spec aprovada; a construção espera a fatia Paralelo e a issue #76 |
| [Agir na janela](../.specs/features/agir-na-janela/plan.md) | a pessoa abre o cartão e ali mesmo aprova, responde, retoma ou cancela, sem terminal | spec aprovada |
| [Plano mais barato](../.specs/features/plano-mais-barato/plan.md) | o planejador que refaz um plano continua a conversa, em vez de reler o projeto | a S1, continuar a conversa, está [pronta e medida](criterios-plano-mais-barato.md); a leitura menor no primeiro plano ficou para depois |
| [Onda](../.specs/features/onda/plan.md) | a pessoa aprova uma lista de issues uma vez, e o Ovenbird segue sem parar no que não é decisão dela | spec aprovada; a primeira issue está inteira [construída](criterios-onda.md): encerrar a chamada parada ou sem fim, tentar de novo sozinho, e o limite opcional numa execução e em `ovenbird ticket`, que o `setup` e os exemplos não gravam mais; a lista já pode ser conferida com `ovenbird wave check`; falta começar e conduzir a onda |
| [Tela](#tela) | casos executados no aplicativo aberto | spike |
| [Banco de prova](#banco-de-prova) | a fábrica refaz issues resolvidas e recebe nota | bloqueada por Tela, só para a issue B; a issue A pode rodar antes |
| [Paralelo](#paralelo) | várias execuções ao mesmo tempo sem disputar a máquina | clara — 2 defaults assumidos |
| [Lição](#lição) | o que foi aprendido volta na execução seguinte | clara |

**Ordem:** Fluxo → Ticket → Agente → Avaliação → Prova → Entrega → Tela → Banco de prova → Paralelo → Lição. A issue A pode entrar no banco assim que Entrega existir, porque não depende de tela. O spike de Tela e a fatia Paralelo não esperam o banco: Paralelo só precisa de Entrega. Até Tela existir, um ticket com caso de tela termina em pergunta, nunca em entrega.

**Deixado para a spec:** formato das mensagens, nomes de arquivos internos e a tecnologia usada para gravar os eventos.

---

### Fluxo

> **Entrega:** o condutor lê um fluxo, confere, executa scripts, pergunta a uma pessoa e retoma de onde parou.
> **Status:** clara · **Aplica:** D1 (O fluxo é um arquivo, separado de quem o executa), D2 (Código escolhe o próximo passo), D6 (Falhar tem limite e chama uma pessoa), D7 (Cada Run é independente e retomável), D9 (Modelo forte planeja, modelo barato executa) · **Depende de:** nada

**Comportamento**

| Situação | O que acontece | Resposta |
|---|---|---|
| Fluxo com passo inalcançável, veredito sem destino ou repetição sem limite | nada é executado | erro que aponta o passo |
| Passo devolve veredito não declarado | a `Run` para sem seguir caminho nenhum | `failed` |
| Passo de pessoa | grava a pergunta e libera a máquina | `waiting` |
| Fábrica cai no meio de um passo | ao retomar, refaz só o passo interrompido | `running` |

**Contrato**

`ovenbird check <fluxo>` → válido, ou a lista de erros
`ovenbird run <projeto> <ticket>` → identificador da `Run`
`ovenbird status [run]` → estado, passo atual, custo e pergunta pendente
`ovenbird pending [--json]` → o que espera a pessoa, de todos os projetos, o mais urgente primeiro (parados, casos em aberto, entregas sem avaliação); só lê
`ovenbird answer <run> <veredito> [texto]` → a `Run` continua
`ovenbird resume <run>` → repete o passo interrompido
`ovenbird cancel <run>` → encerra

Nesta fatia o ticket é só um arquivo repassado aos passos. Trecho do fluxo padrão, sem aprovação, escrita da prova e revisão. O formato é a decisão; os nomes podem mudar na spec. Passo desligado no projeto, como a revisão, responde `skipped` e segue:

```json
{
  "flow": "software-change",
  "steps": {
    "plan": {
      "kind": "agent",
      "role": "planner",
      "next": { "planned": "implement", "product_question": "ask_work" }
    },
    "implement": {
      "kind": "agent",
      "role": "implementer",
      "max_visits": 3,
      "next": {
        "done": "prove",
        "contradiction": "ask_work",
        "blocked": "plan",
        "no_change": "prove",
        "exhausted": "ask_work"
      }
    },
    "prove": {
      "kind": "script",
      "prove": "new",
      "max_same_failure": 2,
      "next": {
        "passed": "review",
        "failed": "plan",
        "repeated": "ask_work",
        "inconclusive": "ask_unproven",
        "environment": "ask_unproven"
      }
    },
    "ask_work": {
      "kind": "person",
      "next": { "continue": "plan", "change_ticket": "approve", "cancel": "cancelled" }
    },
    "ask_unproven": {
      "kind": "person",
      "accepts": "unproven",
      "next": { "recheck": "prove", "accept": "review", "fix": "plan", "change_ticket": "approve", "cancel": "cancelled" }
    },
    "deliver": {
      "kind": "script",
      "deliver": "branch",
      "next": { "done": "delivered", "base_changed": "prove_old", "conflict": "ask_base" }
    },
    "ask_base": {
      "kind": "person",
      "accepts": "old_base",
      "next": { "as_is": "deliver", "cancel": "cancelled" }
    }
  }
}
```

**Dados**

| Campo ou restrição | O que significa |
|---|---|
| `Flow.steps.next` | todo veredito possível tem destino; não existe caminho implícito |
| `Run.flow` | cópia do fluxo usado, para que uma edição posterior não mude uma execução em andamento |
| `Event` | nunca é editado nem apagado enquanto a `Run` existir |
| `Project.flow` | o fluxo que o projeto usa; ele mora na pasta da fábrica, junto dos seus scripts |
| `Project.repository` | o repositório de partida; as demais escolhas do projeto entram nas fatias que as usam |

**Alternativas consideradas**

- Fluxo aninhado, com blocos dentro de blocos, como no zeroshot — vence se passos paralelos entrarem no escopo.

---

### Ticket

> **Entrega:** o esperado e o roteiro entram juntos, são conferidos e aprovados numa única parada.
> **Status:** clara — 1 default assumido · **Aplica:** D4 (O esperado congela na aprovação) · **Depende de:** Fluxo

**Comportamento**

| Situação | O que acontece | Resposta |
|---|---|---|
| Critério sem nenhum caso no roteiro | não chega à aprovação | erro com o critério descoberto |
| Caso depende de um nome interno que ainda não existe | o ticket define o nome, ou o caso passa a usar uma superfície pública | erro até escolher |
| Ticket aprovado | vira a referência de todas as tentativas | `approved` |
| Ticket editado depois de aprovado | a `Run` em andamento segue com a versão aprovada, até alguém escolher mudar o ticket nela | aviso no `status` |
| Implementador encontra contradição | para com a pergunta, sem interpretar | `waiting` |

**Dados**

| Campo ou restrição | O que significa |
|---|---|
| `Ticket.kind` | funcionalidade ou defeito; defeito exige um caso que falhe no código antigo |
| `Case.criterion` | todo caso prova um critério, e todo critério tem ao menos um caso |
| `Case.level` | comando, API ou tela; usa-se o mais barato que prove o critério |
| `Case.expected` | o que precisa ser observado, sem termos como "funciona corretamente" |

**Em aberto — defaults assumidos**

1. Onde o ticket é escrito. **Default: fora da fábrica, em conversa com o TLC.** É onde as dúvidas de produto já são resolvidas hoje.

---

### Agente

> **Entrega:** um papel do fluxo é executado por um agente isolado, com modelo e, se configurado, limites definidos fora do fluxo.
> **Status:** construída; falta rodar o [roteiro de teste](teste-agente.md) com o Claude de verdade · **Aplica:** D1 (O fluxo é um arquivo, separado de quem o executa), D2 (Código escolhe o próximo passo), D5 (Cada agente trabalha preso na sua worktree), D9 (Modelo forte planeja, modelo barato executa) · **Depende de:** Fluxo, Ticket

**Comportamento**

| Situação | O que acontece | Resposta |
|---|---|---|
| Sem login, modelo inexistente, pouco disco ou isolamento quebrado | descoberto antes do primeiro passo pago | erro com o que falta |
| O repositório tem regras escritas | a pessoa vê quais arquivos as trazem antes de aprovar; todo papel as recebe, e o plano diz quais valem. Uma regra que o revisor vê de fora volta uma vez ao planejador, e depois só aparece na entrega | linha no `status`, ou `defect` |
| Uma regra do repositório contradiz o que o ticket pede | pergunta à pessoa, com a regra e o arquivo | `rule_conflict` |
| Modelo forte encontra dúvida de produto | pergunta à pessoa, com o motivo e o que já tentou; o que é pequeno e reversível, decide e registra | `product_question` |
| Executor trava ou termina sem alterar nada | volta ao modelo forte, que revisa o plano; conta como tentativa | `blocked` ou `no_change` |
| Prova falha | o forte recebe a falha e o que foi mudado, e revisa o plano | nova tentativa do barato |
| Limite de custo ou de tempo configurado e atingido | para e mostra até onde chegou | `waiting` |
| Limite de uso da assinatura esgotado | para sem gastar tentativa | `waiting` |
| Uma chamada do Claude Code fica 15 minutos sem escrever nada, sem comando rodando nem na fila, ou passa de 400 usos de ferramenta; no opencode, são [10 minutos sem nada do provedor](fluxo.md#escrever-com-o-opencode), sem teto de usos de ferramenta | é encerrada, conta como visita, e o passo tenta de novo sozinho numa conversa nova; a segunda seguida para a execução, e `resume` abre outra visita e outra conversa; no opencode, para na primeira, e `resume` volta à mesma conversa | `failed`, com `agent_idle` ou `agent_endless`, na segunda seguida; no opencode, `agent_unavailable` |

**Contrato**

O condutor entrega ao agente o papel, o ticket congelado, a última falha e a worktree. Recebe de volta um veredito, um resumo, as decisões pequenas que ele tomou e, quando para, o motivo e o que já tentou. O programa do agente fala com o modelo e guarda o login, quando tem um; os comandos do projeto rodam à parte, isolados e sem rede. O rascunho já separa os dois assim no Linux. Cada programa de agente tem um adaptador que cumpre esse contrato, e o primeiro é o Claude Code já logado na máquina, com o resto da pasta pessoal dele coberto. O segundo é o opencode, só para escrever o código, sem login e com uma única saída, para `opencode.ai`. Um script do fluxo que roda código escrito pelo agente entra na mesma caixa sem rede (`isolated`).

**Dados**

| Campo ou restrição | O que significa |
|---|---|
| `RuntimePlan.roles` | programa e modelo de cada papel: planejador, testador, implementador e revisor; o esforço é só do Claude Code |
| `Plan` | arquivos a mudar, passos na ordem, o que não mexer e que solução pronta foi procurada; cada revisão guarda a anterior e o motivo |
| `RuntimePlan.limits` | custo e/ou tempo de agente máximos por execução, opcionais e cada um vale sozinho; sem eles a `Run` não para por custo nem tempo, e com eles espera ao chegar, e `resume` libera mais um igual |
| `Project.protected` | arquivos que o agente não pode mudar, como configuração de testes e de CI |
| `Project.review` | liga ou desliga a revisão |

**Alternativas consideradas**

- O modelo forte assume a última tentativa — vence se o barato falhar muito mesmo com o plano revisado.

**Confirmado pelo dono do projeto em 2026-12-24**

1. Qual modelo forte usar. **Default: Opus 5.6 para planejar, provar e revisar.** O executor já está decidido: Haiku 5.5 pela assinatura, escolha do dono do projeto em 2026-12-23. Depois disso, o opencode passou a permitir um modelo aberto na nuvem para escrever; o modelo local fica para depois.
2. Limite por ticket. **Default: US$ 5 estimados.** É arbitrário e deve ser trocado pelos dados das primeiras execuções. Desde a issue #114, nada é limitado se a pessoa não pedir.

---

### Avaliação

> **Entrega:** a pessoa registra se aceitaria cada entrega sem mexer, e um comando mostra a sequência de aceites por projeto e uma geral, e o quanto a fábrica para.
> **Status:** clara · **Aplica:** D2 (Código escolhe o próximo passo), D7 (Cada Run é independente e retomável) · **Depende de:** Agente

**Comportamento**

| Situação | O que acontece | Resposta |
|---|---|---|
| Ninguém avaliou a entrega | aparece como não avaliada, nunca conta como aceita e interrompe a sequência se houver uma aceita mais nova | não avaliada |
| Pessoa recusa a entrega, ou acha um defeito depois do aceite | o motivo fica registrado e a sequência do projeto e a geral zeram | item em aberto |
| Item em aberto | as duas sequências ficam em 0 até ele ter um caso novo no projeto, ou o motivo de não haver um | item fechado |
| Avaliação errada | é retirada com um motivo, e continua no registro | avaliação anterior volta a valer |
| Entrega mexida antes do aceite | o `aceitaria` compara a entrega com o que foi provado e grava `com ajuste` se algo fora da documentação difere; a sequência para nela, sem pedir caso | aceita com ajuste, separada no `stats` |

**Contrato**

`ovenbird review <run> <aceitaria | recusaria | defeito | caso | sem-caso | engano> ...` → registra a avaliação, o caso que saiu dela ou um engano; o `aceitaria` grava também `compared`, o que a comparação viu (`files`, com `dropped` se o squash ficou sem uma mudança da entrega, ou `problem`)
`ovenbird stats [projeto]` → sequência geral, com dois ou mais projetos; depois, por projeto, sequência, entregas (com `adjusted` e `uncompared` no JSON), defeitos, paradas e o que está em aberto

**Dados**

| Campo ou restrição | O que significa |
|---|---|
| avaliação da `Run` | calculada dos eventos, como todo o estado; nenhum número fica gravado à parte |

A sequência geral segue a mesma regra, com as entregas de todos os projetos na ordem em que terminaram; ficam fora os projetos de exemplo, o de nome `demo` e os de nome que começa por `exemplo`.

O número só informa a conversa sobre merge automático. Nada na fábrica age por causa dele.

---

### Prova

> **Entrega:** cada caso do roteiro roda por fora do implementador e deixa evidência.
> **Status:** clara · **Aplica:** D2 (Código escolhe o próximo passo), D3 (Quem faz não prova), D4 (O esperado congela na aprovação), D6 (Falhar tem limite e chama uma pessoa) · **Depende de:** Agente, Ticket

**Comportamento**

| Situação | O que acontece | Resposta |
|---|---|---|
| Defeito não aparece no código antigo | a implementação nem começa | pergunta se refaz a prova ou muda o ticket |
| A prova está quebrada: não respondeu no código antigo, ou respondeu com um erro de import ou de símbolo | volta uma vez a quem a escreveu, sem chamar a pessoa | `broken_proof` |
| O programa do caso começa no código novo e não responde | conta como falha, e volta ao planejador | `failed` |
| Teste antigo já falhava antes | não conta contra a tentativa | aviso na entrega |
| Todos os casos passam e a suíte não piora | segue o fluxo | `passed` |
| Um caso falha | devolve ao planejador o caso, o esperado e o observado | `failed` |
| Um caso não pôde rodar, como um de tela | nunca é somado aos que passaram; se uma pessoa aceitar, o evento da resposta guarda quais foram, a entrega diz e o `stats` conta | `inconclusive` |
| Ferramenta ou máquina quebra | repete uma vez sem gastar tentativa | `environment` se persistir |

**Contrato**

O testador escreve um programa por caso, que age e grava o que viu; o condutor compara com o esperado, fora da caixa, e devolve um `CaseResult`. Comando e API usam o mesmo executor. Cada novo tipo, como Tela, cumpre o mesmo contrato.

**Dados**

| Campo ou restrição | O que significa |
|---|---|
| `CaseResult.outcome` | `passed`, `failed`, `inconclusive` ou `environment` |
| `CaseResult.side` | código antigo ou novo |
| `CaseResult.evidence` | a resposta gravada e a saída do programa. Um programa que não responde é `failed` no código novo, e prova quebrada no antigo |

Duas falhas são iguais quando os mesmos casos falham pelo mesmo motivo observado.

**Decidido na spec**

1. O que um achado do revisor pode fazer. **Só bloqueia com um programa que o condutor repete**, e que fere um critério ou quebra algo que funcionava. O restante vira observação.
2. Defeito que escapou para produção. **Vira um teste do projeto**, que `checks` roda dali em diante. A prova de cada ticket fica na execução, e não no projeto.

---

### Entrega

> **Entrega:** uma mudança pronta para decisão humana, com o que foi provado e o que não foi.
> **Status:** clara · **Aplica:** D5 (Cada agente trabalha preso na sua worktree), D7 (Cada Run é independente e retomável) · **Depende de:** Prova

**Comportamento**

| Situação | O que acontece | Resposta |
|---|---|---|
| Prova passou | o Ovenbird cria no repositório da pessoa uma branch nova, com um commit que é exatamente o que foi provado; nunca move nem junta outra | `delivered` |
| A base mudou enquanto a fábrica trabalhava | num fluxo com `base_changed`, a mudança vai para a base nova e a prova roda de novo, até duas vezes; na terceira, ou em conflito, pergunta. Nos outros, só avisa | `base_changed` ou `conflict` |
| A pessoa quer um PR | `ovenbird publish` envia só aquela branch, para o repositório que ela escreveu, e abre o PR com o texto. Nenhum passo do fluxo fala com a rede | link do PR |
| Texto da entrega | diz, no começo e sem jargão, o que mudou para quem usa, como conferir à mão e o que ficou sem prova | `entrega.md`, na pasta da execução, para a pessoa; `pr.md`, ao lado, mais curto, no idioma e no modelo de PR do repositório, para quem vai revisar; o commit leva o resumo |
| O repositório tem um costume de branch, de commit ou de PR | a entrega segue o costume, e a pessoa vê como ela vai sair antes de aprovar | mostrado no `check` e na aprovação |
| Mudança toca em dados, atualização automática, login, permissão ou no que roda sozinho | sempre exige merge humano, mesmo que o projeto um dia tenha merge automático | marcada na entrega |

A pessoa avalia a entrega com o `review` da fatia [Avaliação](#avaliação).

**Dados**

| Campo ou restrição | O que significa |
|---|---|
| Passo `"deliver": "branch"` | o fluxo cria a branch; sem ele, a mudança sai em `changes.patch` |
| `## Delivery`, no ticket | o título, o que muda para quem usa e como conferir, aprovados junto com os critérios |
| `Ovenbird-Run: <execução>` | a última linha da mensagem do commit, que é da pessoa e diz de onde ele veio |

**Decidido em 2026-12-26.** A fábrica vai sozinha até a branch. O PR é um comando da pessoa, e o merge é sempre dela, em todos os projetos. Dez aceites seguidos abrem a conversa sobre merge automático naquele projeto. **Mudou em 2026-12-28:** os dez aceites somam os projetos.

---

### Tela

> **Entrega:** casos do roteiro executados no aplicativo aberto, com captura do que apareceu.
> **Status:** spike · **Aplica:** D3 (Quem faz não prova) · **Depende de:** Prova

**Comportamento**

| Situação | O que acontece | Resposta |
|---|---|---|
| Aplicativo não abre | não julga o código sem antes tentar o código antigo | `failed` se só o novo não abre; `environment` se nenhum abre |
| Elemento esperado não aparece | grava a captura e o que havia na tela | `failed` |
| Aspecto visual sem regra objetiva | não inventa um julgamento | `inconclusive`, com a captura |

**Contrato**

Cumpre o contrato de executor de casos de Prova. Aplicações web e Electron são controladas pela porta de depuração do Chromium, a mesma que ferramentas de teste já usam.

**Spike**

- Spike: a aplicação de referência abre numa tela oculta do Linux e mostra um item com dados falsos? - se sim, a spec segue com a porta de depuração; se só abrir em tela visível, o executor passa a depender da sessão do usuário; se não aceitar dados falsos, a issue B fica só com testes automatizados e sai do alvo do banco - termina quando houver uma captura do item, ou após um dia.

---

### Banco de prova

> **Entrega:** a fábrica refaz issues já resolvidas do projeto de referência e é comparada com a correção real.
> **Status:** bloqueada por Tela, só para a issue B; a issue A pode rodar antes · **Aplica:** D3 (Quem faz não prova), D5 (Cada agente trabalha preso na sua worktree), D9 (Modelo forte planeja, modelo barato executa) · **Depende de:** Entrega, Tela

**Issues escolhidas.** Os testes da correção real foram rodados no Linux em 2026-12-23. Todos falham no código antigo e passam no corrigido.

| Issue | O que pede | Uso |
|---|---|---|
| A | corrigir um defeito que não aparece na tela | primeira; não depende de tela |
| B | mostrar um estado com destaque visual | segunda; pede conferência em três lugares da tela |
| C e D | uma validação de entrada; uma medição de tempo | depois; o gabarito exige nomes internos que a issue não cita e precisa ser adaptado |

**Comportamento**

| Situação | O que acontece | Resposta |
|---|---|---|
| Início | o código é o de imediatamente antes da correção, sem histórico visível | worktree isolada |
| Fábrica entrega | o gabarito roda depois, fora do alcance dela | nota da `Run` |
| Entrega aprovada pela fábrica e reprovada pelo gabarito | é o pior resultado: a prova falhou, não só o código | caso para corrigir em Prova |
| Resultado guardado | uma branch por issue em uma cópia do projeto de referência | a `main` não muda |

Cada issue roda também só com o modelo forte, para comparar custo e resultado com o par. Duas issues dão um sinal, não uma conclusão.

As mensagens de commit não citam a issue original, para não criar referências no repositório original. O banco roda com as lições desligadas, porque uma lição pode conter a resposta.

---

### Paralelo

> **Entrega:** várias execuções avançam ao mesmo tempo sem disputar arquivos, portas ou a máquina.
> **Status:** clara — 2 defaults assumidos · **Aplica:** D5 (Cada agente trabalha preso na sua worktree), D7 (Cada Run é independente e retomável) · **Depende de:** Entrega

**Medido em 2026-12-23** (12 núcleos, 30 GB):

| O quê | Consumo |
|---|---|
| 10 condutores em Node parados | cerca de 200 MB no total |
| uma sessão do Claude Code | de 115 a 225 MB nas sessões abertas na hora |
| suíte do projeto de referência | 30 s, pico de 680 MB; com 4 processos, os mesmos 30 s e 430 MB |
| aplicação de referência aberta para um caso de tela | não medida; entra no spike de Tela |

**Comportamento**

| Situação | O que acontece | Resposta |
|---|---|---|
| Mais execuções do que vagas | as excedentes esperam na ordem de chegada | `running`, com o motivo da espera |
| Execução esperando uma pessoa | encerra o processo e devolve as vagas | não consome memória |
| Execução cai com uma vaga ocupada | a vaga volta quando o processo some | outra execução segue |
| Duas mudanças tocam o mesmo trecho | a segunda refaz a prova sobre a base nova, ou pergunta se houver conflito | `base_changed` ou `conflict` |
| Assinatura chega ao limite de uso | todas suspendem e nenhuma perde tentativa | `waiting` |

**Dados**

| Campo ou restrição | O que significa |
|---|---|
| `Slot.kind` | agente, prova pesada ou tela; cada tipo tem seu próprio total |
| `Slot.port` | porta de depuração exclusiva da execução, para dois aplicativos abertos não se confundirem |

Os processos da fábrica rodam com prioridade menor que o uso normal da máquina e com teto de memória.

**Em aberto — defaults assumidos**

1. Quantas vagas. **Default: 3 agentes, 2 provas pesadas e 1 tela, configuráveis; a meta é chegar a 10 agentes.** O limite da assinatura deve aparecer antes do limite da máquina.
2. De onde saem as worktrees. **Default: do repositório que a pessoa já usa, em uma pasta da fábrica.** Ferramentas que listam as worktrees do repositório mostram as execuções sem integração. Um clone só da fábrica vence se essas entradas atrapalharem o uso diário.

---

### Lição

> **Entrega:** a fábrica consulta o que aprendeu antes de trabalhar e grava o que provou depois.
> **Status:** clara · **Aplica:** D8 (Só vira lição o que tem prova) · **Depende de:** Entrega

Segue a ideia de LLM Wiki do Andrej Karpathy: fontes brutas intocadas, páginas escritas e mantidas pelo modelo, e regras de manutenção. As fontes brutas são os `Event` e as evidências.

**Comportamento**

| Situação | O que acontece | Resposta |
|---|---|---|
| Início de uma `Run` | busca lições do projeto e entrega poucas, com a origem | contexto para o agente |
| Fim de uma `Run`, inclusive a que parou | propõe lições só do que a evidência sustenta | página nova ou atualizada |
| Lição nova contradiz uma antiga | as duas ficam marcadas até uma execução resolver | aviso no `status` |

**Dados**

| Campo ou restrição | O que significa |
|---|---|
| `Lesson.evidence` | obrigatória: a `Run` e o caso que sustentam a lição |
| `Lesson.project` | uma lição não passa de um projeto para outro sozinha |

## Referências

### O que aprendemos com quem já fez

| Prática do zeroshot | Fazemos? | Por quê |
|---|---|---|
| Fluxo em arquivo, separado do plano de execução | sim | D1 |
| Conferência do fluxo antes de gastar tokens | sim | D1 |
| Vereditos em lista fechada e passos de script | sim | D2 |
| Execução registrada e retomável | sim | D7 |
| Aprovação humana como passo | sim | a parada única e as perguntas usam o mesmo passo |
| Lições entre execuções | sim, com exigência de evidência | D8 |
| Teto de dez passagens no fluxo padrão | não | a maior parte do ganho vem nas primeiras três ou quatro |
| Paralelo, mapa, votação, conversa entre agentes, aninhamento e espera | não agora | nenhum ticket atual precisa |

### Fontes

- [zeroshot](https://github.com/the-open-engine/zeroshot) — inspiração do fluxo; documentação lida em 2026-12-23, versão 18.3.3.
- delivery-test, do Saíde — método de roteiro, cobertura e antes e depois.
- [LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) — conceito da memória.
- [ai-memory](https://github.com/akitaonrails/ai-memory) — wiki em Markdown com servidor próprio, licença MIT.
- [agent-workspace-linux](https://github.com/agent-sh/agent-workspace-linux) — candidato para desktop nativo; só a documentação foi lida.
- [Termos do Claude Code](https://code.claude.com/docs/en/legal-and-compliance) — uso da assinatura, lidos em 2026-12-23. Falam em uso individual comum e não tratam de script pessoal.
- [Claude Code sem interface](https://code.claude.com/docs/en/headless) — o custo informado é estimativa local; lido em 2026-12-23.
