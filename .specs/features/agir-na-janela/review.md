# Revisão da fatia Agir na janela

Quem revisou não construiu.

## Parte 2-2: o programa que recebe a resposta

Revisado: `2ac4bf4`, da execução `xnwn8w`, sobre `280a693`, em 2027-01-01. Os critérios valem aqui só no que toca `src/run-order.ts`; o lado do aplicativo é da parte 2-3.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 15 | passa | O texto `--seen 9` chega inteiro ao evento, e uma aprovação grava o mesmo evento que `ovenbird answer` |
| 16 | passa | Um número velho, uma resposta e uma execução que não existem são recusados com as frases do motor, e dois pedidos iguais gravam um só |
| 17 | passa | JSON cortado, outra versão, cada campo errado ou a mais, um byte que não é UTF-8 e 10.001 caracteres são recusados; 10.000 passam |
| 23 | passa | Com a saída fechada antes do pedido, a resposta é gravada, e o programa sai com 0 |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado. Oito quebras de propósito: os testes pegaram sete.

### Achados

- **Aceito.** A oitava quebra, tirar `askedAt`, não derruba teste. O número do último evento, que o pedido sempre traz, já recusa o que a hora recusaria.
- **Aceito.** Um campo a mais com o nome vazio é recusado, mas a frase sai sem nome. A janela nunca manda um.

## Parte 2-3, primeira metade: abrir o programa do pedido

Revisado: `955a699`, da execução `i43432`, sobre `bf69f89`, em 2027-01-01. Nada na janela usa `app/src/order.ts` ainda.

| # | Resultado | O que foi conferido |
| --- | --- | --- |
| 18 | passa | O pedido chega inteiro numa linha, sem argumento, e a recusa volta com as linhas do motor |
| 20 | passa | Sem resposta, com erro, com uma forma que não é das duas ou sem o programa, volta o motivo, e a promessa nunca é recusada |
| 23 | passa | Com quem chamou morto por `SIGKILL` no grupo inteiro, o programa vai até o fim |
| 24 | passa | O ambiente chega sem o que o `npm` e o Electron acrescentaram; a spec passou a citar o que faltava. Dentro do Electron, só na parte 2-4 |

Os quatro casos do ticket foram refeitos por outro script, com o mesmo resultado. Oito quebras de propósito: os testes pegaram sete.

### Achados

- **Corrigido.** A abertura de `docs/criterios-agir-na-janela.md` ainda dizia que a página era só da parte 2-2, e uma falta aparecia duas vezes.
- **Aceito.** A oitava quebra, responder quando o programa termina sem esperar a saída fechar, não derruba teste. A diferença só aparece se a última parte da saída chega depois do fim, o que o `close` já espera.
- **Para a segunda metade.** Um campo `v` que viesse no pedido trocaria o 1 de `sendOrder`, e o motor o recusaria. O tipo não o aceita, e a conferência do que a página pede precisa montar o pedido campo a campo.
