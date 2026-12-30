# Revisão da fatia Plano mais barato

A S1 é entregue em três partes, todas da [issue 30](https://github.com/mrpaiva/ovenbird/issues/30), e cada uma tem a sua revisão.

## A mensagem de quem continua (critérios 2 e 3, sem ligar)

O código foi escrito pelo Ovenbird, na execução `i1psvc`, cujo revisor não confirmou defeito. Esta revisão é outra: um agente que não escreveu o código conferiu o commit aa3492f contra o ticket e a spec. As sondas não ficaram no repositório.

**Veredito: aprovado.** Nenhum defeito encontrado.

| Critério | Resultado | Prova |
| --- | --- | --- |
| 2: lista o que mudou, nasceu ou sumiu, também o que voltou ao que era | passa | testes com três árvores, e 14 nomes estranhos por fora |
| 2: uma árvore que não pode ser lida dá `BrokenCopy`, sem lista pela metade | passa | testes no começo, no meio, no fim e sozinha |
| 2: texto fixo, título e lista, ou `nenhum` | passa | testes que comparam a mensagem inteira |
| 3: vai o que pode ter mudado, e só isso | passa | texto guardado, comparação por seção e 17 trechos proibidos |
| `writePrompt` e `writeContinue` iguais, letra por letra | passa | texto guardado, e os dois códigos lado a lado em cerca de 2,5 milhões de pedidos, sem diferença. Metade das combinações de campos entrou na conta, e não todas |
| Nenhuma execução muda | passa | `src/agent.ts` não muda |

### Erros plantados

Foram 20, um de cada vez, e os testes da entrega pegaram 13. Dos sete que passaram, um é pego por `tests/a4-outcomes.test.ts`. Para os outros seis entraram quatro testes, depois da revisão: a ordem da lista, o aviso de que as regras não couberam, o que já foi tentado e as respostas depois do último passo, e o plano pronto e a aprovação sem texto, que não aparecem.

### Limites

- Uma seção que some não é anunciada: se havia outra execução no plano anterior e agora não há, a mensagem só não fala dela, e a conversa ainda lembra.
- A lista não tem tamanho máximo: 20 mil arquivos deram uma mensagem de 389 mil caracteres.
- Num nome com byte inválido, ele vira `�`; um espaço na ponta some.

## Decidir quando continuar (critérios 1, 4, 5, 7 e 8, sem ligar)

O código foi escrito pelo Ovenbird, na execução `u9igao`, em dois planos: o revisor dele achou uma comparação errada pelo número da visita, já corrigida. Esta revisão é outra: um agente que não escreveu o código conferiu o commit b8d910a contra o ticket e a spec. As sondas não ficaram no repositório.

**Veredito: aprovado, com um defeito pequeno, já corrigido.**

### O defeito

`windowOf` usava a primeira janela de um nome parecido, mesmo com o nome exato ao lado: `claude-opus-5` também é o começo de `claude-opus-5-6`. Com as duas na mesma saída, a conversa podia continuar perto do fim da janela. Agora vale o nome igual e, entre os parecidos, o mais comprido. O teste novo falha no código de antes.

### Critérios

| Critério | Resultado | Prova |
| --- | --- | --- |
| 1: continua a última resposta do planejador | passa, só a decisão | pergunta à pessoa, segunda conversa e árvores em ordem |
| 4: cada linha que abre outra conversa | passa | 3299 s e 3300 s; 500.000 e 500.001; 100.000 e 100.001; base, prova, caminho, versão, espera e gasto não dito |
| 5: resumo, ou tentativa | passa | em qualquer trecho da conversa |
| 7: visita interrompida | passa, só a decisão | retomada, conversa sem resposta e nova prova abandonada |
| 8: gasto já contado | passa, só o valor | 3,10 e depois 4,75 dão 4,75 |
| O resto do estado não muda | passa | `computeState` de antes e de agora iguais em 6.000 históricos sorteados |

### Erros plantados

Foram 23, um de cada vez, e os testes da entrega pegaram 18. Entraram testes para três dos cinco que passaram: resumo só no último trecho, visita reconhecida pelo último início e janela da saída mais velha. Os outros dois só trocam a resposta por uma que a comparação da versão do ticket já recusa.

### Limites

- Relógio que andou para trás, com a hora da saída no futuro: a conversa continua.
- Se o planejador puder abrir subagentes, a fala de um deles contaria como a última. Hoje ele não pode.

## Ligar nas execuções (critérios 1 a 10)

O código foi escrito pelo Ovenbird, na execução `s9ts5v`. Esta revisão é outra: um agente que não escreveu o código conferiu o commit 7e3cb87 contra o ticket e a spec, com o `bwrap` e o Claude Code de verdade. As sondas não ficaram no repositório.

**Veredito: aprovado.** Nenhum defeito no código. Os testes que faltavam e os documentos foram acertados depois, e quem conferiu esses acertos foi quem os escreveu.

| Critério | Resultado | Prova |
| --- | --- | --- |
| 1 e 10: só o planejador continua a conversa | passa | duas paradas, pergunta respondida e dois passos de planejador; os outros papéis abrem outra |
| 2 e 3: a mensagem traz o que mudou, com a pasta como está agora | passa | arquivo mudado durante a parada, defeito da revisão e prova que falhou de novo |
| 4 e 5: quando abre outra | passa | tempo, conversa ou saída que sumiu, árvore que falta, prova, base, vaga e resumo |
| 6: `--autocompact 1M` só no planejador | passa | argumentos de todos os papéis, e o Claude Code de verdade |
| 7: visita interrompida | passa | queda antes e depois de o modelo falar, limite de gasto, resposta que ficou no disco |
| 8: soma só o gasto novo | passa | 3,10 e depois 4,75 dão 4,75 na execução, com limite de 1 na segunda chamada |
| 9: execução antiga | passa | `comum.md` de antes, sem `roles_broken` |

### Erros plantados

Foram 12, um de cada vez, e os testes da entrega pegaram 8. Depois da revisão, entraram três testes e uma conferência num teste que já existia:

- a saída de um só dos trechos que sumiu, lida como um resumo vazio;
- o diff tirado da árvore do começo da visita, e não da pasta como está agora;
- o passo atual no lugar do passo em que o trecho começou, num fluxo com dois passos de planejador;
- a queda do condutor antes de o modelo falar, tratada como um gasto não dito de outra visita.

Os quatro falham com o erro correspondente plantado.

### Limites

- Um arquivo mudado durante uma parada, e desfeito antes do plano seguinte, não aparece na lista.
- Se o programa recusa sempre a conversa antes de o modelo falar (`agent_broken`), cada retomada tenta a mesma, até passarem os 55 minutos.
- A lista não tem tamanho máximo: 20 mil arquivos deram uma mensagem de 666 mil caracteres.
