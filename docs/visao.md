# Visão de Produto — Fábrica de Software Orientada a IA

> Não queremos uma IA que desenvolva software mais rapidamente. Queremos uma fábrica que use inteligência artificial para transformar problemas em soluções de software que realmente entreguem valor.

| | |
|---|---|
| **O que é** | a visão de futuro do Ovenbird, que o texto chama de "a fábrica", escrita pelo dono do projeto em 2026-12-27. As duas últimas seções dizem de onde vieram |
| **Quando** | um horizonte, a ser construído depois que a entrega dos tickets for feita, com dez entregas aceitas seguidas num projeto real |
| **Quem diz que um problema foi resolvido** | qualquer um destes: o dono do projeto, o usuário ou um dado de produção. O primeiro sinal é o do dono do projeto, pelo `review` |
| **O que não muda** | o escopo e a ordem das fatias, que continuam no [design](design.md) |
| **O que já existe** | está em [O que está pronto](situacao.md). Nenhum princípio daqui deve ser lido como pronto |

Esta visão representa a direção estratégica do software que estamos construindo e deverá servir como referência para futuras decisões de produto, arquitetura e implementação.

**Importante: este documento define uma visão, não uma especificação técnica. Não transforme automaticamente estes princípios em arquitetura, módulos, agentes, entidades ou roadmap. Primeiro compreenda a visão e avalie suas implicações.**

A visão poderá evoluir conforme aprendermos mais sobre o problema e sobre as possibilidades da tecnologia.

## Objetivo

Construir uma fábrica de software baseada em IA que vá além da automação do desenvolvimento tradicional.

A fábrica deve ser capaz de compreender problemas, investigar necessidades, avaliar oportunidades, propor soluções, desenvolver software, validar resultados e aprender continuamente com o funcionamento dos produtos.

A unidade de produção não deve ser o código, a funcionalidade ou a tarefa técnica.

**A unidade de produção deve ser o resultado: um problema efetivamente resolvido e um valor entregue.**

## Princípios orientadores

### Problemas antes de código

A fábrica não deve assumir que toda solicitação representa uma necessidade de desenvolvimento.

Deve investigar o contexto, compreender o problema, identificar as pessoas afetadas e avaliar se a solução proposta realmente faz sentido.

Pode concluir que a melhor solução é desenvolver algo, modificar uma funcionalidade existente, alterar uma configuração ou não executar nenhuma mudança.

### Produto e engenharia em paralelo

Descoberta de produto e engenharia são perspectivas complementares, que devem trabalhar continuamente em conjunto.

A perspectiva de produto considera necessidades, experiência, impacto e valor.

A perspectiva de engenharia considera viabilidade, arquitetura, segurança, desempenho, manutenção e confiabilidade.

As descobertas de uma dimensão devem influenciar as decisões da outra. Não devem ser tratadas como departamentos isolados ou etapas rigidamente sequenciais.

### Qualidade multidimensional

A fábrica deve perseguir simultaneamente:

- Qualidade de produto: estamos resolvendo o problema certo?
- Qualidade de software: a solução funciona corretamente, com segurança e confiabilidade?
- Qualidade da experiência: o usuário consegue obter o valor prometido?

Nenhuma dessas dimensões pode ser considerada suficiente isoladamente.

Uma solução tecnicamente perfeita que não resolve o problema é uma falha. Uma experiência excelente sustentada por um software instável também é uma falha.

### Evolução contínua

A entrega de uma funcionalidade não representa o encerramento do trabalho.

A fábrica deve manter conhecimento sobre os produtos, suas regras de negócio, decisões técnicas, limitações, dependências e comportamento em produção.

Deve ser capaz de identificar problemas, oportunidades, riscos e débitos técnicos continuamente, inclusive sem uma solicitação explícita.

### Agentes como capacidades intercambiáveis

Não devemos simplesmente reproduzir a estrutura de uma equipe tradicional, criando um agente para cada cargo.

Os agentes devem ser mobilizados de acordo com as capacidades necessárias para resolver cada problema.

A fábrica deve ser conceitualmente agnóstica em relação aos provedores de IA. Deve poder combinar diferentes modelos, agentes, ferramentas e ambientes de execução sem depender de um fornecedor específico.

A orquestração deve ser orientada ao trabalho e aos resultados.

### Especificações e validação

Abordagens como Spec-Driven Development, BMAD e outras metodologias de desenvolvimento orientado a especificações são referências importantes.

Contexto, intenção, restrições e critérios de aceitação devem ser explícitos e verificáveis.

Entretanto, o processo não deve se transformar em burocracia. O rigor deve ser proporcional à complexidade e ao risco de cada trabalho.

### Autoridade humana

A IA pode investigar, recomendar, planejar, implementar, avaliar e apresentar alternativas.

A autoridade final sobre prioridades, direcionamento do produto e arbitragem de conflitos entre objetivos permanece com o responsável humano pela fábrica.

A automação deve ampliar a capacidade humana de decisão e execução, nunca retirar o controle estratégico.

## Como utilizar esta visão

Considere esses princípios como uma referência permanente para compreender o propósito do projeto.

Ao avaliar uma ideia, funcionalidade ou decisão técnica:

1. Considere se ela aproxima o software dessa visão.
2. Identifique quais princípios são atendidos ou potencialmente contrariados.
3. Avalie se estamos apenas automatizando uma etapa tradicional ou realmente ampliando a capacidade da fábrica de resolver problemas.
4. Considere os impactos sobre produto, engenharia e experiência do usuário.
5. Questione premissas quando necessário. Não concorde automaticamente com todas as propostas.

Não presuma que todos os princípios já estejam implementados ou que devam ser implementados imediatamente.

## Acrescentado depois: autonomia e supervisão

Estes pontos completam a visão. Vieram de uma conversa com o dono do projeto no mesmo dia, com a redação ajustada.

- O Ovenbird precisa da inteligência de decidir o que pode entregar sozinho e o que precisa de supervisão.
- Ele deve ser autônomo. Os olhos dele são o `delivery-test`, o método que prova as entregas ([créditos](../README.md#créditos)). A memória é o [ai-memory](https://github.com/akitaonrails/ai-memory), uma wiki em Markdown.
- A pessoa deve aprovar o mínimo possível, de preferência só decisões de produto.
- Há uma exceção, proposta por um agente e aceita pelo dono do projeto: o que não dá para desfazer também chama a pessoa. Por exemplo, apagar dados reais, abrir uma permissão ou gastar além do limite que ela pôs.
- O merge automático faz parte da visão, conquistado projeto a projeto. Um agente perguntou, e o dono do projeto confirmou.

### Perguntas já respondidas

Um agente escreveu as perguntas e as opções, e o dono do projeto escolheu. A resposta sobre o fornecedor é dele, por escrito.

- **Começo:** a entrega dos tickets só conta como pronta depois de dez entregas aceitas seguidas num projeto real.
- **Não mudar nada:** quando essa é a melhor solução, a fábrica explica o motivo e a pessoa confirma.
- **Dúvida:** se a fábrica não sabe se algo é decisão de produto, só pergunta quando a escolha é difícil de desfazer.
- **Recusa:** quando a pessoa recusa uma entrega, a autonomia cai só naquele tipo de trabalho.
- **Lançamento:** quem lança a versão é sempre a pessoa, mesmo com o merge automático.
- **Memória:** ela guarda também as decisões de produto da pessoa, com o motivo.
- **Resultado:** o primeiro sinal de que um problema foi resolvido é o do dono do projeto, pelo `review`. O usuário e o dado de produção também valem.
- **Produto e engenharia:** a engenharia influencia o produto nos dois momentos, antes do ticket e durante a execução.
- **Fornecedor:** o Ovenbird jamais deve ser amarrado a um agente. É importante evitar a dependência da Anthropic.

### O que vale hoje

Os pontos e as respostas acima são direção futura e não autorizam nada agora. Hoje a prova alcança comandos e APIs, mas ainda não a tela. A memória só existe no design, e ali guarda lições com prova, não decisões de produto. O opencode pode [escrever o código](fluxo.md#escrever-com-o-opencode), e os outros papéis são do Claude Code. Todo fluxo com agente começa pela aprovação do ticket, e o merge é sempre da pessoa.

O design já prevê, depois de dez entregas aceitas seguidas, somando os projetos, a conversa sobre merge automático. Para esse uso, o número dez ainda é uma proposta. Mesmo com o merge automático, [o merge continua humano](design.md#entrega) quando a mudança toca em dados, atualização automática, login, permissão ou no que roda sozinho.

## Observação: perguntas em aberto

Esta seção não faz parte da visão. São perguntas que um agente anotou em 2026-12-27 e que o dono do projeto ainda não respondeu. Nenhuma pede mudança agora.

- **Tipo de trabalho:** o que conta como um tipo, para a autonomia cair só nele depois de uma recusa? Hoje a recusa zera a sequência de aceites do projeto e a geral.
- **Decisão de produto:** como a fábrica reconheceria uma?
- **Prova incompleta:** o que a fábrica faria sozinha quando não consegue provar tudo? Hoje ela para e pergunta.
- **Sinais:** como a resposta do usuário e o dado de produção chegariam à fábrica?
- **Segundo agente:** quando valeria construir o suporte a outro programa de agente, além do Claude Code? Para quem anotou, só uma entrega feita por esse segundo programa provaria que o Ovenbird não está amarrado a nenhum. Já se sabe que o suporte ao opencode, só para escrever o código, foi construído; falta medir com entregas de verdade. A pergunta continua aberta.
