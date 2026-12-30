# 99, última parte: a janela acompanha as execuções

Feita em sessão, e não pelo Ovenbird, porque a prova precisa do Electron. Branch `feature/app-follow`, a partir da `main` com a 99-3 e a 98-3. Um PR só, `Closes #99`.

Critérios da spec: 39, 40, 41 e 46, no que toca a janela. Nada em `src/` muda, salvo defeito achado aqui.

- O processo principal abre o leitor com `--follow` e mantém a entrada dele aberta enquanto a janela existe. Lê a saída linha a linha, também quando uma linha chega em pedaços ou várias chegam juntas, sem partir um caractere de mais de um byte, e com o mesmo limite de tamanho para uma linha.
- Uma linha `board` vai à página; uma `alive` ainda não muda nada na tela (a #100 a usa). Qualquer outra linha, por enquanto, vira a mesma mensagem de hoje: "a resposta do leitor não foi entendida". O leitor é encerrado depois disso.
- Se o leitor termina, por ora vale a frase de hoje, uma vez só. Abrir outro, e o aviso de quadro velho, são da #100.
- Um quadro novo não perde o filtro, a rolagem do quadro, a de cada coluna, a do menu, o foco nem um texto selecionado. O React já mantém o que tem a mesma chave: confira que cada cartão, coluna e projeto tem a sua, e que nada é recriado.
- Fechar a janela encerra o leitor. Matar o aplicativo com `kill -9` também o encerra, em até 2 s, porque a entrada dele fecha. Nenhum processo fica, e nenhuma execução muda.
- `npm start` com o aplicativo já aberto não abre outro leitor (critério 13).
- Testes no Electron de verdade, em `app/tests/window.ts`: nasce uma execução, muda de coluna e some; morre o condutor; o filtro e as rolagens continuam depois de um quadro novo; nenhum processo sobra. Prazos de 2 s escritos no teste, mais o tempo que a janela leva para desenhar.
- Deixe a janela aberta por 10 min com as execuções de verdade e anote o uso de processador e de memória do leitor e da janela, antes e depois.
- `docs/criterios-janela-e-quadro.md` e os README deixam de dizer que o quadro é o de quando a janela abriu.
