@AGENTS.md

## Teste de mutação

Mutante é um código estragado de propósito, para ver se um teste o pega. Regra do dono do projeto, de 31/12/2026:

- Rode cada mutante com este comando, e nunca sem ele:

  ```bash
  systemd-run --user --scope -p MemoryMax=2G -p MemorySwapMax=0 timeout 60 <comando>
  ```

- Trate estouro de memória e tempo esgotado separadamente de falha de teste: nenhum dos dois prova que o teste pega o mutante. O `timeout` sai com 124. A exceção é a sabotagem marcada com `hangs` na lista, em que travar é o próprio defeito.
- `npm run mutante -- <comando>` roda esse comando e diz qual dos três aconteceu. `npm run sabotage` já roda cada sabotagem assim.
- Onde o `systemd-run --user` não funciona, como na nuvem, os dois usam o `prlimit`, com os mesmos 2 GB por processo, e avisam.
- Se o comando tem `$`, use o `npm run mutante`: desde a versão 258, o `systemd-run` troca as variáveis do comando antes de rodá-lo, e `$$` vira `$`. À mão, acrescente `--expand-environment=no`, que existe desde a 254.
- Um caso escapa: um programa que o teste abre fica sem memória, e o teste só vê que ele saiu com erro. Isso pode parecer falha de teste. Com o `systemd-run`, escapa só o Node que desiste antes de passar dos 2 GB. Na dúvida, leia a saída do teste.

O que motivou: em 30/12/2026, um mutante da saída do opencode (issue 171), rodado sem limite, passou de 18 GB num só processo do Node e a memória do computador acabou duas vezes.
