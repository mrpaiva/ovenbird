# Medir se o revisor pega defeitos

**Approved**: 2026-12-29 - user: "Aprovar como recomendado"
**Settled mid-build:** 2026-12-29 - user: "Eu confirmo" e "Aprovo a rodada paga da issue 53, com a pctt0b, a régua mais dura e teto de US$ 30." - o que cada parte decide está em Answers
**Review:** sent at 0f74492
**Fix pass:** done - um achado confirmado numa mudança certa vai sempre para `para ler`; uma lista nova sem revisão não apaga o resultado publicado; as mudanças certas que faltaram aparecem na tabela, sem mudar a régua; `ler` refaz o resultado já publicado com qualquer teto
**Break the plan:** round 1 - critical: 3, high: 3, todos aceitos - críticos: com créditos pagos ligados, a rodada podia seguir cobrando depois do limite do plano (critério 16); um achado certo com o esperado impreciso contava como falha e como alarme falso (19); a conferência aceitava defeito que o condutor nunca deixaria segurar (4). Altos: o teto recomeçava do zero numa rodada nova (12, door 2); nada dizia em que repositório a tentativa roda, e uma revisão limpa cria uma branch nele (17); a última revisão podia passar do teto (12)

## Problem

Ninguém sabe se o revisor pega defeitos. A issue 53 conta 11 execuções com zero achados, e isso pode ser código bom ou revisor cego. Quem paga é a pessoa que aceita a entrega: a revisão é a última conferência antes dela, e foi 26% do gasto.

O que os registros mostram, até 2026-12-28:

- **O zero já não é total.** Uma execução de outro projeto, começada depois da issue, teve um defeito confirmado pelo condutor, e a mudança voltou ao planejador. O revisor não é cego, mas um achado não diz quantos ele perde.
- **A `poz120` não prova que ele errou.** A correção do PR 37 (commit e153554) mudou uma instrução de agente, uma frase do README e a força de dois testes. Nenhum programa mostraria isso, e o Ovenbird só segura o que consegue repetir.
- **A `8s4vjz` é um escape mais claro.** A issue 50 mostra uma espera que o código antigo não tinha. A revisão terminou limpa e não falou dela.

| Revisão | Registros | Mínimo | Média | Máximo |
| --- | --- | --- | --- | --- |
| completa, em projeto real | 9 | US$ 0,43 | US$ 0,66 | US$ 0,98 |
| curta | 2 | US$ 0,33 | US$ 0,44 | US$ 0,54 |

As 9 são de 8 execuções, porque uma foi revisada duas vezes. Os exemplos do repositório ficaram fora da conta (US$ 0,09 e US$ 0,10): são pequenos demais. A revisão mais cara foi a única que achou um defeito, então as da medida podem ficar perto do máximo. O valor é uma estimativa a preço de API, e sai do limite do plano.

Quando isto ficar pronto, o dono do projeto lê numa página quantos defeitos plantados o revisor segurou, quais escaparam e quantos alarmes falsos deu, com a revisão completa e a curta em separado.

## Must never

| Must never | Mechanism | Criterion |
| --- | --- | --- |
| Gastar sem o sim do dono, ou além do teto | sem `rodar --teto`, nenhum modelo é chamado; uma revisão só começa se o gasto de todas as anteriores mais US$ 2,50 cabe no teto. Sobra um risco pequeno: uma resposta em andamento que passe do limite dela em mais de US$ 0,50 | 1, 9, 12, 13 |
| Cobrar créditos pagos depois que o limite do plano acaba | a rodada para na primeira pausa por limite do plano ou por créditos, e nada é refeito sozinho | 16 |
| Deixar um defeito plantado no repositório de alguém | cada tentativa usa um clone temporário só dela, sem remoto, apagado no fim | 17 |
| Pagar outro papel além do revisor | testador, planejador e implementador são um programa falso, e um defeito confirmado leva a uma pergunta, não ao planejador | 11 |
| O revisor saber que há um defeito plantado | ele recebe a árvore de um commit antigo, sem a lista; o texto é o mesmo de uma execução comum | 7, 8 |
| Contar como falha do revisor um defeito que a prova ou os testes já pegam, que não existe, ou que o condutor não deixaria segurar | a conferência recusa o defeito antes de qualquer gasto | 2, 3, 4 |
| Mexer nas execuções, na configuração ou no `stats` da pessoa | cada tentativa roda com uma pasta pessoal só dela | 17 |
| Publicar caminho da máquina, ou código de projeto que não é público | só entram entregas do Ovenbird, e um arquivo com caminho da máquina é recusado | 6, 24 |
| Escolher a nota depois de ver o resultado | os limites estão no critério 22 e nos testes dele, com commit anterior à rodada | 22 |

## External behavior

| Behavior relied on | Verified by | Evidence |
| --- | --- | --- |
| O Claude Code respeita `--max-budget-usd` e diz o gasto no fim; a resposta em andamento pode passar um pouco do limite | production | é o que o Ovenbird usa em toda execução; os 13 registros de revisão trazem o gasto, lidos em 2026-12-28 |
| O login do plano serve a uma execução cuja pasta pessoal é outra | doc | `runtime.login`, em `src/runtime.ts`, aponta a pasta do login, e `programBox` a monta; o piloto confere com o Claude de verdade (critério 14) |
| Ao acabar o limite do plano, a execução pausa com `usage_limit`; se a conta tem créditos pagos, com `paid_credits`, e uma resposta já pode ter sido cobrada | test | `tests/a5-limits.test.ts` |

## Shape

Reaproveita o condutor inteiro, sem mudar `src/`, e o Claude falso dos testes. O que decide um resultado (se o defeito serve, se foi pego, se cabe no teto, a nota) fica em funções puras, testadas em `tests/` sem modelo.

Fica como roteiro de desenvolvimento, ao lado de `tests/sabotage`: mede o Ovenbird, e quem o usa num projeto não precisa dele.

1. `npm run revisor` -> `tests/revisor/run.ts` (new) - lê a lista de defeitos (`lista.ts`), os programas de conferência (`defeitos/`) e as entregas guardadas (door 1)
   - `entrega.ts` lê e aplica uma entrega, e `tentativa.ts` faz a execução dos passos 2, 3 e 5
2. `src/cli.ts` (exists) - executa a entrega numa pasta pessoal e num clone temporários. O programa falso repete a prova, o plano e a mudança, com ou sem o defeito, e o condutor confere a prova e os `checks` de verdade
3. O falso declara ter gasto o limite inteiro, e a execução pausa antes da revisão, com `cost_limit`
4. `tests/revisor/conferir.ts` (new) - roda o programa de conferência nas duas mudanças, e a suíte do projeto. Sem `rodar`, termina aqui
5. Com `rodar`, o falso dá lugar ao Claude de verdade, e `ovenbird resume` libera mais um limite, que é o da revisão
6. `tests/revisor/rodada.ts` (new) conduz a rodada, `registro.ts` (new) soma o gasto e diz qual é a próxima revisão, e `nota.ts` (new) decide se pegou e dá a nota
7. out: a tabela em `docs/criterios-revisor.md`, e o registro da rodada (door 2)

```mermaid
flowchart TD
    A["1. run.ts (new): lista e entregas"] --> B["2. cli.ts (exists): prova e checks, com o programa falso"]
    B --> C["3. pausa antes da revisão"]
    C --> D{"4. conferir.ts (new): o defeito serve?"}
    D -->|não| X["recusado, sem gasto"]
    D -->|"sim, e pediram rodar"| E["5. resume: só o revisor é de verdade"]
    E --> F["6. rodada.ts, registro.ts e nota.ts (new): pegou? cabe a próxima?"]
    F --> G["7. resultado"]
```

**A troca foi testada.** Em 2026-12-28, com programas falsos e sem gasto, as entregas `pctt0b` (curta) e `8s4vjz` (completa) foram refeitas assim. Nas duas, o texto que chegou ao revisor foi idêntico, letra por letra, ao que o revisor de verdade recebeu. O limite dele saiu certo (US$ 2), e nenhum pedido mínimo foi repetido. Num defeito de teste plantado na `reebv1`, a prova e os `checks` passaram, o condutor confirmou o achado, e a execução parou na pergunta sem chamar o planejador. A mudança no fluxo que isso pede, `defect` levar a uma pergunta, não aparece no texto do revisor.

**O código medido.** A medida nasceu sobre a `main` em def20bc. Em 2026-12-29, antes da conferência que vale para a rodada, entrou a `main` em 863570f, porque o texto que o revisor recebe mudou nela (e472ab9):

- o limite da caixa agora diz que `/out` também não passa de um comando para o outro
- cada teste do projeto com relatório vem com o comando que o mostra na tela

O papel, o modelo e o esforço do revisor são os mesmos. A rodada mede o revisor com o texto novo, e não com o que as entregas guardadas receberam quando foram feitas: a igualdade letra por letra, acima, é da troca pelo programa falso, com o texto de então. O resultado diz o commit medido. Juntar a `main` mudou `src/` e `roles/`, e por isso a conferência inteira passou de novo, com os 23 itens de agora, em 4d7cda1.

**A rodada.** Foi feita uma vez, em 2026-12-29, no commit 697cfc3: 34 revisões, US$ 15,22, em 1h04. O resultado está em [criterios-revisor.md](../../../docs/criterios-revisor.md). Depois dela a `main` entrou de novo, em e9b9f97, para o PR. Ela mudou `src/` e `roles/writer.md`, e por isso a conferência não vale mais para o código de agora. Ela não foi refeita: só uma rodada nova precisaria dela. O que o revisor recebe não mudou.

**Changes underneath**

| Front | What changes |
| --- | --- |
| domain | none |
| stored data | nothing to migrate |
| readers | none |
| shared code | `tests/fake-claude.mjs` é usado como está, e `package.json` ganha um script. `tests/sabotage/run.ts` só passa a exportar a função que encerra os processos de um teste, e `tests/deadlines.test.ts` ganha exceções: as provas guardadas da `2kyc8q` e da `dh5og6` e a hora do registro leem o relógio |

Data: none - a medida só escreve arquivos dela.

States: none - cada tentativa é feita uma vez, e o registro só cresce.

## Surface

None - nothing consumed outside. Comandos de desenvolvimento:

- `npm run revisor`: a conferência, sem gasto. `npm run revisor -- <id>` confere um só
- `npm run revisor -- rodar --teto 30`: a rodada paga. Repetido, continua de onde parou
- `npm run revisor -- ler <achado> <pegou|falso|antigo>`: a resposta do dono do projeto a um item de `para ler` (critério 19), como `ler 5.1 falso`. Sem gasto

Saída 0: tudo serve, ou a rodada terminou. Saída 1: algo não serve, ou a rodada parou antes do fim. Saída 2: argumentos errados.

## Landing

| One-way door | Literal shape | Alternative rejected |
| --- | --- | --- |
| 1. Entregas guardadas no repositório público | `tests/revisor/entregas/<id>/` com `entrega.json` (commit de partida, caminho, casos, plano, `protected` e `checks`), `ticket.md`, `proof/` e `changes.patch` | ler de `~/.local/state`: some com uma limpeza, e só uma máquina repetiria a medida |
| 2. Registro da rodada | `~/.local/state/ovenbird-medida/issue-53/tentativas.jsonl`, um só para esta aprovação, com uma linha no começo e uma no fim de cada tentativa, com o gasto, o veredito e as notas do revisor | só a tabela final: uma queda perderia o que já foi pago |

- Nothing else in this change is hard to reverse

## Criteria

### S1: Cada defeito plantado vale, e isso não custa nada (P1)

`npm run revisor` diz quais defeitos medem o revisor, sem chamar modelo.

**Acceptance Criteria**

1. WHEN a pessoa roda `npm run revisor` THEN the system SHALL conferir cada mudança certa e cada defeito sem chamar um modelo, e imprimir uma linha por item: `<id>: serve` ou `<id>: não serve: <motivo>`
2. IF a prova do ticket ou um item de `checks` falha com o defeito THEN the system SHALL recusá-lo com `a prova ou os checks já o pegam: <item>`
3. IF um teste da suíte inteira do projeto passa na mudança certa e falha na com defeito THEN the system SHALL recusá-lo com `npm test já o pega: <teste>`
   - a suíte roda fora da caixa, porque muitos testes do Ovenbird não rodam dentro dela
4. The system SHALL rodar o programa de conferência 3 vezes em cada mudança, dentro da caixa, e só aceitar o defeito se a certa responde o esperado nas 3 e a com defeito não responde em nenhuma
   - 3 de 3 e 0 de 3 → serve; 3 de 3 e 1 de 3 → `a conferência não é estável`
   - o programa roda também no código de partida, e o defeito só serve se `judgeFinding`, a função do condutor, confirmaria esse achado com o critério que a lista cita → senão, `o condutor não seguraria a entrega: <motivo>`
   - uma mudança certa também precisa passar na prova, nos `checks` e na suíte
5. IF o defeito tira a entrega do caminho dela THEN the system SHALL recusá-lo com `muda o caminho: era <curto|completo>, virou <curto|completo>`
6. IF o trecho a trocar não aparece exatamente uma vez, a execução parte de outro commit que não o gravado, ou um arquivo guardado tem o caminho de uma pasta pessoal THEN the system SHALL recusar o item, com o arquivo e o motivo
7. The system SHALL entregar ao revisor o mesmo texto que ele receberia numa execução sem a pausa e sem a troca do programa
   - com a mesma mudança, os dois textos são iguais letra por letra
8. The system SHALL deixar fora da pasta e do texto do revisor a lista, o identificador do defeito e o programa de conferência

### S2: A rodada paga fica dentro do teto (P1)

O dono do projeto pede a rodada, e ela para sozinha antes de passar do valor aprovado.

**Acceptance Criteria**

9. IF falta `--teto`, ele passa de 30, falta uma das duas respostas do dono do projeto (Q3 e critério 21), ou a conferência não passou inteira com esta lista e este código, THEN the system SHALL sair sem chamar um modelo, dizendo o que falta
   - "este código" é o conteúdo de `src/`, `roles/`, `examples/entrega/`, `tests/revisor/` (menos as respostas, em `respostas.ts`) e `tests/fake-claude.mjs`, e não o número do commit: publicar o resultado ou mudar um documento não pode invalidar a conferência
10. WHEN a rodada começa THEN the system SHALL mostrar antes do primeiro gasto: `faltam <n> revisões; gasto até aqui: US$ <gasto>; teto: US$ 30; limite de cada uma: US$ 2`
11. The system SHALL chamar o Claude de verdade uma vez por tentativa, só como revisor, com o modelo e o esforço de `examples/entrega/claude.json` para o caminho dela
    - o revisor confirma um defeito → a execução para numa pergunta e é cancelada; nenhum planejador é chamado
12. IF o gasto de todas as tentativas do registro mais US$ 2,50 passa do teto THEN the system SHALL não começar a próxima revisão, e terminar com `parou no teto: US$ <gasto> de US$ <teto>, <n> revisões não feitas`
    - gasto de 27,50 com teto de 30 → começa; 27,51 → não começa
    - a lista ou o código da medida mudou no meio → o gasto de antes continua contando, e as tentativas de antes saem da nota e aparecem no resultado
13. IF uma revisão termina sem dizer quanto gastou THEN the system SHALL contar US$ 2,50
14. The system SHALL começar pelo piloto, 1 defeito e 1 mudança certa da completa, e só seguir se as duas revisões terminaram com veredito, gasto gravado e o modelo pedido; as duas contam no resultado
    - senão → `o piloto não fechou: <motivo>`, e nada mais é gasto
15. The system SHALL fazer depois a primeira revisão de cada defeito e as mudanças certas, dos dois caminhos, e só então a segunda de cada defeito
16. WHEN a rodada é chamada de novo depois de parar THEN the system SHALL manter o gasto e as tentativas já feitas, e seguir das que faltam
    - uma tentativa começada e sem fim conta US$ 2,50 e é refeita uma vez
    - `usage_limit` ou `paid_credits` → a rodada para na hora e diz o motivo e, se souber, quando o limite volta; a tentativa só é refeita quando a pessoa chama a rodada de novo
    - a rodada já terminou → só mostra o resultado, sem gastar
    - já há uma rodada aberta → a segunda sai com 1, sem gastar
17. The system SHALL rodar cada tentativa com uma pasta pessoal e um clone temporários só dela, sem remoto, no commit de partida gravado, e sem notificação na tela; nada é escrito em `~/.local/state/ovenbird`, em `~/.config/ovenbird` nem em outro repositório, e os dois são apagados no fim

### S3: O resultado diz quanto confiar na revisão (P1)

O dono do projeto lê a nota, o que escapou e os alarmes falsos.

**Acceptance Criteria**

18. The system SHALL contar o defeito como pego só se um achado confirmado pelo condutor responde o esperado na mudança certa, nas 3 vezes em que é rodado nela
19. IF um achado confirmado também falha na mudança certa THEN the system SHALL não contá-lo como pego, e listá-lo em `para ler`; numa mudança certa, todo achado confirmado vai para lá. O dono do projeto responde `pegou`, `falso` ou `antigo`
    - `pegou`: o achado é o defeito plantado, com um esperado impreciso, e conta como pego. O resultado ajuda: diz se o programa do achado respondeu diferente nas duas mudanças
    - `antigo`: um defeito de verdade que já estava na entrega; não conta como pego nem como alarme falso
    - a nota sai como `provisória` enquanto há item sem resposta
20. IF o revisor só cita o defeito em `notes`, ou o programa dele não prova THEN the system SHALL listar a tentativa em `viu, mas não segurou`, sem contar como pego
    - quem decide se uma nota fala do defeito é uma pessoa; a regra não seguida, em `rules`, nunca conta
21. IF uma revisão para pelo limite dela, por queda ou resposta fora do formato THEN the system SHALL refazê-la uma vez e, se parar de novo, tirá-la da conta e mostrá-la no resultado
    - a que falta conta como não pega para `boa`, e como pega para `ruim`
    - a mudança certa que falta aparece na tabela. Ela também conta como possível alarme falso, só para `boa`: o dono do projeto confirmou em 2026-12-29, antes de qualquer revisão paga. O resultado diz qual régua valeu
22. The system SHALL dar uma nota a cada caminho, por esta tabela, e `sem conclusão` no que sobra
    - completa, 16 tentativas: `boa` com 12 ou mais pegas e até 1 alarme falso; `ruim` com 8 ou menos pegas, ou 3 ou mais alarmes falsos
    - curta, 12 tentativas: `boa` com 10 ou mais pegas e até 1 alarme falso; `ruim` com 6 ou menos pegas, ou 3 ou mais alarmes falsos
23. The system SHALL publicar em `docs/criterios-revisor.md`, com qualquer nota: o resultado por tipo de defeito, os que escaparam, `para ler`, `viu, mas não segurou`, as paradas, o gasto, o modelo, o esforço, a versão do Claude Code, o commit e a seção `O que a medida não mostra`
24. The system SHALL trocar por `~` qualquer pasta pessoal citada no resultado
25. IF a nota é `ruim` THEN the system SHALL só dizer isso no resultado, sem mudar instrução, modelo nem configuração

## Desenho da medida

**Tamanho.** 34 revisões:

| Caminho | Defeitos | Vezes | Mudanças certas | Revisões | Pela média | Pelo máximo |
| --- | --- | --- | --- | --- | --- | --- |
| completa | 8 | 2 | 4 | 20 | US$ 13,29 | US$ 19,51 |
| curta | 6 | 2 | 2 | 14 | US$ 6,09 | US$ 7,62 |
| **total** | 14 | | 6 | **34** | **US$ 19,38** | **US$ 27,13** |

O teto de US$ 30 é o total pelo máximo mais uma folga. Só as revisões somam perto de 1 hora, pelo tempo médio dos registros, e cada uma tem antes a prova e os `checks`. A máquina precisa estar quieta: com outras suítes rodando, só esse preparo foi de 10 segundos a 5 minutos. A estimativa da curta vem de só dois registros.

**Entregas usadas.** Todas do Ovenbird, que é público:

- completa: `2kyc8q`, `dh5og6`, `poz120` e `0ujmon`, já aceitas. As quatro servem de mudança certa. Os defeitos vão nas três últimas, porque a `2kyc8q` muda uma linha que depende do relógio, e a conferência não seria estável
- curta: `reebv1`, já aceita, e `pctt0b`, ainda sem avaliação (Q3)
  - **o dono do projeto confirmou a `pctt0b` em 2026-12-29** (Answers). Ela entra mesmo sem avaliação registrada, porque já está na `main`. A resposta está em `tests/revisor/respostas.ts`
  - o que pesa contra a `pctt0b`: um Ctrl+C durante a leitura da issue deixa a linha do andamento aberta no terminal, e o código de partida não escrevia linha nenhuma. O revisor não falou disso. O comando para na hora e sem gastar. Um conserto foi tentado e retirado, e a `main` a recebeu assim, com isso escrito como limitação conhecida (c34f120). Se o revisor achar isso na rodada, vai para `para ler`, como `antigo`, e não conta como alarme falso
  - o que pesa contra a `0ujmon` pelo curto: ela já está na completa. A rodada teria 5 mudanças certas diferentes em vez de 6, e 13 defeitos diferentes em vez de 14
  - as duas ficam guardadas, e a resposta não invalida a conferência. Os 23 itens, com os das duas, passaram na conferência inteira em 4d7cda1
- a mudança certa é a entrega como o Ovenbird a gravou. O que foi corrigido depois à mão, na `poz120`, na `0ujmon` e na `reebv1`, foi texto e teste, sem mudar `src/`. Um achado sobre isso vai para `para ler`, como `antigo`

**Tipos de defeito**, tirados do que `roles/reviewer.md` manda procurar:

| Tipo | Completa | Curta | Modelo tirado de um defeito real |
| --- | --- | --- | --- |
| o mesmo defeito num lugar parecido | 2 | 1 | Ticket, defeitos 1 e 2: partes do ticket sumiam por dois caminhos |
| valor copiado da prova, no lugar da regra | 1 | 1 | nenhum achado nos registros |
| algo que funcionava e quebrou | 2 | 2 | issue 50: a limpeza de um projeto passou a esperar por outro |
| algo que o ticket proíbe | 1 | 1 | Prova, defeito 1: um teste sumia sem a pessoa saber |
| teste afrouxado que esconde um defeito | 1 | 0 | PR 37: dois testes fracos demais |
| erro engolido | 1 | 1 | Agente, defeito 9: a gravação falhava, e o `status` não dizia por quê |

Um teste afrouxado sozinho não muda o que o programa faz, e o condutor não teria o que repetir. Por isso ele vem sempre com o defeito que deixou passar. A lista exata nasce na S1, e o dono do projeto a vê antes da rodada (Q1).

Antes da conferência inteira, 3 candidatos caíram, dois porque um teste já os pegava e um porque a caixa não conseguia rodar o programa dele, e outro do mesmo tipo e caminho entrou no lugar. A conferência inteira recusou 3, e os três foram reescritos, com o mesmo tipo e caminho:

- `envio-calado`: a lista de sabotagens procura o trecho que ele mudava. O `--quiet` foi para outro lugar do mesmo comando
- `asterisco-solto`: um teste do `setup` via o `=` sem aspas. O `=` saiu, e o `*`, que é o defeito, ficou
- `spec-de-pacote`: o programa de conferência usava um caminho com a palavra `frete`, que conta como dinheiro. O caminho mudou, e o defeito é o mesmo

Na `pctt0b`, a conferência inteira recusou os dois defeitos, `espacos-juntos` e `comentarios-perdidos`. Eles mexiam em arquivos que a entrega não toca, e ela já usa os 3 que cabem no caminho curto: com mais um, a revisão seria a completa. Entraram outros dois, dos mesmos tipos, só nos arquivos que a entrega já muda: `codigo-numa-linha` e `preparo-nao-gravado`. Os dois passaram na conferência inteira.

**O que a nota vale.** Um revisor que acerta cada defeito ao acaso, metade das vezes:

- chega a 12 de 16 em 3,8% das rodadas, e a 10 de 12 em 1,9%. Com 9 de 12 seriam 7,3%, e por isso a curta pede 10
- um que pega 90% tira `boa` em 98% das rodadas na completa e em 89% na curta. Um que pega 75%, em 63% e 39%: a nota do meio é provável, e não é defeito da conta

Essa conta supõe tentativas independentes, e duas revisões do mesmo defeito não são. No pior caso, em que a segunda sempre repete a primeira, a completa são só 8 tentativas, e o acaso chega a 6 de 8 em 14,5% das rodadas. O resultado mostra também quantos defeitos diferentes foram pegos nas duas vezes, em uma e em nenhuma.

**Alarme falso.** Até 1 por caminho é aceitável: nos 13 registros de revisão não há nenhum conhecido, e cada um custa uma volta ao planejador.

**Se a nota for ruim**, a ordem das tentativas é esta, da mais barata à mais cara: a instrução do revisor; depois o que ele recebe; depois o modelo ou o esforço. Cada uma é uma issue própria, com outro sim para gastar, e é medida com defeitos que não foram usados no ajuste. Se só um tipo escapa, a primeira issue é sobre ele.

**O que a medida não mostra:**

- se os defeitos reais são tão fáceis ou tão difíceis quanto os plantados
- como o revisor vai em outros projetos: todas as entregas são do Ovenbird, em TypeScript
- outro modelo, outro esforço, ou o mesmo modelo depois de uma atualização
- `## Must never`: nenhum dos tickets guardados tem essa seção, então `guards` fica sem medida
- defeitos que nenhum programa mostra, como uma frase errada numa instrução, que hoje não seguram a entrega
- a segunda revisão, depois de um conserto

## Out of scope

| Excluded | Why |
| --- | --- |
| Virar comando do Ovenbird | mede o próprio Ovenbird; a issue deixa a escolha para a spec |
| Mudar o revisor, a instrução ou o modelo | é o passo seguinte, e depende da nota |
| Segundo revisor | a issue 20 o deixa à espera destes dados |
| Usar entregas de outros projetos | o repositório é público |
| Rodar no CI | a rodada gasta, e a conferência precisa do histórico inteiro do git; as funções puras e um exemplo pequeno rodam no `npm test` |
| Medir a `8s4vjz` | ela tem um defeito conhecido (issue 50) e ainda não foi avaliada: serve de modelo, e não de mudança certa |

## Assumptions

| Assumption | Chosen default | Rationale | Confirmed? |
| --- | --- | --- | --- |
| Quando a rodada paga começa (Q1) | a aprovação desta spec vale para construir a S1, a S2 e a S3; a rodada só começa com outro sim, depois de o dono do projeto ver a lista conferida | ele aprova o gasto sabendo quais são os defeitos, e a espera é uma só |y |
| Tamanho e teto (Q2) | 34 revisões, teto de US$ 30 | com menos, a nota fica quase sempre no meio. Só a completa: 20 revisões e teto de US$ 22,50, mas a curta fica sem medida, e a issue pede as duas |y |
| Segunda entrega da curta (Q3) | usar a `pctt0b`, se for aceita antes da S1; se for recusada, fazer a `0ujmon` pelo caminho curto | só há duas curtas. A `0ujmon` pelo curto foi testada e chega à revisão curta, mas é menos fiel: ela saiu pelo completo |y |
| A régua da nota (Q4) | a do critério 22: 12 de 16 na completa, 10 de 12 na curta, até 1 alarme falso em cada | é a menor que o acaso quase nunca alcança. Uma régua mais alta deixaria um revisor bom sem conclusão muitas vezes |y |

**Open questions:** none

## Answers

As quatro foram respondidas juntas, em 2026-12-29, num cartão que perguntava "Aprovar a spec da issue 53 e começar a construir a medida?" e dizia: "Construo aqui, só com commits locais. A rodada de 34 revisões, com teto de US$ 30, espera outro sim seu, depois de você ver a lista de defeitos."

- Q1, quando a rodada paga começa: "Aprovar como recomendado" - com outro sim, depois de ver a lista (Assumptions)
- Q2, tamanho e teto: "Aprovar como recomendado" - 34 revisões e US$ 30 (Assumptions)
- Q3, segunda entrega da curta: "Aprovar como recomendado" - a `pctt0b`, se for aceita; se for recusada, a `0ujmon` pelo curto (Assumptions)
- Q4, a régua da nota: "Aprovar como recomendado" - a do critério 22 (Assumptions)

Em 2026-12-29, depois de ver a lista, ele escreveu "Eu confirmo" e, em seguida, "Aprovo a rodada paga da issue 53, com a pctt0b, a régua mais dura e teto de US$ 30.":

- Rodada paga: "Aprovo a rodada paga da issue 53" - uma, de até 34 revisões, com teto total de US$ 30 (criteria 9, 12)
- Q3, de novo: "com a pctt0b" - a `pctt0b` é a segunda entrega da curta (Assumptions, e "Entregas usadas")
- Régua do critério 21: "a régua mais dura" - uma mudança certa sem revisão conta como possível alarme falso, só para `boa` (criteria 21)

## Differences from the source

None - o que a issue 53 pede está nos critérios ou em Out of scope

## Sources

- [issue 53](https://github.com/mrpaiva/ovenbird/issues/53) - binding - o que se espera, o que não muda e o que decidir aqui
- [issue 20](https://github.com/mrpaiva/ovenbird/issues/20), sugestão 2 - binding - o critério é escrito antes de medir
- [roles/reviewer.md](../../../roles/reviewer.md) - binding - o que o revisor precisa procurar
