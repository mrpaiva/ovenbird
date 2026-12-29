// Histórias de entregas, montadas à mão, e as duas formas de as ler: a função pura e o comando.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const load = (file) => import(pathToFileURL(path.join(root, file)).href);
const DEADLINE_MS = 60_000;

const flow = {
  version: 1,
  flow: 'teste',
  start: 'build',
  steps: { build: { kind: 'script', command: ['node', 'build.mjs'], next: { done: 'delivered', stop: 'cancelled' } } },
};

/** `result` é `accepted`, `refused` ou nada, para uma entrega sem avaliação. */
export const delivery = (id, project, result) => ({ id, project, result });

/** A entrega de número `index` termina no minuto 10 × index + 3, e a avaliação vem um minuto depois. */
function eventsOf({ project, result }, index) {
  const at = (minute) => new Date(Date.UTC(2026, 0, 1, 0, 10 * index + minute)).toISOString();
  const text = result === 'refused' ? 'a cor voltou' : '';
  const bodies = [
    { type: 'run_created', project, flow: 'teste' },
    { type: 'step_started', step: 'build', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'build', verdict: 'done' },
    { type: 'ended', state: 'delivered' },
    ...(result === undefined ? [] : [{ type: 'reviewed', result, text }]),
  ];
  return bodies.map((body, i) => ({ v: 1, seq: i + 1, at: at(i), ...body }));
}

/** Chama a `overallStreak` com as entregas, na ordem em que terminaram. */
export async function overall(...deliveries) {
  const { computeState } = await load('src/state.ts');
  const stats = await load('src/stats.ts');
  return stats.overallStreak(deliveries.map((one, i) => ({
    id: one.id, repository: `/srv/${one.project}`, state: computeState(flow, eventsOf(one, i)),
  })));
}

/** Grava as entregas num `HOME` temporário, passa a `act` um jeito de rodar o `ovenbird`, e apaga tudo no fim. */
export function withHome(deliveries, act) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-home-'));
  try {
    deliveries.forEach((one, i) => {
      const dir = path.join(home, '.local/state/ovenbird/runs', one.id);
      const repository = path.join(home, 'projetos', one.project);
      fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
      fs.mkdirSync(repository, { recursive: true });
      fs.writeFileSync(path.join(dir, 'ticket.md'), '# Um ticket\n');
      fs.writeFileSync(path.join(dir, 'lock'), '');
      fs.writeFileSync(path.join(dir, 'flow/flow.json'), JSON.stringify(flow));
      fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: one.project, repository, flow: 'flow/flow.json' }));
      fs.writeFileSync(path.join(dir, 'events.jsonl'), eventsOf(one, i).map((event) => `${JSON.stringify(event)}\n`).join(''));
    });
    return act((...args) => ovenbird(home, args));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

/** As linhas da saída. Um comando que não termina, ou que falha, não vira uma contagem de zero linhas. */
function ovenbird(home, args) {
  const { status, stdout, stderr, error } = spawnSync(process.execPath, [path.join(root, 'src/cli.ts'), ...args], {
    cwd: home, env: { ...process.env, HOME: home }, encoding: 'utf8', timeout: DEADLINE_MS, killSignal: 'SIGKILL',
  });
  if (status !== 0) {
    const why = error?.code === 'ETIMEDOUT' ? `não terminou em ${DEADLINE_MS / 1000} s` : `saiu com ${status}`;
    observe(`ovenbird ${args.join(' ')} ${why}: ${stdout}${stderr}`);
    process.exit(1);
  }
  return stdout.replace(/\n$/, '').split('\n');
}

export const countOverall = (lines) => lines.filter((line) => line.startsWith('sequência geral')).length;

export function observe(text) {
  fs.writeFileSync('/out/observed', String(text));
}
