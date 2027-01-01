import type { Changed } from './attention.ts';
import { acceptedText, actionOf, code, count, type Facts, findOpen, movedText, names, nothingText, type OpenItem, openLine } from './delivery.ts';
import { oneLine } from './errors.ts';
import { type Language, normalize } from './text.ts';
import type { Notice, ShownCheck } from './proof-report.ts';
import type { Delivery } from './state.ts';
import { scan, type TemplateLine, visible } from './template.ts';
import type { Promised } from './ticket.ts';
import type { Pending } from './results.ts';

/** Uma regra que a mudança não segue, como o PR a mostra. */
export type UnmetRule = { text: string; at: string; why: string };

export type PullInput = {
  promise: Promised; facts: Facts; language: Language;
  delivery: Pick<Delivery, 'branch' | 'commit' | 'base' | 'from' | 'moved' | 'attention'>;
  files: readonly Pick<Changed, 'file' | 'state'>[];
  rules?: readonly UnmetRule[];
  /** O texto do modelo de PR do repositório, inteiro. */
  template?: string;
};

const PARTS = ['changes', 'files', 'check', 'unproven', 'proven', 'attention', 'rules'] as const;
type Part = (typeof PARTS)[number];

/** Em que título do modelo cada grupo de partes entra. O título precisa ser igual: um parecido pode pedir outra coisa. */
const PLACES: { parts: Part[]; titles: string[] }[] = [
  { parts: ['changes'], titles: [
    'summary', 'description', 'overview', 'proposed change', 'proposed changes', 'description of change', 'description of changes', 'what', 'what changed', 'what does this pr do',
    'what does this pr change', 'what this pr does', 'what this pr does why we need it', 'resumo', 'descricao', 'o que muda', 'o que mudou', 'o que muda e por que', 'o que este pr faz',
  ] },
  { parts: ['files'], titles: ['changes', 'main changes', 'key changes', 'alteracoes', 'mudancas', 'principais mudancas'] },
  { parts: ['check', 'unproven', 'proven'], titles: [
    'testing', 'tests', 'test plan', 'how to test', 'how has this been tested', 'how was this tested', 'verification', 'validation', 'testes', 'como testar', 'como foi testado',
    'como foi verificado', 'verificacao',
  ] },
  { parts: ['attention', 'rules'], titles: ['notes', 'additional notes', 'additional information', 'special notes for your reviewer', 'screenshots notes', 'notas', 'observacoes', 'informacoes adicionais'] },
];
/** O modelo já diz o que estas são. As outras levam o rótulo, porque o título dele fala de outra coisa. */
const UNLABELED: readonly Part[] = ['changes', 'files', 'check'];

const MAX_FILES = 20;

/** Igual nas duas línguas, e sem dizer o modelo: mais de um pode ter escrito a mudança. */
const SIGNATURE = 'Generated with [Ovenbird](https://github.com/mrpaiva/ovenbird)';

/** O texto do PR: curto, na língua do ticket e na forma do repositório. O relatório inteiro fica com a pessoa. */
export function pullText({ template, ...input }: PullInput): { text: string; pending: Pending } {
  const { language, facts } = input;
  const { labels, last } = WORDS[language];
  const parts = writeParts(input);
  const own = (part: Part): string => `## ${labels[part]}\n\n${parts[part]}`;
  const given = PARTS.filter((part) => parts[part] !== '');
  const end = last(facts.run);
  if (template === undefined) return { text: `${[...given.filter((part) => part !== 'files').map(own), end].join('\n\n')}\n`, pending: { boxes: 0, empty: [], left: [] } };

  const { lines, isClear } = scan(template);
  const places = new Map<number, Part[]>();
  for (const { parts: group, titles } of PLACES) {
    const at = lines.findIndex(({ title, folded }) => title !== undefined && !folded && titles.includes(plainTitle(title)));
    if (at !== -1) places.set(at, group.filter((part) => given.includes(part)));
  }
  const placed = new Set([...places.values()].flat());
  if (!placed.has('changes')) {
    const files = [...places.values()].find((group) => group.includes('files'));
    files?.unshift('changes');
    if (files !== undefined) placed.add('changes');
  }
  const text = [
    ...(placed.has('changes') ? [] : [own('changes')]),
    fill(lines, places, (part) => (UNLABELED.includes(part) ? parts[part] : `**${labels[part]}**\n\n${parts[part]}`)),
    ...given.filter((part) => !placed.has(part) && part !== 'changes' && part !== 'files').map(own),
    end,
  ].join('\n\n');
  if (isClear && isShown(text, labels.unproven, end)) return { text: `${text}\n`, pending: readPending(lines, places) };
  // O modelo não é claro, ou mudou de sentido com o nosso texto no meio. Antes dele, nada pode esconder o que ficou sem prova.
  return { text: `${[...given.filter((part) => part !== 'files').map(own), end, template.trimEnd()].join('\n\n')}\n`, pending: readPending(lines, new Map()) };
}

/** O que ficou sem prova, e quem escreveu, estão à vista de quem abre a página? */
function isShown(text: string, label: string, end: string): boolean {
  const { lines, open } = scan(text);
  const isSeen = ({ code: isCode, comment, folded }: TemplateLine): boolean => !isCode && !comment && !folded;
  return open === undefined && lines.some((line) => line.title === label && isSeen(line)) && lines.some((line) => line.text === end && isSeen(line));
}

/** As partes do PR, na ordem, para quem planeja saber que forma ele vai ter. */
export function partLabels(language: Language, hasTemplate: boolean): string[] {
  return PARTS.filter((part) => hasTemplate || part !== 'files').map((part) => WORDS[language].labels[part]);
}

/** Em minúsculas, sem acento, sem comentário e com cada símbolo virando espaço. */
function plainTitle(title: string): string {
  return visible(title).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** O modelo, letra por letra, com cada parte logo depois do título que a recebe e dos comentários dele. */
function fill(lines: readonly TemplateLine[], places: ReadonlyMap<number, Part[]>, write: (part: Part) => string): string {
  const added = new Map([...places].filter(([, parts]) => parts.length > 0).map(([title, parts]) => [afterComments(lines, title), parts.map(write).join('\n\n')]));
  const out: string[] = [];
  lines.forEach(({ text }, i) => {
    out.push(text);
    const body = added.get(i + 1);
    if (body === undefined) return;
    // Um texto recuado logo depois entraria no último item da nossa lista. O comentário vazio acaba com ela.
    const isIndented = /^[ \t]/.test(lines.slice(i + 1).find((line) => line.text.trim() !== '')?.text ?? '');
    out.push('', body, ...(isIndented ? ['', '<!-- -->'] : []), ...((lines[i + 1]?.text.trim() ?? '') === '' ? [] : ['']));
  });
  return out.join('\n').trimEnd();
}

/** A linha em que cabe um texto depois de um título. Nunca dentro de um comentário, que o esconderia. */
function afterComments(lines: readonly TemplateLine[], title: number): number {
  let at = title + 1;
  while (lines[at - 1]!.open) at++;
  for (let i = at; i < lines.length && (lines[i]!.comment || lines[i]!.text.trim() === ''); i++) if (lines[i]!.comment && !lines[i]!.open) at = i + 1;
  return at;
}

const isBox = (text: string): boolean => /^\s*(?:[-*+]|\d+[.)])\s+\[ \](\s|$)/.test(text);
const hasBox = (text: string): boolean => /^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\](\s|$)/.test(text);

/** Um texto do modelo que alguém devia trocar pelo seu. */
const isInstruction = ({ text, comment }: TemplateLine): boolean => !comment && /[\p{L}\p{N}]/u.test(visible(text)) && !hasBox(text);

/** O que falta à pessoa num modelo já preenchido. */
function readPending(lines: readonly TemplateLine[], places: ReadonlyMap<number, Part[]>): Pending {
  const titles = lines.flatMap(({ title, level }, at) => (title === undefined ? [] : [{ at, level: level!, name: visible(title) }]));
  const isFilled = (at: number): boolean => (places.get(at)?.length ?? 0) > 0;
  const seen = (from: number, to: number): TemplateLine[] => lines.slice(from, to).filter(({ comment, code: isCode, title }) => !comment && !isCode && title === undefined);
  const pending: Pending = { boxes: seen(0, lines.length).filter(({ text }) => isBox(text)).length, empty: [], left: [] };
  if (lines.slice(0, titles[0]?.at ?? lines.length).some(isInstruction)) pending.left.push('começo do modelo');
  titles.forEach(({ at, level, name }, i) => {
    // O que é dele vai até o próximo título; o que está dentro dele, até o próximo da mesma altura.
    const next = titles[i + 1]?.at ?? lines.length;
    const end = titles.slice(i + 1).find((other) => other.level <= level)?.at ?? lines.length;
    if (name === '') return;
    if (isFilled(at)) {
      if (lines.slice(at + 1, next).some(isInstruction)) pending.left.push(name);
    } else if (!seen(at + 1, end).some(({ text }) => hasBox(text)) && !titles.some((other) => other.at > at && other.at < end && isFilled(other.at))) pending.empty.push(name);
  });
  return pending;
}

type Words = {
  labels: Record<Part, string>;
  steps: string;
  fileState: Record<NonNullable<Changed['state']>, string>;
  more: (n: number) => string;
  nothing: (facts: Facts) => string;
  open: (item: OpenItem, facts: Facts) => string;
  proven: (facts: Facts) => string[];
  why: (reason: string) => string;
  last: (run: string) => string;
};

function writeParts({ promise, facts, language, delivery, files, rules = [] }: PullInput): Record<Part, string> {
  const words = WORDS[language];
  const open = findOpen(facts).map((item) => words.open(item, facts));
  const moved = movedText(delivery, code, language);
  const list = (items: readonly string[], limit = Infinity): string => [...items.slice(0, limit).map((item) => `- ${item}`), ...(items.length > limit ? [`- ${words.more(items.length - limit)}`] : [])].join('\n');
  return {
    changes: promise.changes,
    files: list(files.map(({ file, state }) => `${code(file)}${state === undefined ? '' : ` (${words.fileState[state]})`}`), MAX_FILES),
    check: `${promise.check}\n\n${words.steps}`,
    unproven: open.length === 0 ? words.nothing(facts) : list(open),
    proven: list(words.proven(facts)),
    attention: [list(delivery.attention.map(({ file, why }) => `${code(file)}: ${words.why(why)}`), MAX_FILES), ...(moved === undefined ? [] : [`- ${moved}`])].filter((part) => part !== '').join('\n'),
    rules: list(rules.map(({ text, at, why }) => `${code(text)} (${code(at)}): ${code(why)}`)),
  };
}

const localDay = (at: string): string => new Date(at).toLocaleDateString('sv-SE');

/** O que houve com um item de `checks` que a pessoa aceitou assim. */
function checkFacts({ outcome, missing, unclear, why }: ShownCheck): { machine: boolean; missing: string[]; unclear: boolean } {
  const machine = outcome === 'environment';
  return { machine, missing: machine ? [] : missing, unclear: !machine && (missing.length === 0 || unclear.length > 0 || why === 'unexplained') };
}

/** Um programa encerrado por memória no código antigo não mostrou o defeito, e não conta como falha de antes. */
function countCases({ proof: { cases = [] } }: Facts): { all: number; passed: number; failedBefore: number } {
  return { all: cases.length, passed: cases.filter(({ outcome }) => outcome === 'passed').length, failedBefore: cases.filter(({ before }) => before?.outcome === 'failed' && before.why !== 'memory').length };
}
const passedChecks = ({ proof: { checks = [] } }: Facts): string[] => checks.filter(({ outcome }) => outcome === 'passed').map(({ check }) => check);
const isClean = ({ reviewer }: Facts): boolean => reviewer !== undefined && !reviewer.findings.some(({ confirmed }) => confirmed);

function englishNotice(notice: Notice): string {
  switch (notice.kind) {
    case 'mismatch':
      return `${code(notice.case)}: the ticket says ${code(notice.ticket)}, and the proof expects ${code(normalize(notice.proof))}`;
    case 'already_passed':
      return 'all cases already passed before the change, so the proof does not show that it made a difference';
    case 'flaky':
      return `this same code failed in the previous proof: ${names(notice.names, 'en')}`;
    case 'undone':
      return `this changed outside the agent's turn and was undone: ${names(notice.names, 'en')}`;
    case 'no_tests':
      return `${code(notice.check)} ran no tests in the old code, and cannot show whether something got worse`;
    case 'already_fails':
      return `${code(notice.check)} already exits with ${notice.exit} in the old code, and cannot show whether something got worse`;
    case 'none_passes':
      return `${code(notice.check)} already exits with ${notice.exit} in the old code with no test passing, and can only show additional failures`;
  }
}

const REASONS: Record<string, string> = {
  dados: 'data', 'login ou permissão': 'login or permission', 'atualização automática': 'automatic update',
  'roda sozinho no CI ou na máquina de quem baixa': 'runs by itself in CI or on the machine of whoever checks it out', 'muda uma regra do repositório': 'changes a repository rule',
};

const WORDS: Record<Language, Words> = {
  pt: {
    labels: {
      changes: 'O que mudou', files: 'Arquivos', check: 'Como conferir', unproven: 'Sem prova', proven: 'Provado antes da entrega', attention: 'Leia com atenção',
      rules: 'Regras do repositório que esta mudança não segue',
    },
    steps: 'Passos para conferir à mão. O que foi provado está abaixo.',
    fileState: { new: 'novo', deleted: 'apagado' },
    more: (n) => `e mais ${n}`,
    nothing: nothingText,
    // As frases são as do texto da entrega, menos duas, que lá dizem mais do que um PR precisa.
    open: (item, facts) => {
      if (item.kind === 'unreviewed') return 'ninguém revisou esta mudança';
      if (item.kind !== 'check') return openLine(item, facts);
      const { machine, missing, unclear } = checkFacts(item.check);
      const parts = [
        ...(machine ? ['a máquina não conseguiu rodar'] : []), ...(missing.length === 0 ? [] : [`${count(missing.length, 'sumiu ou foi pulado', 'sumiram ou foram pulados')}: ${names(missing)}`]),
        ...(unclear ? ['não deu para saber se piorou'] : []),
      ];
      return `testes do projeto, ${code(item.check.check)}: ${parts.join('; ')}${acceptedText(facts)}`;
    },
    proven: (facts) => {
      const { all, passed, failedBefore } = countCases(facts);
      const checks = passedChecks(facts);
      return [
        `${passed} de ${count(all, 'caso', 'casos')} do ticket ${passed === 1 ? 'passa' : 'passam'}; ${failedBefore} ${failedBefore === 1 ? 'falhava' : 'falhavam'} no código antigo`,
        ...(checks.length === 0 ? [] : [`testes do projeto: ${names(checks)}`]), ...(isClean(facts) ? ['revisão: nenhum defeito confirmado'] : []),
      ];
    },
    why: (reason) => reason,
    last: (run) => `${SIGNATURE}: escrito por agentes de IA na execução \`${run}\`, a partir de um pedido que uma pessoa aprovou.`,
  },
  en: {
    labels: {
      changes: 'What changed', files: 'Files', check: 'How to check', unproven: 'Not proven', proven: 'Proven before delivery', attention: 'Read carefully',
      rules: 'Repository rules this change does not follow',
    },
    steps: 'Steps to check by hand. What was proven is below.',
    fileState: { new: 'new', deleted: 'deleted' },
    more: (n) => `and ${n} more`,
    nothing: ({ cases, proof: { checks = [] } }) => {
      const bare = checks.filter(({ junit }) => !junit).map(({ check }) => check);
      const blind = 'but only the exit code was compared, so a deleted or skipped test would not show';
      const tests = bare.length === 0 ? 'no project test got worse'
        : bare.length === checks.length ? `the project tests finished without errors, ${blind}`
        : `no test in the items with a report got worse; ${names(bare, 'en')} finished without errors, ${blind}`;
      return `Nothing: ${cases.length === 1 ? 'the case of the ticket passes' : `all ${cases.length} cases of the ticket pass`}, and ${tests}.`;
    },
    open: (item, { cases, acceptedAt, answeredAt }) => {
      const accepted = acceptedAt === undefined ? '' : `; accepted like this on ${localDay(acceptedAt)}`;
      switch (item.kind) {
        case 'defect': {
          const { text, expected, why, observed = '' } = item.finding;
          const got = why === 'silent' ? 'it did not answer' : why === 'not_started' ? 'the machine could not run it again' : `got ${code(normalize(observed))}`;
          return `known defect, delivered anyway${answeredAt === undefined ? '' : ` on ${localDay(answeredAt)}`}: ${code(text)}, said the reviewer; expected ${code(normalize(expected))}, ${got}`;
        }
        case 'case': {
          const { case: id, outcome, why, detail = '' } = item.result;
          const reason = outcome === 'environment' ? 'the machine could not run it' : why === 'screen' ? 'no one runs screen cases yet' : `${code(detail)}, said whoever wrote the proof`;
          return `${code(actionOf(cases, id))}: ${reason}${accepted}`;
        }
        case 'check': {
          const { machine, missing, unclear } = checkFacts(item.check);
          const parts = [
            ...(machine ? ['the machine could not run them'] : []), ...(missing.length === 0 ? [] : [`${missing.length} disappeared or ${missing.length === 1 ? 'was' : 'were'} skipped: ${names(missing, 'en')}`]),
            ...(unclear ? ['it was not possible to tell whether they got worse'] : []),
          ];
          return `project tests, ${code(item.check.check)}: ${parts.join('; ')}${accepted}`;
        }
        case 'dropped': {
          const { check, dropped } = item.check;
          return `project tests, ${code(check)}: ${dropped.length} that already failed disappeared or ${dropped.length === 1 ? 'was' : 'were'} skipped: ${names(dropped, 'en')}`;
        }
        case 'unreviewed':
          return 'no one reviewed this change';
        case 'outdated':
          return 'the review saw code that changed after it';
        case 'no_checks':
          return 'no project tests ran: none are configured';
        case 'late':
          return 'the proof was written after the code';
        case 'notice':
          return item.notice === undefined ? code(item.text, Infinity) : englishNotice(item.notice);
      }
    },
    proven: (facts) => {
      const { all, passed, failedBefore } = countCases(facts);
      const checks = passedChecks(facts);
      return [
        `${passed} of ${count(all, 'ticket case passes', 'ticket cases pass')}; ${failedBefore} failed in the old code`,
        ...(checks.length === 0 ? [] : [`project tests: ${names(checks, 'en')}`]), ...(isClean(facts) ? ['review: no confirmed defects'] : []),
      ];
    },
    why: (reason) => REASONS[reason] ?? reason,
    last: (run) => `${SIGNATURE}: written by AI agents in run \`${run}\`, from a request that a person approved.`,
  },
};

/** O que a pessoa precisa completar, numa linha. Nada, se não falta nada. */
export function pendingLine({ boxes, empty, left }: Pending): string | undefined {
  const parts = [
    ...(boxes === 0 ? [] : [count(boxes, 'caixa', 'caixas')]),
    ...(empty.length === 0 ? [] : [`partes que não preenchi: ${empty.map(oneLine).join(', ')}`]),
    ...(left.length === 0 ? [] : [`instruções do modelo ainda no texto, em: ${left.map(oneLine).join(', ')}`]),
  ];
  return parts.length === 0 ? undefined : `para você completar em pr.md: ${parts.join('; ')}`;
}
