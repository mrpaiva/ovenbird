# `publish` mostra o convite do git para abrir um PR que ele mesmo abre

**Kind**: defect

## Problem

Ao receber uma branch nova, o GitHub responde com um convite para abrir um PR:

```
remote: Create a pull request for 'fix/x' on GitHub by visiting:
remote:      https://github.com/dono/loja/pull/new/fix/x
```

O `ovenbird publish` repassa essa resposta e, logo depois, abre o PR ele mesmo. Quem lê pode achar que falta abrir à mão. Issue #23, vista na execução `9qwzjr`.

O dono do projeto decidiu: o convite continua na tela, e o `publish` avisa que o PR já foi aberto.

## Criteria

### S1: A pessoa sabe que o PR já foi aberto (P1)

**Acceptance Criteria**

1. WHEN o `publish` abre o PR THEN the system SHALL terminar a saída com duas linhas: o aviso `o PR já foi aberto pelo Ovenbird; ignore o convite do GitHub para abrir outro` e, por último, o link, no formato de hoje
2. IF o `publish` não abriu um PR nesta chamada, porque o envio foi recusado, o `gh` falhou ou o PR já existia, THEN the system SHALL não mostrar o aviso

### S2: O resto da saída não muda (P1)

**Acceptance Criteria**

3. The system SHALL continuar mostrando tudo o que o git, os ganchos da pessoa e o GitHub dizem no envio, com o convite inteiro
4. The system SHALL escrever o aviso na saída de erro, onde o convite já aparece, e deixar a saída normal como é hoje

## Decisões

- O aviso vale também quando a branch já tinha sido enviada numa chamada anterior e só o PR faltava: o convite apareceu naquela vez.
- Um PR que já existia pode estar fechado, e por isso não leva o aviso. O `publish` só mostra o link, como hoje.
- O texto do link, `PR: <endereço>`, não muda.
- `send`, em `src/publishing.ts`, continua entregando a saída do git direto à tela, sem ler, guardar nem filtrar. Um gancho que faz uma pergunta aparece na hora.
- Fora daqui: o `publish` sem destino, o `status` e o `pr.md`.

## Como provar

- Os casos chamam o comando `ovenbird publish` de verdade, por `src/cli.ts`, sobre uma execução já entregue. A caixa da prova não abre outra caixa, então a pasta da execução é escrita à mão, em `~/.local/state/ovenbird/runs/` de uma pasta pessoal temporária.
- O GitHub é um repositório vazio numa pasta, alcançado com `insteadOf`, e o gancho `post-receive` dele escreve o convite. O git põe o `remote:` sozinho. O `gh` é o de `tests/fake-gh.mjs`.
- Menos no case-7, a saída normal e a de erro vão para o mesmo arquivo, na ordem em que saem.
- Em todos os casos a execução é `abc123`, a branch é `fix/frete-gratis-abc123` e o destino é `dono/loja`. Espaços repetidos contam como um, e os do fim da linha não contam.
- Contar o aviso é contar as linhas com `já foi aberto` ou `ignore o convite`.

## Cases

### case-1

- criterion: 1
- level: command
- action: rodar `ovenbird publish abc123 dono/loja`, com o GitHub mandando o convite, e gravar as duas últimas linhas da saída
- expected: duas linhas, nesta ordem: `o PR já foi aberto pelo Ovenbird; ignore o convite do GitHub para abrir outro` e `PR: https://github.com/dono/loja/pull/7`
- uses: none
- old_code: fails

### case-2

- criterion: 1
- level: command
- action: o mesmo do case-1, com a branch já no GitHub, no commit da entrega, e nenhum PR
- expected: duas linhas, nesta ordem: `o PR já foi aberto pelo Ovenbird; ignore o convite do GitHub para abrir outro` e `PR: https://github.com/dono/loja/pull/7`
- uses: none
- old_code: fails

### case-3

- criterion: 3
- level: command
- action: pôr no repositório um gancho `pre-push` que escreve uma linha, fazer o GitHub mandar o convite, com `Dono/Loja` no endereço, e mais uma mensagem, publicar, e gravar essas quatro linhas
- expected: quatro linhas, nesta ordem: `gancho: testes passaram`, `remote: Create a pull request for 'fix/frete-gratis-abc123' on GitHub by visiting:`, `remote: https://github.com/Dono/Loja/pull/new/fix/frete-gratis-abc123` e `remote: GitHub found 2 vulnerabilities`
- uses: none

### case-4

- criterion: 2
- level: command
- action: o mesmo do case-1, com o `gh` falhando ao criar o PR com `HTTP 502: Bad Gateway`; gravar quantas vezes o aviso aparece e a última linha da saída
- expected: duas linhas, nesta ordem: `0` e `para tentar de novo: ovenbird publish abc123 dono/loja`
- uses: none

### case-5

- criterion: 2
- level: command
- action: publicar quando a branch já está no GitHub e já tem o PR 3; gravar quantas vezes o aviso aparece e a última linha da saída
- expected: duas linhas, nesta ordem: `0` e `PR: https://github.com/dono/loja/pull/3`
- uses: none

### case-6

- criterion: 2
- level: command
- action: fazer o GitHub recusar a branch com uma mensagem, publicar, e gravar o código de saída, quantas vezes o aviso aparece, a mensagem e a última linha da saída
- expected: quatro linhas, nesta ordem: `saída 1`, `0`, `remote: error: GH013: Repository rule violations found` e `o git não enviou a branch a dono/loja; o motivo está acima, e nenhum PR foi aberto`
- uses: none

### case-7

- criterion: 4
- level: command
- action: o mesmo do case-1, com a saída normal num arquivo só dela; gravar quantas vezes o aviso aparece nesse arquivo e a última linha dele
- expected: duas linhas, nesta ordem: `0` e `PR: https://github.com/dono/loja/pull/7`
- uses: none

## O que entra no repositório

- O conserto, em `src/`, e um teste em `tests/` para cada critério, com o número dele no nome.
- Os testes de `tests/d7-publish.test.ts` continuam passando sem mudança. Eles abrem uma caixa e não rodam dentro da prova: quem confere a entrega roda `npm run typecheck && npm test` fora dela.
- É uma correção, e não uma fatia: este ticket, depois de aprovado, é a spec. Não há tabela de critérios nem README a mudar.
- `changes` e `check` estão em inglês porque vão na mensagem do commit. O `pr.md` pode ser traduzido antes do `publish`.

## Delivery

- title: fix(publish): say the pull request is already open after GitHub's invitation
- changes: When `ovenbird publish` opens a pull request, it now says so right before the link, and tells you to ignore GitHub's "Create a pull request for ... by visiting ...". Everything git, your hooks and GitHub say still appears as before.
  Closes #23
  Closes #27
- check: publish a delivery to a repository on GitHub. The output ends with `o PR já foi aberto pelo Ovenbird; ignore o convite do GitHub para abrir outro` and, on the last line, `PR: ` and the link.
  Run the same command again: only the link appears, without the notice.
- branch: fix/publish-invitation
