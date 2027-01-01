import fs from 'node:fs';
import path from 'node:path';
import { openLog } from './commands.ts';
import { oneLine, plain } from './errors.ts';
import type { Project, ProjectCheck, Side } from './flow.ts';
import { countOf, readJunit, type Report } from './junit.ts';
import { PROOF_DIR } from './paths.ts';
import { aboutCase, type CheckRan, judgeCase, type Ran, screenResult } from './proof.ts';
import type { BaselineCheck, CaseResult, Proof } from './results.ts';
import { CHECK_EVERY_MS } from './runner.ts';
import { commandBox, openBox, writeBoxFiles } from './sandbox.ts';
import type { RunDir } from './store.ts';
import type { Ticket } from './ticket.ts';
import { sha256, shorten } from './text.ts';
import { discard, exportTree, type Store } from './worktree.ts';

export const MAX_OBSERVED_BYTES = 64 * 1024;
export const MAX_JUNIT_BYTES = 50 * 1024 * 1024;
export const MAX_PROOF_BYTES = 10 * 1024 * 1024;
/** O nome de cada um vai para o registro da execução. */
export const MAX_PROOF_FILES = 1000;
/** Com menos que isto livre depois de um programa que não respondeu, o que faltou foi disco. */
const MIN_FREE_BYTES = 1024 * 1024;

/** A pessoa cancelou no meio. */
export class Cancelled extends Error {}

/** O que é preciso para rodar um programa contra uma versão do código. */
export type Bench = { run: RunDir; project: Project; store: Store; seconds: number };

type Program = {
  command: string[];
  /** A versão do código, como uma árvore do git. */
  tree: string;
  /** O que aparece em `.ovenbird`. */
  proof?: string;
  /** Pasta da evidência, só deste programa. */
  evidence: string;
  /** O arquivo que ele grava em `/out`, e o tamanho máximo. */
  answer?: { name: string; limit: number };
};
type Shown =
  | { state: 'ended'; exit: number; answer?: Buffer; last: string }
  | { state: 'timeout'; seconds: number; last: string }
  /** Passou do limite de memória da caixa; `last` é o motivo. O que ele gravou não vale. */
  | { state: 'memory'; last: string }
  | { state: 'not_started'; last: string };

/**
 * Roda um programa numa pasta escrita do git só para ele e devolve o que ele deixou em `/out`. Quando a máquina não
 * consegue nem começá-lo, tenta mais uma vez. O que ele imprime vai para a evidência, e nunca vira resultado.
 */
async function runProgram(bench: Bench, program: Program): Promise<Shown> {
  const first = await tryProgram(bench, program);
  return first.state === 'not_started' ? tryProgram(bench, program) : first;
}

async function tryProgram({ run, project, store, seconds }: Bench, { command, tree, proof, evidence, answer }: Program): Promise<Shown> {
  const isCancelled = (): boolean => fs.existsSync(run.cancel);
  if (isCancelled()) throw new Cancelled();
  const logFile = path.join(evidence, 'output.log');
  try {
    discard(evidence);
    fs.mkdirSync(evidence, { recursive: true });
    exportTree(store, tree, run.deliverable);
    discard(run.out);
    fs.mkdirSync(run.out);
    writeBoxFiles(run.box);
    const log = openLog(logFile);
    let late = false;
    let cancelled = false;
    let result: { code: number | null; started: boolean; over?: string };
    try {
      const { readonly = {}, tools = [] } = project;
      const work = { dir: run.deliverable, locked: [], ...(proof === undefined ? {} : { proof }) };
      const box = openBox({
        args: commandBox({ boxDir: run.box, work, readonly, tools, out: run.out }),
        command, cwd: '/', input: '', stdout: 'pipe', stderr: 'pipe', lockPath: run.lock, limited: true,
      });
      for (const stream of [box.child.stdout!, box.child.stderr!]) stream.on('data', log);
      const deadline = performance.now() + seconds * 1000;
      const watch = setInterval(() => {
        cancelled ||= isCancelled();
        late ||= performance.now() >= deadline;
        if (cancelled || late) box.kill();
      }, CHECK_EVERY_MS);
      result = await box.closed.finally(() => clearInterval(watch));
    } finally {
      log.close();
    }
    if (cancelled) throw new Cancelled();
    if (result.over !== undefined) {
      // Vai também para a evidência, mesmo cheia: é o fim dela que o planejador lê.
      fs.appendFileSync(logFile, `\n[encerrado: ${result.over}]\n`);
      return { state: 'memory', last: result.over };
    }
    const last = lastLine(logFile);
    if (!result.started) return { state: 'not_started', last: last || 'a caixa não abriu' };
    if (late) return { state: 'timeout', seconds, last };
    const given = answer === undefined ? undefined : readOut(path.join(run.out, answer.name), answer.limit);
    if (Buffer.isBuffer(given) && answer !== undefined) fs.writeFileSync(path.join(evidence, answer.name), given);
    const isMissing = answer !== undefined && (!Buffer.isBuffer(given) || given.length === 0);
    if ((isMissing || result.code !== 0) && isFull(run.dir)) return { state: 'not_started', last: 'faltou espaço em disco' };
    return {
      state: 'ended', exit: result.code ?? 1,
      ...(Buffer.isBuffer(given) ? { answer: given, last } : { last: given ?? last }),
    };
  } catch (error) {
    // Um disco cheio, um git que falhou ou um comando grande demais: nada disso é do programa.
    if (error instanceof Cancelled) throw error;
    return { state: 'not_started', last: oneLine((error as Error).message) };
  } finally {
    discard(run.deliverable);
    discard(run.out);
  }
}

/**
 * O que um programa deixou em `/out`, ou o que há de errado com aquilo. Só um arquivo comum é lido: um link levaria
 * para fora da caixa, e uma fila deixaria o condutor esperando. Nenhum processo da caixa está vivo para trocá-lo.
 */
function readOut(file: string, limit: number): Buffer | string | undefined {
  const name = `/out/${path.basename(file)}`;
  try {
    // O programa pode ter tirado a permissão da pasta. Ele já rodou: o que ele deixou é a resposta dele, e não a máquina.
    fs.chmodSync(path.dirname(file), 0o700);
    return readAnswer(file, limit, name);
  } catch (error) {
    return `${name} não pôde ser lido: ${oneLine((error as Error).message)}`;
  }
}

function readAnswer(file: string, limit: number, name: string): Buffer | string | undefined {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat === undefined) return undefined;
  if (!stat.isFile()) return `${name} não é um arquivo comum`;
  if (stat.size > limit) return `${name} passa de ${limit / 1024 < 1024 ? `${limit / 1024} KiB` : `${limit / 1024 / 1024} MiB`}`;
  fs.chmodSync(file, 0o600);
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  const fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  try {
    if (!fs.fstatSync(fd).isFile()) return `${name} não é um arquivo comum`;
    return fs.readFileSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function isFull(dir: string): boolean {
  const { bavail, bsize } = fs.statfsSync(dir);
  return bavail * bsize < MIN_FREE_BYTES;
}

/**
 * Os últimos `limit` caracteres do que um programa imprimiu. Com `from`, só o que vem depois desse byte: uma chamada que
 * acrescenta ao arquivo não lê o que as anteriores escreveram.
 */
export function readTail(file: string, limit: number, from = 0): string {
  if (!fs.existsSync(file)) return '';
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    // Um caractere ocupa até quatro bytes.
    const buffer = Buffer.alloc(Math.min(Math.max(0, size - from), limit * 4));
    fs.readSync(fd, buffer, 0, buffer.length, size - buffer.length);
    return [...buffer.toString('utf8')].slice(-limit).join('');
  } finally {
    fs.closeSync(fd);
  }
}

function lastLine(file: string): string {
  const tail = readTail(file, 2000);
  const lines = plain(tail).split('\n').map((line) => oneLine(line));
  const at = lines.findLastIndex((line) => line !== '');
  // Uma linha maior que o trecho lido chega sem o começo, e a primeira palavra pode ser o meio de um caminho.
  return at === 0 && [...tail].length === 2000 ? lines[0]!.replace(/^\S+/, '[cortado]') : (lines[at] ?? '');
}

/** O nome da pasta da evidência: o identificador vem do ticket ou do projeto, e pode trazer qualquer letra. */
export function evidenceName(kind: 'case' | 'check' | 'finding', index: number, name: string): string {
  return `${kind}-${String(index + 1).padStart(2, '0')}-${name.replace(/[^\p{L}\p{N}_-]/gu, '_').slice(0, 60)}`;
}

function toRan(shown: Shown): Ran {
  if (shown.state !== 'ended') return shown;
  const observed = shown.answer?.toString('utf8') ?? '';
  return observed.trim() === '' ? { state: 'silent', last: shown.last } : { state: 'answered', observed };
}

/** Roda um caso de cada vez contra uma versão do código, sem parar no primeiro que falha. */
export async function runCases(bench: Bench, given: { side: Side; tree: string; proof: Proof; dir: string; ticket: Ticket; seq: number }): Promise<CaseResult[]> {
  const { side, tree, proof, dir, ticket, seq } = given;
  const results: CaseResult[] = [];
  for (const [i, item] of ticket.cases.entries()) {
    const program = proof.cases.find((other) => other.case === item.id);
    if (item.level === 'screen' || program === undefined) {
      results.push(screenResult(item.id));
      continue;
    }
    const ran = program.command === undefined
      ? undefined
      : await runAnswer(bench, { command: program.command, tree, proof: dir, evidence: bench.run.evidence(seq, evidenceName('case', i, item.id)) });
    results.push(judgeCase(program, ran, side, aboutCase(ticket, item)));
  }
  return results;
}

/** Roda um programa que grava em `/out/observed` o que viu. */
export async function runAnswer(bench: Bench, program: Omit<Program, 'answer'>): Promise<Ran> {
  return toRan(await runProgram(bench, { ...program, answer: { name: 'observed', limit: MAX_OBSERVED_BYTES } }));
}

/** Roda os testes que o projeto já tinha contra uma versão do código. */
export async function runCheck(bench: Bench, check: ProjectCheck, index: number, tree: string, seq: number): Promise<CheckRan> {
  const shown = await runProgram(bench, {
    command: check.command, tree, evidence: bench.run.evidence(seq, evidenceName('check', index, check.name)),
    ...(check.junit === true ? { answer: { name: 'junit.xml', limit: MAX_JUNIT_BYTES } } : {}),
  });
  if (shown.state !== 'ended') return shown;
  const report = shown.answer === undefined ? undefined : readJunit(shown.answer.toString('utf8'));
  return { state: 'ended', exit: shown.exit, last: shown.last, ...(report === undefined ? {} : { report }) };
}

export type Baseline = { checks: BaselineCheck[]; seq: number };

/** Os testes do projeto no código de partida, ou o que impede de compará-los depois. */
export async function runBaseline(bench: Bench, tree: string, seq: number): Promise<BaselineCheck[] | { problem: string }> {
  const done: BaselineCheck[] = [];
  for (const [i, check] of bench.project.checks!.entries()) {
    const ran = await runCheck(bench, check, i, tree, seq);
    const tail = shortTail(bench.run.evidence(seq, evidenceName('check', i, check.name), 'output.log'));
    const broken = (why: string): { problem: string } => ({ problem: `${oneLine(check.name)}: ${why}${tail === '' ? '' : `: ${tail}`}` });
    if (ran.state === 'not_started') return broken('não começou');
    if (ran.state === 'timeout') return broken(`passou de ${ran.seconds} segundos`);
    if (ran.state === 'memory') return { problem: `${oneLine(check.name)}: ${ran.last}` };
    const { exit, report, last } = ran;
    if (check.junit === true && report === undefined) return broken(`saiu com ${exit} e não gravou em /out/junit.xml um relatório que dê para ler`);
    done.push({
      check: check.name, junit: check.junit === true, exit, last,
      passed: report === undefined ? 0 : countOf(report, 'passed'),
      known: [...(report ?? [])].filter(([, outcomes]) => outcomes.includes('failed')).map(([id]) => id).sort(),
    });
  }
  return done;
}

function shortTail(file: string): string {
  return oneLine(readTail(file, 500));
}

/** Os relatórios do código de partida, ou `undefined` se a evidência deles não está mais inteira. */
export function readBaseline(run: RunDir, { checks, seq }: Baseline): (Report | undefined)[] | undefined {
  const reports: (Report | undefined)[] = [];
  for (const [i, { check, junit }] of checks.entries()) {
    const dir = run.evidence(seq, evidenceName('check', i, check));
    if (!fs.existsSync(dir)) return undefined;
    if (!junit) {
      reports.push(undefined);
      continue;
    }
    const file = path.join(dir, 'junit.xml');
    const report = fs.existsSync(file) ? readJunit(fs.readFileSync(file, 'utf8')) : undefined;
    if (report === undefined) return undefined;
    reports.push(report);
  }
  return reports;
}

/** O Linux aceita 4096 bytes, e o nome do arquivo ainda vem depois. */
const MAX_PATH = 3800;

export type Kept = {
  /** A partir de `.ovenbird/`. */
  files: Record<string, string>;
  modes: Record<string, number>;
  problems: string[];
};

/**
 * Guarda na execução o que um agente deixou em `.ovenbird`, ou só numa pasta de dentro dela. Um link não é seguido nem
 * guardado: ele poderia apontar para fora da caixa em que o agente estava.
 */
export function keepFiles(desk: string, inside: string, target: string): Kept {
  // Sem protótipo: o agente escolhe os nomes, e um arquivo pode se chamar `__proto__`.
  const kept: Kept = { files: Object.create(null), modes: Object.create(null), problems: [] };
  discard(target);
  fs.mkdirSync(target);
  const root = path.join(desk, PROOF_DIR);
  let bytes = 0;
  const dirs = [inside];
  // O agente pode ter tirado a própria permissão.
  for (const dir of [desk, root]) if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) fs.chmodSync(dir, 0o700);
  for (let dir = dirs.pop(); dir !== undefined; dir = dirs.pop()) {
    const full = path.join(root, dir);
    if (Buffer.byteLength(path.join(root, dir)) > MAX_PATH || Buffer.byteLength(path.join(target, dir)) > MAX_PATH) {
      kept.problems.push(`${shorten(dir, 100)} é um caminho longo demais`);
      continue;
    }
    // Nenhuma parte do caminho pode ser um link, nem a própria pasta da prova.
    const stat = [root, full].map((part) => fs.lstatSync(part, { throwIfNoEntry: false })).find((part) => part === undefined || !part.isDirectory());
    if (stat !== undefined) {
      kept.problems.push(`${path.posix.join(PROOF_DIR, dir)} não é uma pasta`);
      continue;
    }
    if (!fs.existsSync(full)) continue;
    fs.chmodSync(full, 0o700);
    for (const entry of fs.readdirSync(full, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const name = path.posix.join(dir, entry.name);
      const shown = oneLine(name);
      if (entry.name.includes('\ufffd')) kept.problems.push(`${shown} tem um nome que não é UTF-8`);
      else if (entry.isDirectory()) dirs.push(name);
      else if (entry.isSymbolicLink()) kept.problems.push(`${shown} é um link`);
      else if (!entry.isFile()) kept.problems.push(`${shown} não é um arquivo comum`);
      else {
        const file = path.join(root, name);
        const { size, mode } = fs.lstatSync(file);
        bytes += size;
        if (Object.keys(kept.files).length >= MAX_PROOF_FILES) return { ...kept, problems: [...kept.problems, `são mais de ${MAX_PROOF_FILES} arquivos`] };
        if (bytes > MAX_PROOF_BYTES) return { ...kept, problems: [...kept.problems, 'os arquivos passam de 10 MiB'] };
        fs.chmodSync(file, mode | 0o600);
        const content = fs.readFileSync(file);
        fs.mkdirSync(path.join(target, dir), { recursive: true });
        fs.writeFileSync(path.join(target, name), content, { mode: (mode & 0o777) | 0o600, flush: true });
        kept.files[name] = sha256(content);
        kept.modes[name] = mode;
      }
    }
  }
  return kept;
}

/** Um arquivo guardado sumiu, mudou ou apareceu? Diz qual, porque nada pode rodar até ele ser restaurado. */
export function alteredFile(dir: string, files: Record<string, string>): string | undefined {
  if (!fs.existsSync(dir)) return `sumiu a pasta ${dir}`;
  for (const [name, sum] of Object.entries(files)) {
    const file = path.join(dir, name);
    if (fs.lstatSync(file, { throwIfNoEntry: false })?.isFile() !== true) return `sumiu ${file}`;
    if (sha256(fs.readFileSync(file)) !== sum) return `mudou ${file}`;
  }
  const extra = fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory()).map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
    .find((name) => !Object.hasOwn(files, name));
  return extra === undefined ? undefined : `apareceu ${path.join(dir, extra)}`;
}

/** Copia para `target` os arquivos já conferidos. */
export function layFiles(dir: string, files: Record<string, string>, target: string): void {
  for (const name of Object.keys(files)) {
    fs.mkdirSync(path.dirname(path.join(target, name)), { recursive: true });
    fs.copyFileSync(path.join(dir, name), path.join(target, name));
  }
}

