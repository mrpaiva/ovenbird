# Os 32 critérios

Resultado de 2026-12-24, com Node 24.24.0, bubblewrap 0.9.0 e util-linux 2.39.3, no Linux 6.18 em uma máquina na nuvem. A suíte tem 126 testes e passou inteira como administrador e como usuário comum. O número no começo do nome de cada teste é o critério que ele confere: `node --test --test-name-pattern='^15:' 'tests/*.test.ts'`.

| # | Critério | Resultado | Testes |
| --- | --- | --- | --- |
| 1 | identificador em até 2 s; segue sem o terminal | passou, com um limite: pasta de fluxo com 60 mil arquivos levou de 2 a 5 s | 3 em `s1-run.test.ts`, como "run imprime o identificador em até 2 s" |
| 2 | segue `next` e entrega `previous` e `results` | passou | 1 em `s1-run.test.ts`, como "segue o veredito e entrega previous e results, na cópia do fluxo" |
| 3 | `delivered` e `cancelled` encerram | passou | 2 em `s1-run.test.ts`, como "veredito que leva a delivered grava ended e encerra o condutor" |
| 4 | `invalid_verdict` | passou | 4 em `s1-run.test.ts`, como "veredito ok não aceito vira invalid_verdict e nada mais roda" |
| 5 | `step_broken` e log do passo | passou | 11 em `s1-run.test.ts`, como "código 1 depois de imprimir um veredito vira step_broken e guarda o stderr" |
| 6 | zero processos do passo vivos | passou | 4 em `crash-window.test.ts`, `s1-run.test.ts`, `s5-resume.test.ts`, como "condutor morto enquanto o bwrap começa não deixa processo nem trava" |
| 7 | gravado em disco antes do passo seguinte | passou | 2 em `journal.test.ts`, `s1-run.test.ts`, como "append só volta depois de gravar e chamar fsync, nessa ordem" |
| 8 | `status` e sua ordem | passou | 5 em `s1-run.test.ts`, `s4-person.test.ts`, como "sem execuções" |
| 9 | ciclo sem limite recusado | passou | 7 em `flow.test.ts`, como "ciclo com max_visits que esgota numa pessoa é válido" |
| 10 | defeitos de caminho, um por linha | passou | 4 em `flow.test.ts`, `s2-check.test.ts`, como "cada defeito de caminho vira uma linha com o nome do passo" |
| 11 | campos, limites e nomes reservados | passou | 3 em `flow.test.ts`, como "campo desconhecido, version, limite e nome reservado são recusados pelo nome" |
| 12 | `válido`, inclusive com `agent` | passou | 2 em `flow.test.ts`, `s2-check.test.ts`, como "o exemplo da spec, com planner e implementer, é válido" |
| 13 | `run` recusa e não cria pasta | passou | 12 em `s2-check.test.ts`, como "run recusa fluxo inválido e não cria pasta" |
| 14 | usa as cópias do início | passou | 1 em `s2-check.test.ts`, como "a execução em andamento usa as cópias; a próxima usa os arquivos novos" |
| 15 | `max_visits` e `exhausted` | passou | 3 em `s3-limits.test.ts`, `state.test.ts`, como "na execução de verdade, o passo esgotado não roda e o destino de exhausted roda" |
| 16 | `max_same_failure` e `repeated` | passou | 6 em `s3-limits.test.ts`, `state.test.ts`, como "na execução de verdade, a segunda falha igual segue repeated" |
| 17 | execução extra depois da resposta | passou | 4 em `s4-person.test.ts`, `state.test.ts`, como "na execução de verdade, continue libera conserto e prova, e nova falha volta a perguntar" |
| 18 | pergunta e encerra o condutor | passou | 1 em `s4-person.test.ts`, como "passo de pessoa grava asked, fica em waiting e não deixa processo vivo" |
| 19 | `status` mostra a pergunta | passou | 1 em `s4-person.test.ts`, como "status mostra a pergunta, o resumo do passo anterior e as respostas" |
| 20 | espera sem prazo | passou | 1 em `s4-person.test.ts`, como "pergunta feita há 30 dias continua em waiting e ainda aceita resposta" |
| 21 | `answer` continua e entrega a resposta | passou | 3 em `s4-person.test.ts`, como "answer grava o texto, segue o destino e entrega a resposta aos passos seguintes" |
| 22 | resposta recusada não grava | passou | 3 em `s4-person.test.ts`, como "resposta não declarada sai com 1, lista as possíveis e não grava" |
| 23 | notificação | passou com um `notify-send` de teste; o aviso na tela **não foi executado** | 6 em `s4-person.test.ts`, como "waiting, failed e delivered avisam com o título e o motivo" |
| 24 | `interrupted` sem gravar | passou | 3 em `crash-window.test.ts`, `s5-resume.test.ts`, como "vigia e condutor mortos na preparação do bwrap aparecem como interrupted, e resume funciona" |
| 25 | linha incompleta e registro ilegível | passou | 7 em `journal.test.ts`, `s5-resume.test.ts`, como "a última linha incompleta é separada do que é íntegro" |
| 26 | nunca dois condutores nem dois passos | passou | 9 em `crash-window.test.ts`, `s5-resume.test.ts`, como "condutor morto enquanto o bwrap começa não deixa processo nem trava" |
| 27 | `resume` repete só o que faltou | passou | 4 em `s5-resume.test.ts`, como "resume repete só o passo que não terminou, na mesma visita e com interrupted" |
| 28 | `timeout` | passou | 4 em `crash-window.test.ts`, `s5-cancel.test.ts`, como "se só o bwrap de fora morre na preparação, o passo falha em vez de rodar para sempre" |
| 29 | `cancel` | passou | 9 em `crash-window.test.ts`, `s5-cancel.test.ts`, como "vigia e condutor mortos na preparação do bwrap aparecem como interrupted, e resume funciona" |
| 30 | `status` durante o início e a retomada | passou | 4 em `s1-run.test.ts`, `s5-cancel.test.ts`, `state.test.ts`, `status-during-start.test.ts`, como "status nunca tenta pegar a trava" |
| 31 | `agent` sem `role` ou com modelo | passou | 1 em `flow.test.ts`, como "agent sem role, ou com modelo ou programa, é recusado com o passo e o campo" |
| 32 | falha ao planejador, plano novo ao executor | passou | 1 em `s3-limits.test.ts`, como "o planejador recebe a falha e o executor recebe o plano mais recente" |

## O que não deu para testar

- **Aviso na área de trabalho (23).** A máquina da nuvem não tem área de trabalho. Os testes conferem que o `notify-send` é chamado uma vez, com o título do ticket e o motivo, e que falhar ou travar não muda nada. Falta ver o aviso aparecer.
- **Versões mais novas.** A spec foi verificada com bubblewrap 0.11.1 e util-linux 2.41.3. Os mesmos comportamentos foram conferidos aqui, mas em versões mais antigas.
- **Projeto em NTFS.** O estado foi testado em ext4. Ler o fluxo a partir de um disco NTFS não foi testado.
- **Queda de energia e reinício da máquina.** Só foram simuladas mortes de processo.

## Para conferir em outra máquina

```bash
npm install && npm run typecheck && npm test
```

A suíte leva cerca de 80 segundos e não mostra avisos na tela, porque usa um `notify-send` de mentira.
