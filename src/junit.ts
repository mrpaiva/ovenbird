import { own } from './flow.ts';

/** Um teste do projeto, no fim: quem não rodou não passou, e nem por isso falhou. */
export type TestOutcome = 'passed' | 'failed' | 'skipped';
/** Cada teste pelo nome completo: arquivo, grupos e nome. */
export type Report = Map<string, TestOutcome>;

type Open = { tag: string; name: string };
type TestCase = { id: string; failed: boolean; skipped: boolean };

/**
 * Lê um relatório JUnit, ou `undefined` se ele não está inteiro. O Node não lê XML, e daqui só interessam os nomes e
 * três marcas. O mesmo nome duas vezes no mesmo lugar só passa se todos passam; um teste pulado que também falhou,
 * como um `todo`, conta como pulado.
 */
export function readJunit(text: string): Report | undefined {
  const report: Report = new Map();
  const open: Open[] = [];
  let test: TestCase | undefined;
  let ended = false;
  let at = 0;
  const finish = ({ id, failed, skipped }: TestCase): void => {
    const now: TestOutcome = skipped ? 'skipped' : failed ? 'failed' : 'passed';
    const before = report.get(id);
    report.set(id, before === undefined || before === 'passed' ? now : before === 'failed' || now === 'failed' ? 'failed' : before);
  };
  while ((at = text.indexOf('<', at)) !== -1) {
    const skip = SKIPPED.find(([start]) => text.startsWith(start, at));
    if (skip !== undefined) {
      const end = text.indexOf(skip[1], at + skip[0].length);
      if (end === -1) return undefined;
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
      if (single !== '/') open.push({ tag, name: tag === 'testsuite' ? (readAttributes(attributes).name ?? '') : '' });
      else if (tag === 'testcase' && test !== undefined) {
        finish(test);
        test = undefined;
      }
    }
    ended = open.length === 0;
  }
  return ended ? report : undefined;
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
  /** Falham agora, e não falhavam antes. */
  worse: string[];
  /** Passavam antes, e agora sumiram ou foram pulados. */
  missing: string[];
  /** Já falhavam antes. */
  known: string[];
  passed: number;
};

/** Compara, teste a teste, o que o projeto mostrava antes com o que mostra agora. */
export function compareReports(before: Report, now: Report): Comparison {
  const failing = [...now].filter(([, outcome]) => outcome === 'failed').map(([id]) => id);
  return {
    worse: failing.filter((id) => before.get(id) !== 'failed').sort(),
    missing: [...before].filter(([id, outcome]) => outcome === 'passed' && (now.get(id) ?? 'skipped') === 'skipped').map(([id]) => id).sort(),
    known: failing.filter((id) => before.get(id) === 'failed').sort(),
    passed: [...now.values()].filter((outcome) => outcome === 'passed').length,
  };
}
