# Uso

| Comando | O que faz |
| --- | --- |
| `ovenbird setup <repositório>` | grava a configuração do projeto, uma vez, e diz o que conferir nela |
| `ovenbird ticket <projeto> <issue> [texto]` | transforma uma issue em ticket conferido, ou recomenda que nada mude; gasta, até o limite que mostra antes, se houver um |
| `ovenbird check <fluxo.json>` | imprime `válido`, ou um erro por linha |
| `ovenbird check <projeto> <ticket.md>` | o mesmo, para projeto, fluxo e ticket, sem começar nada |
| `ovenbird run <projeto> <ticket.md>` | começa e imprime o identificador da execução; os avisos e o limite que vale saem na saída de erro |
| `ovenbird status [execução] [--json]` | lista todas, ou detalha uma, com o tempo de cada etapa |
| `ovenbird pending [--json]` | mostra, de todos os projetos, tudo o que espera você, com o mais urgente primeiro; só lê |
| `ovenbird answer <execução> <resposta> [texto] [--seen <n>] [--said <palavras>]` | responde à pergunta pendente |
| `ovenbird resume <execução> [--now] [--seen <n>] [--said <palavras>]` | retoma uma execução `failed`, ou parada num limite, e nesse caso libera mais um limite igual; com `--now`, manda seguir sem esperar pelas dependências do ticket, e também pela que um agente apontou |
| `ovenbird cancel <execução>` | encerra uma execução que não terminou; numa entrega reaberta, volta à entrega de antes |
| `ovenbird reprove <execução>` | prova de novo uma entrega cuja base andou, na base de hoje; a entrega de antes continua até a nova sair |
| `ovenbird review <execução> <avaliação> ... [--seen <n>] [--said <palavras>]` | registra o que você achou de uma entrega; as avaliações estão em [Avaliar uma entrega](entrega.md#avaliar-uma-entrega) |
| `ovenbird publish <execução> [<dono/repositório>] [--into <branch>]` | envia a branch da entrega ao GitHub e abre o PR; sem o repositório, só mostra o que iria e para onde |
| `ovenbird stats [projeto] [--json]` | mostra as medidas de um projeto, ou de todos, com a sequência geral |
| `ovenbird wave check <onda.json>` | confere o arquivo de uma onda, a spec dela, o fluxo que o projeto escolhe para as ondas, o ticket de cada issue, o que já foi entregue na branch de partida e as branches que ocupam o nome da onda, e mostra a ordem das issues, ou um erro por linha; não gasta nem grava nada |
| `ovenbird wave status [onda]` | mostra as ondas que começaram, ou em que pé está cada issue de uma, pelo nome ou pelo identificador; só lê |

`<projeto>` é o nome que o `setup` deu, ou o caminho de um `projeto.json`. Saída 0: feito. Saída 1: recusado, com o motivo no stderr; no `ticket`, também quando sobra uma dúvida ou uma recomendação de não mudar nada. Saída 2: argumentos errados.

Com `--seen <n>`, depois da execução, `answer`, `review` e `resume` só valem se o último evento dela ainda é o `n`; senão, saem com 1, sem gravar nada. O número vem de `seen`, no `ovenbird status <execução> --json` e em cada item do `ovenbird pending --json`; o `status <execução> --json` traz também, em `dir`, o caminho inteiro da pasta da execução.

O mesmo `status <execução> --json` explica uma parada com três campos, que só aparecem quando valem. `halt` diz por que o agente parou (`reason` e `text`) e o que ele já tentou (`tried`); sem um motivo da lista, traz só `tried`. `leads_to` diz, para cada resposta de `options`, o passo ou o fim a que ela leva no fluxo, sem contar o desvio por visitas esgotadas. `releases` diz quanto um `resume` libera numa parada por limite de gasto (`usd`) ou de tempo (`minutes`), o mesmo valor do `pending --json`.

Com `--said <palavras>`, junto com `--seen`, quem responde pela pessoa, com o sim dela numa conversa, guarda no evento o que ela disse. As palavras vão entre aspas, num argumento só, com até 2000 caracteres. Ficam só em `events.jsonl`: aos agentes vai só o texto da resposta. O `ovenbird status <execução>` mostra essas palavras, e em que resposta vieram; no `--json`, elas estão em `conversations`, inteiras. São o relato de quem rodou o comando, e nada confere se a pessoa disse isso mesmo. Não vale com `resume --now`, porque quem grava o fim da espera é o condutor, e não este comando.

Dentro de uma caixa que encerra tudo ao fechar, como a do `bwrap` ou a do sandbox do Claude Code, `pending`, e um `answer` ou `resume` que foi aceito, escrevem uma vez na saída de erro: `aviso: este comando roda numa caixa que encerra tudo ao fechar; uma execução continuada daqui para no meio. Rode num terminal comum`. A saída comum, o código de saída e o que é gravado não mudam. Uma recusa não traz o aviso, e nem `reprove` nem os outros comandos. O `ovenbird pending --json` diz `"boxed":true` nessa caixa. A caixa é reconhecida pelo processo 1, que é o `bwrap`, ou pela variável `SANDBOX_RUNTIME=1`; se não dá para saber, o Ovenbird supõe que não há caixa. Não há opção nem variável para desligar o aviso: para não ter uma execução parada no meio, rode o comando num terminal comum.

## O arquivo da onda

`ovenbird wave check <onda.json>` lê a lista de issues que a pessoa aprova de uma vez, e a spec dela. O arquivo é assim:

```json
{"version":1,"name":"paralelo-3","project":"loja","spec":"docs/spec.md","issues":[
  {"issue":"#47","criteria":[3,2],"after":["#46"],"allows":["dados","login ou permissão"],"ticket":"47.md"},
  {"issue":"#46","criteria":[1],"ticket":"46.md"}]}
```

| Campo | O que quer dizer |
| --- | --- |
| `version` | `1`, o formato do arquivo |
| `name` | o nome da onda: letras minúsculas sem acento, números e hífen |
| `project` | o nome que o `setup` deu, ou o caminho do `projeto.json`; um caminho tem `/` ou termina em `.json`, e parte da pasta do arquivo da onda |
| `spec` | a spec, como caminho dentro do repositório; ela é lida do commit de partida do projeto, e precisa estar aprovada |
| `issues` | a lista, com ao menos uma issue |
| `issue` | o número da issue, como `"#46"` |
| `criteria` | os critérios da spec que a issue cobre: inteiros a partir de 1, sem repetir |
| `after` | opcional: as issues que precisam andar antes desta; uma que não está na lista conta só se o Ovenbird já a entregou e a entrega está na branch de partida |
| `allows` | opcional: o que a issue libera; só `dados`, `login ou permissão`, `dinheiro`, `dependência`, `roda sozinho`, `atualização automática` e `regra do repositório` |
| `ticket` | o arquivo do ticket da issue; o caminho parte da pasta do arquivo da onda, ou é absoluto, e cada issue tem o seu arquivo |

A spec está aprovada com uma linha `**Approved**: AAAA-MM-DD - user: "…"` antes do primeiro título de nível 2, com uma data que existe no calendário. O que está num comentário HTML, aprovação ou critério, não conta. Um comentário aberto no meio de um parágrafo, que não fecha nele, é texto, como na página.

O projeto precisa de `"wave": {"flow": "onda/flow.json"}`, com o caminho a partir da pasta do `project.json`. O fluxo precisa passar em `ovenbird check <fluxo.json>` e ter um passo que aprova o ticket e um que entrega numa branch. Os erros saem juntos, na ordem: lista, projeto, branches da onda, fluxo da onda, spec e tickets.

Uma issue de `after` que não está na lista conta como pronta quando o Ovenbird a entregou e a entrega já está na branch de partida; a linha sai com ` (já na main)` depois do número, com o nome da branch de partida. Uma issue feita sem o Ovenbird não é reconhecida como entregue: tire-a de `after`. Uma issue que não está na lista nem na partida sai com a situação dela; se não dá para saber se foi entregue, sai com o motivo. Uma branch `onda`, ou `onda/<nome>` ou uma dentro de `onda/<nome>/`, no repositório, impede a onda: o comando aponta a que existe. As branches do remoto não contam.

Cada ticket é conferido como `ovenbird check <projeto> <ticket>` faz, com o fluxo da onda, menos a máquina, o login, `tools` e `checks`, que dependem da hora de começar. Os tickets só são lidos quando o projeto e o fluxo da onda servem, e saem na ordem do arquivo. Um erro sai com a issue antes.

O `after` de `## Scope` só pode pedir o que a onda já garante, direta ou indiretamente: uma issue que não está em `after` na onda é recusada, e também `dono/repositório#N` e o nome de uma execução. Com uma issue repetida na lista, essa comparação espera o conserto da lista. Um nome que o ticket usa, que ainda não existe na branch de partida, não é erro quando a issue espera outra da onda: sai como aviso, com saída 0, e diz quando vai ser conferido. Havendo um erro em qualquer parte, os avisos não saem.

A máquina e o login só são conferidos ao começar. Nenhuma branch é criada nem reservada por `wave check`, e `wave start` ainda não existe.

## Ver uma onda

`ovenbird wave status` lê só os eventos de cada onda, em `~/.local/state/ovenbird/waves/<id>/`, e não gasta nem grava nada. Sem argumento, mostra uma linha por onda, da mais nova para a mais antiga. Com o nome ou o identificador de uma, mostra uma linha por issue, na ordem do arquivo:

```
onda n (abc123): running
projeto loja, na branch onda/n, a partir de main
1. #46: joined, pela execução aaaaaa
2. #47, depois de #46: running, na execução bbbbbb
3. #48, depois de #46 e #47: waiting
4. #49: aside, pela execução cccccc: o ticket se contradiz
```

- `waiting`: ainda não começou. `blocked`: espera uma issue de `after` que ficou de lado ou está bloqueada.
- `running`: a execução anda. `joined`: a execução entrou na branch da onda. `aside`: a issue ficou de lado, com o motivo.
- No cabeçalho, `running`, `finished` ou `cancelled`; `failed (interrupted)` quando a onda anda mas ninguém a conduz.
- O identificador vale antes do nome: se o nome é de mais de uma onda, o comando pede o identificador.

Nenhum comando cria uma onda ainda: ela só aparece quando o `wave start`, que vem depois, grava os eventos. `--json` também vem depois, e até lá sai com 2.

## Uma execução que é da onda

Uma execução que é de uma onda só anda pela onda. `answer`, `resume` (também com `--now`), `cancel`, `reprove` e `publish` (com e sem destino) saem com 1 e dizem `esta execução é da onda n; use ovenbird wave`, sem gravar nem enviar nada. A recusa vem antes da máquina, de `--seen` e do estado. `review` e `stats` valem como nas outras execuções.

`ovenbird status <execução>` mostra `onda: n, parte 46` logo depois de `estado:`, e o `--json` traz `wave`, com `id`, `name` e `part`. Fora da onda, nem a linha nem o campo aparecem. Nenhum comando cria uma execução assim ainda.
