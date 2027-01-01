# Várias execuções ao mesmo tempo

Cada passo espera a sua vez numa vaga. Por padrão, 3 chamadas de modelo e 2 passos de prova rodam ao mesmo tempo; os outros esperam na ordem de chegada. Para mudar, crie `~/.config/ovenbird/machine.json`, com um total de 1 a 10 para cada tipo:

```json
{ "version": 1, "slots": { "agent": 2, "proof": 1 } }
```

A vaga de agente vale para cada chamada de modelo, com os comandos que ele roda, também a de `ovenbird ticket`. O revisor a devolve antes de pedir a de prova para os seus programas. Os testes do projeto na base, a prova, e um passo de script ocupam vaga de prova. Perguntar, entregar e encerrar não ocupam nenhuma. Quem espera uma vaga não ocupa outra: duas execuções com revisor não travam uma à outra.

Aumentar um total vale para quem já espera, em até 2 s. Diminuir não interrompe quem já roda: quem espera, ou chega depois, conta o total novo. Um `machine.json` inválido faz `run`, `answer`, `resume`, `reprove` e `ticket` recusarem com o caminho e o campo, sem gravar nada; `status`, `check`, `cancel` e `review` continuam funcionando. O `status` mostra quem espera, com `running (agent_slot)` ou `running (proof_slot)`, e no detalhe a linha `esperando: vaga de agente, 2ª na fila (3 de 3 ocupadas)`. Uma execução que cai, é cancelada ou para à espera da pessoa não segura a fila. `answer` e `resume` a colocam no fim da fila.

A fila não conta no tempo dos passos, no limite de tempo dos agentes, no prazo da prova nem no limite de tempo do `ovenbird ticket`. O `status` mostra o tempo dela separado, na linha do total: `  total: 15 min 54 s, fora 4 min na fila e 41 min esperando você`; em `--json`, é `times.queued`, em segundos, ausente quando não houve fila, ou quando ela durou menos de meio segundo.

`ovenbird ticket` espera na mesma fila: mostra a posição uma vez por espera (`esperando: vaga de agente, 2ª na fila (3 de 3 ocupadas)`) e sai dela com Ctrl+C, sem chamar modelo.
