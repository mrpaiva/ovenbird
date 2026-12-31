import { createHash } from 'node:crypto';
import path from 'node:path';
import { oneLine } from './errors.ts';
import type { Side } from './flow.ts';
import { type Comparison, compareReports, countOf, type Report } from './junit.ts';
import type { Case, Ticket } from './ticket.ts';

/** Onde a prova aparece dentro da pasta de trabalho. */
export const PROOF_DIR = '.ovenbird';
/** Onde o revisor deixa os programas dele. */
export const REVIEW_DIR = `${PROOF_DIR}/review`;

/** O programa de um caso e o que ele precisa ver, ou por que não dá para testá-lo. */
export type CaseProgram = { case: string; command?: string[]; expected?: string; cannot?: string };
export type Proof = {
  number: number;
  cases: CaseProgram[];
  /** Cada arquivo guardado, a partir de `.ovenbird/`, e o resumo dele. */
  files: Record<string, string>;
  /** O que impede a prova de rodar. Com algo aqui, nenhum programa dela roda. */
  problems?: string[];
};

export type Outcome = 'passed' | 'failed' | 'inconclusive' | 'environment';
export type Why = 'different' | 'silent' | 'timeout' | 'memory' | 'missing_code' | 'screen' | 'cannot' | 'not_started';
/** O que um programa mostrou, visto de fora da caixa. */
export type Ran =
  | { state: 'answered'; observed: string }
  /** `last` é a última linha do que ele imprimiu, ou o que o condutor viu de errado na resposta. */
  | { state: 'silent'; last: string }
  | { state: 'timeout'; seconds: number; last: string }
  /** Passou do limite de memória da caixa: `last` é o motivo. */
  | { state: 'memory'; last: string }
  /** A máquina não conseguiu rodar, mesmo repetindo. */
  | { state: 'not_started'; last: string };
export type CaseResult = {
  case: string; outcome: Outcome; why?: Why; expected?: string; observed?: string;
  /** O termo de `missing_code`, o prazo, em segundos, ou a última linha: o que falta para dizer o motivo. */
  detail?: string;
  /** A última linha do que ele imprimiu, se passou do prazo. */
  last?: string;
};

/** `unexplained`: saiu com erro e nenhum teste falhou, quando antes o erro tinha um teste que o explicava. */
export type CheckWhy = 'exit' | 'unexplained' | 'timeout' | 'memory' | 'no_report' | 'not_started';
export type CheckResult = {
  check: string; outcome: Outcome; exit: number | null; why?: CheckWhy; detail?: string;
  /** Só com `junit`: sem ele, `exit` é tudo o que se sabe. */
  junit: boolean;
} & Comparison;
/** Um item de `checks` no código de partida. O relatório dele fica na evidência. */
export type BaselineCheck = { check: string; junit: boolean; exit: number; passed: number; known: string[]; last: string };

export type OldResult = { side: 'old'; proof: number; cases: CaseResult[]; evidence?: string };
export type NewResult = {
  side: 'new'; proof: number; cases: CaseResult[]; checks: CheckResult[]; evidence?: string;
  /** O código novo é igual ao de partida: nada rodou. */
  why?: 'unchanged';
  /** O que foi desfeito na cópia antes da prova, porque é protegido: a pessoa pode tê-lo mudado à mão. */
  undone?: string[];
};
export type ProofVerdict = { verdict: string; summary: string; failure?: string };

const MAX_SHOWN = 2000;

/** O que aparece no lugar do que foi cortado. */
export const CUT = ' [cortado]';

/** Um texto que pode ser enorme, para uma linha. */
export function shorten(text: string, limit = MAX_SHOWN): string {
  const letters = [...oneLine(text)];
  return letters.length > limit ? `${letters.slice(0, limit).join('')}${CUT}` : letters.join('');
}

/** O que conta como a mesma resposta: a quebra de linha no fim e o tipo do espaço não mudam o que se vê. */
export function normalize(text: string): string {
  return text.replace(/[\r\n]+$/, '').replace(/[\u00a0\u202f]/g, ' ');
}

/** Os trechos entre crases de um texto do ticket: o que a pessoa escreveu para ser lido ao pé da letra. */
export function quoted(text: string): string[] {
  return [...text.matchAll(/(?<!`)(`+)(?!`)([^]*?[^`])\1(?!`)/g)].map(([, , inside]) => inside!.trim()).filter((inside) => inside !== '');
}

/** O valor que o ticket traz entre crases é uma das linhas que a prova espera? Sem nenhum, não dá para saber. */
export function matchesTicket(ticket: string, proof: string): boolean {
  const lines = normalize(proof).split(/\r?\n/).map((line) => line.trim());
  return quoted(ticket).some((value) => lines.includes(normalize(value)));
}

/** Respostas que um programa dá quando o que ele chama não existe. Não são o defeito: são uma prova que não chegou a ele. */
const MISSING_CODE = [
  'is not a function', 'is not defined', 'is not a constructor', 'does not provide an export', 'Cannot find module', 'ERR_MODULE_NOT_FOUND',
  'ModuleNotFoundError', 'No module named', 'ImportError', 'NameError', 'AttributeError', 'unexpected keyword argument', 'MissingMethodException',
  'Missing script', 'command not found', 'No such file or directory', 'ENOENT',
  'CS0103', 'CS0117', 'CS0234', 'CS0246', 'CS1061', 'CS1501', 'CS7036',
];

/** O termo que faz a resposta parecer código ausente, se ela parece e o ticket não o traz entre crases como parte do defeito. */
export function missingCode(observed: string, about: string): string | undefined {
  const terms = MISSING_CODE.filter((term) => observed.includes(term));
  if (normalize(observed).trim() === 'undefined') terms.push('undefined');
  for (const [, name] of observed.matchAll(/: \d+: ([^\n]*?: not found)[ \t\r]*$/gm)) terms.push(name!);
  const literal = quoted(about);
  return terms.find((term) => !literal.some((text) => text.includes(term)));
}

/** O que está errado numa prova antes de rodá-la. O programa de um caso nunca é um arquivo do projeto: a falta dele pareceria a máquina quebrada. */
export function proofProblems(cases: CaseProgram[], ticket: readonly Case[], modes: Record<string, number>, mounted: readonly string[]): string[] {
  const problems: string[] = [];
  const say = (id: string, problem: string): void => void problems.push(`${id}: ${problem}`);
  for (const { id, level } of ticket) if (level !== 'screen' && !cases.some((item) => item.case === id)) say(id, 'falta o caso');
  const seen = new Set<string>();
  for (const { case: id, command, expected, cannot } of cases) {
    const known = ticket.find((item) => item.id === id);
    if (seen.has(id)) say(id, 'o caso aparece duas vezes');
    else if (known === undefined) say(id, 'o caso não existe no ticket');
    else if (known.level === 'screen') say(id, 'o caso é de tela, e não recebe programa');
    else if (cannot !== undefined && command !== undefined) say(id, 'o caso traz um programa e também o motivo de não ter um');
    else if (cannot !== undefined) {
      if (cannot.trim() === '') say(id, 'não diz por que não dá para testar');
    } else if (command === undefined || command.length === 0 || command[0]!.trim() === '') say(id, 'falta o programa');
    else {
      const problem = programProblem(command[0]!, modes, mounted);
      if (problem !== undefined) say(id, problem);
      if (command.some((arg) => arg.includes('\0'))) say(id, 'o comando tem um caractere nulo');
      if (normalize(expected ?? '').trim() === '') say(id, 'falta o esperado');
    }
    seen.add(id);
  }
  return problems;
}

/** O primeiro item do comando, como o `bwrap` o acharia a partir da pasta de trabalho. */
function programProblem(program: string, modes: Record<string, number>, mounted: readonly string[]): string | undefined {
  if (!program.includes('/')) return undefined;
  const file = path.posix.relative('/work', path.posix.resolve('/work', program));
  if (file.startsWith('../')) return undefined;
  if (mounted.some((dir) => isUnder(file, path.posix.normalize(dir).replace(/\/$/, '')))) return undefined;
  if (!isUnder(file, PROOF_DIR)) return `o programa chama ${oneLine(program)} direto`;
  const mode = modes[file.slice(PROOF_DIR.length + 1)];
  if (mode === undefined) return `o programa ${oneLine(program)} não está na prova`;
  return (mode & 0o100) === 0 ? `o programa ${oneLine(program)} não pode ser executado: falta a permissão, ou chame quem o executa, como node` : undefined;
}

function isUnder(file: string, dir: string): boolean {
  return file === dir || file.startsWith(`${dir}/`);
}

/** Compara o que o programa de um caso viu com o esperado. No código de partida, também vê se a resposta é a falta do que ele chama. */
export function judgeCase({ case: id, expected = '', cannot }: CaseProgram, ran: Ran | undefined, side: Side, about: string): CaseResult {
  if (ran === undefined) return { case: id, outcome: 'inconclusive', why: 'cannot', detail: cannot ?? '' };
  if (ran.state === 'not_started') return { case: id, outcome: 'environment', why: 'not_started', expected, detail: ran.last };
  if (ran.state === 'timeout') return { case: id, outcome: 'failed', why: 'timeout', expected, detail: String(ran.seconds), ...(ran.last === '' ? {} : { last: ran.last }) };
  if (ran.state === 'memory') return { case: id, outcome: 'failed', why: 'memory', expected, detail: ran.last };
  if (ran.state === 'silent') return { case: id, outcome: 'failed', why: 'silent', expected, detail: ran.last };
  const { observed } = ran;
  if (normalize(observed) === normalize(expected)) return { case: id, outcome: 'passed', expected, observed };
  const term = side === 'old' ? missingCode(observed, about) : undefined;
  if (term !== undefined) return { case: id, outcome: 'failed', why: 'missing_code', expected, observed, detail: term };
  return { case: id, outcome: 'failed', why: 'different', expected, observed };
}

/** Um caso de tela nunca tem programa, em nenhum dos dois códigos. */
export function screenResult(id: string): CaseResult {
  return { case: id, outcome: 'inconclusive', why: 'screen' };
}

/** O texto do ticket sobre um caso: ele e o critério que ele prova. */
export function aboutCase({ criteria }: Ticket, { criterion, action, expected }: Case): string {
  return [criteria.find(({ id }) => id === criterion)?.text ?? '', action, expected].join('\n');
}

/** Por que um caso não respondeu, para uma linha. */
export function silenceText({ why, detail = '', last = '' }: CaseResult): string {
  if (why === 'memory') return detail;
  const [what, line] = why === 'timeout' ? [`passou de ${detail} segundos`, last] : ['não respondeu', detail];
  return `${what}${line === '' ? '' : `: ${shorten(line, 300)}`}`;
}

export function brokenText(result: CaseResult, change?: string): string {
  if (result.why !== 'missing_code') return silenceText(result);
  const { observed = '', detail = '' } = result;
  const say = change === undefined ? '' : `, e responda ${oneLine(change)}`;
  return `a resposta \`${shorten(observed, 200)}\` parece código ausente; se ela é o próprio defeito, escreva \`${oneLine(detail)}\` entre crases neste caso ou no critério dele${say}`;
}

export function untestedText({ why, detail = '' }: CaseResult): string {
  return why === 'screen' ? 'caso de tela' : shorten(detail, 300);
}

/** O que o código de partida mostrou. Só vale começar a mudança se o defeito apareceu, e apareceu pelo que o caso observa. */
export function judgeOld(ticket: readonly Case[], results: readonly CaseResult[], problems: readonly string[], hasCode: boolean, change?: string): ProofVerdict {
  if (problems.length > 0) return { verdict: 'broken_proof', summary: problems.join('\n') };
  const mustFail = results.filter(({ case: id }) => ticket.some((item) => item.id === id && item.old_code === 'fails'));
  const lines = (chosen: readonly CaseResult[], say: (result: CaseResult) => string): string => chosen.map((result) => `${result.case}: ${say(result)}`).join('\n');
  const stuck = results.filter(({ outcome }) => outcome === 'environment');
  if (stuck.length > 0) return { verdict: 'environment', summary: lines(stuck, ({ detail = '' }) => `a máquina não conseguiu rodar: ${shorten(detail, 300)}`) };
  const tried = mustFail.filter(({ outcome }) => outcome !== 'inconclusive');
  if (mustFail.length > 0 && tried.length === 0) return { verdict: 'not_reproduced', summary: lines(mustFail, (result) => `precisava falhar, e não dá para testar: ${untestedText(result)}`) };
  const passed = tried.filter(({ outcome }) => outcome === 'passed');
  if (passed.length > 0) return { verdict: 'not_reproduced', summary: lines(passed, ({ observed = '' }) => `já passa, e precisava falhar: veio ${shorten(observed)}`) };
  const broken = tried.filter(({ why }) => why !== 'different');
  if (broken.length > 0) return { verdict: 'broken_proof', summary: lines(broken, (result) => brokenText(result, change)) };
  const summary = tried.length === 0 ? 'nenhum caso precisava falhar' : lines(tried, ({ expected = '', observed = '' }) => `falhou, como devia: esperado ${shorten(expected)}, veio ${shorten(observed)}`);
  return { verdict: hasCode ? 'ready_changed' : 'ready', summary };
}

/** Numa mudança que não conserta um defeito, todos os casos já passarem antes quer dizer que a prova não mostra diferença. */
export function alreadyPassed(results: readonly CaseResult[]): boolean {
  const tried = results.filter(({ outcome }) => outcome !== 'inconclusive');
  return tried.length > 0 && tried.every(({ outcome }) => outcome === 'passed');
}

/** O item saiu com erro e nenhum teste dele passou: depois da mudança, ele quase não tem com o que ser comparado. */
export const failsWhole = ({ exit, passed }: BaselineCheck): boolean => exit !== 0 && passed === 0;

export type CheckRan = { state: 'ended'; exit: number; report?: Report; last: string } | { state: 'timeout'; seconds: number } | { state: 'memory'; last: string } | { state: 'not_started'; last: string };

/** Compara um item de `checks` com o que ele mostrava no código de partida. */
export function judgeCheck(before: BaselineCheck, known: Report | undefined, ran: CheckRan): CheckResult {
  const nothing = { worse: [], missing: [], known: [], unclear: [], dropped: [], passed: 0 };
  const base = { check: before.check, junit: before.junit };
  if (ran.state === 'not_started') return { ...base, outcome: 'environment', exit: null, why: 'not_started', detail: ran.last, ...nothing };
  if (ran.state === 'timeout') return { ...base, outcome: 'failed', exit: null, why: 'timeout', detail: String(ran.seconds), ...nothing };
  if (ran.state === 'memory') return { ...base, outcome: 'failed', exit: null, why: 'memory', detail: ran.last, ...nothing };
  const { exit, report, last } = ran;
  // Sem saber o que falhou, só dá para dizer que piorou quando antes não havia erro nenhum.
  const newError = exit !== 0 && before.exit === 0;
  if (!before.junit) return { ...base, outcome: newError ? 'failed' : 'passed', exit, ...(newError ? { why: 'exit', detail: last } : {}), ...nothing };
  if (report === undefined || known === undefined) return { ...base, outcome: 'failed', exit, why: 'no_report', detail: last, ...nothing };
  const found = compareReports(known, report);
  // Uma ferramenta pode sair com erro sem dizer qual teste falhou: a cobertura, um gancho, uma queda no fim.
  const isBare = exit !== 0 && countOf(report, 'failed') === 0;
  const why = !isBare ? undefined : before.exit === 0 ? 'exit' : countOf(known, 'failed') > 0 ? 'unexplained' : undefined;
  const outcome = found.worse.length > 0 || why === 'exit' ? 'failed' : found.missing.length + found.unclear.length > 0 || why === 'unexplained' ? 'inconclusive' : 'passed';
  return { ...base, outcome, exit, ...(why === undefined ? {} : { why, detail: last }), ...found };
}

const MAX_NAMES = 20;

export function someNames(names: readonly string[], limit = MAX_NAMES): string {
  return `${names.slice(0, limit).map((name) => shorten(name, 200)).join(', ')}${names.length > limit ? ` e mais ${names.length - limit}` : ''}`;
}

/** Uma linha por coisa que não passou, na ordem em que o planejador vai ler. */
export function caseLine(result: CaseResult): string {
  const { case: id, outcome, why, expected = '', observed = '', detail = '' } = result;
  if (outcome === 'environment') return `${id}: a máquina não conseguiu rodar: ${shorten(detail, 300)}`;
  if (outcome === 'inconclusive') return `${id}: não deu para testar: ${untestedText(result)}`;
  if (why === 'timeout') return `${id}: passou de ${detail} segundos`;
  if (why === 'memory') return `${id}: ${detail}`;
  return `${id}: esperado ${shorten(expected)}, ${why === 'silent' ? 'não respondeu' : `veio ${shorten(observed)}`}`;
}

/** Há falhas que podem não ser as mesmas de antes. */
export const UNCLEAR = 'falham como antes, mas podem não ser os mesmos';

export function checkLines({ check, outcome, why, exit, detail = '', worse, missing, unclear }: CheckResult): string[] {
  const lines: string[] = [];
  if (outcome === 'environment') lines.push(`a máquina não conseguiu rodar: ${shorten(detail, 300)}`);
  if (why === 'timeout') lines.push(`passou de ${detail} segundos`);
  if (why === 'memory') lines.push(detail);
  if (why === 'no_report') lines.push('não gravou um relatório que dê para ler');
  if (worse.length > 0) lines.push(`pioraram ${worse.length}: ${someNames(worse)}`);
  if (why === 'exit') lines.push(`saiu com ${exit}, e antes saía com 0`);
  if (why === 'unexplained') lines.push(`saiu com ${exit} sem nenhum teste falhando, e não dá para saber se piorou`);
  if (missing.length > 0) lines.push(`sumiram ou foram pulados ${missing.length}: ${someNames(missing)}`);
  if (unclear.length > 0) lines.push(`${UNCLEAR}: ${someNames(unclear)}`);
  return lines.map((line) => `${oneLine(check)}: ${line}`);
}

export const UNCHANGED = 'nada mudou em relação ao código antigo';

/** Junta casos e testes do projeto: uma falha vence tudo, e o que não rodou nunca vira aprovação. */
export function judgeNew({ proof, cases, checks, why }: NewResult): ProofVerdict {
  if (why === 'unchanged') return { verdict: 'failed', summary: UNCHANGED, failure: failureOf('nada mudou', [proof]) };
  const all = [...cases, ...checks];
  const verdict = (['failed', 'environment', 'inconclusive'] as const).find((outcome) => all.some((item) => item.outcome === outcome)) ?? 'passed';
  const summary = [...cases.filter(({ outcome }) => outcome !== 'passed').map(caseLine), ...checks.flatMap(checkLines)].join('\n');
  if (verdict !== 'failed') return { verdict, summary };
  // O texto de um erro pode ter hora e caminho: quem não respondeu é comparado só pelo motivo.
  const failedCases = cases.filter(({ outcome }) => outcome === 'failed').map(({ case: id, why, observed = '' }) => [id, why, why === 'different' ? normalize(observed) : '']);
  const failedChecks = checks.filter(({ outcome }) => outcome === 'failed').map(({ check, why = '', worse, exit }) => [check, why, worse, why === 'exit' ? exit : null]);
  const names = [...failedCases, ...failedChecks].map(([name]) => String(name)).join(', ');
  return { verdict, summary, failure: failureOf(names, [proof, failedCases, failedChecks]) };
}

/** Um nome que a pessoa reconhece e um resumo do resto: igual só quando tudo é igual. */
export function failureOf(names: string, value: unknown): string {
  return `${shorten(names, 100)} (${createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 8)})`;
}

/** O que ficou sem prova no código novo: é isso, inteiro, que a pessoa aceita ou não. */
export function unproven({ cases, checks }: NewResult): { cases: string[]; checks: string[] } {
  const isOpen = ({ outcome }: { outcome: Outcome }): boolean => outcome === 'inconclusive' || outcome === 'environment';
  return { cases: cases.filter(isOpen).map(({ case: id }) => id), checks: checks.filter(isOpen).map(({ check }) => check) };
}

/** Os casos e os testes do projeto que terminaram assim. */
export function itemsBy({ cases, checks }: NewResult, wanted: Outcome): string[] {
  return [...cases.filter(({ outcome }) => outcome === wanted).map(({ case: id }) => id), ...checks.filter(({ outcome }) => outcome === wanted).map(({ check }) => check)];
}
