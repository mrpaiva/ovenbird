verified_sha: 44408e55295ead1e4158143cec22493a5708f1e9
fix_pass_sha: 918e73b82ec2f4c0dcc9feb99033dd810949ba1a
second_read_sha: 934d94d
third_read_sha: f263eea
fourth_read_sha: 63d2f8e

# Revisão da fatia Medir o revisor

Feita em 2026-12-29 por um agente que não escreveu o código. Ele comparou o pedido, a resposta "Aprovar como recomendado", os 25 critérios e cada linha de `Must never` com o que foi construído. Nenhum modelo foi chamado.

**Veredito: aprovada com correções.** A trava do gasto se sustenta na leitura e nos testes: sem a resposta da Q3 a rodada não começa, o teto soma o registro inteiro, só o revisor é de verdade, e nenhuma regra ou defeito leva ao planejador. Quatro defeitos foram confirmados, todos no resultado, e não no gasto. O 1 e o 2 precisam de conserto antes da rodada paga, porque a página diria algo errado sobre o revisor.

## Findings

### 1. Um alarme falso numa mudança certa some do resultado (alta)

- Pedido, item 2: "quantos achados falsos ele fez nas mudanças sem defeito plantado". Critérios 19 e 22.
- Onde: `judgeRound`, em `tests/revisor/nota.ts`.
- Causa: só vai para `Para ler` o achado confirmado com `right` diferente de 3. Numa mudança certa, um achado que o condutor confirmou e que depois responde o esperado nas 3 vezes não é pego, não é alarme e não é listado. É o caso de um programa instável, e a spec já diz que a `2kyc8q` depende do relógio.
- Prova: rodada com o Claude de mentira sobre a mudança certa. O programa do achado responde `0` até um instante, e `1` depois dele; o esperado é `1`. A tela disse `certa, vez 1: 1 achado(s) confirmado(s)`, e o registro ficou com `confirmed: true, right: 3`. A conta deu `falseAlarms: 0, provisional: false`, e o achado não aparece em lugar nenhum do resultado.
- Esperado: numa mudança certa, todo achado confirmado vai para `Para ler`. Ele teria segurado a entrega.

### 2. Depois de uma mudança no código, `rodar` troca o resultado publicado por um vazio (média)

- Critérios 12, 16 e 23.
- Onde: `publishResult`, em `tests/revisor/rodada.ts`, chamada por `round`, em `run.ts`, mesmo quando a rodada nem começou.
- Causa: ela publica quando o que falta não cabe no teto. Com outro resumo do código falta tudo, e o gasto antigo continua contando.
- Prova: registro com US$ 27,60 e o resultado publicado (`completa: 1 de 2`). Com outro resumo e teto de 30, `runRound` disse `falta conferir com esta lista e este código`, sem gastar. `publishResult`, que `round` chama em seguida, devolveu `true`, e o documento passou a dizer `Rodada de - a -, com o Claude Code nenhum, no commit nenhum` e `completa: 0 de 2`.
- Alcance: toda rodada que para no teto de 30 fica acima de US$ 27,50. Basta mudar algo em `src/` e chamar `rodar` de novo. O registro não se perde, mas a página pública sim.
- Esperado: sem nenhuma tentativa deste código, ou com a conferência faltando, não mexer no documento.

### 3. A nota sai `boa`, com "0 revisões que faltaram", sem quase nenhuma mudança certa revisada (média)

- Critérios 21 e 22.
- Onde: `totalOf`, em `tests/revisor/nota.ts`: `missing` só conta as revisões com defeito plantado.
- Prova: lista de verdade, com os 14 defeitos pegos nas duas vezes, e 5 das 6 mudanças certas paradas duas vezes por `time_limit`. As linhas saem `completa | boa | 16 de 16 | 0 | 0` e `curta | boa | 12 de 12 | 0 | 0`. Só a seção `Paradas` cita as que faltaram. Na curta, nenhuma mudança certa foi revisada, e a tabela afirma 0 alarmes falsos.
- Esperado: a coluna contar também as mudanças certas que faltaram. O que isso faz com a nota a spec não diz: é uma pergunta para o dono do projeto.

### 4. `ler` guarda a resposta e não atualiza o resultado se a rodada parou num teto menor que 30 (baixa)

- Critério 19: a nota deixa de ser provisória quando não há item sem resposta.
- Onde: `read`, em `tests/revisor/run.ts`: publica com o teto máximo, e não com o da rodada, e ignora o `false` que volta.
- Prova: gasto de US$ 18 e resultado publicado com teto de 20, com `1.1` sem resposta. Depois de `readFinding('1.1', 'pegou')`, `publishResult` devolveu `false`. O documento continuou com `0 de 2`, `(provisória)` e `Resposta: **falta**`. Pelo código, o comando sai com 0 e não diz nada.
- Contorno: chamar de novo `rodar` com o mesmo teto.

## Notes

Nenhuma destas foi provada, salvo onde está dito.

- Os itens da lista de verdade não foram conferidos nesta revisão, porque cada um roda a suíte inteira. Também não achei nenhum registro de conferência nesta máquina. A spec pede que o dono do projeto veja a lista conferida antes do outro sim.
- Uma mudança em `src/` ou `roles/` depois da rodada faz `ler` recusar toda resposta pendente (visto: `1.1 não está em para ler; o que está: nada`). Vem da regra do critério 12, mas a nota provisória não fecha mais: convém responder antes de qualquer merge.
- Num defeito plantado, um achado instável e sem relação com ele conta como pego se responder o esperado nas 3 vezes. É a letra do critério 18.
- Uma queda de rede ou um login vencido depois do piloto conta US$ 2,50 por tentativa sem gasto conhecido, duas por item, e pode levar ao teto sem ter gasto. Segue o critério 13.
- Se rodar os achados na mudança certa falhar depois de o revisor responder, o fim não é gravado: conta US$ 2,50, e a revisão já paga é refeita.
- Os programas dos achados são apagados com a pasta da tentativa. Quem responde a `Para ler` só tem o texto, o lugar, o esperado e o que veio.
- `ler` escreve no registro sem pegar a trava da rodada.
- `ler` com a rodada pela metade guarda a resposta e não diz nada na tela.
- O caminho de pasta pessoal num programa de `defeitos/` só é recusado por um teste do `npm test`, e não pela conferência (critério 6).
- As suítes já rodadas ficam guardadas pela árvore do git: uma falha da máquina que se repita na segunda vez fica valendo até alguém apagar `suites.json`.
- O piloto exige o nome exato do modelo, e o Ovenbird aceita também um nome com data. Os 13 registros de revisão trazem o nome exato, então hoje não atrapalha.

## O que rodou

- `npm run typecheck`, e os arquivos `m1-check` (13 testes), `m2-round` (15), `m3-grade` (13) e `deadlines` (4): todos passam.
- As sondas dos quatro achados, fora do repositório.
- Não rodaram: a suíte inteira, `npm run sabotage`, `npm run revisor` sobre a lista de verdade e qualquer chamada de modelo.

## Segunda leitura: os defeitos e o que mudou depois da revisão

Feita em 2026-12-29, no commit 934d94d, por outro agente que não escreveu o código. Por leitura e com sondas de função pura; nenhum teste rodou, porque outra execução usava a máquina.

**Veredito:** não liberar a rodada paga antes de corrigir os dois achados abaixo. Os 14 defeitos usados servem. Os achados 1, 2 e 4 da revisão estão resolvidos, e o 3 em parte, como está escrito. O merge da `main` não estragou a medida: ela ainda mede só o revisor, com o modelo e o esforço de `examples/entrega/claude.json`.

1. **Média: a trava da Q3 deixou de existir em fe6cf66.** A escolha provisória entrou no lugar da resposta, e `rodar` só recusava quando não havia nenhuma. Com a conferência inteira, a rodada paga começaria sem a resposta que o critério 9 pede. Nenhum teste cobria isso. Corrigido: a escolha provisória saiu do código, a resposta tem um arquivo só dela, fora do resumo da medida, e há um teste.
2. **Média: o motivo escrito contra a `pctt0b` estava errado.** A spec dizia que o defeito foi corrigido à mão em ea9141a. Esse conserto foi tentado e retirado, e a linha aberta é uma limitação conhecida, escrita na `main`. Corrigido na spec e no documento.

Os defeitos reescritos, `envio-calado`, `asterisco-solto` e `spec-de-pacote`, servem: tipo, caminho e descrição batem com a edição, e não há pista no código. Dos outros 11, todos servem, com duas ressalvas: em `pr-de-outro` o teste é novo na entrega, e o revisor vê um teste fraco, e não um que foi afrouxado; `aviso-de-ilegivel-curto` é o mesmo defeito de `aviso-de-ilegivel`, visto pela revisão curta.

Notas, sem conserto:

- Depois de uma rodada completa, chamar `rodar` com outro código pode trocar o resultado publicado por um com poucas revisões. Segue o critério 12: convém não chamar `rodar` de novo depois de um merge.
- `npm run revisor` sem argumentos confere também os itens da alternativa que não for escolhida.

Não rodaram nesta leitura: `npm test`, `npm run sabotage` e `npm run revisor`. Os testes do conserto também não rodaram ainda. Sete defeitos passam pelo comando inteiro e foram vistos só por leitura. Só a conferência no código atual prova que os 20 itens ainda servem.

## Terceira leitura: os 2 defeitos novos da `pctt0b` e as duas respostas

Feita em 2026-12-29, no commit f263eea, por outro agente que não escreveu o código, por leitura e com sondas de função pura.

**Veredito:** `codigo-numa-linha` e `preparo-nao-gravado` servem, pela leitura: são reais, plausíveis, do tipo declarado, não têm pista no código e ficam nos arquivos que a entrega já muda. A rodada paga recusa quando falta qualquer uma das duas respostas, e a conta da nota `boa` está certa nos limites.

1. **Baixa: trocar a resposta da Q3 no meio da rodada sumia com revisões já pagas, sem dizer.** O gasto continuava no teto, mas o resultado não citava a tentativa, como o critério 12 pede. Corrigido, com teste.

Das notas, duas viraram conserto: o resultado agora diz qual resposta do critério 21 valeu, e a descrição do `codigo-numa-linha` ficou mais exata.

Não rodaram nesta leitura: `npm test`, a conferência e o programa do `preparo-nao-gravado`. Fora dela, os dois programas rodaram uma vez na caixa, com a resposta esperada na mudança certa e no código de partida, e outra na mudança com o defeito. Falta a conferência inteira.

## Depois das leituras

Escrito por quem construiu, em 2026-12-29. Não é uma revisão.

- A conferência inteira passou em 4d7cda1: os 23 itens servem.
- A rodada paga foi feita em 697cfc3 e está publicada. Quem construiu leu todos os achados: cada um fala do defeito plantado na entrega dele.
- As entregas guardadas em `tests/revisor/entregas` foram relidas inteiras: nenhum nome de pessoa, caminho de máquina, sessão, e-mail de verdade ou dado de outro projeto.

## Quarta leitura: o conserto 4d7cda1, o resultado e a junção da `main`

Feita em 2026-12-29, em 63d2f8e, por outro agente que não escreveu o código. Nenhum modelo foi chamado.

**Veredito: aprovado, com dois ajustes de texto.** Nenhum muda a nota.

1. **Baixa.** A página não dizia que o revisor viu dois defeitos reais nas entregas certas e só os anotou, e `Viu, mas não segurou: Nada` podia parecer que não viu mais nada. Os dois foram reproduzidos no código de hoje. **Corrigido no texto:** estão em `O que a medida não mostra`. O conserto deles é em `src/`, fora desta fatia.
2. **Baixa.** "Nas entregas medidas ela continuou certa" não valia para toda a documentação: na `reebv1`, uma linha da spec do caminho curto ainda dizia `0 arquivos previstos`. **Corrigido:** a frase fala só da documentação do comportamento quebrado.

O que ela conferiu:

- **O conserto 4d7cda1:** cumpre os critérios 12 e 21 a 23. O teste dele falha no código anterior, na frase esperada, e não por import.
- **O resultado:** a conta refeita do registro, sem `nota.ts`, dá os mesmos números, e o bloco publicado é igual ao que o programa gera. Os 30 achados confirmados falam do defeito plantado.
- **A junção:** refeita com o git, dá a mesma árvore. Os argumentos da chamada do revisor são iguais antes e depois.

Notas:

- Uma segunda rodada não cabe no que sobra do teto. A página agora diz isso.
- O outro sim do dono do projeto é só regra escrita: com as respostas preenchidas e uma conferência nova, `rodar --teto 30` começaria a gastar.
- O nome `ovenbird-medida-` aparece em `/proc/self/mountinfo`, dentro da caixa. Não diz que há defeito, e nada indica que o revisor olhou. Mudar agora trocaria o código medido.
- `asterisco-solto` e `spec-de-pacote` chamam atenção por ficarem longe do que o ticket pede.
- As conversas do revisor não foram guardadas, e o registro confirma o modelo, mas não o esforço.
- Não rodou: a suíte inteira, a sabotagem, a conferência dos defeitos e os programas dos achados, que foram apagados com as tentativas.

Os ajustes de texto desta leitura não passaram por outra.

## Depois da medida: o comando com quebra de linha (issue #81)

Revisão da entrega `ewuw2v`, commit dcae608, feita em 2027-01-01 por outro agente, que não escreveu o código. **Os quatro critérios do ticket passam, sem defeito de comportamento no `bash`.**

- **Ida e volta:** 121.456 palavras, com todos os códigos de 1 a 0x2fff em cinco posições e 60 mil sorteios. O `bash` devolveu todas byte por byte, também com a expansão de `!` ligada. Nenhuma saiu em mais de uma linha.
- **O que já valia:** contra 5e7c49e, um argumento sem caractere que não se vê só mudou nos espaços das pontas, e `oneLine` não mudou.
- **Sabotagens:** 12 em `src/errors.ts` e `src/handoff.ts`; 5 caíram, uma é equivalente e 6 escaparam.

Corrigido à mão depois da revisão, em outro commit:

1. O comentário de `shellWord` dizia que `$'...'` vale no `ksh`. Ali `\x` consome mais de dois algarismos: só `\n` e `\t` valem.
2. `docs/criterios-revisor.md` dizia que os dois defeitos anotados continuam no código de hoje.
3. Os testes ganharam os caracteres das seis sabotagens que escapavam, como o `\x01` seguido de `4`, que prova o zero da frente. As seis caem agora.

## Depois da medida: os espaços da segunda leitura (issue #82)

Revisão da entrega `lckkns`, commit a8326d1, feita em 2027-01-01 por outro agente, que não escreveu o código. **Os três critérios do ticket passam, sem defeito.**

- **Sorteios, contra 9d2341d:** em 100 mil textos com espaços seguidos, juntar as linhas sem o recuo devolve o texto inteiro, e nenhuma linha acaba em espaço. Em 100 mil sem espaços seguidos, a saída é igual à de antes.
- **Sabotagens:** 9 em `wrap`, e 7 caíram. Uma que escapou, contar o emoji como duas letras, ganhou um teste na junção. A outra só muda algo num espaço comum depois de um espaço que não quebra linha, e fica sem teste.
- **Na junção com a #81:** a abertura da lista em `docs/criterios-revisor.md` e os dois itens dizem agora que os defeitos foram corrigidos depois da medida.
