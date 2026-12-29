verified_sha: 804533942258892d6ee7dc32b2398dfbb0b60480
fix_pass_sha: f8f2d8ca172af96bea3a18c154ea737d54dceada

# Revisão da S1 da Conversa

Revisão da S1 (critérios 1 a 6), feita por quem não escreveu o código. As outras partes da fatia ainda não foram construídas.

**Veredito: pronto depois de dois acertos nos testes.**

## Conferido

- Os 9 casos do ticket, com scripts próprios, sobre o mesmo `src/`.
- Uma execução com fluxo apagado, limites inválidos, ticket alterado ou repositório sumido não derruba a lista.
- O comando não grava nada na pasta de estado.

## Achados

| # | Gravidade | Critério | O que acontecia | Correção |
| --- | --- | --- | --- | --- |
| 1 | média | 5 | `1 item espera você` não tinha teste no projeto. | `com um item só, a primeira linha é "1 item espera você"` |
| 2 | média | 5 | A conferência de ESC nunca falhava, porque nenhum texto dela tinha ESC. | `um texto de fora com ESC e quebra de linha sai sem ESC e numa linha só` |

Os dois foram corrigidos nos testes, sem mudar `src/`. Cada teste novo falhou quando o código foi estragado de propósito: um com o texto do singular trocado, o outro com um corte que deixa passar ESC e quebra de linha.

## Observações sem mudança

- Um título acima de 200 caracteres já sai cortado, como no `status`.
- Um limite de tempo com fração sai com ponto.
- O teste da trava espera 300 ms fixos.
