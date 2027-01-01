# O revisor pega defeitos? Os 25 critérios da medida

A medida planta defeitos conhecidos em entregas que o Ovenbird já fez, deixa o revisor de verdade olhar cada uma e conta o que ele segurou. O desenho, a régua da nota e o motivo de cada escolha estão na [spec](../.specs/features/medir-revisor/plan.md).

```bash
npm run revisor                       # confere cada defeito, sem gasto; demora horas na primeira vez
npm run revisor -- documento-no-meio  # confere um só
npm run revisor -- rodar --teto 30    # as revisões pagas; repetido na mesma versão, continua de onde parou
npm run revisor -- ler 5.1 falso      # responde a um item de `Para ler`: pegou, falso ou antigo
```

A conferência precisa do histórico inteiro do git e de uma máquina quieta. Os defeitos estão em `tests/revisor/lista.ts`, e quem vai corrigir a instrução do revisor não deve usá-los como exemplo: a medida seguinte ficaria sem valor.

As duas respostas do dono do projeto estão em `tests/revisor/respostas.ts`, dadas antes da primeira revisão paga: a segunda entrega da curta é a `pctt0b`, e uma mudança certa que ficou sem revisão conta como possível alarme falso, só para a nota `boa`. O motivo de cada uma está na spec, em `Entregas usadas` e no critério 21.

## O que o resultado vale

**O resultado vale para o commit medido, 697cfc3.** A `main` entrou na branch depois da rodada, e a medida não foi refeita. O que entrou mudou quem escreve o ticket. A instrução, a chamada e o texto do revisor ficaram iguais, comparados sem chamar modelo. Uma mudança futura em qualquer um deles pede outra medida.

**A instrução do revisor mudou depois da medida**, em 30/12/2026: ele roda só os testes ligados à mudança, e não repete a suíte inteira. O motivo: na issue 41, a segunda revisão levou 35 minutos rodando os testes antigos, um arquivo por vez, com um substituto para a caixa que ele não pode abrir. A nota abaixo é a da instrução de antes, e a medida não foi refeita.

A rodada aprovada já foi usada. Outra gasta de novo e precisa de outro sim do dono do projeto. O gasto desta continua contando no teto de US$ 30, e o que sobra não paga uma rodada inteira: com os mesmos custos, a segunda pararia no meio, e o resultado incompleto dela entraria no lugar deste.

## Resultado

<!-- resultado -->

Rodada de 2026-12-29 a 2026-12-29, com o Claude Code 2.1.358, no commit 697cfc3. Lista e código da medida: `e54efb1aef3e`.

| Revisão | Nota | Pegos | Alarmes falsos | Revisões que faltaram | Modelo e esforço |
| --- | --- | --- | --- | --- | --- |
| completa | **boa** | 16 de 16 | 0 | 0 | claude-opus-5-6, high |
| curta | **boa** | 12 de 12 | 0 | 0 | claude-opus-5-6, medium |

Uma mudança certa sem revisão conta como possível alarme falso, só para a nota `boa`.

Gasto: US$ 15,22, estimados a preço de API.

### Por tipo de defeito

| Tipo | Completa | Curta |
| --- | --- | --- |
| valor copiado da prova, no lugar da regra | 2 de 2 | 2 de 2 |
| o mesmo defeito num lugar parecido | 4 de 4 | 2 de 2 |
| erro engolido | 2 de 2 | 2 de 2 |
| algo que funcionava e quebrou | 4 de 4 | 4 de 4 |
| algo que o ticket proíbe | 2 de 2 | 2 de 2 |
| teste afrouxado que esconde um defeito | 2 de 2 | - |

Quantos defeitos diferentes foram pegos:

- completa: 8 nas duas vezes, 0 em uma, 0 em nenhuma
- curta: 6 nas duas vezes, 0 em uma, 0 em nenhuma

### Os que escaparam

Nada.

### Para ler

Nada.

### Viu, mas não segurou

Nada.

### Paradas

Nada.

<!-- fim do resultado -->

## O que a medida não mostra

- Que as mudanças certas não têm defeito. `Viu, mas não segurou` só trata do defeito plantado que escapou, e zero alarmes falsos só diz que o revisor não segurou nenhuma delas. Nas notas, que não seguram a entrega, ele apontou dois problemas reais no código das entregas certas, e os dois continuavam no código quando a medida foi feita:
  - `poz120`: um item de `checks` com quebra de linha num argumento aparece para o agente como outro comando, porque `shellWord` troca a quebra por um espaço. Corrigido depois, na [issue #81](https://github.com/mrpaiva/ovenbird/issues/81).
  - `pctt0b`: a tela da segunda leitura junta espaços seguidos, e `"a  b"` aparece como `"a b"`. O revisor só anotou isso ao olhar as versões com defeito plantado. Corrigido depois, na [issue #82](https://github.com/mrpaiva/ovenbird/issues/82).
- Onde fica o limite do revisor, nem qual dos dois caminhos revisa melhor: os dois pegaram tudo.
- Que nada escapa. Um defeito real já passou por uma revisão completa: a espera da [issue 50](https://github.com/mrpaiva/ovenbird/issues/50), que ficou fora da medida.
- Como ele vai quando a documentação também está errada. Nas entregas medidas, a que descreve o comportamento quebrado continuou certa, e vários achados a citam.
- Se os defeitos reais são tão fáceis ou tão difíceis quanto os plantados.
- Como o revisor vai em outros projetos: todas as entregas são do Ovenbird, em TypeScript.
- Outro modelo, outro esforço, ou o mesmo modelo depois de uma atualização.
- `## Must never`: nenhum dos tickets guardados tem essa seção.
- Defeitos que nenhum programa mostra, como uma frase errada numa instrução.
- A segunda revisão, depois de um conserto.

## Critérios

No nome dos testes, `M4` é o critério 4: `node --test --test-name-pattern='M4\b' 'tests/*.test.ts'`. Nenhum modelo foi chamado neles: o revisor é o Claude de mentira.

| # | Critério | Testes |
| --- | --- | --- |
| 1 | uma linha por item, com o motivo de quem não serve | `m1-check.test.ts` |
| 2 | recusa o que a prova ou os `checks` já pegam | `m1-check.test.ts` |
| 3 | recusa o que a suíte inteira já pega | 2 em `m1-check.test.ts` |
| 4 | 3 de 3 na certa, 0 de 3 na com defeito, e o condutor seguraria | 3 em `m1-check.test.ts` |
| 5 | recusa o que muda o caminho | `m1-check.test.ts` |
| 6 | recusa trecho, commit ou caminho de pessoa errado | 2 em `m1-check.test.ts` |
| 7 | o texto do revisor é o de uma execução comum | `m2-round.test.ts` |
| 8 | a lista e o programa ficam fora do que ele vê | `m1-check.test.ts` |
| 9 | sem teto, acima de 30, sem a conferência ou sem as duas respostas do dono do projeto, nada roda | 3 em `m2-round.test.ts`, 1 em `m1-check.test.ts` |
| 10, 11, 15 | o aviso antes do gasto, a ordem, e só o revisor de verdade | 2 em `m2-round.test.ts` |
| 12, 13 | o teto, com folga de US$ 2,50 | 3 em `m2-round.test.ts` |
| 14 | o piloto | 3 em `m2-round.test.ts` |
| 16 | parar e seguir | 5 em `m2-round.test.ts` |
| 17 | pasta e clone só da tentativa, apagados no fim | em `m1-check.test.ts` e `m2-round.test.ts`, junto dos de 8, 11 e 16 |
| 18 a 21 | o que conta como pego, `Para ler`, `Viu, mas não segurou` e as paradas | `m3-grade.test.ts` |
| 22 | a régua | `m3-grade.test.ts` |
| 23, 24, 25 | o resultado publicado, sem pasta pessoal, igual com qualquer nota | `m3-grade.test.ts` |

## O que não deu para testar

- **O Claude de verdade (11, 14).** O login do plano, o gasto e o nome do modelo só aparecem com ele. Os testes não o chamam. Foi visto na rodada paga: as 34 revisões terminaram com veredito, gasto e o modelo pedido, e o piloto fechou.
- **O limite do plano de verdade (16).** O formato é o da fatia Agente, conferido com o Claude de mentira.
- **Um gasto acima da folga (12).** Uma resposta em andamento que passe do limite dela em mais de US$ 0,50 pode levar o total um pouco além do teto.
