import { oneLine } from './errors.ts';
import { asData, BOX_LIMITS } from './prompt.ts';
import { readTicket } from './ticket.ts';

/** O ticket como quem o escreve responde. Quem o põe no formato do arquivo é o Ovenbird: nada fora destes campos chega a ele. */
export type Draft = {
  title: string;
  kind: string;
  problem: string;
  criteria: { id: string; text: string }[];
  cases: { id: string; criterion: string; level: string; action: string; expected: string; uses: string[]; fails_before: boolean }[];
  names: { name: string; text: string }[];
  delivery: { title: string; changes: string; check: string };
  scope: { files: string[]; risk: string[]; after: string[] };
};
/** Um conserto errado que passaria em todos os casos. */
export type WrongFix = { fix: string; passes: string };
/** Quantos consertos errados a segunda leitura pode trazer. */
export const MAX_WRONG = 3;

type Given = Record<string, unknown>;
const say = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const texts = (value: unknown): string[] => list(value).map(say).filter((text) => text !== '');
const records = (value: unknown): Given[] => list(value).map(toRecord);
function toRecord(value: unknown): Given {
  return typeof value === 'object' && value !== null ? value as Given : {};
}

/** Lê a resposta sem julgar: o que falta vira um campo vazio, que a conferência do ticket recusa pelo nome. */
export function toDraft(given: Given): Draft {
  const [delivery, scope] = [toRecord(given.delivery), toRecord(given.scope)];
  return {
    title: say(given.title), kind: say(given.kind), problem: say(given.problem),
    criteria: records(given.criteria).map(({ id, text }) => ({ id: say(id), text: say(text) })),
    cases: records(given.cases).map(({ id, criterion, level, action, expected, uses, fails_before: fails }) => ({
      id: say(id), criterion: say(criterion), level: say(level), action: say(action), expected: say(expected), uses: texts(uses), fails_before: fails === true,
    })),
    names: records(given.names).map(({ name, text }) => ({ name: say(name), text: say(text) })),
    delivery: { title: say(delivery.title), changes: say(delivery.changes), check: say(delivery.check) },
    scope: { files: texts(scope.files), risk: texts(scope.risk), after: texts(scope.after) },
  };
}

/** Um texto que começa por um bloco de código. Com outra crase na linha, é só um trecho dela. */
const FENCE = /^(`{3,}(?!.*`)|~{3})/;

/** Um item do arquivo, com as outras linhas recuadas: assim nenhuma delas abre uma seção nem outro item. */
function item(start: string, text: string, indent = 2): string {
  // Na linha do campo, a cerca que abre um bloco de código não é reconhecida, e a que fecha abriria outro.
  const [first = '', ...rest] = `${FENCE.test(text) ? '\n' : ''}${text}`.split(/\r?\n/);
  return [`${start} ${first}`.trimEnd(), ...rest.map((line) => (line.trim() === '' ? '' : ' '.repeat(indent) + line))].join('\n');
}

/** O arquivo do ticket, no formato de `docs/ticket.md`. */
export function renderTicket({ title, kind, problem, criteria, cases, names, delivery, scope }: Draft): string {
  const field = (name: string, text: string): string => item(`- ${name}:`, text);
  return [
    `# ${oneLine(title)}`,
    `**Kind**: ${oneLine(kind)}`,
    `## Problem\n\n${problem}`,
    `## Criteria\n\n**Acceptance Criteria**\n\n${criteria.map(({ id, text }) => item(`${oneLine(id)}.`, text, 3)).join('\n')}`,
    `## Cases\n\n${cases.map(({ id, criterion, level, action, expected, uses, fails_before: fails }) => [
      `### ${oneLine(id)}\n`, field('criterion', criterion), field('level', level), field('action', action), field('expected', expected),
      field('uses', uses.length === 0 ? 'none' : uses.map(oneLine).join(', ')), ...(fails ? ['- old_code: fails'] : []),
    ].join('\n')).join('\n\n')}`,
    ...(names.length === 0 ? [] : [`## Names\n\n${names.map(({ name, text }) => field(oneLine(name), text)).join('\n')}`]),
    `## Delivery\n\n${Object.entries(delivery).map(([name, text]) => field(name, text)).join('\n')}`,
    `## Scope\n\n${field('files', scope.files.map(oneLine).join(', '))}\n${field('risk', scope.risk.length === 0 ? 'none' : scope.risk.map(oneLine).join(', '))}${scope.after.length === 0 ? '' : `\n${field('after', scope.after.map(oneLine).join(', '))}`}`,
  ].join('\n\n') + '\n';
}

/** O mesmo texto, sem o recuo, que muda de lugar no arquivo. */
const bare = (text = ''): string => text.split(/\r?\n/).map((line) => line.trim()).join('\n').trim();

/**
 * O primeiro campo que a leitura do arquivo não devolve como foi escrito, porque algo nele, quase sempre a cerca de um bloco de
 * código, foi lido como formato. Os seguintes costumam ser só consequência dele.
 */
export function draftProblems(draft: Draft): string[] {
  if (draft.problem === '') return ['o campo problem está vazio'];
  const { ticket, promise, problem, others } = readTicket(renderTicket(draft));
  const fields: [string, string, string | undefined][] = [
    // Uma seção a mais dentro dele já é recusada pelo nome.
    ...(others.length > 0 ? [] : [['o campo problem', draft.problem, problem]] as [string, string, string | undefined][]),
    ...draft.criteria.map(({ id, text }): [string, string, string | undefined] => [`o critério ${oneLine(id)}`, text, ticket.criteria.find((one) => one.id === oneLine(id))?.text]),
    ...draft.cases.flatMap(({ id, action, expected }): [string, string, string | undefined][] => {
      const found = ticket.cases.find((one) => one.id === oneLine(id));
      return [[`o caso ${oneLine(id)}, em action,`, action, found?.action], [`o caso ${oneLine(id)}, em expected,`, expected, found?.expected]];
    }),
    ...draft.names.map(({ name, text }, i): [string, string, string | undefined] => [`o nome ${oneLine(name)}`, text, ticket.names[i]?.text]),
    ...(['title', 'changes', 'check'] as const).map((name): [string, string, string | undefined] => [`o campo ${name} de delivery`, draft.delivery[name], promise[name]]),
  ];
  const lost = fields.find(([, text, found]) => bare(text) !== bare(found));
  return lost === undefined ? [] : [`${lost[0]} não é lido como foi escrito; comece por uma frase, e ponha cada bloco de código em linhas só dele`];
}

export type Comment = { author: string; role: string; at: string; text: string };
/** De onde sai o pedido: uma issue do GitHub, ou um arquivo da pessoa. */
export type Issue = { name: string; title: string; text: string; closed: boolean; comments: Comment[]; dropped: number };
/** Por que quem escreve acha que nada deve mudar, com o texto que a pessoa lê. A lista é fechada. */
export const ADVICE_REASONS = {
  already_done: 'já está resolvido',
  configuration: 'resolve-se com configuração',
  contradicts: 'contradiz uma regra ou o objetivo escrito do projeto',
} as const;
/** A recomendação de não mudar nada: o motivo, o porquê, e o que foi visto no projeto, um arquivo por item. */
export type Advice = { reason: keyof typeof ADVICE_REASONS; why: string; seen: { at: string; text: string }[] };
/**
 * Uma pergunta que ficou sem resposta não tem `answer`; a palavra que a pessoa deu sem ninguém perguntar não tem `question`.
 * Uma recomendação vem com `advice`, e a resposta da pessoa a ela fica no mesmo item, em `answer`.
 */
export type Talk = { question?: string; advice?: Advice; answer?: string }[];

/** Quantas letras de uma issue vão a quem escreve. Um pedido maior é recusado; dos comentários, os mais antigos ficam de fora. */
export const MAX_ISSUE = 100_000;

export function fitIssue(issue: Omit<Issue, 'dropped'>): Issue {
  let room = MAX_ISSUE - issue.text.length;
  const kept = issue.comments.toReversed();
  const end = kept.findIndex(({ text }) => (room -= text.length) < 0);
  const comments = end === -1 ? issue.comments : kept.slice(0, end).reverse();
  return { ...issue, comments, dropped: issue.comments.length - comments.length };
}

function describeIssue({ name, title, text, closed, comments, dropped }: Issue): string {
  return [
    `# ${name}${title === '' ? '' : `: ${title}`}${closed ? ' (fechada)' : ''}`, text,
    ...(dropped === 0 ? [] : [`(${dropped} comentários mais antigos não couberam aqui)`]),
    ...comments.map(({ author, role, at, text: said }) => `## Comentário de ${author} (${role}), em ${at}\n\n${said}`),
  ].join('\n\n');
}

const section = (title: string, text: string): string => (text === '' ? '' : `# ${title}\n\n${asData(text)}`);
const join = (...parts: string[]): string => `${parts.filter((part) => part !== '').join('\n\n')}\n`;

/** O que a pessoa já respondeu, no mesmo formato para quem escreve e para quem lê. Um item sem resposta fica de fora. */
function describeTalk(talk: Talk): string {
  return talk.flatMap(({ question, advice, answer }) => {
    if (answer === undefined) return [];
    if (advice !== undefined) return [`- recomendação: ${adviceLines(advice).join('\n  ')}\n  resposta: ${answer}`];
    return [`${question === undefined ? '' : `- pergunta: ${question}\n  `}${question === undefined ? '- ' : ''}resposta: ${answer}`];
  }).join('\n');
}

export type Asked = { issue: Issue; talk: Talk; habits: readonly string[]; protects: readonly string[] };

export function writerPrompt(role: string, { issue, talk, habits, protects }: Asked): string {
  return join(
    role,
    BOX_LIMITS,
    section('A issue', describeIssue(issue)),
    section('O que a pessoa já respondeu', describeTalk(talk)),
    section('Regras do repositório', habits.join('\n')),
    section('Arquivos que os agentes não podem mudar', protects.map((pattern) => `- ${pattern}`).join('\n')),
  );
}

export function readerPrompt(role: string, issue: Issue, talk: Talk, ticket: string): string {
  return join(role, BOX_LIMITS, section('A issue', describeIssue(issue)), section('O que a pessoa já respondeu', describeTalk(talk)), section('O ticket', ticket));
}

/** Quem escreve disse que nada muda, e não apontou nenhum arquivo do projeto: volta a ele, com o que disse. */
export function groundPrompt(advice: Advice): string {
  return join(
    'A recomendação de não mudar nada não aponta nenhum arquivo do projeto. O que a issue ou um comentário diz não basta: confira no projeto e responda outra vez. Se a recomendação se sustenta, responda `not_recommended` com ao menos um item de `seen` cujo `at` seja o caminho de um arquivo do projeto, a partir da raiz. Senão, responda `drafted` ou `open_question`.',
    section('Onde você disse que viu', advice.seen.map(({ at }) => `- ${at}`).join('\n')),
  );
}

/** Toda resposta de quem escreve, lida pelo que ela diz. Um motivo fora da lista, um porquê vazio ou nenhum item completo não valem. */
export function toAdvice(value: unknown): Advice | undefined {
  const { reason, why, seen } = toRecord(value);
  if (typeof reason !== 'string' || !Object.hasOwn(ADVICE_REASONS, reason)) return undefined;
  const items = records(seen).map(({ at, text: seenText }) => ({ at: say(at), text: say(seenText) })).filter(({ at, text: seenText }) => at !== '' && seenText !== '');
  const because = say(why);
  return because === '' || items.length === 0 ? undefined : { reason: reason as Advice['reason'], why: because, seen: items };
}

/** Acha ao menos um item que aponta um arquivo do projeto. O número da linha no fim não conta como parte do caminho. */
export function isGrounded(advice: Advice, isFile: (file: string) => boolean): boolean {
  return advice.seen.some(({ at }) => isFile(at.trim().replace(/:\d+(?:-\d+)?$/, '')));
}

/** A tela da recomendação: o motivo, o porquê e cada item visto, uma linha para cada um. */
export function adviceLines({ reason, why, seen }: Advice): string[] {
  return [
    oneLine(`não recomendo esta mudança: ${ADVICE_REASONS[reason]}`),
    oneLine(`por quê: ${why}`),
    ...seen.map(({ at, text: seenText }) => oneLine(`visto em ${at}: ${seenText}`)),
  ];
}

/** A resposta da pessoa a uma recomendação: `concordo`, ou `escreva`, sozinho ou com o motivo depois de dois pontos. */
export function readDecision(answer = ''): 'agreed' | 'write' | undefined {
  const text = answer.trim();
  if (/^concordo$/i.test(text)) return 'agreed';
  if (/^escreva(?::\s*\S[\s\S]*)?$/i.test(text)) return 'write';
  return undefined;
}

/** A pessoa já mandou escrever? Então nenhuma recomendação volta naquela issue. */
export function isDecided(talk: Talk): boolean {
  return talk.some(({ advice, answer }) => advice !== undefined && readDecision(answer) === 'write');
}

/** O que falta para o ticket ser aceito, de volta a quem o escreveu. As linhas citadas são as do arquivo, que vai junto. */
export function errorsPrompt(errors: readonly string[], ticket: string): string {
  return join('O ticket não passou na conferência. Corrija só o que está abaixo, sem mudar o resto, e responda `drafted` com ele inteiro.', section('O que falta', errors.map((error) => `- ${error}`).join('\n')), section('O arquivo que saiu da sua resposta', ticket));
}

export function wrongPrompt(wrong: readonly WrongFix[]): string {
  return join(
    'Outra pessoa leu o ticket e achou consertos errados que passariam em todos os casos. Mude o ticket para que cada um deles falhe em algum caso, sem pedir mais do que a issue pede. Se um não procede, deixe o ticket como está para ele. Responda `drafted` com o ticket inteiro e, em `changed`, um texto para cada conserto, na mesma ordem, com o que mudou no ticket por causa dele, ou por que nada mudou.',
    section('Consertos errados que passariam', wrong.map(({ fix, passes }, i) => `${i + 1}. ${fix}\n   passaria porque: ${passes}`).join('\n')),
  );
}

/** Largura da tela para a segunda leitura, e o recuo das linhas que continuam um item. */
const WIDTH = 80;
const INDENT = '   ';

/** O texto numa ou mais linhas de até `WIDTH` letras, quebradas entre palavras. Uma palavra que não cabe fica inteira na sua. */
function wrap(indent: string, text: string): string[] {
  const [first = '', ...words] = oneLine(text).split(/ +/);
  const lines = [indent + first];
  for (const word of words) {
    const last = lines.at(-1)!;
    if ([...`${last} ${word}`].length <= WIDTH) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(INDENT + word);
  }
  return lines;
}

/** As linhas da tela de cada conserto errado, na ordem, com uma linha em branco antes de cada um e depois do último. */
export function fixLines(fixes: readonly (WrongFix & { changed: string })[]): string[] {
  return [
    ...fixes.flatMap(({ fix, passes, changed }, i) => [
      '', ...wrap('', `${i + 1}. ${fix}`), ...wrap(INDENT, `passaria porque: ${passes}`), ...wrap(INDENT, `o que mudou: ${changed}`),
    ]),
    '',
  ];
}
