verified_sha: b3a9b0f

# Revisão da Onda

## Issue 114, parte 1: encerrar a chamada parada ou sem fim

Feita em 2026-12-30 por quem não escreveu o código. **Veredito: nenhum defeito.** Os quatro critérios do ticket passam, com os quatro casos dele e com scripts próprios.

**Conferido além dos testes**
- Com o Claude Code de verdade (2.1.358) e uma API de mentira: a API que não responde termina em `agent_idle`, com o gasto gravado; dois comandos mais longos que o prazo não encerram a chamada; a conversa retomada recomeça a contagem.
- Um programa que ignora o pedido de saída morre em cerca de 10 s, com os filhos, e solta a trava e a vaga.
- Os 13 testes novos passaram em 5 rodadas com os 4 núcleos ocupados.

**Consertos errados:** de 14, os testes pegaram 9.

| O que escapava | Situação |
| --- | --- |
| tirar `activeAt` da chamada em `src/agent.ts` | corrigido: `runClaude` o exige, e o `npm run typecheck` recusa |
| contar um pedaço sem fim de linha como sinal de vida | corrigido: teste novo |
| não marcar o fim do último comando | corrigido: o teste de `activeAt` confere a hora |
| dar um prazo enorme para matar um programa surdo que parou | na issue dos achados |
| contar só o comando rodando, e não a fila | equivale: quem espera está sempre atrás de um que roda |

Também foram acertados um comentário fora do lugar em `readOutcome`, a tabela "Se parar" de `docs/teste-agente.md` e o motivo do teste que passa de 5 s.
