# Teste do Agente com o Claude de verdade

Os testes do repositório nunca chamam um modelo. Este roteiro é o que falta: o login dentro da caixa, os modelos seguindo o contrato e o isolamento na sua máquina. Até 2026-12-26 ele só tinha rodado com uma API de mentira, numa máquina na nuvem.

**Quanto gasta:** no máximo cerca de US$ 1 a preço de API, somando duas execuções de até US$ 0,45. Sai do limite do seu plano, e não é cobrado à parte. Se créditos pagos começarem a ser usados, a execução para.

## Como rodar

Precisa de Node 24, `git`, `bwrap` e do Claude Code com o login feito. Na pasta do Ovenbird:

```bash
./examples/agente/testar.sh
```

O roteiro confere a máquina, pede um Enter e faz duas execuções do mesmo ticket, que corrige um defeito de uma linha:

1. a primeira vai direto até o fim;
2. na segunda, o condutor é morto com `kill -9` no meio do implementador e a execução é retomada.

Deixe uma sessão comum do Claude Code aberta enquanto isso, e mande uma mensagem nela no fim.

## O que esperar

- As duas execuções terminam em `delivered`.
- `frete(100) antes da mudança: 15; depois: 0`, duas vezes. É o defeito do ticket no commit de partida e o conserto aplicado de `changes.patch`.
- `login do Claude: continua valendo`, e a sua sessão comum responde.
- `TUDO CERTO` na última linha.

Se o `status` mostrar `decisões do agente`, são escolhas pequenas que um dos modelos fez sozinho. Vale ler se foram mesmo pequenas.

## Se parar

| O que aparece | O que é |
| --- | --- |
| `a caixa ... não isola` | o Ubuntu não deixou o `bwrap` criar o isolamento; nada foi gasto |
| `não há login do plano` | falta `claude auth login`; nada foi gasto |
| `waiting`, com `motivo:` | um dos modelos tinha uma dúvida; o teste não passou, e o motivo e o que ele tentou estão no `status` |
| `invalid_verdict` | um dos modelos respondeu fora do contrato; o `status` diz o que faltou |
| `agent_unavailable` | um dos modelos não respondeu; o `status` traz a mensagem |
| `agent_idle` | um dos modelos ficou 15 minutos sem dar sinal em duas chamadas seguidas do mesmo passo; a segunda parou a execução, e `ovenbird resume` tenta de novo, numa conversa nova |
| `agent_endless` | um dos modelos passou de 400 usos de ferramenta em duas chamadas seguidas do mesmo passo; a segunda parou a execução, e `ovenbird resume` tenta de novo, numa conversa nova |
| `cost_limit` | o modelo precisou de mais que US$ 0,45; o teste não passou, mas o limite funcionou |
| `usage_limit` | o limite do plano acabou; o `status` diz quando volta |

Guarde a saída inteira e a pasta da execução, em `~/.local/state/ovenbird/runs/`. Ela não tem o login.

Para repetir, apague `~/ovenbird-teste-agente` antes.
