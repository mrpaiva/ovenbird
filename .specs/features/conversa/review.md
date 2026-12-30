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

# Revisão da S6 da Conversa

Revisão da S6 (critérios 22 e 23, issue #70), feita por quem não escreveu o código, sobre `1f287e6`.

**Veredito: pronto. Nenhum defeito de código.**

## Conferido

- Execuções montadas à mão, com `src/after-crash.ts` e um `notify-send` falso, e `ovenbird pending --json` na mesma pasta: toda execução cujo aviso leva o final aparece na lista.
- Perguntas de 451, 452, 453 e 600 letras saem com 499, 500, 500 e 500 caracteres, com o final inteiro.
- 9 dos 12 testes novos falham no código antigo. Os outros 3 fixam o que não devia mudar.
- Das 13 sabotagens em `src/notify.ts`, 11 foram pegas por `notice-ending` e `s4-person`. As outras duas são o primeiro item abaixo.

## Achados

| # | Gravidade | Critério | O que acontecia | Correção |
| --- | --- | --- | --- | --- |
| 1 | baixa | 22 e 23 | `docs/criterios-conversa.md`, `docs/design.md` e a spec da Entrega diziam o estado de antes. | os três, e o aviso `precisa de você` na spec da Conversa |

## Observações sem mudança

- Nenhum desses dois arquivos de teste cobre o escape de `<` e `>`, nem uma quebra de linha no meio do motivo.
- Quando o corte cai logo depois de um espaço, sai um espaço antes do `;`.
- Um corte pode partir um emoji ao meio, como antes.
- Um detalhe de falha vazio sai `(exit):; veja com ovenbird pending`. Só visto com um evento escrito à mão.
