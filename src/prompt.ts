import type { Worker } from './claude.ts';
import { oneLine, shellWord } from './errors.ts';
import { isApproving, type ProjectCheck } from './flow.ts';
import { LANGUAGE_NAMES, MAX_RULES } from './habits.ts';
import type { Language } from './text.ts';
import type { OtherRun } from './others.ts';
import type { Instructions } from './roles.ts';
import type { PlanRule } from './results.ts';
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
  /** Os arquivos de regra do commit de partida. */
  rules: string[];
  /** Os testes do projeto que rodam na caixa. Vazia se não há nenhum. */
  checks: ProjectCheck[];
  /** Num fluxo que abre um PR: a língua do que vai para ele. */
  language?: Language;
  /** Para o planejador: o título, a branch, o commit e o PR, como vão sair. */
  delivery?: string;
  /** Para o revisor: as regras que o plano traz. */
  planRules?: PlanRule[];
  /** O que a própria mudança fez nos arquivos de regra. `cut`: não coube, e vieram só os nomes. */
  ruleDiff?: { text: string; cut: boolean };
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
  /** As outras execuções do repositório que ainda vão trazer algo. Vazia se não há nenhuma. */
  others?: OtherRun[];
  /** Os nomes das execuções que a pessoa mandou não esperar. */
  released?: string[];
};

/** Continua uma conversa que parou no meio, por queda, por limite ou porque a resposta foi recusada. */
export function writeContinue({ goOn, refused }: Instructions, rejected: string | undefined): string {
  return `${rejected === undefined ? goOn : `${refused}\n\n${asData(rejected)}`}\n`;
}

/**
 * O que a caixa dos comandos não permite. Os seis papéis o recebem daqui, também numa execução que guardou instruções antigas.
 */
export const BOX_LIMITS = 'A caixa dos comandos não tem internet, não deixa abrir outra caixa e não guarda /tmp nem /out de um comando para o outro: o que um comando grava ali só se lê nele mesmo.';

/**
 * O início da mensagem de quem volta a planejar. Fica aqui, e não em `roles/comum.md`: uma cópia guardada numa execução
 * antiga seria recusada por não ter esta parte.
 */
const RETURNING = 'Você volta a planejar, na mesma conversa. O ticket, os limites e as regras que recebeu continuam valendo.\n\nOs arquivos abaixo mudaram desde que esta conversa começou. O que você leu deles pode estar velho: leia de novo o que for usar, e não planeje de memória. Arquivos que o git ignora não aparecem na lista: leia de novo também esses.';

/**
 * O texto entregue a um papel. Tudo o que ele precisa saber está aqui ou na pasta de trabalho. A instrução vem
 * primeiro, e o que outra pessoa ou outro programa escreveu vem marcado como dado.
 */
export function writePrompt(instructions: Instructions, briefing: Briefing): string {
  return joinParts(listParts(instructions, briefing, false));
}

/** Como o opencode fala com a caixa: as ferramentas do Ovenbird, com a resposta que vale só quando chega pela ferramenta. */
const OPENCODE_TOOLS = 'Para rodar comandos, use a ferramenta `ovenbird_run`. Para responder, chame a ferramenta `ovenbird_answer` uma vez, no fim: texto solto não conta como resposta.';

/** O texto do implementador quando o programa é o opencode: o mesmo de `writePrompt`, com a parte das ferramentas no fim. */
export function opencodePrompt(text: string): string {
  return `${text}\n${OPENCODE_TOOLS}\n`;
}

/**
 * A mensagem de quem volta a planejar na mesma conversa (issue 30). Traz só o que pode ter mudado desde o começo dela,
 * e a lista dos arquivos que mudaram.
 */
export function writeReturn(instructions: Instructions, briefing: Briefing, changed: readonly string[]): string {
  return joinParts([
    RETURNING,
    section('Arquivos que mudaram desde o começo desta conversa', changed.length === 0 ? 'nenhum' : asData(changed.map((file) => `- ${oneLine(file)}`).join('\n'))),
    ...listParts(instructions, briefing, true),
  ]);
}

/**
 * As partes de `writePrompt`, na ordem em que ela as junta. Com `again`, ficam de fora as que o planejador que volta já
 * recebeu na conversa e que não mudam dentro dela: o texto fixo, as regras, o ticket e o que é do plano.
 */
function listParts(instructions: Instructions, briefing: Briefing, again: boolean): (string | false)[] {
  const { worker, lost, rejected, ticket, rules, checks, planRules = [], ruleDiff, language, delivery = '', found = {}, protects = [], answers, decisions = [], plan, lastWork, diff, proof = '', oldProof = '', results = '', outputs = '', programs = '', others = [], released = [] } = briefing;
  return [
    ...(again ? [] : [
      instructions.role,
      BOX_LIMITS,
      instructions.everyone,
      lost && instructions.lost,
      lost && rejected !== undefined && `${instructions.refused}\n\n${asData(rejected)}`,
      section('Arquivos protegidos', protects.map((pattern) => `- \`${pattern}\``).join('\n')),
      section('Regras do repositório', describeRules(rules)),
      section('Testes do projeto que rodam na caixa', describeChecks(checks)),
    ]),
    ruleDiff !== undefined && section('Regras que a mudança altera', `A mudança altera estas regras. Vale o texto de antes, que está nas linhas com -${ruleDiff.cut ? '. A diferença é grande demais, e aqui vão só os nomes' : ''}\n\n${asData(ruleDiff.text)}`),
    ...(again ? [] : [
      data('Regras do plano', describePlanRules(planRules)),
      data('Ticket aprovado', ticket),
      data('Como a entrega vai sair', delivery),
      language !== undefined && section('Língua do PR', `Escreva em ${LANGUAGE_NAMES[language]} o que vai para o PR: o motivo de uma regra não seguida, o texto de um defeito e o porquê de um caso que não pode ser testado. O resto da resposta, como uma pergunta à pessoa, é em português.`),
      data('Onde estão os nomes citados nos casos', Object.entries(found).map(([name, where]) => `- \`${name}\`: ${where}`).join('\n')),
    ]),
    others.length > 0 && section('Outras execuções do repositório', `${OTHERS_RULE}\n\n${asData(others.map(describeOther).join('\n'))}`),
    released.length > 0 && section('Execuções que a pessoa mandou não esperar', `${RELEASED_RULE}\n\n${asData(released.map((name) => `- ${oneLine(name)}`).join('\n'))}`),
    data('Respostas da pessoa, da mais antiga para a mais nova', answers.filter(({ verdict, text }) => !isApproving(verdict) || text !== '').map(describeAnswer).join('\n')),
    data('Decisões que os agentes já tomaram', decisions.map(({ step, text }) => `- em ${step}: ${text}`).join('\n')),
    !again && worker === 'implementer' && (plan === undefined ? section('Plano', instructions.noPlan) : data('Plano', describePlan(plan))),
    worker === 'planner' && plan !== undefined && (again ? instructions.revise : `${data('Plano anterior, a revisar', describePlan(plan))}\n\n${instructions.revise}`),
    lastWork !== undefined && lastWork.result.verdict !== 'planned' && section('O que aconteceu por último', describeWork(lastWork)),
    !again && data('Prova anterior, e o que ela mostrou no código de partida', oldProof),
    data('O fim do que cada item que falhou imprimiu', outputs),
    data('Os programas que mostram os defeitos da revisão, que não estão na sua pasta', programs),
    data('A prova, em `.ovenbird/`: o comando de cada caso e o que ele precisa mostrar', proof),
    !again && data('O que a prova mostrou no código de partida e no novo', results),
    diff !== undefined && (diff.cut
      ? section('O que já mudou na pasta de trabalho', `${instructions.bigDiff}\n\n${asData(diff.text)}`)
      : data('O que já mudou na pasta de trabalho', diff.text)),
  ];
}

/** Junta as partes com uma linha em branco entre cada uma, e termina com quebra de linha. */
function joinParts(parts: readonly (string | false)[]): string {
  return parts.filter((part) => part !== '' && part !== false).join('\n\n') + '\n';
}

/**
 * As duas instruções das outras execuções. Ficam aqui, no texto montado pelo Ovenbird, e não em `roles/`: valem também numa
 * execução que guardou as instruções antigas.
 */
const OTHERS_RULE = 'Estas outras execuções deste repositório ainda vão trazer uma mudança. Se falta algo de que o seu trabalho precisa, que não está na sua pasta e que uma delas vai entregar, não escreva isso no lugar dela: pare com a pergunta do seu papel (`product_question` ou, para quem implementa, `contradiction`), com `missing` em `stop.reason`, e aponte a execução em `stop.waits_for`, com o nome dela em `run` e o que falta em `why`. O Ovenbird confere e, se der, espera por ela. Peça só nesse caso: mexer nos mesmos arquivos não é motivo.';
const RELEASED_RULE = 'A pessoa mandou seguir sem esperar por estas. Siga sem elas, com o que está na sua pasta, e não as aponte em `stop.waits_for`.';

/** Uma outra execução numa linha: o nome, o título, o estado e os arquivos. Sem arquivos, a linha termina no estado. */
function describeOther({ run, title, state, files }: OtherRun): string {
  return `- ${oneLine(run)}: ${oneLine(title)}; ${oneLine(state)}${files.length === 0 ? '' : `; arquivos: ${files.map((file) => oneLine(file)).join(', ')}`}`;
}

function describeRules(files: readonly string[]): string {
  if (files.length === 0) return 'nenhum arquivo de regras; siga o costume do código em volta';
  const left = files.length - MAX_RULES;
  return `${asData(files.slice(0, MAX_RULES).map((file) => `- ${file}`).join('\n'))}${left <= 0 ? '' : `\n\nHá mais ${left}, com os mesmos nomes ou nas mesmas pastas.`}`;
}

/** Mostra quantos testes há e as falhas no mesmo comando que grava o relatório, porque `/out` some depois dele. Sai com o código do item. */
const SHOW_REPORT = `s=$?; echo "testes: $(grep -o '<testcase' /out/junit.xml | wc -l)"; grep -B 1 -A 8 -E '<(failure|error)[ />]' /out/junit.xml | head -n 100 | cut -c1-500; exit $s`;

/**
 * Os `checks` do projeto, com o comando como se escreve num terminal. Com `junit`, o comando também mostra o relatório.
 * Sem nenhum, a seção diz isso, sem cerca.
 */
function describeChecks(checks: readonly ProjectCheck[]): string {
  if (checks.length === 0) return 'nenhum configurado';
  return asData(checks.map(({ name, command, junit }) => `- ${oneLine(name)}: ${command.map(shellWord).join(' ')}${junit === true ? `; ${SHOW_REPORT}` : ''}`).join('\n'));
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

function describePlan({ revision, reason, files, steps, avoid, reuse, rules = [] }: Plan): string {
  return [
    `Revisão ${revision}${reason === '' ? '' : `: ${reason}`}`,
    `Arquivos:\n${files.map((file) => `- ${file}`).join('\n')}`,
    `Passos:\n${steps.map((step, i) => `${i + 1}. ${step}`).join('\n')}`,
    avoid.length === 0 ? '' : `Não mexer:\n${avoid.map((item) => `- ${item}`).join('\n')}`,
    rules.length === 0 ? '' : `Regras do repositório que valem aqui:\n${describePlanRules(rules)}`,
    `Já existe pronto:\n- no projeto: ${reuse.project}\n- na linguagem: ${reuse.platform}\n- nas dependências: ${reuse.dependencies}`,
  ].filter((part) => part !== '').join('\n\n');
}

function describePlanRules(rules: readonly PlanRule[]): string {
  return rules.map(({ text, at, broken }) => `- ${text} (${at})${broken === '' ? '' : `: não será seguida: ${broken}`}`).join('\n');
}

/** Marca um texto como dado. A cerca é maior que qualquer uma de dentro, para o texto não terminar antes da hora. */
export function asData(text: string): string {
  let longest = 2;
  for (const [run] of text.matchAll(/`+/g)) longest = Math.max(longest, run.length);
  const fence = '`'.repeat(longest + 1);
  return `${fence}dado\n${text}${text === '' || text.endsWith('\n') ? '' : '\n'}${fence}`;
}
