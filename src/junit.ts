import { createHash } from 'node:crypto';
import { own } from './flow.ts';

/** Como um teste terminou: quem não rodou não passou, e nem por isso falhou. */
export type TestOutcome = 'passed' | 'failed' | 'skipped';
/** Os testes de cada nome completo, com arquivo e grupos, na ordem do relatório. Um laço pode criar vários com o mesmo nome. */
export type Report = Map<string, TestOutcome[]>;

/** O Node conta no fim do relatório uma falha que ele não põe em nenhum `testcase`: a de um teste que tem outros dentro. */
const UNNAMED = '(falha que o relatório conta e não nomeia)';
const MAX_UNNAMED = 1000;
/** Grupos dentro de grupos. Nenhuma ferramenta chega perto disto, e o nome de cada teste traz todos. */
const MAX_DEPTH = 100;
const MAX_NAME = 500;
/** Letras em todos os nomes de um relatório. Muitos testes em grupos fundos encheriam a memória com um arquivo pequeno. */
const MAX_LETTERS = 100_000_000;

/** Um grupo aberto: o nome dele, e o caminho de grupos até ele. */
type Group = { name: string; path: string };

type TestCase = { id: string; failed: boolean; skipped: boolean };

/**
 * Lê um relatório JUnit, ou `undefined` se ele não está inteiro. O Node não lê XML, e daqui só interessam os nomes e
 * três marcas. Um teste pulado que também falhou, como um `todo`, conta como pulado.
 */
export function readJunit(text: string): Report | undefined {
  try {
    return parse(text);
  } catch (error) {
    // Uma etiqueta com atributos demais não cabe na expressão que a lê.
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

function parse(text: string): Report | undefined {
  const report: Report = new Map();
  /** As etiquetas abertas, e à parte os grupos abertos: só eles entram no nome de um teste. */
  const open: string[] = [];
  const groups: Group[] = [];
  let letters = 0;
  let test: TestCase | undefined;
  let ended = false;
  let at = 0;
  let told = 0;
  const add = (id: string, outcome: TestOutcome): void => {
    const outcomes = report.get(id);
    if (outcomes === undefined) {
      letters += id.length;
      report.set(id, [outcome]);
    } else outcomes.push(outcome);
  };
  const finish = ({ id, failed, skipped }: TestCase): void => add(id, skipped ? 'skipped' : failed ? 'failed' : 'passed');
  while ((at = text.indexOf('<', at)) !== -1) {
    const skip = SKIPPED.find(([start]) => text.startsWith(start, at));
    if (skip !== undefined) {
      const end = text.indexOf(skip[1], at + skip[0].length);
      if (end === -1) return undefined;
      if (test === undefined) told += Number(/^<!-- (?:fail|cancelled) (\d+) $/.exec(text.slice(at, end))?.[1] ?? 0);
      at = end + skip[1].length;
      continue;
    }
    TAG.lastIndex = at;
    const found = TAG.exec(text);
    if (found === null || ended) return undefined;
    at = TAG.lastIndex;
    const [, closing, tag = '', attributes = '', single] = found;
    if (closing === '/') {
      if (open.pop() !== tag) return undefined;
      if (tag === 'testsuite') groups.pop();
      if (tag === 'testcase' && test !== undefined) {
        finish(test);
        test = undefined;
      }
    } else {
      if (open.length === 0 && tag !== 'testsuites' && tag !== 'testsuite') return undefined;
      if (tag === 'testcase') test = { id: identify(readAttributes(attributes), groups), failed: false, skipped: false };
      else if (test !== undefined && (tag === 'failure' || tag === 'error')) test.failed = true;
      else if (test !== undefined && tag === 'skipped') test.skipped = true;
      // A falha de um grupo inteiro, como a preparação dele.
      else if (test === undefined && (tag === 'failure' || tag === 'error')) add(join([groups.at(-1)?.path ?? '', '(o grupo)']), 'failed');
      if (single !== '/') {
        if (tag === 'testsuite' && groups.push(enter(groups, shorten(readAttributes(attributes).name ?? ''))) > MAX_DEPTH) return undefined;
        open.push(tag);
      } else if (tag === 'testcase' && test !== undefined) {
        finish(test);
        test = undefined;
      }
    }
    if (letters > MAX_LETTERS) return undefined;
    ended = open.length === 0;
  }
  if (!ended) return undefined;
  // O número vem do relatório, que o código do projeto escreve.
  const unnamed = Math.min(told - countOf(report, 'failed'), MAX_UNNAMED);
  if (unnamed > 0) report.set(UNNAMED, Array(unnamed).fill('failed'));
  return report;
}

export function countOf(report: Report, wanted: TestOutcome): number {
  return [...report.values()].flat().filter((outcome) => outcome === wanted).length;
}

const SKIPPED = [['<!--', '-->'], ['<![CDATA[', ']]>'], ['<?', '?>'], ['<!', '>']] as const;
/** Um `>` pode vir dentro de um atributo, então as aspas são lidas inteiras. */
const TAG = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/y;

function readAttributes(text: string): Record<string, string> {
  return Object.fromEntries([...text.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(([, name, a, b]) => [name!, unescape(a ?? b ?? '')]));
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function unescape(text: string): string {
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, decimal?: string, name?: string) => {
    if (name !== undefined) return own(ENTITIES, name) ?? all;
    const code = hex === undefined ? Number(decimal) : parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

/**
 * O arquivo e os grupos distinguem dois testes com o mesmo nome. Cada ferramenta os escreve num lugar: o Node traz
 * `file`, o Vitest põe o arquivo no nome do grupo e de novo em `classname`.
 */
function identify({ name = '', file = '', classname = '' }: Record<string, string>, groups: Group[]): string {
  // O Node diz `test` quando não há grupo: não é um lugar.
  const place = classname === 'test' ? '' : classname;
  const isNew = (part: string): boolean => !groups.some((group) => group.name === part);
  const [from, inside] = [shorten(file.replace(/^\/work\//, '')), shorten(place)];
  return join([isNew(from) ? from : '', groups.at(-1)?.path ?? '', isNew(inside) && inside !== from ? inside : '', shorten(name)]);
}

/** O caminho é montado uma vez por grupo, e não uma vez por teste. */
function enter(groups: Group[], name: string): Group {
  const path = groups.at(-1)?.path ?? '';
  return { name, path: name === '' || groups.some((group) => group.name === name) ? path : shorten(path === '' ? name : `${path} > ${name}`) };
}

function join(parts: string[]): string {
  return parts.filter((part, i) => part !== '' || i === parts.length - 1).join(' > ');
}

/** O nome vem do projeto, e pode ter qualquer tamanho. Cortado, ainda distingue dois que só mudam no fim. */
function shorten(name: string): string {
  if (name.length <= MAX_NAME) return name;
  return `${name.slice(0, MAX_NAME).toWellFormed()}… (${createHash('sha256').update(name).digest('hex').slice(0, 12)})`;
}

export type Comparison = {
  /** Falham agora mais do que falhavam antes. */
  worse: string[];
  /** Passavam antes, e agora sumiram ou foram pulados. */
  missing: string[];
  /** Já falhavam antes. */
  known: string[];
  /** Tantos falham quanto antes, mas podem não ser os mesmos: um foi consertado, e outro com o mesmo nome quebrou. */
  unclear: string[];
  /** Falhavam antes, e agora sumiram ou foram pulados. Não seguram a entrega, mas a pessoa precisa saber. */
  dropped: string[];
  passed: number;
};

/** Compara, teste a teste, o que o projeto mostrava antes com o que mostra agora. */
export function compareReports(before: Report, now: Report): Comparison {
  const result: Comparison = { worse: [], missing: [], known: [], unclear: [], dropped: [], passed: countOf(now, 'passed') };
  const lists = ['worse', 'missing', 'known', 'unclear', 'dropped'] as const;
  for (const id of [...new Set([...before.keys(), ...now.keys()])].sort()) {
    const found = compareName(before.get(id) ?? [], now.get(id) ?? [], id !== UNNAMED);
    for (const list of lists) if (found[list]) result[list].push(id);
  }
  return result;
}

type Found = Record<'worse' | 'missing' | 'known' | 'unclear' | 'dropped', boolean>;

/**
 * Os testes de um nome só. Se nenhum entrou nem saiu, a posição diz quem é quem. Senão, só dá para contar, e o que a
 * conta não explica vai à pessoa.
 */
function compareName(old: TestOutcome[], now: TestOutcome[], isNamed: boolean): Found {
  const tally = (outcomes: TestOutcome[], wanted: TestOutcome): number => outcomes.filter((outcome) => outcome === wanted).length;
  const [oldPassed, oldFailed, passed, failed] = [tally(old, 'passed'), tally(old, 'failed'), tally(now, 'passed'), tally(now, 'failed')];
  const worse = failed > oldFailed;
  if (isNamed && old.length === now.length) {
    const became = (from: TestOutcome, to: TestOutcome): boolean => old.some((outcome, i) => outcome === from && now[i] === to);
    return { worse, missing: became('passed', 'skipped'), known: became('failed', 'failed'), unclear: !worse && (became('passed', 'failed') || became('skipped', 'failed')), dropped: became('failed', 'skipped') };
  }
  const isFewer = passed + failed < oldPassed + oldFailed;
  const isSkipping = tally(now, 'skipped') > tally(old, 'skipped');
  // Um que passou a falhar já foi dito em `worse`.
  const missing = oldPassed > 0 && (isFewer || isSkipping || passed + Math.max(0, failed - oldFailed) < oldPassed);
  return { worse, missing, known: false, unclear: !worse && failed > 0, dropped: !missing && isFewer };
}
