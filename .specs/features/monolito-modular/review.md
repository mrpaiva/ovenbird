# Revisão da fatia Monólito modular

Quem revisou não construiu.

## Parte 1: um teste acusa quem fura o limite

Revisado: `b41e1fa`, da execução `f2q5cf`, sobre `7e3d4dd`, em 2026-12-30, e de novo depois de juntar a `main`. Só o teste e os textos mudam.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 1 | passa | Seis jeitos de importar `cli.ts` em `src/errors.ts` são acusados com a frase da spec, até o tipo `import('./cli.ts').Z` e o import depois de um texto com `//` |
| 2 | passa | Os casos do teste, lidos um a um: `src/`, `app/`, a própria porta e a porta do arquivo direto |
| 3 | passa | A conta foi refeita com o leitor do TypeScript, e não com a busca do teste: os mesmos 24 pares |
| 4 | passa | Um arquivo novo em `src/` é acusado |
| 5 | passa | O mapa do teste é igual à tabela da spec, módulo por módulo, menos `notify`, abaixo |
| 6 | passa | A regra e o motivo estão no `AGENTS.md`, e a AD-010, no `STATE.md` |

### Achados

- **Acertado.** `notify` está inteiro em `conductor` no mapa, e a tabela da spec o divide com `system`. Só assim a conta dá 24 antes da parte 7. A spec agora diz isso no critério 3.
- **Acertado.** O nome de um teste trazia o número 24, e cada parte que tira exceções teria de renomeá-lo. Agora ele não traz o número.
- **Aceito.** Se `src/relay.ts` importar um arquivo do motor, este teste não acusa. Hoje ele não importa nenhum, e o critério 22, na parte 23, passa a vigiar.
- **Aceito.** Um texto como `import(nome)` fora de uma linha de comentário é acusado mesmo sem ser código. Erra para o lado seguro, e nenhum arquivo cai nisso.

## Parte 2: uma execução de antes continua valendo

Revisado: `750433e`, sobre `7e3d4dd`, em 2026-12-30. Só testes: `src/` é igual ao de `f708152`.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 7 | passa | O mesmo teste, copiado para o motor de `f708152`, passa: o `expected.json` é o que ele mostra. Passa também em outro fuso |
| 8 | passa | O commit de partida é o gravado, e os eventos antigos ficam como estavam |
| 9 | passa | O segundo passo volta marcado como interrompido, e o primeiro não roda de novo |
| 10 | passa | Com `relay.ts` em outra pasta, caem os critérios 8, 10 e 11 |
| 11 | passa | O resto de `src/` sai do disco com o condutor aberto, e o implementador roda um comando depois disso |
| 12 | já provado | `tests/board-feed.test.ts`, nos testes `quadro, critério 7` do leitor aberto: 142 de 142 no arquivo |

Quebras feitas nesta revisão: `step_finished` com outro nome derruba 7, 9 e 11; `run_created` com outro nome derruba 7, 8 e 9; `relay.ts` fora do lugar, acima.

Os dados gravados foram lidos à procura de nome, e-mail, caminho e ambiente da máquina: só há a pessoa inventada do teste e os caminhos de dentro da caixa.

### Achados

- **Acertado.** O critério 7 compara a saída inteira. Uma mudança de texto feita de propósito, por outra frente, o derruba, e nada dizia o que fazer. `docs/criterios-monolito-modular.md` agora diz.
- **Aceito.** Dezesseis dos 59 campos gravados podem mudar de nome sem que estes testes avisem, segundo a conta de quem construiu, que não foi refeita aqui.
- **Aceito.** Os critérios 8 e 11 levam cerca de 2 s no computador de quem construiu e 5,6 s na máquina desta revisão, porque percorrem o fluxo inteiro.
