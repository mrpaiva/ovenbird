import { own } from './flow.ts';

/** Como terminaram os testes de um nome: quem não rodou não passou, e nem por isso falhou. */
export type Tally = { passed: number; failed: number; skipped: number };
/** Cada teste pelo nome completo: arquivo, grupos e nome. Um laço pode criar vários com o mesmo nome, e cada um conta. */
export type Report = Map<string, Tally>;

/** O Node conta no fim do relatório uma falha que ele não põe em nenhum `testcase`: a de um teste que tem outros dentro. */
const UNNAMED = '(falha que o relatório conta e não nomeia)';

type Open = { tag: string; name: string };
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
  const open: Open[] = [];
  let test: TestCase | undefined;
  let ended = false;
  let at = 0;
  let told = 0;
  const count = (id: string, outcome: keyof Tally, times = 1): void => {
    const tally = report.get(id) ?? { passed: 0, failed: 0, skipped: 0 };
    tally[outcome] += times;
    report.set(id, tally);
  };
  const finish = ({ id, failed, skipped }: TestCase): void => count(id, skipped ? 'skipped' : failed ? 'failed' : 'passed');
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
      if (open.pop()?.tag !== tag) return undefined;
      if (tag === 'testcase' && test !== undefined) {
        finish(test);
        test = undefined;
      }
    } else {
      if (open.length === 0 && tag !== 'testsuites' && tag !== 'testsuite') return undefined;
      if (tag === 'testcase') test = { id: identify(readAttributes(attributes), open), failed: false, skipped: false };
      else if (test !== undefined && (tag === 'failure' || tag === 'error')) test.failed = true;
      else if (test !== undefined && tag === 'skipped') test.skipped = true;
      // A falha de um grupo inteiro, como a preparação dele.
      else if (test === undefined && (tag === 'failure' || tag === 'error')) count([...open.map(({ name }) => name).filter((name) => name !== ''), '(o grupo)'].join(' > '), 'failed');
      if (single !== '/') open.push({ tag, name: tag === 'testsuite' ? (readAttributes(attributes).name ?? '') : '' });
      else if (tag === 'testcase' && test !== undefined) {
        finish(test);
        test = undefined;
      }
    }
    ended = open.length === 0;
  }
  if (!ended) return undefined;
  const unnamed = told - countOf(report, 'failed');
  if (unnamed > 0) count(UNNAMED, 'failed', unnamed);
  return report;
}

export function countOf(report: Report, outcome: keyof Tally): number {
  return [...report.values()].reduce((sum, tally) => sum + tally[outcome], 0);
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
function identify({ name = '', file = '', classname = '' }: Record<string, string>, open: Open[]): string {
  const groups = open.map((parent) => parent.name).filter((group) => group !== '');
  // O Node diz `test` quando não há grupo: não é um lugar.
  const place = classname === 'test' ? '' : classname;
  const parts = [file.replace(/^\/work\//, ''), ...groups, place, name].filter((part) => part !== '');
  return parts.filter((part, i) => i === parts.length - 1 || !parts.slice(0, i).includes(part)).join(' > ');
}

export type Comparison = {
  /** Falham agora mais do que falhavam antes. */
  worse: string[];
  /** Passavam antes, e agora sumiram ou foram pulados. */
  missing: string[];
  /** Já falhavam antes. */
  known: string[];
  /** Falhavam antes, e agora sumiram ou foram pulados. Não seguram a entrega, mas a pessoa precisa saber. */
  dropped: string[];
  passed: number;
};

/** Compara, teste a teste, o que o projeto mostrava antes com o que mostra agora. */
export function compareReports(before: Report, now: Report): Comparison {
  const none: Tally = { passed: 0, failed: 0, skipped: 0 };
  const result: Comparison = { worse: [], missing: [], known: [], dropped: [], passed: countOf(now, 'passed') };
  for (const id of [...new Set([...before.keys(), ...now.keys()])].sort()) {
    const [old, current] = [before.get(id) ?? none, now.get(id) ?? none];
    const more = Math.max(0, current.failed - old.failed);
    if (more > 0) result.worse.push(id);
    else if (current.failed > 0) result.known.push(id);
    // Um que passou a falhar já foi dito: só some quem nem passa nem falha mais.
    if (current.passed + more < old.passed) result.missing.push(id);
    else if (current.passed + current.failed < old.passed + old.failed) result.dropped.push(id);
  }
  return result;
}
