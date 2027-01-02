# Usar o Ovenbird num projeto

Do `setup` e da issue até a primeira execução.

## Ir da issue à entrega

Uma vez por projeto:

```bash
ovenbird setup ~/projetos/loja
```

Ele lê o repositório, sem rodar nada dele, e grava `~/.config/ovenbird/loja/`, com o fluxo, os modelos e o `project.json`. Ele não grava limite de gasto nem de tempo, e diz como pôr um. Um projeto configurado antes disso tem `limits` e `ticket.limits` gravados no `claude.json`, e continua parando neles até a pessoa apagar os campos. Confira o que ele disse, principalmente `checks`: cada item precisa terminar em 10 minutos, sem rede e sem abrir outra caixa. O `setup` não tem como saber se eles funcionam ali: a primeira execução os roda [antes do primeiro modelo dela](prova.md#provar-a-mudança), e para se já falham. O ticket já pago não se perde: só `checks` precisa mudar. Só o Node é reconhecido: nos outros, `checks` sai vazio e você o completa. Para refazer, mude o nome da pasta: ela também guarda os tickets.

Depois, para cada issue:

```
$ ovenbird ticket loja 25
lendo a issue: 0 s
limite: nenhum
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

**É o único comando que gasta antes da sua aprovação.** Um modelo lê a issue, os comentários e o código, e escreve o ticket. O Ovenbird confere, e outra conversa procura consertos errados que passariam nos casos. Os dois só leem uma cópia do projeto, e nada é escrito no GitHub. Os limites de gasto e de tempo ficam em `ticket.limits`, no `claude.json`, e os dois são opcionais. Um projeto novo não tem nenhum: para pôr um, acrescente `ticket.limits` no `claude.json`, com `usd`, `minutes` ou os dois; para tirar, apague o campo. Ele mostra o que vale na linha `limite:`, e isso vale para cada `ovenbird ticket` que você roda: responder a uma dúvida abre outro. Se a issue deixa em aberto algo que muda o que você vai receber, ele pergunta e não grava o ticket: responda com `ovenbird ticket loja 25 "<resposta>"`. Num terminal, a etapa atual e o tempo dela aparecem numa linha que se atualiza, na saída de erro; fora de um terminal, nada disso é escrito. Se todas as vagas de agente estão ocupadas, ele [espera na fila](execucoes.md#várias-execuções-ao-mesmo-tempo).

Quando o projeto já faz o que a issue pede, ou a issue se resolve com uma configuração, ou contradiz uma regra ou o objetivo escrito do projeto, quem escreve pode recomendar que nada mude. Essa recomendação traz o motivo, o porquê e cada arquivo que mostrou isso. Ela não grava ticket e não toca na issue:

```
$ ovenbird ticket loja 25
limite: nenhum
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

O curto é sugerido com até 3 arquivos previstos, fora os de teste e os de documentação, até 5 casos e nenhum risco. O tamanho só aconselha. O risco proíbe: login, permissão, dinheiro, dados ou dependência, no que o ticket declara em [`## Scope`](ticket.md#as-partes), no texto dele ou nos arquivos previstos. As palavras são poucas e tomadas ao pé da letra, então há alarme falso, que só leva ao caminho completo, e há risco sem nenhuma delas. Se você sabe que há um, escreva em `risk`.

Se a mudança pronta toca um arquivo de fora da lista, ou passa de 200 linhas, a execução segue pelo completo. Testes e documentação não contam, menos uma spec em `.specs` que o ticket não previa. Documentação é o README, o CHANGELOG e os textos de `docs`, `doc` e `.specs`; um `.md` de outro lugar conta, porque pode ser a instrução de um agente. Se ela mostra um risco que o ticket não mostrava, a prova também é refeita. O `status` diz quando e por quê.

## Usar num projeto seu

O [`setup`](#ir-da-issue-à-entrega) faz os três primeiros itens. À mão, são quatro coisas, numa pasta fora do repositório do projeto:

1. **O fluxo:** copie a pasta [examples/entrega/flow](../examples/entrega/flow). Ela serve como está.
2. **Os modelos e os limites:** copie [claude.json](../examples/entrega/claude.json) e ajuste os modelos. O exemplo não traz limite: para pôr um, acrescente o campo `limits` ao lado de `roles`, como `"limits": { "usd": 5, "minutes": 45 }`, com `usd`, `minutes` ou os dois; cada um vale sozinho, e uma execução sem limite não para por custo nem por tempo. `short` troca o modelo de um papel no caminho curto, e `ticket` é de quem escreve o ticket, com os limites próprios em `ticket.limits`, também opcionais. O `implementer` pode também [escrever com o opencode](fluxo.md#escrever-com-o-opencode).
3. **O projeto,** num `project.json` como [este](../examples/entrega/project.json):
   - `repository`: a pasta do projeto, que precisa ser a raiz do repositório;
   - `base`: a branch de partida, como `main`. Sem ela, vale a que estiver aberta;
   - `protected`: o que o agente não pode mudar. Ponha a configuração de testes, de CI e de lint, e os testes que já existem, se ele não deve mexer neles;
   - `readonly`: as dependências já instaladas, como `node_modules`. Os comandos rodam sem rede;
   - `tools`: programas de fora de `/usr`, como um SDK em `/opt`;
   - `checks`: os testes do projeto, com `junit` se a ferramenta gravar esse relatório. O commit da entrega não passa pelos seus ganchos, como `pre-commit` e `commit-msg`, então ponha aqui o que eles conferem;
   - `review`: `true` para chamar o revisor.
4. **O ticket,** como diz [ticket.md](ticket.md), com as seções `## Delivery` e `## Scope`.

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

Comece por um ticket pequeno e leia o código da branch. Com o Claude de verdade, o caminho até `delivered` foi visto em 2026-12-26 no exemplo da Prova e no da Entrega, que chegou até a branch, por US$ 0,31 cada um; e em 2026-12-28 em tickets do próprio Ovenbird, como a execução do [caminho curto](criterios-caminho-curto.md#a-primeira-execução-pelo-caminho-curto). Os dois exemplos e a execução do caminho curto não mostraram plano refeito, prova recusada nem limite estourado. O PR e a base que anda no meio da execução só foram testados com programas de mentira.
