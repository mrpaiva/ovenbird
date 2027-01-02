# Marca do Ovenbird

O logo, as cores e as letras, conforme a identidade visual 1.0, entregue pelo dono do projeto em 2026-12-29. A [janela](../app/README.md) usa estas cores e letras, com as mudanças de [Na interface](#na-interface). A prancha traz também o nome escrito, o ícone de aplicativo e um conjunto de ícones, mas eles não vieram como arquivos.

## Logo

| Logo | Pássaro | Ninho vazio |
| --- | --- | --- |
| <img src="marca/logo.png" alt="Ninho facetado, em ciano e roxo, com um pássaro na abertura" width="160"> | <img src="marca/passaro.png" alt="Pássaro facetado, em ciano e roxo" width="160"> | <img src="marca/ninho.png" alt="O mesmo ninho, sem o pássaro" width="160"> |
| [logo.png](marca/logo.png) | [passaro.png](marca/passaro.png) | [ninho.png](marca/ninho.png) |

O logo é o ninho com o pássaro. O nome vem do joão-de-barro, que constrói a própria casa.

Os três arquivos têm 512 × 512 pixels e fundo transparente. Os originais, de 2048 × 2048 e quase 4 MB cada um, ficam com o dono do projeto, fora do git. Para uma imagem maior que 512, parta deles, e não destes.

## Slogan

"Constrói, prova e entrega.", escolhido pelo dono do projeto em 2026-12-31.

## Imagens do repositório

| Imagem | Onde aparece |
| --- | --- |
| [capa.webp](imagens/capa.webp) | no topo do README |
| [compartilhamento.png](imagens/compartilhamento.png) | na prévia de um link do repositório. O dono a envia à mão, nas configurações do GitHub, em Social preview |
| [quadro.webp](imagens/quadro.webp), [cartoes.webp](imagens/cartoes.webp), [painel.webp](imagens/painel.webp), [aprovar.webp](imagens/aprovar.webp), [responder.webp](imagens/responder.webp), [retomar.webp](imagens/retomar.webp), [cancelar.webp](imagens/cancelar.webp) e [projeto.webp](imagens/projeto.webp) | no README: a janela de verdade, com execuções de exemplo. Quando a janela mudar, [`npm run photo`](../app/README.md#mudar-o-aplicativo) tira todas de novo |

A capa e a de compartilhamento usam o ninho original de 2048 px, o fundo Obsidian Navy com Deep Indigo, o nome em Space Grotesk e a frase em Inter.

## Cores

| Cor | Código | Uso |
| --- | --- | --- |
| Electric Cyan | `#00E5FF` | principal: destaques, gradientes do ícone e o que é interativo |
| Deep Indigo | `#2A1B66` | superfícies secundárias e gradientes de profundidade |
| Cyber Magenta | `#FF2A85` | botões de ação e pontos de contraste |
| Neon Cyan | `#00FFCC` | indicadores de estado e detalhes luminosos |
| Obsidian Navy | `#0D0B1E` | fundo do modo escuro |
| Arctic White | `#F0F4FF` | texto sobre fundo escuro, e o modo claro |

### Contraste

A prancha da identidade diz "WCAG AAA compliant", mas isso não vale para todos os pares. O contraste calculado, em que texto comum pede 4,5 (AA) ou 7 (AAA):

| Texto ou detalhe | Sobre Obsidian Navy | Sobre Deep Indigo | Sobre Arctic White |
| --- | --- | --- | --- |
| Arctic White | 17,6 | 13,2 | - |
| Neon Cyan | 14,9 | 11,2 | 1,2 |
| Electric Cyan | 12,6 | 9,4 | 1,4 |
| Cyber Magenta | 5,5 | 4,1 | 3,2 |

- No modo claro, os dois cianos e o magenta não servem para texto comum.
- No modo escuro, só o magenta sobre Deep Indigo (4,1) fica abaixo do AA.

## Letras

| Onde | Família | Tamanhos |
| --- | --- | --- |
| Títulos e marca | Syne / Space Grotesk | título 48 px, subtítulo 20 px |
| Interface e documentação | Inter / Plus Jakarta Sans | texto 14 px, legenda 11 px |

## Na interface

Ao ver os primeiros desenhos das telas, em 2026-12-29, o dono do projeto escolheu o que muda em relação à identidade:

- **Botão de ação:** violeta do ninho, `#6D4AD5`, com texto claro, no lugar do Cyber Magenta. O contraste com Arctic White é 5,3. O magenta fica só no que espera a pessoa.
- **Letras:** Inter, em 13 e 12 px. Space Grotesk só no nome "ovenbird".

O resto da interface se decide na spec dela.
