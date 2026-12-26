import type { Worker } from './claude.ts';
import { APPROVED } from './flow.ts';
import type { Instructions } from './roles.ts';
import type { Answer, Decision, Halt, Plan, Result } from './state.ts';

export type Briefing = {
  worker: Worker;
  /** Outra conversa começou esta visita e não existe mais. */
  lost: boolean;
  /** O que faltou na última resposta, que foi recusada. */
  rejected?: string;
  /** Texto do ticket aprovado. */
  ticket: string;
  answers: Answer[];
  /** Onde cada nome citado nos casos foi achado. */
  found?: Record<string, string>;
  /** Padrões que o agente não pode mudar. */
  protects?: string[];
  /** O que os agentes já decidiram por conta própria. */
  decisions?: Decision[];
  /** O programa e o esperado de cada caso. */
  proof?: string;
  /** Para o testador: a prova anterior e o que ela mostrou no código de partida. */
  oldProof?: string;
  /** Para o revisor: o que a prova mostrou nos dois códigos. */
  results?: string;
  /** O fim do que imprimiu cada item que falhou na prova. */
  outputs?: string;
  /** Os programas que mostram os defeitos da revisão. */
  programs?: string;
  plan?: Plan;
  /** O último passo que não é de pessoa, com as respostas dadas depois dele. */
  lastWork?: { result: Result; answers: Answer[]; halt?: Halt };
  /** O que já mudou desde o commit de partida. `cut` quando passou do limite e só veio a lista. */
  diff?: { text: string; cut: boolean };
};

/** Continua uma conversa que parou no meio, por queda, por limite ou porque a resposta foi recusada. */
export function writeContinue({ goOn, refused }: Instructions, rejected: string | undefined): string {
  return `${rejected === undefined ? goOn : `${refused}\n\n${asData(rejected)}`}\n`;
}

/**
 * O texto entregue a um papel. Tudo o que ele precisa saber está aqui ou na pasta de trabalho. A instrução vem
 * primeiro, e o que outra pessoa ou outro programa escreveu vem marcado como dado.
 */
export function writePrompt(instructions: Instructions, briefing: Briefing): string {
  const { worker, lost, rejected, ticket, found = {}, protects = [], answers, decisions = [], plan, lastWork, diff, proof = '', oldProof = '', results = '', outputs = '', programs = '' } = briefing;
  return [
    instructions.role,
    instructions.everyone,
    lost && instructions.lost,
    lost && rejected !== undefined && `${instructions.refused}\n\n${asData(rejected)}`,
    section('Arquivos protegidos', protects.map((pattern) => `- \`${pattern}\``).join('\n')),
    data('Ticket aprovado', ticket),
    data('Onde estão os nomes citados nos casos', Object.entries(found).map(([name, where]) => `- \`${name}\`: ${where}`).join('\n')),
    data('Respostas da pessoa, da mais antiga para a mais nova', answers.filter(({ verdict, text }) => verdict !== APPROVED || text !== '').map(describeAnswer).join('\n')),
    data('Decisões que os agentes já tomaram', decisions.map(({ step, text }) => `- em ${step}: ${text}`).join('\n')),
    worker === 'implementer' && (plan === undefined ? section('Plano', instructions.noPlan) : data('Plano', describePlan(plan))),
    worker === 'planner' && plan !== undefined && `${data('Plano anterior, a revisar', describePlan(plan))}\n\n${instructions.revise}`,
    lastWork !== undefined && lastWork.result.verdict !== 'planned' && section('O que aconteceu por último', describeWork(lastWork)),
    data('Prova anterior, e o que ela mostrou no código de partida', oldProof),
    data('O fim do que cada item que falhou imprimiu', outputs),
    data('Os programas que mostram os defeitos da revisão, que não estão na sua pasta', programs),
    data('A prova, em `.ovenbird/`: o comando de cada caso e o que ele precisa mostrar', proof),
    data('O que a prova mostrou no código de partida e no novo', results),
    diff !== undefined && (diff.cut
      ? section('O que já mudou na pasta de trabalho', `${instructions.bigDiff}\n\n${asData(diff.text)}`)
      : data('O que já mudou na pasta de trabalho', diff.text)),
  ].filter((part) => part !== '' && part !== false).join('\n\n') + '\n';
}

/** O resultado de um passo e o que a pessoa respondeu desde então, cada um na sua cerca: um não pode se passar pelo outro. */
function describeWork({ result: { step, verdict, failure, summary }, answers, halt }: NonNullable<Briefing['lastWork']>): string {
  const work = [
    `O passo ${step} respondeu ${verdict}${failure === undefined ? '' : `, com a falha ${failure}`}.`,
    summary,
    halt === undefined ? '' : `O que já foi tentado:\n${halt.tried.map((item) => `- ${item}`).join('\n')}`,
  ].filter((part) => part !== '').join('\n\n');
  return answers.length === 0 ? asData(work) : `${asData(work)}\n\nDepois disso, a pessoa respondeu:\n\n${asData(answers.map(describeAnswer).join('\n'))}`;
}

function section(title: string, body: string): string {
  return body === '' ? '' : `# ${title}\n\n${body}`;
}

function data(title: string, body: string): string {
  return section(title, body === '' ? '' : asData(body));
}

function describeAnswer({ step, verdict, text }: Answer): string {
  return `- em ${step}: ${verdict}${text === '' ? '' : `, com o texto: ${text}`}`;
}

function describePlan({ revision, reason, files, steps, avoid, reuse }: Plan): string {
  return [
    `Revisão ${revision}${reason === '' ? '' : `: ${reason}`}`,
    `Arquivos:\n${files.map((file) => `- ${file}`).join('\n')}`,
    `Passos:\n${steps.map((step, i) => `${i + 1}. ${step}`).join('\n')}`,
    avoid.length === 0 ? '' : `Não mexer:\n${avoid.map((item) => `- ${item}`).join('\n')}`,
    `Já existe pronto:\n- no projeto: ${reuse.project}\n- na linguagem: ${reuse.platform}\n- nas dependências: ${reuse.dependencies}`,
  ].filter((part) => part !== '').join('\n\n');
}

/** Marca um texto como dado. A cerca é maior que qualquer uma de dentro, para o texto não terminar antes da hora. */
export function asData(text: string): string {
  let longest = 2;
  for (const [run] of text.matchAll(/`+/g)) longest = Math.max(longest, run.length);
  const fence = '`'.repeat(longest + 1);
  return `${fence}dado\n${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${fence}`;
}
