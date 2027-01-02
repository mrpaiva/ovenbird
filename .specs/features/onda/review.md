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

## Issue 114, parte 3: os limites de uma execução são opcionais

Revisado: `125d07b`, da execução `h2ki5g`, sobre `9fe38b5`, em 2027-01-01, já com a `main` em `280a693`. Foi o primeiro ticket real em que o opencode escreveu o código, com o DeepSeek V4.1 Flash gratuito. **Veredito: nenhum defeito em `src/`.**

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 1 | passa | Sem `limits`, só um ou os dois; um `claude.json` de hoje vale como antes |
| 2 | passa | Cada recusa tem o texto do ticket, e sai antes de gastar; `ticket.limits` continua obrigatório |
| 3 | passa | Lido cada lugar por onde o saldo passa: o infinito não chega a um JSON nem a um `setTimeout` |
| 4 | passa | Para no que chega primeiro, e `resume` libera só aquele |
| 5 | passa | A linha `limite:` é a última da saída de erro do `run`, e o `check` não a mostra |
| 6 | passa | `status`, `pending` e o quadro mostram só o limite que existe |

**Consertos errados:** de 30, os testes pegaram 28. Os outros dois trocam o valor de um limite que não existe em `hasRoom`, e dão o mesmo resultado: o saldo ali já é infinito.

### Achados

- **Acertado.** Nenhum teste juntava uma execução sem limite e o opencode escrevendo. Agora um junta, com um lembrete no meio.
- **Acertado.** A tabela de critérios dizia que onze testes não rodaram. Eles rodaram fora da caixa e passaram.
- **Acertado.** Um teste dizia critério 3 e prova o 6, e faltavam os 45 minutos exatos. O teste dos dois limites levava mais de 8 s e virou dois.
- **Acertado.** A conta do pior caso, na spec, usava um plano de US$ 2,84. O mais caro já visto é 3,68.

## Issue 114, parte 2: tentar de novo sozinho

Revisado: `060f414`, da execução `u4i9v6`, sobre `8a984e8`, em 2027-01-01, por quem não escreveu o código. **Veredito: os quatro critérios passam, e os oito casos do ticket também.** Três defeitos pequenos, que não aparecem numa execução nova com o fluxo de exemplo.

**Conferido além dos testes**
- 1.200 registros sorteados sem travada: estado e tempos iguais aos do código antigo em cada ponto.
- 3.000 registros com 19.557 travadas, contra um modelo à parte da regra: visita, visita extra, conta, `tree` e destino iguais.
- Com processo, o testador e o revisor que travam: pasta refeita, aviso, conversa nova, e os defeitos confirmados vistos de novo antes do modelo.

### Achados

- **Corrigido.** Num registro antigo, retomado depois da primeira travada, as horas paradas contavam como tempo do passo.
- **Corrigido.** Num fluxo em que `exhausted` leva ao revisor, a travada dele apagava o motivo do limite da pergunta seguinte.
- **Aceito e escrito** em `docs/criterios-onda.md`. Num registro antigo, a travada e a continuação contam duas visitas, e uma resposta pode não bastar; e as horas até um cancelamento contam no passo.
- **Corrigido.** O teste do planejador que travou falhava por um roteiro sem fala.
- **Fica como está.** Se o objeto da `tree` guardada some do git, o implementador para em `copy_broken`, como já acontecia numa visita interrompida.

**Consertos errados:** de 12, os testes pegaram 9. Os outros três ganharam teste: o ticket novo que não apaga a `tree`, o limite depois do `resume` e a recusa de antes na conversa nova. As correções têm mais quatro, e todos caem.

As correções depois da revisão foram conferidas por testes e sabotagens, e não por outra leitura.

## Issue 114, parte 4: os limites de `ovenbird ticket` são opcionais

Revisado: `9f1adf2`, da execução `5e96o3`, sobre `a960b8a`, em 2027-01-01, por quem não escreveu o código, que é do DeepSeek V4.1 Flash gratuito, pelo opencode. **Veredito: os três critérios passam, sem defeito.**

- **Processo:** 16 situações de `ovenbird ticket`, com nenhum limite, um, os dois e cada valor recusado. A linha `limite:`, o orçamento de cada chamada e a parada em cada limite são os do ticket.
- **`Infinity`:** não chega a um JSON, à tela, ao que os agentes recebem nem a um `setTimeout`.
- **Consertos errados da lista do projeto:** `curto-5a` e `curto-5b` ainda derrubam o teste que citam.
- **Outros sete:** quatro caem. Tirar a conferência do tempo antes da chamada ganhou teste na junção. Ficam sem teste um limite escondido de 10 minutos, que só apareceria esperando mais que isso, e o tempo que não desconta a chamada anterior, que já faltava antes.

**Acertado na junção:** a tabela de critérios dizia que faltava rodar os testes de processo, e `docs/situacao.md` só falava dos limites de uma execução. `docs/design.md` mudou fora do Scope do ticket, e o texto está certo.

## Issue 114, parte 5: o `setup` e os exemplos não gravam limite

Revisado: `4bf52d5`, da execução `cwocan`, sobre `90aaa7e`, em 2027-01-01, por quem não escreveu o código. **Veredito: os dois critérios passam, sem defeito.**

- **`setup`:** com a pasta pessoal e o nome do projeto com espaço e acento, a linha `limite:` sai como o ticket pede, e o arquivo não traz `limits` nem `ticket.limits`. Um projeto assim passa no `check`, e o `run` diz `limite: nenhum`.
- **`testar.sh`:** cada um, até o primeiro `run`, já chega nele com o limite de antes. Com o `claude.json` inválido, para sem chamar o Ovenbird.
- **Quem mais lia o limite do exemplo:** em `src/`, só o `setup`. A rodada paga de `tests/revisor/` põe o limite dela.
- **Consertos errados:** de 17, os testes pegaram 12. Os outros cinco eram nos `testar.sh`, e quatro deixariam o teste gastar além do prometido ou sem limite. Ganharam teste na junção.

**Acertado na junção:** `docs/situacao.md` não dizia que um projeto novo começa sem limite, e o exemplo inteiro do opencode, em `docs/fluxo.md`, ainda trazia um.

## Issue 115, parte 1: conferir o arquivo da onda e a spec

Revisado: `56dd576`, da execução `729urj`, sobre `5ca628f`, em 2027-01-02, por quem não escreveu o código. **Veredito: os sete critérios passam, sem defeito que mude o resultado.**

- **Ordem e voltas:** iguais às de uma conta feita à parte em 40 mil listas sorteadas.
- **Entradas estranhas:** `__proto__`, `null`, caractere nulo, CRLF, BOM, blocos de código abertos e links simbólicos são aceitos ou recusados sem queda.
- **Comandos de hoje:** em 45 chamadas de `check`, `run` e `stats`, antes e depois, só muda o caminho escrito nas recusas, que agora sai numa linha só e sem espaço nas pontas.
- **Fora do Scope:** `src/preparation/configured.ts` ganhou `findConfigured`, porque `findProject` aceita um arquivo da pasta atual e o critério 2 não.
- **Consertos errados:** de 39, os testes pegaram 12. Dos 27 que escaparam, 4 não mudam nada do que o ticket pede; para os outros entraram seis testes na junção, e 21 deles, refeitos, caem.

**Fica para a parte 4:** uma aprovação dentro de um comentário HTML ainda vale, e uma data que não existe também. Um `repository` que não é a raiz do repositório foi resolvido na parte 2.

**Acertado na junção:** a spec não dizia que `ticket` é obrigatório nesta fase, nem a dica que sai com um campo `model`.

## Issue 115, parte 2: conferir o fluxo da onda

Revisado: `9d4a013`, da execução `t0r0is`, sobre `92f63da`, em 2027-01-02, por quem não escreveu o código. **Veredito: os quatro critérios passam, sem defeito.**

- **O campo `wave`:** nulo, lista, texto, `__proto__` e `flow` vazio são recusados com o mesmo texto em `check`, `run`, `ticket` e `wave check`.
- **O fluxo:** pasta no lugar do arquivo, JSON quebrado e passos errados saem como em `ovenbird check <fluxo>`, com o prefixo em cada linha.
- **Comandos de hoje:** `check`, `run` e `status` iguais antes e depois, com e sem `wave`. A recusa da raiz saiu igual em seis situações com vários erros juntos.
- **Consertos errados:** de 21, os testes pegaram 18. Os três que escaparam ganharam teste na junção.

**Já era assim:** um `repository` com quebra de linha no nome sai em duas linhas na recusa da raiz, em `check` e agora em `wave check`. O ticket mandou não mudar esse texto.

## Issue 115, parte 3: conferir o ticket de cada issue

Revisado: `938cbe7`, da execução `m6z38d`, sobre `d8f73d5`, em 2027-01-02, por quem não escreveu o código. **Veredito: os cinco critérios passam, sem defeito.**

- **O ticket:** caminho com `..`, link, pasta, fifo, só espaços, BOM, CRLF e latin1. Em 21 comparações com `ovenbird check`, 20 deram as mesmas linhas, com a issue antes; a outra, `after: #99`, difere pela regra do critério 2.
- **O `after`:** espera por três níveis é aceita; issue irmã, ordem inversa, a própria issue, `46` e `#046` são recusadas.
- **Comandos de hoje:** `check`, `run` e `status` iguais antes e depois. `wave check` não grava nem chama o agente.
- **Consertos errados:** de 29, os testes pegaram 17; 3 não deram para concluir. Os nove que escapavam ganharam teste na junção, e um deles mostrou que o teste das branches `fix/` passava sem provar nada.

**Ficam, por serem raros:** um caminho que passa por dentro de um arquivo, um link que aponta para ele mesmo e um caminho com caractere nulo são recusados com o texto do Node, em inglês, como já é em `ovenbird check`. A linha do item vazio em `after` repete a de `src/parallel/after.ts`, e fala em execução, que a onda não aceita.

## Issue 115, parte 4: ler da spec só o que aparece na página

Revisado: `c4cb377`, da execução `dhlmf6`, sobre `de62141`, em 2027-01-02, por quem não escreveu o código. **Veredito: passa, com um defeito corrigido na junção.**

- **Corrigido:** com `Nota <!-- antigo:`, `2. dois` e `-->` no mesmo parágrafo, o critério 2 escondido contava. `scan` tomava o `2.` por um item de lista, e no CommonMark só o 1 abre uma lista abaixo de um texto.
- **Comparação:** 20 mil specs montadas por combinação contra o pandoc, no modo CommonMark. As specs do repositório dão o mesmo resultado de antes.
- **Datas:** bissextos, mês 13, dia 00 e 2100-02-29 certos.
- **Consertos errados:** de 26, os testes pegaram 20; quatro não mudam nada, e os outros dois ganharam teste.

**Ficam, por serem raros:**

- Um comentário entre crases dentro de `<div>`, `<p>` ou `<table>`, ou aberto numa citação (`> <!--`) e nunca fechado, ainda deixa valer o que a página esconde.
- Uma spec certa é recusada quando crases atravessam linhas em volta de um `<!--`, quando um comentário abre num item de lista e só fecha fora dele, e com um `<!-->` sozinho.
- O tempo cresce com o quadrado do tamanho quando há um comentário: 0,6 s com 300 critérios, 7 s com 1.000. A spec mais lenta do repositório leva 0,3 s.

## Issue 115, parte 6: ver em que pé está uma onda

Revisado: `4ad1fcb`, da execução `olssed`, sobre `de62141`, em 2027-01-02, por quem não escreveu o código. **Veredito: passa, sem defeito.**

- **Critérios 1 a 6:** conferidos pelo comando, com ondas escritas à mão.
- **Registro de uma execução:** a leitura mudou de lugar (`parseLines`, `readSettled`) e dá o mesmo: 123 comparações de comandos, 5.133 registros e 20 mil sequências.
- **Consertos errados:** de 33, 20 passavam pelos testes. Os que mudam o que a pessoa vê ganharam teste na junção: a execução que entrou, a contagem da lista, quebras de linha nos textos, a ordem das ilegíveis e os campos de cada issue.

**Ficam, por serem pequenos:** com `waves` sendo um arquivo, o erro sai em inglês (`ENOTDIR`); uma onda ilegível só se acha pelo identificador, porque o nome está no que não pôde ser lido; ver uma onda lê todas.

## Issue 115, parte 5: conferir o que já está no repositório

Revisado: `20c840e`, da execução `55vzmr`, sobre `a454122`, em 2027-01-02, por quem não escreveu o código. **Veredito: passa, sem defeito.**

- **Critérios 1 a 4:** conferidos pelo comando em cerca de 55 repositórios montados à mão. Em dez situações, o motivo é o mesmo que `ovenbird check` dá.
- **O que já funcionava:** 455 testes passam, e em 43 situações só muda o que o ticket pede.
- **Consertos errados:** de 36, 14 passavam pelos testes; dois não mudam nada, e os outros 12 ganharam teste na junção.

**Fica, por ser raro:** num repositório corrompido, em que a branch `onda` aponta para um commit que não existe, o comando diz `válido`.

## Issue 115, parte 7: uma execução da onda só anda pela onda

Revisado: `f42c879`, da execução `vyk6zn`, sobre `fd4750b`, em 2027-01-02, por quem não escreveu o código. **Veredito: passa, sem defeito.**

- **Critérios 1 e 2:** conferidos pelos comandos, com execuções escritas à mão.
- **Fora da onda:** 896 comparações de comandos iguais às de antes, e 166 testes passam.
- **Consertos errados:** de 27, os testes pegaram 25; os outros dois ganharam teste na junção, e o pedido que vem da janela também.

**Fica para quando a onda gravar execuções:** um campo `wave` malformado no registro dá o erro do JavaScript, em inglês.

## Issue 115, parte 11: decidir o próximo ato de uma onda

Revisado: `07757cc`, da execução `m43w2j`, sobre `4ca0629`, em 2027-01-02, por quem não escreveu o código. **Veredito: passa, sem defeito.**

- **Critérios 1 a 3:** conferidos em cerca de 50 situações, com o estado tirado de eventos de verdade: fila, travada, pausa, reabertura, espera por outra e ticket com erros.
- **Consertos errados:** de 48, nove passavam pelos testes; seis não mudam nada com estados que existem, e os outros três ganharam teste na junção.

**Fica para o condutor:** a função espera o estado de `computeWave`; com o de `currentWave`, uma onda interrompida responde como se andasse.
