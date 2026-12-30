# 98, terceira parte: o filtro por projeto e o menu que recolhe

Feita em sessão, e não pelo Ovenbird, porque a prova precisa de cliques no Electron. Branch `feature/app-project-filter`, a partir da `main` com a 98-2 e a 97-5. Um PR só, `Closes #98`.

Critérios da spec: 34, 36, 37, e do 31 o texto com um projeto escolhido. Nada em `src/` muda.

- O filtro é estado da página, e só dela: não vai ao processo principal nem é gravado. Ao abrir, é sempre "Todos".
- As contas de um quadro filtrado (cartões, contagem de cada coluna, pé de "Entregue") ficam numa função pura, com teste sem Electron. As contagens do menu continuam sendo de todos os projetos.
- Abas, acima das colunas: "Todos", com o total, e um botão por projeto do menu, na mesma ordem e com o mesmo nome, número e ponto. Com muitos projetos, a faixa rola na horizontal, sem aumentar de altura nem empurrar as colunas.
- No menu, "Sua vez", "Quadro" e os projetos viram botões. O escolhido fica marcado nos dois lugares, também para leitor de tela (`aria-pressed` nas abas e `aria-current` no menu).
- "Quadro", no menu, e "Todos", nas abas, voltam a todos. "Sua vez" volta a todos e traz a coluna para a vista, quando a janela é estreita e o quadro rolou; não fica marcada como filtro.
- Cabeçalho: "Quadro", a setinha e "Todos os projetos", ou o nome do projeto, com o `beside` entre parênteses. "Conversar" e "Novo pedido", que as telas trazem, não aparecem (critério 38).
- O projeto escolhido que fica sem cartão, ou que some da lista num quadro novo, continua escolhido, com as colunas vazias, a aba e o nome dele à vista e a contagem 0, até a pessoa trocar. Guarde o nome junto da chave: o quadro novo pode não o trazer.
- "Sua vez" vazia, com um projeto escolhido: "Quando um ticket deste projeto parar para perguntar, ele aparece nesta coluna."
- "Recolher o menu lateral" é o segundo botão da barra, à esquerda. O menu some, o quadro ocupa o espaço, e o botão vira "Mostrar o menu lateral". O foco fica no botão. Com o menu recolhido, o filtro continua como estava. Os outros botões da esquerda das telas não aparecem.
- O botão da barra não pode cair na área que arrasta a janela.
- Tudo funciona pelo teclado: Tab, Enter e espaço, com o foco visível.
- Um nome de projeto com HTML ou muito comprido: texto limpo por `clean`, cortado com reticências, inteiro no `title`.
- Testes: a função pura e o HTML em `app/tests/board-page.test.ts`; os cliques em `app/tests/window.ts`, no Electron de verdade, com dois projetos, um deles sem ninguém em "Sua vez". Cada critério e cada linha dele ganham um, com `critério N` no nome.
- O critério 18 vale também ao filtrar: nenhum arquivo das execuções muda.
- Comparar com `captures/quadro-escuro.png` e `quadro-claro.png`: menu, abas e cabeçalho, nas medidas, letras e cores.
- `docs/criterios-janela-e-quadro.md` ganha o resultado, e os README, se a descrição do que a janela faz mudar.
