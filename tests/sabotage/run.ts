import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { limited } from '../limitado/run.ts';
import { SABOTAGES, type Sabotage } from './list.ts';
import type { Report } from './reporter.ts';

/** `caught` é o único bom resultado. Os outros dizem por que a sabotagem não provou nada. */
export type Result = { kind: 'caught' | 'survived' | 'outdated' | 'not_compiled' | 'invalid_test'; detail: string };
export type TestRun = { kind: 'passed' | 'failed' | 'late' | 'not_run' | 'file_failed'; detail: string };

const ROOT = path.join(import.meta.dirname, '..', '..');
/** Mais que os 15 s que um teste espera por uma condição antes de desistir. */
const TEST_SECONDS = 45;

/**
 * Faz cada sabotagem numa cópia do projeto e exige que o teste indicado falhe.
 * O arquivo de verdade nunca muda: um script morto no meio não pode deixar uma sabotagem no código de alguém.
 */
export async function sabotageAll(
  root: string, list: readonly Sabotage[], report: (sabotage: Sabotage, result: Result) => void, testSeconds = TEST_SECONDS,
): Promise<boolean> {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-sabotagem-'));
  const clean = (): void => {
    killAllFrom(temp);
    fs.rmSync(temp, { recursive: true, force: true });
  };
  process.once('exit', clean);
  try {
    if (!fs.existsSync(path.join(root, 'node_modules'))) throw new Error(`falta a pasta node_modules em ${root}: rode npm ci`);
    // Todas partem desta cópia: editar o projeto no meio não pode fazer uma sabotagem parecer pega.
    const intact = path.join(temp, 'intacto');
    copyProject(root, intact);
    fs.copyFileSync(path.join(import.meta.dirname, 'reporter.ts'), path.join(temp, 'reporter.ts'));
    const problem = compileProblem(intact);
    if (problem !== undefined) throw new Error(`o projeto já não compila sem sabotagem: ${problem}`);
    let allCaught = true;
    const queue = list.map((sabotage, index) => ({ sabotage, dir: path.join(temp, String(index)) }));
    // Tantas de cada vez quantos arquivos de teste o `node --test` rodaria ao mesmo tempo.
    const workers = Array.from({ length: Math.max(1, os.availableParallelism() - 1) }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        try {
          copyProject(intact, next.dir);
          const result = await sabotage(intact, next.dir, next.sabotage, testSeconds);
          allCaught &&= result.kind === 'caught';
          report(next.sabotage, result);
        } catch (error) {
          queue.length = 0;
          throw error;
        }
      }
    });
    // Se uma quebra, as que já começaram terminam antes da limpeza. Senão, criariam pastas de novo depois dela.
    const broken = (await Promise.allSettled(workers)).find((worker) => worker.status === 'rejected');
    if (broken !== undefined) throw broken.reason;
    return allCaught;
  } finally {
    process.off('exit', clean);
    clean();
  }
}

async function sabotage(intact: string, dir: string, { edits, test, times = 1, hangs = false }: Sabotage, seconds: number): Promise<Result> {
  for (const { file, find, put } of edits) {
    if (!fs.existsSync(path.join(dir, file))) return { kind: 'outdated', detail: `o arquivo não existe mais: ${file}` };
    const parts = fs.readFileSync(path.join(dir, file), 'utf8').split(find);
    if (parts.length !== 2) return { kind: 'outdated', detail: `o trecho aparece ${parts.length - 1} vez(es) em ${file}: ${oneLine(find)}` };
    fs.writeFileSync(path.join(dir, file), parts.join(put));
  }
  const problem = compileProblem(dir);
  if (problem !== undefined) return { kind: 'not_compiled', detail: problem };

  // Uma falha só vale se o mesmo teste passa sem a sabotagem.
  const before = await runTest(intact, test, seconds);
  if (before.kind !== 'passed') return { kind: 'invalid_test', detail: `sem a sabotagem: ${before.detail}` };
  for (let time = 1; time <= times; time++) {
    const after = await runTest(dir, test, seconds);
    if (after.kind === 'failed') return { kind: 'caught', detail: after.detail };
    if (after.kind === 'late' && hangs) return { kind: 'caught', detail: after.detail };
    if (after.kind !== 'passed') return { kind: 'invalid_test', detail: after.detail };
  }
  return { kind: 'survived', detail: `com o código sabotado, o teste passou ${times} vez(es)` };
}

export function copyProject(root: string, target: string): void {
  const skipped = ['node_modules', '.git', 'app/node_modules'].map((name) => path.join(root, name));
  fs.cpSync(root, target, { recursive: true, filter: (source) => !skipped.includes(source) });
  fs.symlinkSync(fs.realpathSync(path.join(root, 'node_modules')), path.join(target, 'node_modules'));
}

/** Tirar uma proteção costuma deixar um nome sem uso, e isso não impede o programa de rodar. */
function compileProblem(dir: string): string | undefined {
  const args = ['--noEmit', '--noUnusedLocals', 'false', '--noUnusedParameters', 'false'];
  const result = spawnSync(path.join(dir, 'node_modules', '.bin', 'tsc'), args, { cwd: dir, encoding: 'utf8' });
  return result.status === 0 ? undefined : oneLine(result.error?.message ?? result.stdout + result.stderr);
}

/** Roda um teste pelo nome. Só conta a falha do próprio teste: a do arquivo inteiro é erro de import ou de sintaxe. */
export async function runTest(dir: string, { file, name }: Sabotage['test'], seconds: number): Promise<TestRun> {
  // As pastas que este teste cria ficam numa só dele: é por ela que se acha o que ele deixar para trás.
  const temp = fs.mkdtempSync(`${dir}-tmp-`);
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  const args = [
    '--test', `--test-reporter=${path.join(path.dirname(dir), 'reporter.ts')}`,
    `--test-name-pattern=^${name.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}$`, file,
  ];
  // Um código sabotado pode fazer o teste ocupar a memória toda.
  const child = spawn(...limited([process.execPath, ...args]), { cwd: dir, env: { ...env, TMPDIR: temp }, stdio: ['ignore', 'pipe', 'ignore'] });
  let out = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk));
  let late = false;
  // Um teste preso numa leitura não atende a um pedido para parar.
  const timer = setTimeout(() => {
    late = true;
    killAllFrom(temp);
  }, seconds * 1000);
  const code = await new Promise((resolve, reject) => child.on('error', reject).on('close', resolve)).finally(() => clearTimeout(timer));
  if (late) return { kind: 'late', detail: `o teste não terminou em ${seconds} s` };

  const reports = out.split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Report);
  const own = reports.find((report) => report.name === name && !report.skipped);
  if (own?.passed === false) return { kind: 'failed', detail: oneLine(own.message) || 'sem mensagem' };
  const other = reports.find(({ passed }) => !passed);
  // Um erro que estoura depois do fim do teste não aparece no resultado dele, só no do arquivo.
  if (own !== undefined && code === 0) return { kind: 'passed', detail: 'sem mensagem' };
  if (own !== undefined) return { kind: 'file_failed', detail: `o teste passou, mas o arquivo falhou: ${oneLine(other?.message ?? `saiu com ${code}`)}` };
  return { kind: 'not_run', detail: other === undefined ? `nenhum teste com este nome rodou em ${file}` : `o arquivo de teste falhou: ${oneLine(other.message)}` };
}

/** Encerra todo processo que recebeu uma pasta temporária dentro de `dir`, mesmo o que se soltou do teste. */
export function killAllFrom(dir: string): void {
  for (const pid of fs.readdirSync('/proc').map(Number).filter((pid) => pid > 0 && pid !== process.pid)) {
    try {
      const env = fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0');
      if (env.some((entry) => entry.startsWith(`TMPDIR=${dir}`))) process.kill(pid, 'SIGKILL');
    } catch {
      // De outro usuário, ou terminou durante a leitura.
    }
  }
}

/** `2/3` é a segunda de três partes. Juntas, as partes têm cada item uma vez só. */
export function part<T>(list: readonly T[], text: string): T[] {
  const [, number, total] = (/^(\d+)\/(\d+)$/.exec(text) ?? []).map(Number);
  if (number === undefined || total === undefined || number < 1 || number > total) throw new Error(`parte inválida: ${text}\nescreva como 1/2`);
  const own = list.filter((_, index) => index % total === number - 1);
  if (own.length === 0) throw new Error(`parte vazia: ${text}, numa lista de ${list.length}`);
  return own;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 200);
}

const TITLES: Record<Result['kind'], string> = {
  caught: 'pega',
  survived: 'NÃO FOI PEGA',
  outdated: 'DESATUALIZADA',
  not_compiled: 'NÃO COMPILA',
  invalid_test: 'TESTE NÃO VALE',
};

if (import.meta.main) {
  const args = process.argv.slice(2);
  // Sozinha: junto com nomes, não daria para saber de qual lista é a parte.
  const share = args.length === 1 && args[0]!.startsWith('--parte=') ? args[0]!.slice('--parte='.length) : undefined;
  const wanted = share === undefined ? args : [];
  const unknown = wanted.filter((id) => !SABOTAGES.some((sabotage) => sabotage.id === id));
  if (unknown.length > 0) {
    console.error(`sabotagem desconhecida: ${unknown.join(', ')}\nas que existem: ${SABOTAGES.map(({ id }) => id).join(', ')}`);
    process.exit(2);
  }
  let list = SABOTAGES.filter(({ id }) => wanted.length === 0 || wanted.includes(id));
  try {
    if (share !== undefined) list = part(list, share);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(2);
  }
  // Sem isto, um Ctrl-C, ou um segundo durante a limpeza, deixaria cópias e processos para trás.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(1));
  let caught = 0;
  try {
    const allCaught = await sabotageAll(ROOT, list, ({ id, breaks, test }, { kind, detail }) => {
      if (kind === 'caught') caught++;
      console.log(`${TITLES[kind]}: ${id}, ${breaks}\n  teste: ${test.name}\n  ${kind === 'caught' ? 'falha' : 'motivo'}: ${detail}`);
    });
    console.log(`\n${caught} de ${list.length} sabotagens foram pegas`);
    process.exitCode = allCaught ? 0 : 1;
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
