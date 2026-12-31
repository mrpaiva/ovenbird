<img src="docs/marca/logo.png" alt="Logo do Ovenbird: um pássaro na abertura de um ninho facetado" width="140">

# Ovenbird

Conduz um processo descrito num arquivo, passo a passo, e para quando precisa de uma pessoa. Você inicia, fecha o terminal e volta depois: encontra o trabalho terminado ou uma pergunta esperando, com tudo registrado.

Estão prontas estas fatias do [desenho completo](docs/design.md):

- **Fluxo:** os passos são scripts e perguntas. [Spec](.specs/features/fluxo/plan.md), [resultado de cada critério](docs/criterios.md) e [revisão](.specs/features/fluxo/review.md).
- **Ticket:** critérios e roteiro entram juntos, são conferidos e aprovados numa parada só. [Spec](.specs/features/ticket/plan.md), [resultado de cada critério](docs/criterios-ticket.md) e [revisão](.specs/features/ticket/review.md).
- **Agente:** um modelo planeja, outro escreve o código numa cópia separada do projeto, e a mudança sai num arquivo. [Spec](.specs/features/agente/plan.md), [resultado de cada critério](docs/criterios-agente.md) e [revisão](.specs/features/agente/review.md). O planejador e o implementador já rodaram com o Claude de verdade no teste da Prova, num Ubuntu de mesa. Falta o [roteiro](docs/teste-agente.md) próprio dela, que também mata e retoma uma execução.
- **Avaliação:** você diz se aceitaria cada entrega, e um comando mostra as medidas do projeto. [Spec](.specs/features/avaliacao/plan.md), [resultado de cada critério](docs/criterios-avaliacao.md) e [revisão](.specs/features/avaliacao/review.md).
- **Prova:** cada caso do ticket roda no código antigo e no novo, sem script seu, e um revisor procura o que os casos não viram. [Spec](.specs/features/prova/plan.md), [resultado de cada critério](docs/criterios-prova.md) e [revisão](.specs/features/prova/review.md). O `examples/prova/testar.sh` passou com o Claude de verdade uma vez, em 2026-12-26, num exemplo mínimo.
- **Entrega:** a mudança provada vira uma branch no seu repositório, com um texto que diz o que mudou e o que ficou sem prova, e um comando abre o PR. [Spec](.specs/features/entrega/plan.md), [resultado de cada critério](docs/criterios-entrega.md) e [revisão](.specs/features/entrega/review.md). O `examples/entrega/testar.sh` passou com o Claude de verdade uma vez, em 2026-12-26, num exemplo mínimo. O `publish` ainda não abriu um PR no GitHub de verdade.
- **Regras:** o Ovenbird acha as regras do repositório em que trabalha, as entrega a cada agente, confere se a mudança as segue e entrega com a cara dele. [Spec](.specs/features/regras/plan.md), [resultado de cada critério](docs/criterios-regras.md) e [revisão](.specs/features/regras/review.md). Com o Claude de verdade, um planejador já leu o `AGENTS.md` deste repositório e disse que regra não dava para seguir; falta ver uma regra que volta ao planejador.
- **Caminho curto:** um comando configura o projeto, outro transforma uma issue em ticket conferido, e um ticket pequeno e sem risco usa modelos mais rápidos e uma revisão só do que mudou. O `status` mostra quanto cada etapa levou. [Spec](.specs/features/caminho-curto/plan.md), [resultado de cada critério](docs/criterios-caminho-curto.md) e [revisão](.specs/features/caminho-curto/review.md). Rodou com o Claude de verdade [uma vez](docs/criterios-caminho-curto.md#a-primeira-execução-pelo-caminho-curto), em 2026-12-28, numa mudança de uma função.

O horizonte do projeto, para depois de dez entregas aceitas seguidas num projeto real, está na [visão de futuro](docs/visao.md). Ele não muda a ordem das fatias, e nada nele deve ser lido como pronto.

## O que a máquina precisa ter

Linux, Node 24, `flock` (util-linux), `bwrap` (bubblewrap), `git`, quando um ticket cita nomes do código, e, para os avisos na área de trabalho, `notify-send`. Passos `agent` pedem também o Claude Code 2.1.354 ou mais novo, com o login do plano feito. O `ovenbird publish` e o `ovenbird ticket` com uma issue do GitHub pedem o [`gh`](https://cli.github.com), com o login feito, e refazer a prova quando a base anda pede o git 2.41 ou mais novo. Não há dependência em execução.

```bash
npm link            # deixa o comando `ovenbird` disponível a partir desta pasta
npm install && npm run typecheck && npm test
```

O `npm test` roda a suíte inteira. Três comandos ajudam quem muda o código:

- `npm run test:rapido` roda só os testes de até 0,3 s e os que ainda não têm tempo guardado, para usar a cada mudança. No fim, diz quantos ficaram de fora. Ele não substitui os testes ligados à mudança, que rodam antes do PR ([AGENTS.md](AGENTS.md)).
- `npm run test:tempos` atualiza os tempos guardados em `tests/tempos/tempos.json`, que dizem quais testes são curtos. Ele os lê das últimas rodadas do CI na `main`, com o `gh`.
- `npm run limitado -- <comando>` roda o comando com limite de memória: cada processo dele usa até um quarto da memória do computador. Use-o para rodar um arquivo de teste, porque um teste com defeito pode ocupar a memória toda. O `npm test` e os outros comandos daqui que rodam testes já têm esse limite.

Para saber se os testes ainda protegem o que as revisões da Fluxo e da Ticket acharam e o que a Prova, a Entrega, a Regras e o Caminho curto prometem que nunca acontece, `npm run sabotage` desfaz as correções numa cópia do projeto, uma por vez, e exige que o teste de cada uma falhe. Cada uma roda com até 2 GB de memória e 60 s, e passar de um deles não conta como pega ([CLAUDE.md](CLAUDE.md)). Demora alguns minutos. `npm run sabotage -- ticket-7` faz só uma, e a lista está em `tests/sabotage/list.ts`. O CI faz todas em cada PR.

Seis testes procuram falhas que só aparecem às vezes. `npm run repeat -- 30` roda cada um 30 vezes, e o workflow `Noite` faz isso toda madrugada. Antes de lançar uma versão, rode-o à mão, em Actions, e espere passar.

No CI, cada parte da suíte termina com um resumo que lista os testes acima de 5 s. Ele não reprova nada. Se um teste precisa demorar, escreva o motivo em `tests/tempos/motivos.json`: arquivo, nome do teste e motivo. Os critérios estão em [criterios-teste-rapido.md](docs/criterios-teste-rapido.md).

Para medir se o revisor pega defeitos, `npm run revisor` confere uma lista de defeitos plantados em entregas de verdade, sem gasto, e `npm run revisor -- rodar --teto 30` faz as revisões pagas. O resultado e os limites da medida estão em [criterios-revisor.md](docs/criterios-revisor.md).

O `npm link` aponta para esta pasta. Um pacote instalado de verdade não funcionaria, porque o Node não executa `.ts` dentro de `node_modules`.

## Uso

| Comando | O que faz |
| --- | --- |
| `ovenbird setup <repositório>` | grava a configuração do projeto, uma vez, e diz o que conferir nela |
| `ovenbird ticket <projeto> <issue> [texto]` | transforma uma issue em ticket conferido, ou recomenda que nada mude; gasta, até o teto que mostra antes |
| `ovenbird check <fluxo.json>` | imprime `válido`, ou um erro por linha |
| `ovenbird check <projeto> <ticket.md>` | o mesmo, para projeto, fluxo e ticket, sem começar nada |
| `ovenbird run <projeto> <ticket.md>` | começa e imprime o identificador da execução |
| `ovenbird status [execução] [--json]` | lista todas, ou detalha uma, com o tempo de cada etapa |
| `ovenbird pending [--json]` | mostra, de todos os projetos, tudo o que espera você, com o mais urgente primeiro; só lê |
| `ovenbird answer <execução> <resposta> [texto] [--seen <n>]` | responde à pergunta pendente |
| `ovenbird resume <execução> [--now] [--seen <n>]` | retoma uma execução `failed`, ou parada num limite, e nesse caso libera mais um limite igual; com `--now`, manda seguir sem esperar pelas dependências do ticket, e também pela que um agente apontou |
| `ovenbird cancel <execução>` | encerra uma execução que não terminou; numa entrega reaberta, volta à entrega de antes |
| `ovenbird reprove <execução>` | prova de novo uma entrega cuja base andou, na base de hoje; a entrega de antes continua até a nova sair |
| `ovenbird review <execução> <avaliação> ... [--seen <n>]` | registra o que você achou de uma entrega; as avaliações estão [abaixo](#avaliar-uma-entrega) |
| `ovenbird publish <execução> [<dono/repositório>] [--into <branch>]` | envia a branch da entrega ao GitHub e abre o PR; sem o repositório, só mostra o que iria e para onde |
| `ovenbird stats [projeto] [--json]` | mostra as medidas de um projeto, ou de todos, com a sequência geral |

`<projeto>` é o nome que o `setup` deu, ou o caminho de um `projeto.json`. Saída 0: feito. Saída 1: recusado, com o motivo no stderr; no `ticket`, também quando sobra uma dúvida ou uma recomendação de não mudar nada. Saída 2: argumentos errados.

Com `--seen <n>`, depois da execução, `answer`, `review` e `resume` só valem se o último evento dela ainda é o `n`; senão, saem com 1, sem gravar nada. O número vem de `seen`, no `ovenbird status <execução> --json` e em cada item do `ovenbird pending --json`; o `status <execução> --json` traz também, em `dir`, o caminho inteiro da pasta da execução.

## Um exemplo pequeno

`projeto.json`, com caminhos que partem dele mesmo:

```json
{ "version": 1, "name": "demo", "repository": ".", "flow": "fluxo/flow.json" }
```

`fluxo/flow.json`:

```json
{
  "version": 1,
  "flow": "demo",
  "start": "prove",
  "steps": {
    "prove": {
      "kind": "script",
      "command": ["node", "prove.mjs"],
      "timeout_seconds": 60,
      "max_same_failure": 2,
      "next": { "passed": "delivered", "failed": "ask", "repeated": "ask" }
    },
    "ask": {
      "kind": "person",
      "question": "Como seguir?",
      "next": { "continue": "prove", "cancel": "cancelled" }
    }
  }
}
```

`fluxo/prove.mjs`:

```js
import fs from 'node:fs';
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
console.error('isto vai para o log do passo');
const ok = input.answers.length > 0;
console.log(JSON.stringify(ok ? { verdict: 'passed' } : { verdict: 'failed', failure: 'case-1', summary: 'ainda não' }));
```

O script recebe a entrada em JSON no stdin, imprime um único objeto no stdout e sai com 0 sempre que houve veredito. Ele roda a partir da cópia da pasta do fluxo; o repositório chega só como caminho, em `project.repository`.

## Aprovar o ticket

Um passo de pessoa com `"approves": "ticket"` é a aprovação. Ele é o começo do fluxo, e nada roda antes de `approved`:

```json
"approve": {
  "kind": "person",
  "approves": "ticket",
  "question": "Aprova o ticket e o roteiro?",
  "next": { "approved": "prove", "change_ticket": "approve", "cancel": "cancelled" }
}
```

O ticket desse fluxo segue o formato de [ticket.md](docs/ticket.md), com critérios e casos. O `status` mostra os dois na aprovação, e cada passo os recebe já lidos em `approved`, ao lado do texto.

Editar o arquivo depois não muda a execução em andamento, e o `status` avisa. Para mudar o ticket nela, edite o arquivo e dê uma resposta que leve à aprovação. O texto novo vira outra versão, e aprovar recomeça contagens, resultados e respostas. O que um script deixou em arquivo continua lá: ele sabe que o ticket mudou por `approved.version`.

Um fluxo sem esse passo aceita qualquer texto como ticket.

## Passos de agente

Um passo `agent` tem um papel, e não um modelo. O `planner` lê o código e escreve um plano; o `implementer` o executa. Num fluxo com prova há mais dois, o `tester` e o `reviewer`. O fluxo precisa começar pela aprovação do ticket. Há um exemplo inteiro em [examples/agente](examples/agente).

```json
"plan": {
  "kind": "agent", "role": "planner",
  "next": { "planned": "implement", "product_question": "ask" }
},
"implement": {
  "kind": "agent", "role": "implementer", "max_visits": 3,
  "next": { "done": "prove", "contradiction": "ask", "blocked": "plan", "no_change": "plan", "exhausted": "ask" }
},
"prove": {
  "kind": "script", "isolated": true, "command": ["node", "steps/prove.mjs"],
  "next": { "passed": "delivered", "failed": "plan" }
}
```

O projeto ganha estes campos:

| Campo | O que diz |
| --- | --- |
| `runtime` | o arquivo com o modelo de cada papel e os limites, como [este](examples/agente/claude.json); obrigatório |
| `protected` | o que o agente não pode mudar, como configuração de testes e de CI; obrigatório, e pode ser `[]`. Só `*`, `**` e `?` são especiais, e o nome de uma pasta vale para tudo dentro dela |
| `base` | de que commit a cópia parte; sem ele, `HEAD` |
| `readonly` | pastas prontas que os comandos enxergam dentro da cópia: `{ "node_modules": "/srv/deps/loja/node_modules" }` |
| `tools` | programas fora de `/usr` que os comandos usam: `["/opt/python-3.13"]` |
| `checks` | num fluxo com prova, os testes que o projeto já tem; veja [abaixo](#provar-a-mudança) |
| `review` | num fluxo com `reviewer`, obrigatório: `true` chama o revisor, `false` faz o passo responder `skipped` |

**O que o agente alcança.** Só uma cópia do último commit, dentro da pasta da execução. Ele não vê a pasta pessoal, o repositório de verdade, as variáveis de ambiente nem o seu `CLAUDE.md`. Os comandos que ele roda ficam sem rede, então as dependências precisam estar prontas em `readonly`. Um script do fluxo que roda código do agente deve ter `"isolated": true`: ele entra na mesma caixa e recebe a cópia em `worktree`.

**Quanta memória ele usa.** Cada comando do agente, programa da prova, item de `checks` e script isolado pode usar até um quarto da memória do computador, somando os processos dele e os arquivos que ele grava em `/tmp` e `/dev/shm`. Passou disso, só ele é encerrado, e o motivo aparece: `passou de 7680 MB de memória`. O comando do agente devolve isso como resposta, um caso da prova ou um item de `checks` falha (no código de partida, o item para a execução), e um script isolado para a execução. A conferência é a cada 0,2 s: um programa pode passar do limite por um instante, e um que termina antes dela não é encerrado. Memória compartilhada que não é arquivo não entra na conta. O programa do agente e os scripts comuns do fluxo não têm esse limite.

**Quando ele pergunta.** O agente só para por um motivo desta lista: conteúdo suspeito, desvio do objetivo escrito, falta de um jeito seguro, falta de um fato que só outra pessoa tem, decisão irreversível ou pública, ticket que se contradiz, ou uma regra do repositório que contradiz o ticket. O `status` mostra a dúvida, o motivo e o que ele já tentou. O que é pequeno e fácil de desfazer ele decide, e o `status` lista as decisões. Se foi um limite que parou a execução, o `status` lista as tentativas.

**O que ele recebe.** As instruções de cada papel ficam em [roles/](roles), e cada execução usa até o fim a cópia que fez delas. Todos sabem o que a caixa dos comandos não permite; os papéis da execução recebem também a lista de `checks`: o implementador é instruído a não rodar a suíte inteira se ela não está ali, e a anotar nas decisões o que falta rodar fora, sem parar por isso; o revisor, a rodar só os testes ligados à mudança, e a anotar nas observações o que falta. O ticket, as respostas, o plano, a lista de [regras do repositório](#seguir-as-regras-do-repositório), os `checks`, a diferença e a saída dos comandos vão marcados como dado. A marca ajuda o modelo a não tomar aquilo por ordem, mas quem garante papel, limite e arquivo protegido é o Ovenbird.

**Quanto gasta.** O agente usa o login do Claude Code que já existe na máquina, e sai do limite do plano. O valor em dólares é uma estimativa a preço de API. Ao chegar no limite de gasto, de tempo ou do plano, ou se o programa começar a usar créditos pagos, a execução espera, e `ovenbird resume` continua a mesma conversa. Quando um plano é refeito, o planejador também continua a conversa do plano anterior, com a lista dos arquivos que mudaram, em vez de reler o projeto; depois de 55 minutos parada, ou se a base, a prova ou o ticket mudaram, ele abre outra. Isso vale também quando `ovenbird resume` retoma um plano que estava sendo refeito. Quando o limite do plano acaba numa execução, as outras do mesmo login e da mesma família de modelo pausam antes de chamar um modelo, sem gastar nem perder tentativa; se foi crédito pago em uso, pausam as de qualquer família. O `status` diz em que execução o limite acabou e, se o Claude informou, quando volta. Nenhuma volta sozinha: `ovenbird resume` sempre tenta uma vez, e `ovenbird ticket` avisa antes de tentar. O `status --json` separa o gasto, o tempo e os ciclos de editar e rodar por papel, em `usage.by_role`.

**Quando uma chamada trava.** Uma chamada de modelo que fica 15 minutos sem escrever nada, sem comando rodando nem na fila, ou que passa de 400 usos de ferramenta, é encerrada. Se a resposta já tinha chegado, ela vale; senão, a execução para em `failed (agent_idle)` ou `failed (agent_endless)`, com o motivo em `detalhe`, e `ovenbird resume` continua a mesma conversa. No pedido mínimo do começo, o motivo é `agent_unavailable`. O `ovenbird ticket` termina com o motivo na tela.

**O que sai.** No fim, a mudança fica em `changes.patch`, na pasta da execução, e o `status` mostra onde. Para usá-la: `git apply <arquivo>` no seu repositório. Um fluxo com prova pode também entregá-la numa branch, como está [abaixo](#receber-a-mudança-numa-branch).

## Provar a mudança

Sem prova no fluxo, quem confere o código é um script seu, como no exemplo acima. Com ela, o Ovenbird roda os casos do ticket por conta própria. O fluxo inteiro está em [examples/prova](examples/prova), e o miolo é este:

1. O `tester` escreve um programa para cada caso, antes de existir código novo. O programa faz a ação e grava em `/out/observed` o que viu.
2. Um passo `"prove": "old"` roda os programas no código antigo. O caso com `old_code: fails` precisa falhar ali, e pelo que ele observa: um import quebrado não conta como defeito.
3. O planejador e o implementador recebem os programas só para leitura.
4. Um passo `"prove": "new"` roda tudo no código novo, compara com o esperado fora da caixa, e confere se os testes do projeto pioraram.
5. O `reviewer` procura o que os casos não viram. O que ele aponta só segura a entrega se o Ovenbird consegue repetir.

```json
"prove_old": { "kind": "script", "prove": "old",
  "next": { "ready": "plan", "ready_changed": "prove", "not_reproduced": "ask_proof", "broken_proof": "write_proof", "environment": "ask_proof" } },
"prove": { "kind": "script", "prove": "new", "max_same_failure": 2,
  "next": { "passed": "review", "failed": "plan", "repeated": "ask_work", "inconclusive": "ask_unproven", "environment": "ask_unproven" } },
"ask_unproven": { "kind": "person", "accepts": "unproven", "question": "Isto ficou sem prova. Aceita assim?",
  "next": { "accept": "review", "recheck": "prove", "fix": "plan", "cancel": "cancelled" } }
```

`ovenbird check` recusa um fluxo em que dá para chegar a `delivered` sem passar pela prova ou pelo seu aceite.

**O que ficou sem prova** é um caso de tela, um que o testador não conseguiu escrever, um teste do projeto que sumiu ou uma máquina que não rodou. A execução para e pergunta, e `ovenbird answer <execução> accept` aceita tudo o que o `status` mostrou. Se o código mudar depois, a pergunta volta. O `stats` conta quantas vezes isso aconteceu.

**Os testes do projeto** vão em `checks`, no projeto. A lista é obrigatória e pode ser `[]`:

```json
"checks": [
  { "name": "testes", "command": ["node", "--test", "--test-reporter=junit", "--test-reporter-destination=/out/junit.xml"], "junit": true },
  { "name": "tipos", "command": ["npm", "run", "-s", "typecheck"] }
]
```

Com `junit`, o comando grava o relatório em `/out/junit.xml`, e a comparação é teste a teste: o que já falhava não atrapalha, e o que sumiu ou foi pulado aparece. Sem ele, só o código de saída é comparado. Eles rodam no código antigo antes do primeiro modelo, para um erro de configuração aparecer sem gastar.

Um item que já falha inteiro ali quase não mostra se algo piorou. Então a execução para uma vez, logo depois da aprovação e antes do primeiro modelo:

```
estado: failed (checks_failing)
detalhe: testes: já sai com 1 no código antigo, e não vai mostrar se algo piorou: bwrap: No permissions to create a new namespace
  a caixa não tem rede nem deixa abrir outra caixa. Se o comando não serve: ovenbird cancel p20xza, corrija checks e rode outra vez. Se a falha é esperada, ou é o que este ticket conserta: ovenbird resume p20xza
```

- **Vitest:** com `node_modules` em `readonly`, ele precisa de `--configLoader runner`: `["npx", "vitest", "run", "--configLoader", "runner", "--reporter=junit", "--outputFile=/out/junit.xml"]`.

**A evidência** fica em `evidence/`, na pasta da execução: o que cada programa imprimiu e respondeu, para cada vez que rodou.

## Seguir as regras do repositório

Todo repositório tem um jeito de trabalhar, e a mudança precisa segui-lo. Num fluxo com agente, o `check` e a aprovação mostram o que o Ovenbird achou, antes de gastar:

```
regras do repositório: AGENTS.md, .github/CONTRIBUTING.md, .github/pull_request_template.md, README.md
commits do repositório: em inglês, no formato tipo(escopo): assunto
branch da entrega: fix/keep-the-screen-of-a-session-p20xza
texto do PR: em inglês, no modelo .github/pull_request_template.md
```

**Onde ele procura,** no commit de partida (a lista mostra até 20, com os da raiz primeiro):

- `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursorrules`, `.windsurfrules` e `.clinerules`, em qualquer pasta, e tudo o que estiver em `.cursor/rules/`;
- `.github/copilot-instructions.md` e `.github/instructions/`;
- `CONTRIBUTING`, o modelo de PR e o `README`, na raiz; os dois primeiros também em `.github/` e em `docs/`.

A lista é a mesma para qualquer programa de agente. Uma regra que está em outro lugar só é vista se um destes arquivos levar a ela.

**O que acontece com elas.** Cada agente recebe a lista e lê os arquivos na cópia. O planejador diz que regras valem para a mudança, e qual não dá para seguir, com o motivo. O revisor confere. Uma regra que ele aponta como não seguida volta uma vez ao planejador, se ela está mesmo escrita onde ele diz e se sobra ao menos metade do limite. A mudança que já tinha passado na prova fica em `provada.patch`, na pasta da execução. O que continuar de fora aparece no `status`, no `entrega.md` e no PR, com quem disse e por quê.

**O que uma regra não muda:** o ticket, os limites, os arquivos protegidos, a prova e a sua aprovação. Se a própria mudança altera um arquivo de regra, vale o texto de antes, e o arquivo aparece em `Leia com atenção`.

**O que continua com você.** Quem escreve o ticket lê as regras antes, porque os campos de [`## Delivery`](docs/ticket.md#as-partes) vão como estão. E o que elas mandam rodar antes do PR vai em `checks`: o Ovenbird não roda um comando porque um arquivo do repositório mandou.

## Receber a mudança numa branch

Com um passo `deliver` no fim do fluxo, a mudança provada vira uma branch nova no seu repositório. O fluxo inteiro está em [examples/entrega](examples/entrega), e o que muda é isto:

```json
"deliver": { "kind": "script", "deliver": "branch",
  "next": { "done": "delivered", "base_changed": "prove_old", "conflict": "ask_base" } },
"ask_base": { "kind": "person", "accepts": "old_base", "question": "A base mudou, e a prova não vale para ela. Entrega na base em que a prova rodou?",
  "next": { "as_is": "deliver", "cancel": "cancelled" } }
```

**A branch** começa como as do repositório: `fix/` ou `bugfix/` num defeito, `feature/` ou `feat/` no resto, se ele já teve ao menos três assim. O nome vem do título e termina com a execução, como `fix/<título>-<execução>`. Sem esse costume, ela se chama `ovenbird/<execução>-<título>`, e o campo `branch` do ticket escolhe outro começo. Ela tem um commit só, com exatamente o que foi provado, no seu nome. A última linha dele, `Ovenbird-Run: <execução>`, diz de onde veio. O Ovenbird só cria: nunca move uma branch, não mexe na pasta aberta e não junta nada. Quem junta é você, e o `status` dá o comando.

**O ticket** ganha a seção [`## Delivery`](docs/ticket.md#as-partes), com o título, o que muda para quem usa e como conferir à mão. Você a aprova junto com os critérios, e é ela que abre a mensagem do commit e o texto.

**O relatório** é seu, e fica em `entrega.md`, na pasta da execução. Ele começa pelo que mudou e por como conferir, e logo depois diz o que ficou sem prova: o que você aceitou, o que ninguém revisou e cada aviso do `status`. `Nada` só aparece quando não há nenhum.

**O texto do PR** é outro arquivo, o `pr.md`, ao lado do relatório. É curto, sai na língua em que você escreveu `changes` e `check`, no modelo de PR do repositório, e não leva custo, modelo de IA nem nota do revisor. O que ficou sem prova está sempre nele. As caixas do modelo ficam vazias, porque só você pode marcá-las, e o `status` diz o que falta preencher.

**O que pede atenção.** O texto e o `status` marcam arquivo que mexe em dados, em login ou permissão, em atualização automática, que roda sozinho no CI ou na máquina de quem baixa, ou que é uma regra do repositório. A marca olha nomes de arquivo e algumas palavras, como `drop table`. Um arquivo com `session` ou `token` no nome só é marcado se também traz um sinal de acesso, como `cookie`, `jwt` ou `signIn`: um código de sessão que não traz nenhum passa sem marca. A falta dela não quer dizer que não há risco, e ela não impede nem libera nada.

**Se a base andou** enquanto a execução trabalhava, a mudança vai para a base nova e tudo é provado de novo ali: os casos, os testes do projeto e a revisão, que gasta mais uma chamada do modelo dela. Isso acontece até duas vezes. Na terceira, ou se há conflito, a execução pergunta. Para só receber um aviso, tire `base_changed`, `conflict` e o passo `ask_base`. A base é a branch como está no seu repositório: o Ovenbird não busca nada na rede.

**Se a base andou depois da entrega,** o `status` e o `publish` dizem quantos commits ela andou, se mexeu nos mesmos arquivos desta entrega, e se outras entregas não juntadas mudam os mesmos arquivos. É só aviso. A branch comparada é a deste computador: o que foi juntado no GitHub conta depois de atualizá-la com `git pull`. Apagar a branch de uma entrega tira os avisos dela. Logo abaixo, o aviso traz `para provar na main de hoje: ovenbird reprove <execução>`.

**`reprove` refaz a prova de uma entrega na base de hoje.** Ele junta a mudança com a base, prova de novo, chama o revisor e cria outra branch, com o nome da anterior seguido de `-2`, sem pagar de novo o plano nem a implementação. A entrega de antes continua no repositório, com a branch, os textos e a avaliação, até a nova sair. `cancel` numa nova prova volta a ela. O PR antigo continua aberto: quem o fecha é você. Se a mudança dá conflito com a base, ou a base já tem a mudança, `reprove` recusa e diz o que fazer; ele não resolve conflito.

**O PR** só existe se você pedir. Primeiro sem destino, para ver o que iria:

```
$ ovenbird publish p20xza
branch: fix/frete-gratis-a-partir-de-r-100-p20xza
título: Frete grátis a partir de R$ 100
texto da entrega: ~/.local/state/ovenbird/runs/p20xza/entrega.md
sem prova: nada
texto do PR: ~/.local/state/ovenbird/runs/p20xza/pr.md
para abrir o PR em dono/loja: ovenbird publish p20xza dono/loja
aviso: o repositório é público
```

O segundo comando envia só aquela branch, só para aquele repositório, e abre o PR com o `pr.md` no corpo. Edite o arquivo antes, se quiser: vai o que estiver nele. Enviar dispara o CI do repositório, com os segredos dele, sobre um código que talvez ninguém tenha lido: leia antes. O comando nunca força, e repeti-lo não abre outro PR.

## Ir da issue à entrega

Uma vez por projeto:

```bash
ovenbird setup ~/projetos/loja
```

Ele lê o repositório, sem rodar nada dele, e grava `~/.config/ovenbird/loja/`, com o fluxo, os modelos e o `project.json`. Confira o que ele disse, principalmente `checks`: cada item precisa terminar em 10 minutos, sem rede e sem abrir outra caixa. O `setup` não tem como saber se eles funcionam ali: a primeira execução os roda [antes do primeiro modelo dela](#provar-a-mudança), e para se já falham. O ticket já pago não se perde: só `checks` precisa mudar. Só o Node é reconhecido: nos outros, `checks` sai vazio e você o completa. Para refazer, mude o nome da pasta: ela também guarda os tickets.

Depois, para cada issue:

```
$ ovenbird ticket loja 25
lendo a issue: 0 s
teto: US$ 1,50 e 10 min
escrevendo o ticket: 1 min 2 s
conferindo o ticket: 0 s
segunda leitura: 34 s
corrigindo o ticket: 21 s
conferindo o ticket: 0 s
a segunda leitura achou um conserto errado que passaria em todos os casos:

1. trocar só o valor do exemplo
   passaria porque: nenhum caso testa 99
   o que mudou: entrou o case-3, com 99

ticket gravado em ~/.config/ovenbird/loja/tickets/25.md
caminho sugerido: curto (1 arquivo previsto, 3 casos, nenhum risco)
preparo: US$ 0,62 em 1 min 57 s
para começar: ovenbird run loja ~/.config/ovenbird/loja/tickets/25.md
```

**É o único comando que gasta antes da sua aprovação.** Um modelo lê a issue, os comentários e o código, e escreve o ticket. O Ovenbird confere, e outra conversa procura consertos errados que passariam nos casos. Os dois só leem uma cópia do projeto, e nada é escrito no GitHub. O teto fica em `ticket.limits`, no `claude.json`, e vale para cada `ovenbird ticket` que você roda: responder a uma dúvida abre outro. Se a issue deixa em aberto algo que muda o que você vai receber, ele pergunta e não grava o ticket: responda com `ovenbird ticket loja 25 "<resposta>"`. Num terminal, a etapa atual e o tempo dela aparecem numa linha que se atualiza, na saída de erro; fora de um terminal, nada disso é escrito. Se todas as vagas de agente estão ocupadas, ele [espera na fila](#várias-execuções-ao-mesmo-tempo).

Quando o projeto já faz o que a issue pede, ou a issue se resolve com uma configuração, ou contradiz uma regra ou o objetivo escrito do projeto, quem escreve pode recomendar que nada mude. Essa recomendação traz o motivo, o porquê e cada arquivo que mostrou isso. Ela não grava ticket e não toca na issue:

```
$ ovenbird ticket loja 25
teto: US$ 1,50 e 10 min
preparo: US$ 0,21 em 48 s
não recomendo esta mudança: já está resolvido
por quê: a função já devolve 0 a partir de 100
visto em src/total.mjs:4: a comparação usa >=
nenhum ticket foi gravado
para concordar: ovenbird ticket loja 25 concordo
para escrever mesmo assim: ovenbird ticket loja 25 escreva, ou ovenbird ticket loja 25 "escreva: <motivo>"
```

`concordo` não gasta nada, e você pode mudar de ideia: rodar sem resposta repete a recomendação. `escreva`, sozinho ou com um motivo depois de dois pontos, escreve o ticket, e naquela issue a recomendação não volta.

A issue pode ser um número, do `origin`; `dono/repositório#25`; ou um arquivo. Leia o ticket antes de aprovar: a issue pode ter sido escrita por qualquer um, e é a sua aprovação que vale. Se a issue, ou um comentário dela, diz que depende de outra deste repositório, o ticket sai com `- after: #24` em `## Scope`, e a tela mostra em que pé ela está.

### Escolher o caminho

Num fluxo com `approved_short` na aprovação, o Ovenbird sugere um caminho e diz por quê. Quem escolhe é você:

| Resposta | O que muda |
| --- | --- |
| `approved` | os modelos de `roles`, como sempre |
| `approved_short` | os modelos de `short`, e uma revisão só dos arquivos que a mudança tocou e de quem os chama |

Os passos são os mesmos nos dois: a aprovação, a prova no código antigo e no novo, os testes do projeto e as regras do repositório.

O curto é sugerido com até 3 arquivos previstos, fora os de teste e os de documentação, até 5 casos e nenhum risco. O tamanho só aconselha. O risco proíbe: login, permissão, dinheiro, dados ou dependência, no que o ticket declara em [`## Scope`](docs/ticket.md#as-partes), no texto dele ou nos arquivos previstos. As palavras são poucas e tomadas ao pé da letra, então há alarme falso, que só leva ao caminho completo, e há risco sem nenhuma delas. Se você sabe que há um, escreva em `risk`.

Se a mudança pronta toca um arquivo de fora da lista, ou passa de 200 linhas, a execução segue pelo completo. Testes e documentação não contam, menos uma spec em `.specs` que o ticket não previa. Documentação é o README, o CHANGELOG e os textos de `docs`, `doc` e `.specs`; um `.md` de outro lugar conta, porque pode ser a instrução de um agente. Se ela mostra um risco que o ticket não mostrava, a prova também é refeita. O `status` diz quando e por quê.

## Usar num projeto seu

O [`setup`](#ir-da-issue-à-entrega) faz os três primeiros itens. À mão, são quatro coisas, numa pasta fora do repositório do projeto:

1. **O fluxo:** copie a pasta [examples/entrega/flow](examples/entrega/flow). Ela serve como está.
2. **Os modelos e os limites:** copie [claude.json](examples/entrega/claude.json) e ajuste `limits`, que vale para cada execução. `short` troca o modelo de um papel no caminho curto, e `ticket` é de quem escreve o ticket.
3. **O projeto,** num `project.json` como [este](examples/entrega/project.json):
   - `repository`: a pasta do projeto, que precisa ser a raiz do repositório;
   - `base`: a branch de partida, como `main`. Sem ela, vale a que estiver aberta;
   - `protected`: o que o agente não pode mudar. Ponha a configuração de testes, de CI e de lint, e os testes que já existem, se ele não deve mexer neles;
   - `readonly`: as dependências já instaladas, como `node_modules`. Os comandos rodam sem rede;
   - `tools`: programas de fora de `/usr`, como um SDK em `/opt`;
   - `checks`: os testes do projeto, com `junit` se a ferramenta gravar esse relatório. O commit da entrega não passa pelos seus ganchos, como `pre-commit` e `commit-msg`, então ponha aqui o que eles conferem;
   - `review`: `true` para chamar o revisor.
4. **O ticket,** como diz [ticket.md](docs/ticket.md), com as seções `## Delivery` e `## Scope`.

Isto confere tudo sem começar nada e sem gastar:

```bash
ovenbird check project.json ticket.md
```

Com `- after: #25` em `## Scope`, `check`, `run` e a aprovação mostram em que pé está cada dependência, e uma que não existe é recusada. Um nome que a dependência ainda vai criar, como `calcularFrete` em `uses`, é aceito enquanto ela não está na branch de partida: a linha `calcularFrete ainda não existe na main; será conferido quando #25 ficar pronta` aparece depois de `depende de`, e o nome é conferido quando a espera acaba. Depois da aprovação, a execução espera por ela, sem ocupar vaga nem gastar, e segue sozinha quando ela é juntada na branch de partida (em até 10 s). `ovenbird status` mostra `waiting (dependency)` com de quem ela espera; `ovenbird resume <execução> --now` manda seguir sem esperar. Se o ticket não passa mais na base nova, a aprovação volta a pedir a sua resposta, e o `status` mostra o motivo; se ele era do repositório, e não do ticket, `change_ticket` aceita o mesmo texto depois do conserto, e o confere com a branch de partida de agora. Se outra execução de uma issue já juntada começa durante a espera, ela também passa a ser esperada. O tempo da espera aparece como `times.waiting_dependency` e fica fora do total. Juntada, aqui, é estar na branch de partida deste computador; a dependência não gera o aviso de arquivos em comum.

Uma espera que um agente aponta no meio do trabalho vale até a junção, como a do ticket. Com a base nova, o trabalho recomeça do primeiro passo depois da aprovação, sem outra aprovação: as respostas da pessoa, a aprovação e o gasto ficam, e a prova, o plano e as tentativas da base antiga deixam de valer. O código antigo fica em `changes-<versão>-espera-<n>.patch`, comparado com a base antiga. Com `--now` e a base igual, só o passo que apontou roda de novo. Quem escreve a prova, quem planeja e quem implementa podem apontar uma execução junto da pergunta; se não dá para esperar por ela, a pergunta vem a você, com o motivo. Cada um deles recebe, ao começar uma conversa, até 10 outras execuções do repositório que ainda vão trazer algo, da mais nova para a mais antiga, com nome, título, estado e arquivos, e a instrução de só apontar uma quando falta algo que ela vai entregar. As que você mandou não esperar aparecem à parte. O revisor não recebe a lista, e ela não aparece se a execução não parte de uma branch ou não cria uma.

Quando a espera só acaba com a pessoa, `ovenbird status` diz `precisa de você: <motivo>` logo abaixo da linha da dependência, e o mesmo texto sai como aviso, uma vez por motivo (de novo depois de uma queda do condutor). O que fazer em cada caso:

| `precisa de você: …` | o que fazer |
| --- | --- |
| `a execução <id> espera você` | responder a pergunta dela com `ovenbird answer <id> <resposta>` ou, se ela parou num limite, retomar com `ovenbird resume <id>` |
| `a execução <id> falhou em <passo>` | ver a falha com `ovenbird status <id>`, e retomar com `ovenbird resume <id>` |
| `você recusou a entrega de <id>` ou `nenhuma execução da #25 foi iniciada` | iniciar outra execução da mesma issue; a espera segue por ela, sem comando |
| `a execução <id> foi cancelada`, ou qualquer motivo de uma dependência citada pelo nome da execução, e não pela issue, que não vai mais ser juntada | `ovenbird resume <execução> --now`, ou cancelar e corrigir o ticket: a espera por um nome não passa para outra execução |
| `a entrega de <id> está pronta em <branch>; …` | juntar a branch na branch de partida deste repositório, ou atualizá-la se já foi juntada no GitHub; para seguir sem ela: `ovenbird resume <execução> --now` |
| `<a>, <b> e <c> esperam uma pela outra` | soltar uma das execuções do círculo com `ovenbird resume <execução> --now` |
| `não deu para conferir <item>: <motivo>` | resolver o motivo que o `status` mostra, e a conferência volta sozinha |

`check` e `run` avisam quando outra execução, ou uma entrega ainda não juntada, mexe num arquivo previsto no `## Scope` do ticket. Clones do mesmo repositório do GitHub contam como um só. É só um aviso: a execução começa do mesmo jeito. Uma execução parada ou falhada avisa até ser cancelada com `ovenbird cancel <execução>`.

Comece por um ticket pequeno e leia o código da branch. Com o Claude de verdade, o caminho até `delivered` foi visto em 2026-12-26 no exemplo da Prova e no da Entrega, que chegou até a branch, por US$ 0,31 cada um; e em 2026-12-28 em tickets do próprio Ovenbird, como a execução do [caminho curto](docs/criterios-caminho-curto.md#a-primeira-execução-pelo-caminho-curto). Os dois exemplos e a execução do caminho curto não mostraram plano refeito, prova recusada nem limite estourado. O PR e a base que anda no meio da execução só foram testados com programas de mentira.

## Várias execuções ao mesmo tempo

Cada passo espera a sua vez numa vaga. Por padrão, 3 chamadas de modelo e 2 passos de prova rodam ao mesmo tempo; os outros esperam na ordem de chegada. Para mudar, crie `~/.config/ovenbird/machine.json`, com um total de 1 a 10 para cada tipo:

```json
{ "version": 1, "slots": { "agent": 2, "proof": 1 } }
```

A vaga de agente vale para cada chamada de modelo, com os comandos que ele roda, também a de `ovenbird ticket`. O revisor a devolve antes de pedir a de prova para os seus programas. Os testes do projeto na base, a prova, e um passo de script ocupam vaga de prova. Perguntar, entregar e encerrar não ocupam nenhuma. Quem espera uma vaga não ocupa outra: duas execuções com revisor não travam uma à outra.

Aumentar um total vale para quem já espera, em até 2 s. Diminuir não interrompe quem já roda: quem espera, ou chega depois, conta o total novo. Um `machine.json` inválido faz `run`, `answer`, `resume`, `reprove` e `ticket` recusarem com o caminho e o campo, sem gravar nada; `status`, `check`, `cancel` e `review` continuam funcionando. O `status` mostra quem espera, com `running (agent_slot)` ou `running (proof_slot)`, e no detalhe a linha `esperando: vaga de agente, 2ª na fila (3 de 3 ocupadas)`. Uma execução que cai, é cancelada ou para à espera da pessoa não segura a fila. `answer` e `resume` a colocam no fim da fila.

A fila não conta no tempo dos passos, no limite de tempo dos agentes, no prazo da prova nem no teto do `ovenbird ticket`. O `status` mostra o tempo dela separado, na linha do total: `  total: 15 min 54 s, fora 4 min na fila e 41 min esperando você`; em `--json`, é `times.queued`, em segundos, ausente quando não houve fila, ou quando ela durou menos de meio segundo.

`ovenbird ticket` espera na mesma fila: mostra a posição uma vez por espera (`esperando: vaga de agente, 2ª na fila (3 de 3 ocupadas)`) e sai dela com Ctrl+C, sem chamar modelo.

## Avaliar uma entrega

`delivered` quer dizer que a fábrica terminou. Se a entrega serve, quem diz é você:

| Comando | Quando |
| --- | --- |
| `ovenbird review <execução> aceitaria [texto]` | você aceitaria sem mexer |
| `ovenbird review <execução> recusaria <motivo>` | não aceitaria |
| `ovenbird review <execução> defeito <o que aconteceu>` | aceitou, e depois achou um defeito |
| `ovenbird review <execução> caso <item> <arquivo>` | a recusa ou o defeito virou um caso novo no projeto, já com commit; o caminho parte do repositório |
| `ovenbird review <execução> sem-caso <item> <motivo>` | não cabe um caso, e por quê |
| `ovenbird review <execução> engano <número> <motivo>` | o registro foi um engano |

O número aparece ao registrar e no `status`. Nada é apagado: um engano ou um caso trocado fica em `events.jsonl`.

```
$ ovenbird stats
projeto: loja
sequência: 0 de 10, até registrar o caso de p20xza #14
entregas: 10 (7 aceitas, 1 com defeito, 1 recusada, 1 não avaliada)
defeitos depois do aceite: 1
paradas para perguntar: 3 das últimas 10 execuções; 2 das 4 anteriores
  falta um fato, acesso ou dependência que só outra pessoa tem: 2
  prove: mesma falha repetida: 1
sem avaliação: k3x9ab
sem caso:
  p20xza #14 (recusa): o botão voltou para a cor antiga
```

**A sequência** é quantas entregas você aceitou seguidas. Uma recusa ou um defeito zera, e dali em diante só contam entregas que terminaram depois dele, com o caso já registrado. Uma entrega sem avaliação no meio interrompe a conta; as mais novas, que você ainda não avaliou, só esperam. O número não dispara nada: serve para decidir, um dia, se o merge pode ser automático.

**A sequência geral** é a mesma conta com as entregas de todos os projetos juntas, na ordem em que terminaram; uma recusa ou um defeito em qualquer um a zera, até o caso ser registrado. Ela aparece no começo do `ovenbird stats` sem nome de projeto e no fim do `review`, quando há dois ou mais projetos, como `sequência geral: 4 de 10`. Ficam fora o projeto de nome `demo` e os de nome que começa por `exemplo`; cada projeto mantém a sua.

**O aceite e o que mudou depois da prova.** Ao aceitar, o Ovenbird compara a entrega com o que foi provado: junta a branch da entrega com a base de hoje e vê os arquivos que diferem, sem tocar no seu repositório e sem rede. Se algum deles não é documentação (README, CHANGELOG, e os textos `.md`, `.rst` e `.adoc` de `docs/` ou `.specs/`; um teste conta como código), o aceite fica como `com ajuste`, e a sequência para nele sem pedir caso: a próxima entrega aceita sem mexer conta 1.

```
$ ovenbird review poz120 aceitaria
avaliação gravada: aceitaria, com ajuste (#31)
comparação: difere do que foi provado: README.md, roles/writer.md, tests/c5-ticket.test.ts, tests/r5-rules.test.ts
sequência: 0 de 10, desde poz120, aceita com ajuste
```

Se não dá para comparar, o aceite conta do mesmo jeito, e o `stats` lista a entrega em `aceitas sem comparação:`. Um aceite de antes dessa comparação conta como antes, até alguém repetir `aceitaria` nele.

**Um projeto** é o nome mais a pasta do repositório. Mudar o repositório de lugar, ou chegar a ele por um link, começa outra conta.

## Onde fica cada coisa

A configuração feita pelo `setup` e os tickets moram em `~/.config/ovenbird/<projeto>/`; ao lado de cada ticket, `25.preparo.json` guarda quanto ele custou, o que você respondeu e a recomendação, se houve uma. As conversas do `ticket` ficam em `~/.local/state/ovenbird/tickets/`.

O estado de uma execução mora em `~/.local/state/ovenbird/runs/<id>/`. `events.jsonl` é o registro, e o estado é sempre calculado a partir dele. `ticket.md` é a primeira versão do ticket, e as seguintes são `ticket-2.md`, `ticket-3.md`. Numa entrega reaberta com `reprove`, `deliveries/<n>/` guarda a `entrega.md`, o `pr.md` e o `changes.patch` da entrega que foi reaberta, de número `n`. `changes-<versão>.patch` é o trabalho de uma versão do ticket que foi trocada; `changes-<versão>-espera-<n>.patch` é o código escrito antes de uma espera que um agente apontou, comparado com a base antiga, e `n` conta toda espera que acabou na execução. `waiting_on` e `wait_over` marcam o começo e o fim de uma espera.

| Arquivo | Papel |
| --- | --- |
| `src/flow.ts` | formato do fluxo e do projeto, e a conferência; funções puras |
| `src/state.ts` | estado, contagens e próximo passo a partir dos eventos; funções puras |
| `src/runtime.ts` | formato do `RuntimePlan`, papéis e saldo dos limites; funções puras |
| `src/ticket.ts` | formato do ticket e a conferência; funções puras |
| `src/short-path.ts` | sugere o caminho e diz se a mudança passou do que o ticket previa; funções puras |
| `src/setup.ts`, `src/configured.ts` | o que o `setup` deduz de um repositório, em funções puras, e quem lê, grava e acha a configuração pelo nome |
| `src/drafting.ts` | o `ticket`: chama quem escreve e quem lê, dentro do teto, e grava |
| `src/draft.ts`, `src/issue.ts` | o que os dois recebem e o arquivo que sai da resposta, em funções puras, as linhas da segunda leitura e da recomendação de não mudar nada na tela, e a leitura da issue |
| `src/progress.ts` | a linha do andamento do `ticket`: a etapa atual e o tempo dela, só num terminal |
| `src/times.ts` | o tempo de cada etapa, a partir dos eventos; funções puras |
| `src/names.ts` | procura no repositório os nomes que o ticket cita |
| `src/review.ts` | os pedidos do `review`, e se cabem na avaliação de agora; funções puras |
| `src/adjusted.ts` | compara a entrega com o que foi provado, pela branch da entrega e pela de partida, só lendo os objetos do git |
| `src/overlap.ts` | avisa que outra execução ou entrega mexe nos mesmos arquivos, e quando a prova de uma entrega ficou velha: o que é o mesmo repositório, o que já foi juntado e a lista em comum, só lendo o git |
| `src/dependency.ts` | a espera pelo `after` do `## Scope`: grava `waiting_on` e `wait_over`, confere a partida a cada 5 s, avisa `precisa de você` uma vez por motivo e atende `resume --now`; a espera que um agente aponta também, e o fim dela guarda o código antes de recomeçar |
| `src/after.ts` | o `after` do `## Scope`: de que issue ou execução o ticket depende, em que pé ela está, se já foi juntada, o que a pessoa precisa fazer (`precisa de você`) e os nomes que ainda não existem; só lendo o git e as execuções |
| `src/others.ts` | confere se dá para esperar pela execução que um agente apontou, e diz por que não (`não existe neste repositório`, `já está na main`, `foi cancelada` e outros); também lista as outras execuções para os agentes; só lendo o git e as execuções |
| `src/stats.ts` | sequência, entregas e paradas de cada projeto, e a sequência geral; funções puras |
| `src/pending.ts` | quem espera a pessoa, e em que ordem; funções puras |
| `src/figures.ts` | as contas de tempo, gasto e casos de uma execução, que o terminal e a janela usam; só lê |
| `src/board.ts` | o cartão de cada execução no quadro: a coluna, a frase, os casos, o motivo da volta, o tempo e o gasto, e o que ela espera da pessoa; os projetos; as vagas ocupadas; e o gasto de hoje; funções puras |
| `src/board-feed.ts` | lê as execuções do disco. Sem argumento, escreve o quadro numa linha JSON, uma vez; com `--follow`, fica aberto, escreve outro quadro quando algo muda e um sinal de vida a cada 5 s, até a entrada fechar, e recomeça com o motor do disco diante de um evento que não conhece; só lê |
| `src/cases.ts` | confere se um arquivo pode ser o caso novo de uma recusa ou defeito |
| `src/versions.ts` | grava e confere as versões do ticket |
| `src/cli.ts`, `src/report.ts` | comandos e o que eles imprimem |
| `src/intake.ts` | leitura, conferência e cópia do que uma execução recebe |
| `src/store.ts` | pasta da execução e leitura do estado atual |
| `src/journal.ts` | gravação e leitura de `events.jsonl` |
| `src/lock.ts` | trava da execução |
| `src/slots.ts` | vagas de agente e de prova: a fila em `~/.local/state/ovenbird/slots/` e os totais de `~/.config/ovenbird/machine.json` |
| `src/plan-limit.ts` | se o limite do plano que acabou numa execução ainda vale para as outras, em funções puras, e a leitura dos eventos delas |
| `src/process.ts` | identificar e encerrar processos |
| `src/memory.ts` | quanta memória uma caixa usa, e quanto ela pode usar |
| `src/launch.ts`, `src/watch.sh`, `src/after-crash.ts` | lançam o condutor solto do terminal e avisam se ele morrer |
| `src/conductor.ts` | executa um passo por vez até terminar ou parar |
| `src/runner.ts` | executa um script no `bwrap` e lê o veredito |
| `src/agent.ts`, `src/prompt.ts`, `src/handoff.ts` | conduz um passo de agente e escreve o que ele recebe |
| `src/planner-talk.ts` | decide se o planejador que volta continua a conversa de antes ou abre outra; função pura |
| `src/proof.ts` | as regras da prova: o que é uma prova quebrada, comparar com o esperado e juntar tudo num veredito; funções puras |
| `src/junit.ts` | lê o relatório dos testes do projeto e compara o antes com o depois; funções puras |
| `src/findings.ts` | decide se um achado do revisor bloqueia; funções puras |
| `src/prover.ts` | roda um caso, um teste do projeto ou um achado, cada um numa caixa e numa pasta limpas, e guarda a evidência |
| `src/proving.ts` | conduz os passos com `prove` |
| `src/proof-report.ts` | o que o `status` diz da prova e da revisão |
| `roles/`, `src/roles.ts` | as instruções de cada papel, e a cópia que a execução guarda |
| `src/claude.ts` | chama o Claude Code e entende o que ele responde |
| `src/sandbox.ts` | as caixas do `bwrap`: o que cada uma enxerga |
| `src/commands.ts`, `src/relay.ts` | a ferramenta de comando do agente, atendida fora da caixa dele |
| `src/worktree.ts`, `src/ending.ts` | a cópia de trabalho e a mudança que sai dela |
| `src/delivery.ts` | o que a entrega diz: o nome da branch, a mensagem do commit, o texto, o que ficou sem prova e o que pede atenção; funções puras |
| `src/reprove.ts` | confere se uma entrega pode ser provada de novo na base de hoje, e diz por que não pode |
| `src/delivering.ts`, `src/branch.ts` | conduzem o passo de entrega, criam o commit e a branch, e veem se a base andou |
| `src/delivery-report.ts` | o que o `status` diz da entrega |
| `src/habits.ts` | o jeito de um repositório: que arquivos são regra, a língua, o formato dos commits e o nome das branches; funções puras |
| `src/rules.ts` | as regras que um plano ou uma revisão citam: o trecho existe, o que volta e o que cada linha diz; funções puras |
| `src/template.ts`, `src/pull-text.ts` | leem o modelo de PR e escrevem o `pr.md` nele; funções puras |
| `src/repository.ts` | lê do commit de partida o que os três acima precisam |
| `src/habits-report.ts` | o que o `check` e a aprovação dizem do repositório, com os avisos |
| `src/publishing.ts` | o `publish`: o único lugar que envia algo, com o git e o `gh` da pessoa; o `ticket` só lê a issue por eles |
| `src/preflight.ts` | confere a máquina antes de gastar |
| `src/notify.ts` | aviso na área de trabalho |

## Limites conhecidos

- Um contêiner Docker iniciado por um passo não morre com ele. O script limpa os seus quando recebe `interrupted: true`.
- Depois de reiniciar a máquina ninguém avisa: a execução aparece como `failed (interrupted)` no `status`, e a retomada é manual.
- Um Ovenbird de antes não lê uma execução que esperou por outra: os eventos `waiting_on` e `wait_over` são novos.
- Depois de uma queda durante a espera por outra execução, o tempo até a retomada aparece como `esperando você`, e não como espera por outra.
- `run` promete responder em 2 segundos. Com 60 mil arquivos na pasta do fluxo, ele demorou de 2 a 5.
- A procura de nomes é por palavra e não entende o código: uma palavra comum pode ser achada num comentário. O `status` mostra onde achou.
- Dentro de um contêiner ou de uma caixa, `/proc/locks` pode não mostrar as travas. O `status` testa então a da execução e acerta se ela está viva, mas um passo largado por um condutor que morreu também aparece como `running`, e a conta das vagas ocupadas pode sair menor. O programa foi feito para rodar direto na máquina.

- O limite de gasto pode ser passado em uma resposta do modelo, que já estava em andamento.
- Uma versão antiga do Ovenbird não lê uma execução reaberta com `reprove`: o evento `reopened` é novo.
- O código escrito numa nova prova que a pessoa abandonou não é guardado: o `changes.patch` é o da entrega que vale. O Ovenbird também não apaga a branch dela, e o `status` mostra o comando para isso.
- Uma versão antiga do Ovenbird não lê uma execução que esperou uma vaga: os eventos `queued` e `slot_granted` são novos.
- Quem espera uma vaga não grava nada. Se o condutor cai na fila, quase todo o tempo dela aparece como `esperando você`.
- Uma queda bem no meio da renovação do login do Claude, que é rara, obriga a entrar de novo. É o mesmo que acontece numa sessão comum.
- Um arquivo que outra sessão do Claude crie ou troque em `~/.claude` enquanto um agente roda aparece para o programa dele, na caixa. As ferramentas do agente continuam sem alcançar essa pasta.
- A mudança é a que o git guardaria, com as regras de `.gitattributes` e de fim de linha do projeto. Se elas tiram o CR de um arquivo, pôr um CR nele não é mudança: a prova isolada também não o vê. E se o agente mudar essas regras, um arquivo que ele não tocou pode contar como mudado, e um protegido, como desfeito.
- Um arquivo que o agente crie dentro de um submódulo não entra na mudança, nem uma pasta vazia. A prova isolada também não os vê.
- Se a mudança mexe em `.gitattributes`, `git apply` pode deixar no disco um fim de linha diferente do que a prova leu. Depois do commit, o conteúdo é o mesmo.
- O agente pode deixar na cópia algo que o git não aceita, como um arquivo marcado com uma codificação que não é a dele. A execução para com `copy_broken`, e a cópia fica guardada. Conserte o arquivo nela e use `resume`, que confere de novo sem chamar o agente, ou `cancel`.
- O programa do agente não usa um proxy configurado nas suas variáveis de ambiente.
- Submódulos e Git LFS não são trazidos para a cópia. Se a mudança cria ou altera um arquivo que passa por um filtro do git, como o do LFS, a entrega para sem criar a branch, e o `status` diz como ficar com a mudança.
- Os filtros da sua configuração global de atributos do git (`core.attributesFile`) não são vistos: só os do projeto e os de `.git/info/attributes`.
- Um conflito com a base é procurado sem os seus programas de juntar arquivos. Um arquivo que usa um aparece como conflito, mesmo que ele o resolvesse.
- O `publish` e o `ticket` só conhecem o github.com.
- O risco de um ticket é procurado por palavras, em português e em inglês, e não entende o código. Uma pasta `admin/` marca tudo o que há nela, e uma regra de dinheiro num arquivo sem nenhuma dessas palavras passa.
- O tempo por etapa mede o relógio: a máquina suspensa no meio de um passo conta como trabalho dele.
- Dois projetos em pastas de mesmo nome não cabem no `setup`: o segundo é recusado. Renomeie a pasta da configuração do primeiro.
- Os eventos são a única fonte das medidas. Apagar a pasta de uma execução recusada apaga a recusa junto, e a sequência pode subir.
- A comparação do aceite pede o `git` 2.41 ou mais novo, e há casos que ela não alcança.
  - **O ajuste pode não aparecer:** a branch de partida sem `git fetch` desde que a entrega entrou; um "rebase and merge" do GitHub, uma `main` rebaseada, ou um avanço direto feito fora daqui com a branch rebaseada, quando nenhuma cópia dela aqui tem o ajuste igual ao que entrou (só o commit com a linha `Ovenbird-Run` é comparado); um squash com a mensagem trocada à mão, sem essa linha, quando a branch depois recebe a `main`; um segundo merge ou avanço direto da mesma branch, já apagada, quando a mensagem dele ou o reflog não trazem o nome inteiro dela; e um ajuste que está só na cópia do remoto e não entrou junto com a entrega.
  - **O trabalho dos outros pode aparecer como ajuste:** uma branch de partida sem `git fetch` recente, ou que não existe mais, quando a branch da entrega recebeu o que veio dela; um avanço direto da branch de partida que não ficou no reflog daqui, também quando a branch da entrega recebe a de partida depois; a branch de outra pessoa, feita sobre a da entrega, quando é ela que leva a entrega; uma branch da entrega que ainda tem um commit da de partida, ou de um colega, que depois foi refeito com um rebase; e uma posta na de partida, depois de a entrega entrar, por um `git reset` que não cita o nome dela, ou apagada e criada de novo. Um ajuste que ficou de fora aparece se outro PR o trouxer logo depois da entrega, e num arquivo binário basta que o commit seguinte mude o mesmo arquivo.
  - **Não dá para comparar:** um squash sem a linha e sem a branch; e um avanço direto feito fora daqui até o commit provado, com mais commits depois dele e a branch já apagada.
- `caso` confere que o arquivo mudou, e não que ele prova o defeito.
- A língua sai de palavras comuns, e só há duas: português e inglês. Num repositório em outra língua, o texto fixo do PR sai na do ticket ou, sem ela, em português.
- O encaixe no modelo de PR é por título igual a um da lista do Ovenbird. O que não tem lugar vai no fim, fora do modelo. Num modelo que o Ovenbird não consegue ler até o fim, o texto vai inteiro antes dele. Se o próprio modelo já esconde o fim dele na página, com um HTML mal fechado, ele pode esconder também o nosso texto: vale abrir o `pr.md` antes do `publish`.
- Quem diz se uma regra foi seguida é um modelo, e ele erra. O que o Ovenbird garante é que o trecho citado existe, e que uma regra apontada como não seguida aparece.
- Um caso de `level: screen` ainda não tem quem o execute: a execução pergunta se você o aceita sem prova.
- A prova mostra que o código responde o esperado naqueles casos. Um código que só copia o esperado passa por ela: quem procura isso é o revisor, e ele erra.
- O relatório JUnit do Node não diz que um gancho `after` de um grupo falhou. Se o projeto já tinha um teste vermelho, essa piora não aparece.
- Testes com o mesmo nome no mesmo arquivo só são distinguidos pela posição. Se algum já falha, ou se mais algum é pulado, uma mudança neles pode parar a execução para perguntar, e um teste vermelho do Node que tem outros dentro para sempre. E se um é apagado e outro entra ou volta a rodar no lugar dele, a troca não aparece. Nomes diferentes resolvem.
- O código do agente roda no mesmo processo do programa que o observa, e poderia gravar em `/out/observed` no lugar dele. O que a prova garante é que ele não muda o esperado, nem quem compara.
- Um `## Scope` é uma previsão. O aviso de outra execução lê a branch que está neste computador: depois de juntar no GitHub, é preciso atualizá-la com `git pull`. Uma entrega ajustada e juntada com squash, sem a linha `Ovenbird-Run`, continua a avisar até a branch ser apagada ou a entrega recusada. De outro clone cujos objetos não estão aqui, só essa linha diz que a entrega já entrou neste. Com um git anterior ao 2.41, não se vê se juntar de novo mudaria algo. Os avisos do `status` e do `publish` sobre a base e as outras entregas têm os mesmos limites: num clone que não foi atualizado, eles continuam nas entregas já juntadas no GitHub, até o `git pull` ou até a branch ser apagada.
- Uma versão antiga do Ovenbird não lê uma execução já avaliada, nem uma que entregou numa branch ou que traz regras do repositório.

## A janela

Um aplicativo, em `app/`, mostra as execuções de todos os projetos num quadro de seis colunas, conforme a etapa de cada uma, ou só as de um projeto. Ele só lê, e acompanha sozinho: o que muda numa execução aparece em até 2 s. Como instalar e abrir está em [app/README.md](app/README.md).

## Marca

O logo, as cores e as letras estão em [marca.md](docs/marca.md).

## Créditos

O método `delivery-test`, usado aqui para provar as entregas, é do Saíde.

## Licença

[MIT](LICENSE).
