<p align="center">
  <img src="docs/imagens/capa.webp" alt="Ovenbird: constrói, prova e entrega" width="100%">
</p>

<p align="center">
  <a href="https://github.com/mrpaiva/ovenbird/actions/workflows/ci.yml"><img src="https://github.com/mrpaiva/ovenbird/actions/workflows/ci.yml/badge.svg?branch=main" alt="Situação do CI na main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-6D4AD5" alt="Licença MIT"></a>
  <img src="https://img.shields.io/badge/Node-24%2B-2A1B66" alt="Node 24 ou mais novo">
</p>

# Ovenbird

O Ovenbird põe agentes de IA para fazer a mudança que você pediu, prova que ela funciona e entrega uma branch pronta para você ler. Se falta uma decisão sua, ele para e pergunta. Você inicia, fecha o terminal e volta depois: encontra o trabalho terminado ou uma pergunta esperando, com tudo registrado.

<p align="center">
  <img src="docs/imagens/quadro.webp" alt="A janela do Ovenbird, com execuções de exemplo em seis colunas: Na fila, Prova, Código, Conferência, Sua vez e Entregue" width="100%">
</p>

<p align="center"><em>A janela do Ovenbird, com execuções de exemplo.</em></p>

## O fluxo

```mermaid
flowchart TB
  subgraph antes [Antes de existir código novo]
    direction LR
    ticket([Ticket]) --> approve{{Você aprova}}
    approve --> write_proof[Escrever a prova]
    write_proof --> prove_old[Provar o código de hoje]
  end
  subgraph depois [A mudança]
    direction LR
    plan[Planejar] --> implement[Implementar]
    implement --> prove[Provar a mudança]
    prove --> review[Revisar]
    review --> deliver[Entregar a branch]
    prove -. um caso falhou .-> plan
    review -. achou um defeito .-> plan
  end
  antes --> depois
  classDef voce fill:#FF2A85,stroke:#FF2A85,color:#0D0B1E
  classDef passo fill:#2A1B66,stroke:#6D4AD5,color:#F0F4FF
  classDef parte fill:none,stroke:#6D4AD5
  class antes,depois parte
  class approve voce
  class write_proof,prove_old,plan,implement,prove,review,deliver passo
```

| Passo | O que acontece | Coluna no quadro |
| --- | --- | --- |
| `approve` | você lê o ticket e aprova. A execução só trabalha depois disso | Sua vez |
| `write_proof` | um agente escreve um programa para cada caso, antes de existir código novo | Prova |
| `prove_old` | os programas rodam no código de hoje. O caso do defeito precisa falhar ali | Prova |
| `plan` | um agente lê o código e escreve o plano | Código |
| `implement` | outro agente faz a mudança, numa cópia do projeto | Código |
| `prove` | os casos e os testes do projeto rodam no código novo | Conferência |
| `review` | um revisor procura o que os casos não viram | Conferência |
| `deliver` | a mudança vira uma branch nova no seu repositório | Conferência |

- **O processo é um arquivo.** Este é o de [examples/entrega](examples/entrega/flow/flow.json), que o `setup` copia para o seu projeto. Dá para [escrever o seu](docs/fluxo.md).
- **Errar tem limite.** Depois de poucas tentativas, ou se a mesma falha se repete, ele para e chama você.
- **Os agentes trabalham isolados.** Eles não veem a sua pasta pessoal nem o repositório de verdade, e os comandos que rodam ficam sem rede.
- **O merge é seu.** O Ovenbird não junta nada, e só abre um PR se você pedir.

## O ticket

O ticket diz o problema, os critérios e os casos que provam a mudança. O `ovenbird ticket` escreve um a partir de uma issue, e você o lê antes de aprovar:

```markdown
# Compra de exatamente R$ 100 paga frete

**Kind**: defect

## Problem

A loja anuncia frete grátis a partir de R$ 100, mas quem compra exatamente isso ainda paga R$ 15.

## Criteria

### S1: Frete grátis a partir de R$ 100 (P1)

**Acceptance Criteria**

1. WHEN a compra é de R$ 100 ou mais THEN the system SHALL cobrar frete `0`
2. WHEN a compra é menor que R$ 100 THEN the system SHALL cobrar frete `15`

## Cases

### case-1

- criterion: 1
- level: api
- action: chamar `frete(100)`
- expected: devolve `0`
- uses: frete
- old_code: fails

### case-2

- criterion: 2
- level: api
- action: chamar `frete(99.99)`
- expected: devolve `15`
- uses: frete

## Delivery

- title: Frete grátis a partir de R$ 100
- changes: Quem compra exatamente R$ 100 deixa de pagar os R$ 15 de frete. Nada muda nas compras menores.
- check: abra o carrinho com R$ 100, e o frete aparece como `R$ 0,00`. Com R$ 99,99, continua `R$ 15,00`.

## Scope

- files: src/frete.js
- risk: money
```

- **Cada critério tem ao menos um caso,** com o valor exato que se espera. Termos como "corretamente" são recusados.
- **`old_code: fails`** diz que o caso precisa falhar no código de hoje. É assim que se sabe que ele pega o defeito.
- **`Scope`** diz os arquivos previstos e o risco. Um ticket pequeno e sem risco pode ir pelo [caminho curto](docs/projeto.md#escolher-o-caminho), com modelos mais rápidos.

O formato inteiro está em [ticket.md](docs/ticket.md).

## O que você recebe

No fim, a mudança está numa branch, com um relatório que diz o que foi provado e o que ficou sem prova. Este é um trecho do relatório do ticket acima:

```markdown
## O que ficou sem prova

Nada: os 2 casos do ticket passaram, e nenhum teste do projeto piorou.

## O que foi provado

- `` chamar `frete(100)` `` (case-1, critério 1): esperado `0`; antes veio `15`, agora passa
- `` chamar `frete(99.99)` `` (case-2, critério 2): esperado `15`; antes já passava, agora passa
- testes do projeto, `testes`: `nenhum piorou`
- revisão: nenhum defeito confirmado
```

Você lê a branch e diz se [aceitaria a entrega](docs/entrega.md#avaliar-uma-entrega). O Ovenbird conta quantas aceitou seguidas.

## As telas

### Na janela

A janela junta as execuções de todos os projetos e acompanha sozinha o que muda. Nela você lê tudo, aprova os tickets, responde às perguntas, retoma o que parou e cancela o que não quer mais.

<img src="docs/imagens/cartoes.webp" alt="Dois pedaços do quadro. Em Conferência, um cartão mostra que a primeira tentativa voltou: esperado 4,5, veio 4,1. Em Sua vez, três cartões mostram a pergunta, há quanto tempo ela espera e o botão que abre o painel" width="457">

O cartão diz por que a última tentativa voltou e quanto tempo e dinheiro a execução já levou. Em **Sua vez**, ele mostra a pergunta que espera você.

<img src="docs/imagens/painel.webp" alt="O painel de uma execução sobre o quadro. À esquerda, o resumo e os passos, com a seta da tentativa que voltou: esperado 4,5, veio 4,1. À direita, a tabela com o que cada caso tem que dar, o que dá hoje e o que deu na primeira tentativa" width="100%">

Um clique num cartão abre o painel da execução: o que foi pedido, em que passo ela está, por que voltou e o que cada prova viu, caso a caso.

<img src="docs/imagens/aprovar.webp" alt="O painel de um ticket que espera aprovação: a tabela com quatro casos e o que cada um tem que dar, o que fica de fora e a caixa Sua vez, com a pergunta Aprova estes 4 casos?, o botão Aprovar e começar e o botão Ler o ticket de novo" width="100%">

Quando um ticket espera o seu sim, o painel mostra o que cada caso tem que dar, e o botão **Aprovar e começar** fica logo abaixo. Para mudar o ticket, edite o arquivo e clique em **Ler o ticket de novo**. Depois do sim, a execução segue mesmo com a janela fechada.

<img src="docs/imagens/responder.webp" alt="O painel de uma execução com uma pergunta: o que o agente disse, a tabela dos casos e a caixa Sua vez, com as respostas Continuar, Provar de novo, Escrever a prova de novo e Mudar o ticket, e o campo Ou escreva do seu jeito" width="100%">

Se um agente para com uma dúvida, o painel mostra o que ele disse, por que parou e as respostas possíveis. Você escolhe uma, ou escreve com as suas palavras, e o texto chega a quem vai continuar.

<img src="docs/imagens/retomar.webp" alt="O painel de uma execução que parou no limite de tempo: 30 min de 30 min de trabalho, US$ 1,12 de US$ 2,00 de gasto, a tabela dos casos e a caixa Sua vez, com o botão Retomar com mais 30 min" width="100%">

Se o tempo ou o gasto acaba, ou se a execução cai, o painel mostra o que houve e quanto já foi usado. O botão diz o que libera, e retomar libera só isso.

<img src="docs/imagens/cancelar.webp" alt="A confirmação Cancelar esta execução?, sobre o painel: o que sai do quadro, o que fica guardado, quanto já foi gasto e os botões Voltar e Cancelar a execução" width="100%">

Cancelar pede uma confirmação, que diz o que sai do quadro, o que fica guardado e quanto já foi gasto. Uma execução que ainda está rodando se cancela no terminal, com `ovenbird cancel`.

<img src="docs/imagens/projeto.webp" alt="O quadro no tema claro, só com as execuções do projeto loja" width="100%">

Um clique num projeto mostra só o que é dele. A janela segue o tema claro ou escuro do sistema. Como instalar e abrir está em [app/README.md](app/README.md).

### No terminal

O `ovenbird pending` junta, de todos os projetos, o que espera você:

```text
$ ovenbird pending
1 item espera você

p20xza  aprovação  há 5 min  loja: Compra de exatamente R$ 100 paga frete
  Aprova o ticket e o roteiro?
  respostas: approved, change_ticket, cancel
  veja: ovenbird status p20xza
```

O `ovenbird status` mostra o que você está aprovando, caso a caso, e como responder. Este é o fim da tela:

```text
critério 1: WHEN a compra é de R$ 100 ou mais THEN the system SHALL cobrar frete `0`
  case-1 (api)
    ação: chamar `frete(100)`
    esperado: devolve `0`
    usa: frete (src/frete.js:1)
    código antigo: precisa falhar

critério 2: WHEN a compra é menor que R$ 100 THEN the system SHALL cobrar frete `15`
  case-2 (api)
    ação: chamar `frete(99.99)`
    esperado: devolve `15`
    usa: frete (src/frete.js:1)

pergunta: Aprova o ticket e o roteiro?
passo anterior: (nenhum)
respostas possíveis: approved, change_ticket, cancel
para responder: ovenbird answer p20xza <resposta> [texto]
para mudar o ticket: edite ~/.config/ovenbird/loja/tickets/25.md e rode ovenbird answer p20xza change_ticket
```

## O que já funciona

| Recurso | O que faz |
| --- | --- |
| [Várias execuções](docs/execucoes.md) | rodam ao mesmo tempo, com vagas e uma fila |
| [Regras do repositório](docs/regras.md) | os agentes leem o `AGENTS.md`, o `CLAUDE.md` e o `CONTRIBUTING` do projeto, e a revisão confere se a mudança os segue |
| [Limites](docs/fluxo.md#passos-de-agente) | cada execução pode ter um teto de gasto, um de tempo dos agentes, os dois ou nenhum. Ao chegar num deles, ela para e chama você |
| [Dois caminhos](docs/projeto.md#escolher-o-caminho) | o completo, e um curto para mudança pequena e sem risco |
| [Base que andou](docs/entrega.md#receber-a-mudança-numa-branch) | se a `main` muda no meio do trabalho, a mudança vai para a base nova e é provada de novo. Se há conflito, ela pergunta |
| [Retomada](docs/comandos.md) | uma execução que falhou, ou parou num limite, continua com `ovenbird resume` |
| [Conversa](docs/conversa.md) | um agente, na sessão que você já usa, mostra o que espera você e responde depois do seu sim. Testada em parte com o Claude Code |
| [Medidas](docs/entrega.md#avaliar-uma-entrega) | `ovenbird stats` mostra as entregas aceitas, as recusadas e a sequência de aceites |

Nem tudo isso já rodou com o Claude de verdade. [O que está pronto](docs/situacao.md) diz, por parte do projeto, o que rodou e o que falta ver.

## Instalar

Precisa de Linux, Node 24, `git`, `flock`, `bubblewrap` e do Claude Code com o login feito. Para ler issues do GitHub e abrir o PR, também do `gh`, com o login feito. A lista completa está em [instalacao.md](docs/instalacao.md).

```bash
git clone https://github.com/mrpaiva/ovenbird.git
cd ovenbird
npm link
```

## Usar

Uma vez por projeto, grave a configuração e confira o que ela diz:

```bash
ovenbird setup ~/projetos/loja
```

Depois, para cada issue, peça o ticket. É o único comando que gasta antes da sua aprovação, e ele mostra antes o limite que vale:

```bash
ovenbird ticket loja 25
```

Leia o ticket, comece a execução e aprove. O `run` imprime o identificador dela:

```bash
ovenbird run loja ~/.config/ovenbird/loja/tickets/25.md
ovenbird status p20xza
ovenbird answer p20xza approved
```

Daí em diante o trabalho segue sozinho, e `ovenbird pending` mostra tudo o que espera você. Os agentes usam o seu plano do Claude Code. Os limites de gasto e de tempo por execução são opcionais: sem `limits`, ela não para por custo nem por tempo. O passo a passo está em [Usar o Ovenbird num projeto](docs/projeto.md).

## Situação

É um projeto pessoal, em construção, e só roda no Linux. Leia os [limites conhecidos](docs/limites.md).

## Documentação

O [índice](docs/README.md) leva a tudo. Para começar:

- [Usar o Ovenbird num projeto](docs/projeto.md)
- [Todos os comandos](docs/comandos.md)
- [Como a mudança é provada](docs/prova.md)
- [Por que ele é assim](docs/design.md)

Quer relatar um defeito ou mudar o código? Veja [CONTRIBUTING.md](CONTRIBUTING.md).

## Créditos

O método `delivery-test`, usado aqui para provar as entregas, é do Saíde.

## Licença

[MIT](LICENSE).
