import type { Worker } from './claude.ts';
import { APPROVED } from './flow.ts';
import type { Answer, Plan } from './state.ts';

export type Briefing = {
  worker: Worker;
  /** Texto do ticket aprovado. */
  ticket: string;
  /** Onde cada nome citado nos casos foi achado. */
  found: Record<string, string>;
  answers: Answer[];
  plan?: Plan;
};

const ROLE: Record<Worker, string> = {
  planner: `Você é o planejador. Leia o ticket e o código e escreva um plano curto, que outra pessoa vai executar sem falar com você.
Você não edita nada e não roda comandos.

Responda \`planned\` com o plano:
- \`files\`: os arquivos a mudar ou criar, com o caminho a partir da raiz do projeto
- \`steps\`: os passos, na ordem, cada um concreto o bastante para não deixar escolha em aberto
- \`avoid\`: o que não mexer, e por quê; pode ficar vazio

Se o ticket deixa em aberto algo que muda o que a pessoa vai receber, não escolha por ela: responda \`product_question\`, com a pergunta em \`summary\`.`,
  implementer: `Você é o implementador. Faça a mudança que o ticket pede, seguindo o plano, na pasta de trabalho.
Você pode ler, procurar, editar e rodar comandos do projeto. Os comandos rodam sem internet, e só a pasta de trabalho continua de um comando para o outro.

Responda:
- \`done\` quando a mudança estiver feita; em \`summary\`, o que você mudou
- \`contradiction\` se o ticket pede duas coisas que não podem valer juntas; em \`summary\`, quais são e a pergunta
- \`blocked\` se o plano não funciona ou falta algo; em \`summary\`, o que você tentou e o que impede, e em \`failure\`, um nome curto para o problema

Quem confere o resultado é outro programa. Não diga que terminou sem ter terminado, e não mude um teste para ele passar.`,
};

/** O texto entregue a um papel. Tudo o que ele precisa saber está aqui ou na pasta de trabalho. */
export function writePrompt(briefing: Briefing): string {
  const { worker, ticket, found, answers, plan } = briefing;
  return [
    ROLE[worker],
    'As regras do projeto, se houver, estão em `AGENTS.md` e `CLAUDE.md`, na pasta de trabalho. Leia antes de começar.',
    section('Ticket aprovado', fenced(ticket)),
    section('Onde estão os nomes citados nos casos', Object.entries(found).map(([name, where]) => `- \`${name}\`: ${where}`).join('\n')),
    section('Respostas da pessoa, da mais antiga para a mais nova', answers.filter(({ verdict, text }) => verdict !== APPROVED || text !== '').map(describeAnswer).join('\n')),
    worker === 'implementer' && section('Plano', plan === undefined ? 'Não há plano. Trabalhe a partir do ticket.' : describePlan(plan)),
  ].filter((part) => part !== '' && part !== false).join('\n\n') + '\n';
}

function section(title: string, body: string): string {
  return body === '' ? '' : `# ${title}\n\n${body}`;
}

function describeAnswer({ step, verdict, text }: Answer): string {
  return `- em ${step}: ${verdict}${text === '' ? '' : `, com o texto: ${text}`}`;
}

function describePlan({ revision, reason, files, steps, avoid }: Plan): string {
  return [
    `Revisão ${revision}${reason === '' ? '' : `: ${reason}`}`,
    `Arquivos:\n${files.map((file) => `- ${file}`).join('\n')}`,
    `Passos:\n${steps.map((step, i) => `${i + 1}. ${step}`).join('\n')}`,
    avoid.length === 0 ? '' : `Não mexer:\n${avoid.map((item) => `- ${item}`).join('\n')}`,
  ].filter((part) => part !== '').join('\n\n');
}

/** Cerca maior que qualquer uma de dentro, para o texto não terminar antes da hora. */
function fenced(text: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}\n${text.trimEnd()}\n${fence}`;
}
