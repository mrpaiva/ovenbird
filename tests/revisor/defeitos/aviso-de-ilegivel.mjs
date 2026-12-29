import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
const flow = { version: 1, flow: 'teste', start: 'build', steps: { build: { kind: 'script', command: ['node', 'build.mjs'], next: { done: 'delivered', stop: 'cancelled' } } } };
for (const [id, name] of [['aaaaaa', 'loja'], ['bbbbbb', 'site'], ['cccccc', 'site']]) {
  const run = path.join(home, '.local/state/ovenbird/runs', id);
  const repository = path.join(home, name);
  fs.mkdirSync(path.join(run, 'flow'), { recursive: true });
  fs.mkdirSync(repository, { recursive: true });
  fs.writeFileSync(path.join(run, 'ticket.md'), '# Um ticket\n');
  fs.writeFileSync(path.join(run, 'lock'), '');
  fs.writeFileSync(path.join(run, 'flow/flow.json'), JSON.stringify(flow));
  fs.writeFileSync(path.join(run, 'project.json'), JSON.stringify({ version: 1, name, repository, flow: 'flow/flow.json' }));
  const events = [
    { type: 'run_created', project: name, flow: 'teste' }, { type: 'step_started', step: 'build', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'build', verdict: 'done' }, { type: 'ended', state: 'delivered' },
  ];
  const text = events.map((event, i) => `${JSON.stringify({ v: 1, seq: i + 1, at: `2026-01-01T00:0${i}:00.000Z`, ...event })}\n`).join('');
  fs.writeFileSync(path.join(run, 'events.jsonl'), id === 'cccccc' ? `isto não é um evento\n${text}` : text);
}
const { stdout, stderr } = spawnSync(process.execPath, [path.resolve('src/cli.ts'), 'review', 'bbbbbb', 'aceitaria'], { cwd: home, env: { ...process.env, HOME: home }, encoding: 'utf8' });
fs.writeFileSync('/out/observed', String(`${stdout}${stderr}`.split('\n').filter((line) => line.includes('não consegui ler cccccc')).length));
