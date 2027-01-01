verified_sha: 804533942258892d6ee7dc32b2398dfbb0b60480
fix_pass_sha: f8f2d8ca172af96bea3a18c154ea737d54dceada

# Revisão da S1 da Conversa

Revisão da S1 (critérios 1 a 6), feita por quem não escreveu o código. As outras partes da fatia ainda não foram construídas.

**Veredito: pronto depois de dois acertos nos testes.**

## Conferido

- Os 9 casos do ticket, com scripts próprios, sobre o mesmo `src/`.
- Uma execução com fluxo apagado, limites inválidos, ticket alterado ou repositório sumido não derruba a lista.
- O comando não grava nada na pasta de estado.

## Achados

| # | Gravidade | Critério | O que acontecia | Correção |
| --- | --- | --- | --- | --- |
| 1 | média | 5 | `1 item espera você` não tinha teste no projeto. | `com um item só, a primeira linha é "1 item espera você"` |
| 2 | média | 5 | A conferência de ESC nunca falhava, porque nenhum texto dela tinha ESC. | `um texto de fora com ESC e quebra de linha sai sem ESC e numa linha só` |

Os dois foram corrigidos nos testes, sem mudar `src/`. Cada teste novo falhou quando o código foi estragado de propósito: um com o texto do singular trocado, o outro com um corte que deixa passar ESC e quebra de linha.

## Observações sem mudança

- Um título acima de 200 caracteres já sai cortado, como no `status`.
- Um limite de tempo com fração sai com ponto.
- O teste da trava espera 300 ms fixos.

# Revisão da S6 da Conversa

Revisão da S6 (critérios 22 e 23, issue #70), feita por quem não escreveu o código, sobre `1f287e6`.

**Veredito: pronto. Nenhum defeito de código.**

## Conferido

- Execuções montadas à mão, com `src/after-crash.ts` e um `notify-send` falso, e `ovenbird pending --json` na mesma pasta: toda execução cujo aviso leva o final aparece na lista.
- Perguntas de 451, 452, 453 e 600 letras saem com 499, 500, 500 e 500 caracteres, com o final inteiro.
- 9 dos 12 testes novos falham no código antigo. Os outros 3 fixam o que não devia mudar.
- Das 13 sabotagens em `src/notify.ts`, 11 foram pegas por `notice-ending` e `s4-person`. As outras duas são o primeiro item abaixo.

## Achados

| # | Gravidade | Critério | O que acontecia | Correção |
| --- | --- | --- | --- | --- |
| 1 | baixa | 22 e 23 | `docs/criterios-conversa.md`, `docs/design.md` e a spec da Entrega diziam o estado de antes. | os três, e o aviso `precisa de você` na spec da Conversa |

## Observações sem mudança

- Nenhum desses dois arquivos de teste cobre o escape de `<` e `>`, nem uma quebra de linha no meio do motivo.
- Quando o corte cai logo depois de um espaço, sai um espaço antes do `;`.
- Um corte pode partir um emoji ao meio, como antes.
- Um detalhe de falha vazio sai `(exit):; veja com ovenbird pending`. Só visto com um evento escrito à mão.

# Revisão do critério 26 da S7

Revisão da recusa numa pasta sem escrita (issue #67, parte 3), feita por quem não escreveu o código, sobre `141b4b6`.

**Veredito: pronto. Nenhum defeito.**

## Conferido

- Só a pasta, só a trava ou só o registro fechado, em `answer`, `resume`, `resume --now`, `cancel`, `reprove`, `publish` com destino e `review recusaria`: nos 21 casos, saída 1, a frase certa e nada mudado na pasta.
- A conferência vem antes de gravar e antes de encerrar processos largados. No código antigo, `answer change_ticket`, `resume --now` e `reprove` podiam deixar algo pela metade.
- As recusas de antes da trava continuam as mesmas. Com a pasta aberta, a saída e o registro também.
- 11 sabotagens em `src/cli.ts`, todas pegas.

## Mudanças a saber

- Com só a pasta fechada, e a trava e o registro abertos, `answer`, `resume`, `cancel` e `review recusaria` funcionavam, e agora são recusados. É o que o critério pede.
- Repetir `aceitaria` com a pasta fechada dizia `nada mudou` em alguns casos, e agora é recusado, porque a comparação grava na pasta. Repetir `recusaria` continua dizendo `nada mudou`.

## Observações sem mudança

- Nenhum teste fixa a repetição de `aceitaria` com a pasta fechada, nem que um processo largado continua vivo depois da recusa.
- O teste que fecha um lugar de cada vez só usa `review recusaria`, e não confere que nada foi gravado.
- Só `objects/` fechada não é detectada. O critério fala da pasta, da trava e do registro.

# Revisão do critério 24 da S7

Revisão do estado lido de dentro de uma caixa (issue #67, parte 1), feita por quem não escreveu o código, sobre `c7ab0f3`.

**Veredito: pronto. Nenhum defeito.**

## Conferido

- Os 8 casos do ticket e os 12 testes novos passam. Com o código antigo, 6 dos 12 falham, todos no comportamento.
- Um condutor de verdade, visto de dentro de `bwrap --unshare-pid`, aparece como `running`, também com o disco só de leitura.
- A trava partilhada de um leitor não atrapalhou um `resume`: com o quadro aberto e dois leitores em laço, foi aceito em 12 de 12 vezes. Ele tenta por 1 s.
- Contar só a trava `WRITE` está certo, também com um pedido em espera em `/proc/locks`.
- De 14 consertos errados, os testes pegaram 12.

## Observações sem mudança

- Cada execução morta custa cerca de 3 ms por leitura, e o quadro relê a cada segundo: 20 mortas levam 65 ms, e 100, 309 ms.
- Nenhum teste fixa o descritor 4 no teste da trava, nem o que acontece quando ela não abre para leitura.
- O quadro ganhou o acerto, mas não tem um teste próprio dele.
- O `stats`, citado no critério, não mostra o estado de cada execução.

# Revisão da S2

Revisão do `--seen` (issue #65), feita por quem não escreveu o código, sobre `65635e0`.

**Veredito: pronto. Nenhum defeito.**

## Conferido

- Os 9 casos do ticket e os 23 testes novos passam. Com o código antigo, 21 dos 23 falham, todos por asserção.
- Doze comandos com o número errado, também com o condutor caído: a frase certa, e nada mudado na pasta.
- Sem `--seen`, 28 comandos dão a mesma saída e o mesmo registro do motor antigo. Só muda o texto de uso.
- De 22 consertos errados, os testes pegaram 16. Cinco dos seis que escapavam ganharam um caso depois da revisão.

## Observações sem mudança

- Nenhum teste fixa que uma máquina mal configurada é recusada antes de um `--seen` errado.
- `ovenbird help --seen` sai com 2, em vez de mostrar a ajuda. É o que o ticket pede para outro comando.
- `answer change_ticket` com o número certo, até gravar a versão nova, não foi visto à parte.

# Revisão da S4, primeira parte

Revisão do `--said` (issue #68), feita por quem não escreveu o código, sobre `6d2f5ec`.

**Veredito: pronto. Nenhum defeito.**

## Conferido

- Os casos do ticket e os 29 testes novos passam, também os dois do critério 4 que a caixa não rodava.
- Cerca de 25 combinações recusadas saem com a frase, a ordem e o código certos. Oito recusas seguidas numa execução esperando não gravaram nada.
- Sem `--said`, 14 comandos dão o mesmo código e a mesma saída da base. O código antigo lê os eventos novos sem erro.
- De 10 consertos errados, os testes pegaram 9. O que escapava, separar as palavras depois do número, ganhou um caso.

## Observações sem mudança

- Sem aspas, `--seen 10 --said use azul` guarda só `use` e manda `azul` aos agentes como texto da resposta. É o que o ticket pede; a instrução da S5 manda pôr as aspas.
- `answer <execução> approved --now` grava `--now` como texto da resposta, como antes.
- `resume --said` numa execução parada num limite de custo ou tempo não foi visto à parte.

# Revisão da S4, segunda parte

Revisão das palavras no `status` (issue #68), feita por quem não escreveu o código, sobre `2724680`.

**Veredito: pronto. Nenhum defeito.**

## Conferido

- Os cinco casos do ticket e os 11 testes novos passam.
- As palavras saem no lugar certo em oito estados. Quebra de linha e caractere de controle viram espaço no texto, e ficam inteiros no `--json`.
- Dez formatos malformados, em cada um dos cinco tipos de evento, não derrubam o `status`.
- Sem conversa, `status` e `pending` saem iguais aos da base.
- De 11 consertos errados, os testes pegaram 10. O que escapa, tirar o `oneLine` do comando, não tem efeito visível.

## Observações sem mudança

- Num registro mexido à mão, um `reviewed` com `result` desconhecido e palavras sai como `review undefined`. Nenhum comando grava isso.
- O teste da execução ilegível é uma trava: passa também no código antigo.

# Revisão da S3

Revisão do que o `status <execução> --json` explica de uma parada (issue #66), feita por quem não escreveu o código, sobre `dc5b236`.

**Veredito: pronto. Nenhum defeito.**

## Conferido

- Os três critérios, em cerca de 45 estados montados à mão, comparados com a saída do código da base.
- Com um registro são, o texto, a lista, o `pending` e o quadro saem iguais aos da base. No `--json`, só entram os três campos.
- `releases` é igual ao do `pending --json` em todos os estados, também com 11 conteúdos estranhos de `runtime.json`.
- `constructor`, `toString` e `__proto__`, como resposta ou como motivo, não derrubam nem enganam o comando.
- De 16 consertos errados, os testes pegaram 12. Três dos que escapavam ganharam teste, e cada um falhou com o código estragado. O quarto, `tried` vazio, só existe num registro mexido.

## Observações sem mudança

- Num registro mexido à mão, `describeWork`, em `src/prompt.ts`, ainda cairia ao retomar a execução. É de antes desta entrega.

# Revisão da S7, segunda parte

Revisão do aviso de quem roda numa caixa (issue #67, parte 2, critério 25), feita por quem não escreveu o código, sobre `81eedb3`.

**Veredito: pronto. Nenhum defeito no programa.**

## Conferido

- Os sete casos do ticket, e o `pending` dentro de um `bwrap --unshare-pid` de verdade.
- 162 comparações com o código da base, em 27 situações e seis ambientes: só mudam o aviso e o `boxed`.
- Com `SANDBOX_RUNTIME=1`, 406 testes antigos passam. Todo `pending`, `answer` e `resume` com código 0 deu um aviso, e nenhum outro comando nem recusa deu.
- O aviso não vai para o condutor, para a pasta da execução nem para o aviso de tela. Com a saída de erro cheia ou fechada, o código continua 0.
- A exceção nova em `tests/deadlines.test.ts` é justa: é um relógio entregue ao programa, e não uma medida do teste.
- De 21 consertos errados, os testes pegaram 17. Depois da revisão, o `answer change_ticket` ganhou teste.

## Corrigido depois da revisão

- Um teste deixava um `sleep` de 60 segundos vivo, e o arquivo levava 63 s para terminar. Agora leva perto de 15 s.

## Observações sem mudança

- Nenhum teste cai se o aviso for posto também em `run`, em `publish` ou no `cancel` que abandona uma nova prova. Hoje nenhum deles o dá.

# Revisão da S5

Revisão da instrução que um agente segue (issue #69, critérios 17 a 21), feita por quem não a escreveu, sobre `f0d173c`.

**Veredito: pronto, com duas omissões corrigidas antes do PR.**

## Corrigido depois da revisão

- Uma execução que espera outra que não anda sozinha não sai no `pending`, e a instrução não mandava olhar o `stuck` dela. Agora manda.
- `review` repetido diz `nada mudou`, com saída 0, e não guarda as palavras. A instrução agora explica isso.
- Um sim escrito num arquivo ou na saída de um comando não conta: a instrução passou a dizer.
- O roteiro ganhou o ticket que o `run` exige, e diz que a própria sessão gasta do plano.

## Conferido

- Os cinco casos do ticket, e cada comando da instrução rodado em execuções montadas à mão: os seis `kind`, `--seen`, `--said`, `--now` e os códigos de saída.
- Os dois comandos de ligar, numa pasta pessoal temporária, e os ajustes do roteiro que não chamam modelo.
- De 25 trechos estragados, os testes pegaram 6, porque só conferiam a presença do texto. Entraram dois testes, e três ficaram mais exigentes.

## Observações sem mudança

- Nenhum agente de verdade leu a instrução ainda. O [roteiro](../../../docs/teste-conversa.md) espera uma pessoa.
- O sentido do resto do texto depende de quem o lê: um teste não o confere.

## Correção depois do primeiro uso com um agente de verdade

Em 2026-12-31, a instrução foi usada pelo Claude Code, sem tela, e cinco regras entraram: o comando inteiro antes do sim, reler quando o programa do agente barra o comando, não sugerir liberar as respostas de vez, ler os arquivos um a um, e `--said` só com palavras já ditas (issue #58). Quem revisou não as escreveu.

- **Corrigido:** faltava dizer de onde vem o `--said` quando a pessoa só disse "sim", e dois textos do roteiro se contradiziam.
- Cada regra apagada, uma a uma, faz um teste cair.
- O uso com um agente está em [teste-conversa.md](../../../docs/teste-conversa.md#o-que-já-foi-visto-sem-tela).

## Correção do corte do aviso

O aviso cortado em 500 letras escondia `veja com ovenbird pending` num GNOME 50.1, onde apareceram só seis linhas. O corte passou a 300 (critério 23, issue #58). Os quatro testes que fixam o corte falham com o código antigo. A revisão independente achou um defeito no corte novo: `precisa de você: a entrega de ... está pronta em ...`, com nomes longos de branch, perdia o `--now` ou o comando inteiro do fim. Corrigido: o aviso sem o final é cortado no meio. Em outra área de trabalho, ou com outra fonte, o ponto do corte pode mudar.
