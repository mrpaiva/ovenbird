# Revisão da fatia Janela e quadro

## Issue #93, primeira parte: a janela vazia e isolada

2026-12-30, sobre `1a3b839`. Quem revisou não construiu: leu a spec e o diff inteiro numa cópia própria, sem ver a construção.

**Resultado:** nada impede o PR. O merge espera a tarefa `janela` do CI, que é a primeira prova do perfil do AppArmor.

| Critério | Veredito | Como foi conferido |
| --- | --- | --- |
| 12, o tamanho inicial | passa | `initialSize` lida, teste rodado; na janela, leitura do teste |
| 14 | passa | teste rodado; o CI repete com um Node 22 de verdade |
| 15, a recusa e as mensagens | passa | testes rodados; `start.ts` não repassa opção nem variável que desligue o isolamento |
| 15, o script do administrador | passa | lido linha a linha, testes rodados; a soma fixa é igual à do `checksums.json` do pacote `electron` 45.8.2 |
| 15, o perfil | falta provar | tarefa `janela` do CI, em Ubuntu 24.04, e o computador do dono do projeto, em 26.04 |
| 16 | passa | `main.ts` e `package.ts` lidos; os testes sem janela rodados; os que abrem o Electron, só lidos |
| 20 | passa | testes rodados |
| 21 | passa | `tests/app-boundary.test.ts` rodado |

Rodaram aqui, com Node 24.24.0: `npm run check` em `app/` (25 passam e 1 é pulado, porque a revisão rodou como administrador), o typecheck da raiz e `tests/app-boundary.test.ts`, `tests/shards.test.ts` e `tests/deadlines.test.ts` (12 passam). O `npm audit` de `app/` não achou nada.

### Achados

1. **Severidade baixa.** A spec ainda dizia que a issue B depende da #76. Corrigido nesta revisão: a B só cria arquivos novos em `src/`.
2. **Severidade baixa, aceito.** Em `app/instalar-electron.sh`, `desfazer` para com erro se o perfil está ativo e o arquivo dele em `/etc/apparmor.d` já foi apagado à mão. Rodar a instalação e depois `desfazer` resolve.
3. **Severidade alta, corrigido.** O primeiro CI recusou o perfil: o AppArmor do Ubuntu 24.04 não conhece a variável `@{exec_path}`, que o do 26.04 conhece. A leitura não pegou. O caminho agora vem por extenso, e o teste da versão confere as duas linhas que o citam.

### O que não foi conferido

- `npm run check:window`: a máquina da revisão não tem AppArmor, e o Chromium não se isola rodando como administrador.
- A janela numa tela de verdade, em Wayland.
