<p align="center">
  <img src="docs/imagens/capa.webp" alt="Ovenbird: do ticket aprovado à branch provada" width="100%">
</p>

<p align="center">
  <a href="https://github.com/mrpaiva/ovenbird/actions/workflows/ci.yml"><img src="https://github.com/mrpaiva/ovenbird/actions/workflows/ci.yml/badge.svg?branch=main" alt="Situação do CI na main"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licen%C3%A7a-MIT-6D4AD5" alt="Licença MIT"></a>
  <img src="https://img.shields.io/badge/Node-24%2B-2A1B66" alt="Node 24 ou mais novo">
</p>

# Ovenbird

O Ovenbird leva um ticket que você aprovou até uma branch com a mudança feita e provada, e para quando precisa de uma decisão sua. Você inicia, fecha o terminal e volta depois: encontra o trabalho terminado ou uma pergunta esperando, com tudo registrado.

<p align="center">
  <img src="docs/imagens/quadro.webp" alt="A janela do Ovenbird, com execuções de exemplo em seis colunas: Na fila, Prova, Código, Conferência, Sua vez e Entregue" width="100%">
</p>

<p align="center"><em>A janela, com execuções de exemplo. Por enquanto ela só mostra: os comandos são dados no terminal.</em></p>

## Como funciona

1. **Você aprova o ticket.** Ele diz o problema, os critérios e os casos que provam a mudança.
2. **A prova vem antes do código.** Um agente escreve um programa para cada caso, e os casos do defeito precisam falhar no código de hoje.
3. **Agentes isolados fazem a mudança.** Um planeja e outro escreve, numa cópia do projeto, sem ver a sua pasta pessoal nem o repositório de verdade.
4. **O Ovenbird confere.** Ele roda os casos e os testes do projeto no código novo, e um revisor procura o que os casos não viram.
5. **Você recebe uma branch.** O texto dela diz o que mudou e o que ficou sem prova. O PR só é aberto se você pedir, e o merge é sempre seu.

## Instalar

Precisa de Linux, Node 24, `git`, `flock`, `bubblewrap` e do Claude Code com o login feito. A lista completa está em [instalacao.md](docs/instalacao.md).

```bash
git clone https://github.com/mrpaiva/ovenbird.git
cd ovenbird
npm link
```

## Um exemplo

Uma vez por projeto, grave a configuração e confira o que ela diz:

```bash
ovenbird setup ~/projetos/loja
```

Depois, para cada issue:

```bash
ovenbird ticket loja 25                                    # escreve o ticket; gasta até o teto que mostra
ovenbird run loja ~/.config/ovenbird/loja/tickets/25.md    # começa, e imprime o identificador da execução
ovenbird status p20xza                                     # mostra os critérios e os casos para você ler
ovenbird answer p20xza approved                            # aprova, e o trabalho segue sozinho
```

Os agentes usam o seu plano do Claude Code, com um limite de gasto e de tempo por execução. O passo a passo está em [Usar o Ovenbird num projeto](docs/projeto.md).

## Situação

É um projeto pessoal, em construção, e só roda no Linux. O que já funciona, e o que já rodou com o Claude de verdade, está em [O que está pronto](docs/situacao.md). Leia também os [limites conhecidos](docs/limites.md).

## Documentação

O [índice](docs/README.md) leva a tudo. Para começar:

- [Usar o Ovenbird num projeto](docs/projeto.md)
- [Todos os comandos](docs/comandos.md)
- [Como a mudança é provada](docs/prova.md)
- [A janela](app/README.md)
- [Por que ele é assim](docs/design.md)

Quer relatar um defeito ou mudar o código? Veja [CONTRIBUTING.md](CONTRIBUTING.md).

## Créditos

O método `delivery-test`, usado aqui para provar as entregas, é do Saíde.

## Licença

[MIT](LICENSE).
