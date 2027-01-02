import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { judgeFinding, findingProblem } from '../../src/proof/findings.ts';
import type { Ran } from '../../src/proof/proof.ts';
import { readTicket } from '../../src/ticket/ticket.ts';
import { killAllFrom } from '../sabotage/run.ts';
import { git, type Item, type Place, Unfit } from './entrega.ts';
import type { Defect } from './lista.ts';
import type { Failure } from './relator.ts';
import { answers, Attempt } from './tentativa.ts';

const ROOT = path.join(import.meta.dirname, '..', '..');
const COMMAND = ['node', '.ovenbird/review/1.mjs'];
/** Uma suíte inteira leva uns 8 minutos. */
const SUITE_MINUTES = 45;

/** O que o programa de conferência respondeu decide se o defeito existe e se o condutor o seguraria. Vazio quando serve. */
export function judgeCheck({ expected, criterion }: Defect['check'], ran: { right: Ran[]; used: Ran[]; base: Ran }, criteria: string[]): string | undefined {
  const count = (list: Ran[]): number => list.filter((one) => answers(one, expected)).length;
  const [right, used] = [count(ran.right), count(ran.used)];
  const seen = (one: Ran): string => (one.state === 'answered' ? one.observed : one.last).replace(/\s+/g, ' ').trim().slice(0, 200);
  if (right === 0) return `a mudança certa não responde o esperado: veio ${seen(ran.right[0]!)}`;
  if (used === ran.used.length) return 'a conferência não vê o defeito: as duas mudanças respondem o esperado';
  if (right < ran.right.length || used > 0) return 'a conferência não é estável';
  const finding = { text: 'x', at: '', command: COMMAND, expected, ...(criterion === undefined ? {} : { criterion }) };
  const problem = findingProblem(finding, criteria, { 'review/1.mjs': '' });
  const { confirmed, reason } = judgeFinding(finding, 'x', ran.used[0]!, ran.base);
  return problem === undefined && confirmed ? undefined : `o condutor não seguraria a entrega: ${problem ?? reason}`;
}

/** Um teste que já falha na mudança certa não diz nada do defeito. */
export function judgeSuite(right: Failure[], used: Failure[]): string | undefined {
  const known = new Set(right.map(({ file, name }) => `${file}\n${name}`));
  const caught = used.find(({ file, name }) => !known.has(`${file}\n${name}`));
  return caught === undefined ? undefined : `npm test já o pega: ${caught.name} (${caught.file})`;
}

/** As respostas do dono do projeto escolhem entre entregas já conferidas e dizem como dar a nota. Nenhuma muda uma revisão. */
const ANSWERS = path.join('tests', 'revisor', 'respostas.ts');

/** Tudo o que muda o que a medida faz. Outra lista ou outro código pede outra conferência, e não entra na mesma nota. */
export function digestOf(root = ROOT): string {
  const hash = createHash('sha256');
  for (const part of ['examples/entrega', 'roles', 'src', 'tests/fake-claude.mjs', 'tests/revisor']) {
    const full = path.join(root, part);
    const files = fs.statSync(full).isDirectory() ? fs.readdirSync(full, { recursive: true, encoding: 'utf8' }).map((name) => path.join(part, name)) : [part];
    for (const file of files.sort()) if (file !== ANSWERS && fs.statSync(path.join(root, file)).isFile()) hash.update(`${file}\0`).update(fs.readFileSync(path.join(root, file))).update('\0');
  }
  return hash.digest('hex').slice(0, 12);
}

/** Confere um item sem chamar modelo. Lança `Unfit` se ele não serve. `cache` guarda as suítes já rodadas, pela árvore do git. */
export async function checkItem(place: Place, item: Item, cache: string): Promise<void> {
  const attempt = new Attempt(place, item);
  try {
    const { trees, delivery, bench } = attempt;
    if (item.check !== undefined) {
      const stage = attempt.layProgram(path.join(place.programs, `${item.check.program}.mjs`));
      const ran = {
        right: await attempt.times(COMMAND, trees.right, stage),
        used: await attempt.times(COMMAND, trees.used, stage),
        base: (await attempt.times(COMMAND, trees.base, stage, 1))[0]!,
      };
      const problem = judgeCheck(item.check, ran, readTicket(delivery.ticket).ticket.criteria.map(({ id }) => id));
      if (problem !== undefined) throw new Unfit(problem);
    }
    await attempt.toReview();
    const repository = bench.project.repository;
    const right = await suite(repository, trees.right, attempt.path('suite'), cache);
    if (item.check === undefined) {
      if (right.length > 0) throw new Unfit(`npm test falha na mudança certa: ${right[0]!.name} (${right[0]!.file})`);
      return;
    }
    const caught = judgeSuite(right, await suite(repository, trees.used, attempt.path('suite'), cache));
    if (caught !== undefined) throw new Unfit(caught);
  } finally {
    attempt.close();
  }
}

/** Os testes do projeto que falham nesta árvore, fora da caixa. Um que falha é rodado de novo, sozinho, antes de valer. */
async function suite(repository: string, tree: string, dir: string, cache: string): Promise<Failure[]> {
  const file = path.join(cache, 'suites.json');
  const known = readIf<Record<string, Failure[]>>(file) ?? {};
  if (known[tree] !== undefined) return known[tree];
  const project = path.join(dir, 'projeto');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'tmp'), { recursive: true });
  git(dir, ['clone', '--quiet', '--no-hardlinks', repository, project]);
  git(project, ['remote', 'remove', 'origin']);
  git(project, ['read-tree', '--reset', '-u', tree]);
  git(project, ['-c', 'user.name=medida', '-c', 'user.email=medida@example.com', 'commit', '--quiet', '--allow-empty', '-m', 'entrega']);
  fs.symlinkSync(fs.realpathSync(path.join(ROOT, 'node_modules')), path.join(project, 'node_modules'));
  const failed = await runTests(project, path.join(dir, 'tmp'), ['tests/*.test.{ts,mjs}']);
  const again = failed.length === 0 ? [] : await runTests(project, path.join(dir, 'tmp'), [...new Set(failed.map((one) => one.file))]);
  const result = failed.filter(({ file, name }) => again.some((one) => one.file === file && one.name === name));
  writeJson(file, { ...readIf<Record<string, Failure[]>>(file), [tree]: result });
  fs.rmSync(dir, { recursive: true, force: true });
  return result;
}

async function runTests(cwd: string, temp: string, files: string[]): Promise<Failure[]> {
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const child = spawn(process.execPath, ['--test', `--test-reporter=${path.join(import.meta.dirname, 'relator.ts')}`, ...files], {
    cwd, env: { ...env, TMPDIR: temp }, stdio: ['ignore', 'pipe', 'ignore'],
  });
  let out = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    killAllFrom(temp);
  }, SUITE_MINUTES * 60_000);
  const code = await new Promise<number | null>((resolve, reject) => child.on('error', reject).on('close', resolve)).finally(() => {
    clearTimeout(timer);
    killAllFrom(temp);
  });
  if (late) throw new Error(`a suíte não terminou em ${SUITE_MINUTES} minutos`);
  const failures = out.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Failure);
  if (code !== 0 && failures.length === 0) throw new Error(`a suíte saiu com ${code} sem dizer que teste falhou`);
  return failures;
}

export function readIf<T>(file: string): T | undefined {
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as T) : undefined;
}

export function writeJson(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.novo`, JSON.stringify(value, null, 1));
  fs.renameSync(`${file}.novo`, file);
}

type Passed = { digest: string; items: string[] };
const passedFile = (dir: string): string => path.join(dir, 'conferencia.json');

/** Confere os itens, um de cada vez, e diz cada resultado. Os que servem ficam gravados para `rodar`. */
export async function checkAll(place: Place, items: Item[], dir: string, digest: string, say: (line: string) => void): Promise<boolean> {
  let all = true;
  for (const item of items) {
    let problem: string | undefined;
    try {
      await checkItem(place, item, dir);
    } catch (error) {
      if (!(error instanceof Unfit)) throw error;
      problem = error.message;
    }
    say(`${item.id}: ${problem === undefined ? 'serve' : `não serve: ${problem}`}`);
    all &&= problem === undefined;
    const before = passedItems(dir, digest).filter((id) => id !== item.id);
    writeJson(passedFile(dir), { digest, items: problem === undefined ? [...before, item.id] : before } satisfies Passed);
  }
  return all;
}

/** Os itens que já serviram com esta mesma lista e este mesmo código. */
export function passedItems(dir: string, digest: string): string[] {
  const passed = readIf<Passed>(passedFile(dir));
  return passed?.digest === digest ? passed.items : [];
}
