// Execuções escritas à mão, como o Ovenbird as grava, numa pasta pessoal temporária. Nunca as da pessoa.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const FLOW = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../examples/entrega/flow/flow.json'), 'utf8')) as { start: string };
export const REPOSITORY = path.join(import.meta.dirname, '../..');

type Run = { project?: string; title?: string; events?: object[] };

/** Os eventos de uma execução parada, à espera da resposta da pessoa. */
export const ASKED = [{ type: 'asked', step: 'approve', question: 'q', options: [] }];
export const DELIVERED = [{ type: 'ended', state: 'delivered' }];
/** Um passo do agente em andamento. Só fica em `Código` com o condutor vivo. */
export const CODING = [{ type: 'baseline', checks: [], evidence: 'x' }, { type: 'step_started', step: 'implement', visit: 1, interrupted: false }];

export const runsOf = (home: string): string => path.join(home, '.local/state/ovenbird/runs');

export function lines(events: object[]): string {
  const at = new Date(Date.now() - 60_000).toISOString();
  return [{ type: 'run_created', project: 'loja', flow: 'f' }, ...events].map((event, i) => `${JSON.stringify({ v: 1, seq: i + 1, at, ...event })}\n`).join('');
}

/** Grava a execução e devolve a pasta dela. */
export function writeRun(home: string, id: string, { project = 'loja', title = `T ${id}`, events = ASKED }: Run = {}): string {
  const dir = path.join(runsOf(home), id);
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ticket.md'), `# ${title}\n`);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: project, repository: '/repo', flow: 'flow.json' }));
  fs.writeFileSync(path.join(dir, 'flow/flow.json'), JSON.stringify(events === CODING ? { ...FLOW, start: 'implement' } : FLOW));
  fs.writeFileSync(path.join(dir, 'events.jsonl'), lines(events));
  return dir;
}

/** Prende a trava, como o condutor faz, e só volta quando ela está presa. */
export async function conduct(t: TestContext, dir: string): Promise<ChildProcess> {
  const lock = path.join(dir, 'lock');
  const conductor = spawn('flock', [lock, 'sleep', '60'], { stdio: 'ignore', detached: true });
  t.after(() => {
    try {
      process.kill(-conductor.pid!, 'SIGKILL');
    } catch { /* Já terminou. */ }
  });
  for (let i = 0; i < 100; i++) {
    if (isConducted(dir)) return conductor;
    await sleep(20);
  }
  throw new Error('o flock não prendeu a trava');
}

export const isConducted = (dir: string): boolean => spawnSync('flock', ['-n', path.join(dir, 'lock'), 'true']).status === 1;

/** Cada arquivo de uma pasta, com o conteúdo e a data. */
export function snapshot(dir: string): string[] {
  return fs.readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort().map((name) => {
    const file = path.join(dir, name);
    const stat = fs.statSync(file);
    return `${name} ${stat.mtimeMs} ${stat.isFile() ? fs.readFileSync(file, 'utf8') : ''}`;
  });
}
