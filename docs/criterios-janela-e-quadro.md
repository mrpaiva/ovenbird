# Os critérios da janela e do quadro

Este arquivo cobre só a primeira parte da issue #94, o leitor do quadro, de [.specs/features/janela-e-quadro/plan.md](../.specs/features/janela-e-quadro/plan.md): o critério 3 e o que o 18 pede do leitor. O resto da fatia não está construído.

## Leitor do quadro

Resultado de 2026-12-30, com Node 24.18.0, num Linux de caixa sem internet. Os arquivos de teste que rodaram foram `tests/board.test.ts` (36 testes), `tests/board-feed.test.ts` (18) e `tests/deadlines.test.ts` (4): 58 testes, todos passaram. A suíte inteira fica para o CI.

Não rodaram aqui `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`: usam o Claude Code instalado e abrem outra caixa, o que a caixa dos comandos não permite. Precisam rodar no computador antes do merge.

Os oito casos da prova em `.ovenbird/` também passaram: a saída de cada um bate com o esperado do ticket.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 3 | o quadro é uma linha JSON com a forma do ticket, cada execução cai na coluna do passo atual, e o leitor só lê | passou | 27 em `board.test.ts` e 12 em `board-feed.test.ts`, com "quadro, critério 3:" no nome: por exemplo "quadro, critério 3: sem execução, o leitor escreve uma linha JSON com as listas vazias, e sai com 0" e "quadro, critério 3: a coluna de testes do projeto diz o mesmo que needsBaseline, em execuções vivas no plan não começado" |
| 7 | a execução que não pode ser lida fica em `you` e não esconde as outras; sem título, o identificador; sem projeto, `projeto desconhecido` | passou | 9 em `board.test.ts` e 4 em `board-feed.test.ts`: por exemplo "quadro, critério 7: um events.jsonl ilegível fica em you, com o título e o projeto dela, e as outras aparecem" |
| 18 | o leitor não cria, não muda e não apaga nada em `.local` nem `.config` | passou | 2 em `board-feed.test.ts`: "quadro, critério 18: com execuções vivas, sem condutor e um arquivo em .config, nada em .local nem .config muda" e "quadro, critério 18: num mundo sem as pastas do Ovenbird, o leitor não as cria" |

O critério 18 só entra aqui na parte do leitor: as outras partes da fatia não foram construídas.

### O que falta

- Segunda parte: a ordem dos cartões, as entregas antigas e o pé do quadro.
- Terceira parte: a espera que precisa da pessoa, sem ser uma pergunta.
- Issue #99: acompanhar mudanças, com o leitor aberto enquanto a entrada estiver aberta. Hoje ele escreve uma vez e sai.

### O que não deu para testar

- O uso com execuções de verdade num computador com o Ovenbird em uso: `node src/board-feed.ts < /dev/null` deve mostrar um cartão por execução que não foi cancelada.
- A coluna de uma execução em andamento comparada com o passo que `ovenbird status` mostra. Os testes só comparam com o passo que o próprio estado da execução diz.
- `tests/a3-claude.test.ts` e `tests/a7-tickets.test.ts`, como dito acima.
