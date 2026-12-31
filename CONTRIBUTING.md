# Como contribuir

O Ovenbird é um projeto pessoal, mantido por uma pessoa. Relatos de defeito e ideias são bem-vindos nas [issues](https://github.com/mrpaiva/ovenbird/issues/new/choose).

## Antes de mudar o código

Abra uma issue e espere a resposta: o trabalho segue uma ordem, e nenhuma fatia começa antes de a spec dela ser aprovada. Um acerto pequeno, como um erro de texto, pode ir direto num PR.

As regras completas, para pessoa e para agente, estão no [AGENTS.md](AGENTS.md). As que mais pegam quem chega:

- o motor, em `src/`, roda direto no Node 24, sem build e sem dependência em execução;
- toda correção de defeito leva um teste que falha no código antigo;
- a documentação é em português, e as mensagens de commit, em inglês;
- o repositório é público: nada de senha, chave, nome de cliente ou caminho da máquina de alguém.

## Preparar e testar

Instale o que está em [instalacao.md](docs/instalacao.md) e rode:

```bash
npm install
npm run typecheck
npm run test:rapido
```

O `test:rapido` serve para cada mudança. Antes do PR, rode os testes ligados a ela, como diz o AGENTS.md. A suíte inteira roda no CI. Os outros comandos estão em [desenvolvimento.md](docs/desenvolvimento.md).

## Abrir o PR

Preencha o [modelo](.github/pull_request_template.md). O merge espera o CI inteiro verde no último commit e o sim do dono do projeto.
