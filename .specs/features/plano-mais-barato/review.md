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
