verified_sha: ae85eea09cddbf64f4d84fbc1d99e6e2c137c361
fix_pass_sha: 875b8e54b53455db4537abd1b51b434fc53e4066

# Revisão da fatia Avaliação

**Veredito:** faz o que o pedido e a spec pedem, com dois defeitos a corrigir, os dois no `stats`. Nenhuma sonda mostrou avaliação perdida, sequência maior do que a real nem execução alterada depois do fim. A sequência (critério 8), o `engano` (9), a busca do caso (12) e as linhas de `Must never` foram conferidas lendo o código contra o texto da spec. Os testes `v1`, `v2`, `v3` e `a7` passaram aqui (63 de 63), e o `tsc` não apontou erro. A suíte inteira não foi executada nesta revisão.

## Findings

### 1. Uma pausa antes do primeiro passo não conta como parada (critérios 14 e 15) - média

O critério 15 manda contar "cada `paused`", e o 14 faz entrar a execução "que já parou ao menos uma vez". Quando o limite do plano, o crédito pago ou o gasto para a execução ainda no pedido mínimo aos modelos, o registro tem `probing` e `paused`, e nenhum `step_started`. `worked` (`src/state.ts`) só vira verdadeiro em `step_started`, e `countStops` (`src/stats.ts`) descarta a execução. É a parada esperada de quem inicia uma execução com o plano já esgotado. Se a pessoa cancela dali, a parada nunca aparece.

- **Sonda:** mundo com o Claude de mentira, cujo pedido mínimo responde `rate_limit_event` com `status: rejected`; ticket aprovado; depois `ovenbird stats`; depois `cancel` e `stats` de novo.
- **Voltou:** eventos `run_created`, `asked approve`, `answered approve approved`, `probing plan`, `paused plan usage_limit`; estado `waiting (usage_limit)`. `stats`, antes e depois do `cancel`: `paradas para perguntar: nenhuma execução ainda`.
- **Esperado:** `paradas para perguntar: 1 da última execução` e `  limite de uso do plano: 1`.

### 2. `stats <projeto>` esconde o aviso quando nenhuma execução dele pode ser lida (critério 13) - baixa

O critério 13 manda o `stats` terminar com o aviso da execução ilegível, com saída 0, e o `Must never` diz que "registro ilegível aparece no aviso". Com um nome, `stats` em `src/cli.ts` recusa antes de mostrar os ilegíveis. A pessoa lê que o projeto não tem execução, e a que ela recusou está lá, estragada.

- **Sonda:** uma execução do projeto `demo`, recusada, com `events.jsonl` trocado por linhas ilegíveis; `ovenbird stats`, `ovenbird stats demo` e `ovenbird stats demo --json`.
- **Voltou:** sem nome, saída 0 e `aviso: não consegui ler <execução>: linha 1 de events.jsonl é ilegível; ...`. Com o nome, com ou sem `--json`, saída 1, `nenhuma execução do projeto demo` e `projetos: nenhum`, sem aviso.
- **Esperado:** o aviso junto da recusa, ou no lugar dela.

## Notes

- `stats <nome>` sem execução nenhuma na máquina sai com 1 e `projetos: nenhum`; o critério 6 diz `nenhuma execução` para esse caso, sem dizer se vale com um nome.
- De dois `review` ao mesmo tempo, o que perde pode receber `já tem um condutor ou passo vivo`, que não manda ver o `status`, se o outro segurar a trava por mais de 1 s; a sonda, com cerca de 1.500 execuções, não chegou a isso (gravou um, e o outro mandou ver o `status`).
- `review` segura a trava enquanto relê todas as execuções para imprimir a sequência; soltá-la logo depois de gravar tiraria o caso da nota anterior.
- `engano` num aceite sem texto imprime `retirado: #5 (aceite)`, sem o `: <texto>` do critério 9; faz sentido, mas a spec não diz.
- O mesmo repositório por um atalho (link simbólico) é outra conta, e uma recusa numa não zera a outra; segue a spec, que usa o caminho, mas o README só fala em mudar de lugar.
- `caso` com caminho absoluto que passa por um atalho para o repositório é recusado como de fora dele; o caminho a partir do repositório funciona.
- `review <execução> aceitaria --help` seria aceito como texto do aceite, por leitura do código; não foi sondado numa entrega ainda não avaliada.
- Item sem commit guardado, com o arquivo mudado pela entrega e diferente do dela: sai `não deu para comparar`, embora a comparação com `changes.patch` tenha dito algo (critério 12); erra para mais aviso. Só por leitura.
- Relógio atrasado entre duas execuções pode deixar a sequência errada; já está dito em `docs/criterios-avaliacao.md`.
- Da issue, ficam para outras fatias, como a spec aprovada diz: o texto da entrega, os casos aceitos sem prova e o banco de prova. O PR não deve fechar a issue.

## Segundo revisor

Outro agente, que não viu a revisão acima, leu o mesmo commit e atacou por outro caminho. Resumo escrito por quem corrigiu, a partir do relatório dele. Não achou defeito grave. Num sorteio de 20.000 histórias, a sequência bateu com um modelo independente do critério 8, e a saída de `status` e da lista só mudou no campo `review`.

- **Média (critérios 14 e 15):** o mesmo achado 1 acima.
- **Média (critério 15):** um limite antigo escondia o motivo de uma parada posterior, num fluxo só de scripts: `lint` repetido, depois `format`, `build` e `deploy: no_access` dava `lint: mesma falha repetida`.
- **Baixa (critério 12):** `caso` aceitava um link simbólico, até para uma pasta.
- **Baixa (critério 12):** faltava o aviso de teste da própria entrega quando o nome do arquivo começava com `:`.
- **Baixa (critério 12):** com `core.splitIndex=true`, `caso` deixava um arquivo `sharedindex` em `.git`.
- **Baixa (critério 12):** o caminho do repositório saía na tela com caracteres de controle, e um nome longo demais dava erro do Node em inglês.

## Correções

Os achados foram corrigidos em `fix_pass_sha`, com testes em `tests/v4-review.test.ts`: nove dos dez falham no código revisado, e o décimo guarda o comportamento do critério 15. Das notas, também mudaram: a trava solta logo depois de gravar, o `não deu para comparar` sem necessidade, o caminho absoluto por um link, a pasta temporária relativa, a recusa que pedia avaliação com o relógio atrasado, e linhas da spec e do README.

Um terceiro agente, que não escreveu nem o código nem as correções, conferiu a primeira versão delas e achou:

- **Média:** a correção do limite antigo escondia o limite quando um script de diagnóstico rodava antes da pergunta, e mudava o critério 15 aprovado. Desfeita: volta a valer o texto aprovado, e o caso do segundo revisor fica como limite conhecido em `docs/criterios-avaliacao.md`.
- **Média:** com a pasta temporária inutilizável, o aviso do teste da própria entrega sumia calado. Agora sai `não deu para comparar`.
- **Baixa:** uma execução cancelada no pedido mínimo, sem pausa, passou a entrar na conta, o que mudava o critério 14 aprovado. Agora só a pausa conta.
- **Baixa:** arquivo dentro de uma pasta que é um link era recusado com o motivo errado.

Um quarto agente conferiu essa segunda rodada (875b8e5). Nada grave. Um trecho do critério 12 não cobria tudo o que o código imprime, e foi completado. Dois pontos ficaram como estão:

- Com `changes.patch` apagado, ou que não pôde ser gravado, `caso` compara só com o commit do item e não avisa. É o que o critério 12 aprovado manda.
- Um caminho absoluto que passa por um link e aponta para uma pasta que não existe é recusado como de fora do repositório, em vez de `não existe`.

Ficaram sem teste a trava e o caractere de controle no caminho do repositório.

## Depois da fatia: o aceite com ajuste

O código do ticket `A entrega aceita com ajuste fica separada da aceita sem mexer` saiu de uma execução do Ovenbird, que parou com três defeitos confirmados na comparação. Eles foram corrigidos à mão. Depois, um agente que não escreveu nem o código nem as correções revisou a branch seis vezes. Resumo escrito por quem corrigiu, a partir dos relatórios dele.

| Rodada | Commit revisado | O que ele confirmou |
| --- | --- | --- |
| 1 | 7837a29 | um `git pull` com merge inventava ajuste; um avanço direto sem o nome da branch escondia ajuste; o squash de outra entrega inventava ajuste; a cópia do remoto não era olhada |
| 2 | 3096da9 | a palavra `main` no título de um merge escondia ajuste; uma cópia velha do remoto trazia de volta o que foi desfeito; um merge dentro da branch contava como segunda entrega |
| 3 | 6a96864 | o tempo dobrava a cada `git pull` com merge; depois de um "rebase and merge", a cópia do remoto deixou de mostrar o ajuste |
| 4 | 1327e76 | nada que impeça o merge; uma cópia velha do remoto inventava ajuste em casos raros |
| 5 | 62c1d87 | a branch rebaseada depois de a entrega entrar inventava ajuste, contra o critério 1 |
| 6 | a97276f | nada que impeça o merge |

Os defeitos das rodadas 2 a 4 nasceram das correções da rodada anterior. Cada correção tem teste em `tests/adjusted.test.ts`. Na última rodada, os 54 fluxos de rebase deram certo, e 132 das 144 combinações de merge, squash, "rebase and merge" e `git pull` também. As outras 12 são "rebase and merge" sem nenhuma cópia da branch com o ajuste, um limite do ticket.

Ficaram sem correção, por serem raros, e estão nos limites do README: a branch posta na de partida por um `git reset` que não cita o nome dela, ou criada de novo; um binário trocado no commit seguinte à entrega; um ajuste que ficou de fora e entrou logo depois por outro PR; e uma branch com um commit que depois foi refeito por um rebase.

# Revisão da comparação com o squash (issue #168, parte 1)

Feita por quem não escreveu o código, sobre `48662c8`, com repositórios git de verdade e o `ovenbird review` dos dois códigos.

**Veredito: pronto. Nenhum defeito contra o ticket.**

## Conferido

- Os 12 casos do ticket e 37 cenários de conteúdo: arquivo novo, apagado, renomeado, binário, executável, link, nomes com espaço, acento e quebra de linha, e conflito resolvido dos dois jeitos.
- Um sorteio de 263 situações contra uma conta à parte, feita com `git merge --squash` e `git cherry-pick`: 257 iguais, e as outras 6 tinham um arquivo a mais posto pela própria montagem.
- Fora do critério 1, 47 pares deram a mesma linha do código de antes.
- A configuração do git da pessoa não muda o resultado, e nada é gravado no repositório dela.
- Com 8 mil commits, a comparação leva até 1 s; com dez squashes em 3 mil, 2,5 s.
- De 19 consertos errados, os testes pegaram 12. Quatro dos sete que escapavam ganharam um teste depois da revisão, e cada um foi visto falhar.

## Observações sem mudança

- Com mais de um commit que traz a linha da entrega, um arquivo dela que um colega mudou entre eles aparece como ajuste. Segue o ticket, e está em `docs/limites.md`.
- Três consertos errados ainda escapam: tirar a recusa quando a principal é a de partida, o filtro do commit provado e a lista de conflitos. Não foi visto um caso em que o resultado mude.

# Revisão da entrega empilhada, segunda parte

Revisão do `não deu para comparar` da entrega que não foi achada (issue #168, parte 2), feita por quem não escreveu o código, sobre `7f7cfca`.

**Veredito: pronto. Nenhum defeito.**

## Conferido

- Os sete casos do ticket. No código da base, falham só os três que deviam falhar.
- 56 situações montadas à mão e 180 sorteadas, com git de verdade, comparadas com o código da base: a única mudança foi de `igual`, ou de `só a documentação`, para a frase nova, e só quando a entrega não estava na branch de partida nem na principal.
- Merge, avanço direto, "rebase and merge", rebase com a linha e squash com a linha são achados, com a principal só aqui, só no `origin` ou só em outro remoto.
- Nada muda de conteúdo no repositório da pessoa, e nada pede rede.
- De 12 consertos errados, os testes pegaram 10. Os dois que escapavam ganharam teste, e cada um falhou com o código estragado.

## Observações sem mudança

- A entrega refeita com a linha, juntada na principal por merge e mudada de novo só aqui sai como não achada. É raro, e está em `docs/limites.md`.
- A entrega emendada sem a linha, com o squash por dentro de um merge e a branch que depois recebeu a principal, ainda sai como igual. Já era assim, e também está em `docs/limites.md`.

# Revisão da entrega empilhada, terceira parte

Revisão do aviso de que o squash ficou sem uma mudança da entrega (issue #168, parte 3), feita por quem não escreveu o código, sobre `eedf3e2`.

**Veredito: pronto. Nenhum defeito contra o ticket.**

## Conferido

- Os cinco casos do ticket.
- Cerca de 750 situações sorteadas, com git de verdade, comparadas com o código da base: a lista do que difere foi sempre a mesma, e a linha só mudou quando há o aviso.
- Uma avaliação gravada sem o aviso não muda sozinha, e o código de antes lê uma gravada com ele.
- A configuração do git da pessoa não muda o resultado, e nada muda de conteúdo no repositório dela.
- Com 8 mil arquivos, a comparação leva o mesmo tempo de antes, perto de 1 s.
- De 15 consertos errados, os testes pegaram 10. Três dos que escapavam ganharam teste depois da revisão. Os outros dois, tirar o filtro do que já está como na entrega e tirar os nomes repetidos, não mudaram o resultado em nenhuma situação tentada.

## Observações sem mudança

- O aviso saiu uma vez sem nada faltar: a entrega repetia uma linha igual à vizinha, um colega mudou o mesmo arquivo e o squash levou a branch de partida junto. É raro, e está em `docs/limites.md`.
- Um arquivo que a principal renomeou entre dois squashes não é avisado. Também está em `docs/limites.md`.
