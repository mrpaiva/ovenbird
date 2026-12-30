# Como escrever um ticket

O ticket é o `plan.md` que o [tlc-spec-lean](https://github.com/tech-leads-club/agent-skills) escreve, com algumas partes a mais: a linha `**Kind**`, a seção `## Cases` e, quando preciso, as seções `## Names`, `## Delivery` e `## Scope`. A pessoa aprova tudo de uma vez, e dali em diante os passos trabalham com aquele texto.

O `ovenbird ticket` [escreve um a partir de uma issue](../README.md#ir-da-issue-à-entrega). Para escrever à mão, em conversa com o TLC, passe este arquivo a ele e confira até sair `válido`:

```bash
ovenbird check projeto.json ticket.md
```

## Um exemplo inteiro

O repositório deste exemplo tem o arquivo `src/color.ts`. O nome `formatColor` ainda não existe, e por isso o ticket o define.

````markdown
# A cor do botão some no tema escuro

**Kind**: defect

## Problem

No tema escuro o botão fica da cor do fundo. Texto livre: aqui cabe tudo o que o TLC escreve.

## Criteria

### S1: O botão aparece no tema escuro (P1)

**Acceptance Criteria**

1. WHEN o tema é escuro THEN the system SHALL desenhar o botão com a cor `#0af`
2. The system SHALL manter a cor do botão no tema claro
   - tema claro → `#036`

## Cases

### case-1

- criterion: 1
- level: command
- action: rodar `npm run theme -- dark`
- expected: a saída contém `button: #0af`
- uses: none
- old_code: fails

### case-2

- criterion: 2
- level: command
- action: chamar `formatColor` com o tema claro
- expected: devolve `#036`
- uses: formatColor, src/color.ts

## Names

- formatColor: função exportada em `src/color.ts`; recebe o tema e devolve a cor em hexadecimal

## Delivery

- title: O botão volta a aparecer no tema escuro
- changes: Quem usa o tema escuro passa a ver o botão, em azul. No tema claro nada muda.
- check: ligue o tema escuro e abra a tela inicial: o botão aparece em azul.
  Volte ao tema claro: ele continua como era.

## Scope

- files: src/color.ts, tests/color.test.ts
- risk: none
````

## As partes

**`**Kind**`** vem antes da primeira seção e é `feature` ou `defect`. Um defeito precisa de ao menos um caso com `old_code: fails`, que falhe no código antigo.

**`## Criteria`** traz os critérios numerados, como o TLC já os escreve. O número pode ter uma letra, como `4a.`.

- A continuação de um critério vem recuada, e nunca começa com outro número.
- Subtítulo, rótulo em negrito e parágrafo separado por linha em branco valem como contexto.
- Uma linha que parece um critério e não segue o formato é um erro, com o número dela. Nada é ignorado em silêncio.

**`## Cases`** é o roteiro. Todo critério precisa de ao menos um caso, e cada caso prova um só critério. O caso começa em `### <identificador>` e traz um campo por linha:

| Campo | Valor |
| --- | --- |
| `criterion` | o número de um critério |
| `level` | `command`, `api` ou `screen`; use o mais barato que prove o critério |
| `action` | o que fazer |
| `expected` | o que precisa ser observado. Termos como "corretamente" e "como esperado" são recusados fora de crases. O valor exato vai entre crases |
| `uses` | nomes internos de que o caso depende, separados por vírgula: função, tipo ou caminho de arquivo; ou `none` |
| `old_code` | opcional; só `fails`: o caso precisa falhar no código antigo |

**As crases** têm um papel quando o fluxo [prova a mudança](../README.md#provar-a-mudança):

- No `expected`, o valor entre crases é comparado com o que a prova vai exigir. Se os dois não batem, ou se não há crases, o `status` avisa, para você conferir.
- Se o defeito é um erro que aparece na tela, como `TypeError: x is not a function`, copie o texto dele entre crases no caso ou no critério. Sem isso, a resposta parece um programa que chama algo que não existe, e a prova é dada como quebrada.

Um caso com `old_code: fails` não pode citar em `uses` um nome que só vai existir depois: no código antigo ele falharia por isso, e não pelo defeito.

**`## Names`** define os nomes que ainda não existem, um por linha: `- <nome>: <o que é>`. Um nome citado em `uses` precisa estar aqui ou no último commit do repositório do projeto. Se ele não deveria ser combinado de antemão, troque o caso por algo público, como um comando ou uma tela.

Enquanto o ticket tem em `after` uma dependência que ainda não está na branch de partida, um nome citado em `uses` pode ainda não existir: ele é conferido quando a espera acaba. O `check`, o `run` e o `ovenbird status` da aprovação dizem isso.

A busca no repositório é por palavra inteira, fora dos arquivos `.md`: uma palavra comum pode ser achada num comentário. O `ovenbird status` mostra onde cada nome foi achado, para você conferir antes de aprovar.

**`## Delivery`** só é lida, e é obrigatória, num fluxo que [entrega numa branch](../README.md#receber-a-mudança-numa-branch). É o que vai na mensagem do commit e no começo do texto da entrega, e você a aprova junto com o resto. São três campos, mais um que pode faltar, e a continuação de cada um vem recuada:

| Campo | Valor |
| --- | --- |
| `title` | o assunto do commit e do PR, numa linha de até 100 letras |
| `changes` | o que muda para quem usa, sem jargão, em até mil letras |
| `check` | como conferir à mão, em até duas mil letras |
| `branch` | opcional: o começo do nome da branch, como `feature/1234-exportar`; a execução entra no fim. Até 100 letras sem acento, números, ponto, traço, sublinhado e barra. Sem ele, o nome segue o [costume do repositório](../README.md#seguir-as-regras-do-repositório) |

**As regras do repositório valem para estes campos.** Eles vão para o repositório como estão, e o Ovenbird não os reescreve. Antes de escrevê-los, leia os arquivos que `ovenbird check` mostra em `regras do repositório`: a língua do commit e do PR, o formato do título e o nome da branch saem de lá. O `check` avisa quando o título foge do formato ou da língua dos últimos commits, mas é só um aviso, porque um costume não é uma regra.

O texto do PR sai destes campos, num arquivo à parte, o `pr.md`, que você pode editar antes do `ovenbird publish`. Se a mudança mexe em login ou permissão, diga isso em `changes`: a marca que o Ovenbird põe sozinho depende de nomes e de algumas palavras, e um código de sessão ou de token sem nenhum sinal de acesso passa sem ela.

O que as regras mandam rodar antes do PR, como um lint, não vai no ticket: vai em `checks`, no projeto.

A seção vai para o PR como você a escreveu: um `@nome` avisa a pessoa, e um `Closes #12` fecha a issue. Por isso um caminho da sua máquina é recusado, e um comentário aberto com `<!--` e não fechado também, porque ele esconderia o resto do texto.

**`## Scope`** só é conferida num fluxo que oferece o [caminho curto](../README.md#escolher-o-caminho). Sem ela, a execução vai pelo completo. Em qualquer fluxo que aprova o ticket, `files` também serve para o `check` e o `run` avisarem de outra execução ou entrega que mexe nos mesmos arquivos. Sem a seção, ou com ela errada, o aviso diz que não dá para saber.

| Campo | Valor |
| --- | --- |
| `files` | os arquivos que a mudança deve tocar, separados por vírgula, com o caminho a partir da raiz do repositório, inclusive os que ainda não existem e os de teste |
| `risk` | `none`, ou uma lista de `login`, `permission`, `money`, `data` e `dependency` |
| `after` | opcional: de que este trabalho depende, separado por vírgulas. Cada item é uma issue deste repositório, `#25` ou `dono/repo#25`, ou o nome de uma execução |

`after` é conferido em qualquer fluxo, também no que não aprova o ticket. Uma issue é a execução mais nova, não cancelada, cujo ticket se chama `25.md` ou `25-2.md`; um ticket com outro nome se aponta pelo nome da execução. Depois da aprovação, a execução espera pela dependência, sem ocupar vaga, e segue sozinha quando ela é juntada na branch de partida. `check`, `run` e a aprovação mostram em que pé ela está. Uma execução de um fluxo sem aprovação não guarda o nome do ticket: aponte-a pelo nome.

Os arquivos não são um limite: se a mudança toca outro, ela segue pelo caminho completo. Na dúvida sobre o risco, declare: ele só escolhe o caminho.

## O que não é lido

O resto do arquivo é texto livre e chega aos passos como está. A aprovação mostra `## Problem` inteiro e diz o nome das outras seções, que estão só no arquivo. A linha `**Approved**` do TLC não aprova nada aqui: quem aprova é `ovenbird answer <execução> approved`. O `spec.md` do `tlc-spec-driven`, com critérios em `## User Stories`, não é aceito.
