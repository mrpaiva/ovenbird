import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkRuntime, ROLES } from '../src/runtime.ts';
import { World } from './world.ts';

const EXAMPLES = path.join(import.meta.dirname, '..', 'examples');

/** Os limites que cada `testar.sh` põe na cópia dele, e quantas vezes ele roda o Claude de verdade antes de parar. */
const PUT = {
  agente: { runs: 2, limits: { usd: 0.45, minutes: 15 } },
  prova: { runs: 1, limits: { usd: 2, minutes: 30 } },
  entrega: { runs: 1, limits: { usd: 2, minutes: 30 } },
} as const;

test('issue 114, parte 5, critério 1: o setup não grava limite e diz como pôr um', (t) => {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  const repo = world.path('loja');
  fs.mkdirSync(repo);
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, env: world.env, stdio: 'pipe' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Ana');
  git('config', 'user.email', 'ana@example.com');
  fs.writeFileSync(path.join(repo, 'leia.txt'), 'loja\n');
  git('add', '.');
  git('commit', '-q', '-m', 'um');

  const { code, out } = world.cli('setup', 'loja');
  assert.equal(code, 0);
  assert.deepEqual(
    out.split('\n').filter((line) => line.includes('limit')),
    [`  limite: nenhum; para pôr um, acrescente limits em ${world.path('.config', 'ovenbird', 'loja', 'claude.json')}`],
  );
  const runtime = JSON.parse(fs.readFileSync(world.path('.config', 'ovenbird', 'loja', 'claude.json'), 'utf8'));
  assert.equal('limits' in runtime, false);
  assert.equal('limits' in runtime.ticket, false);
  assert.ok(runtime.ticket.writer);
  assert.ok(runtime.ticket.reader);
  assert.deepEqual(checkRuntime(runtime, [...ROLES]), []);
});

test('issue 114, parte 5, critério 2: os três exemplos não trazem limite, e checkRuntime os aceita', () => {
  for (const name of ['agente', 'prova', 'entrega']) {
    const runtime = JSON.parse(fs.readFileSync(path.join(EXAMPLES, name, 'claude.json'), 'utf8'));
    assert.equal('limits' in runtime, false, `${name} traz limits`);
    assert.equal('limits' in (runtime.ticket ?? {}), false, `${name} traz ticket.limits`);
    assert.deepEqual(checkRuntime(runtime, []), []);
  }
});

for (const [name, { runs, limits }] of Object.entries(PUT)) {
  test(`issue 114, parte 5, critério 2: o testar.sh de ${name} põe na cópia dele limites que cabem no que ele promete`, (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'limite-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const script = fs.readFileSync(path.join(EXAMPLES, name, 'testar.sh'), 'utf8');
    const lines = script.split('\n');
    const putting = lines.filter((line) => line.includes('limits:'));
    assert.equal(putting.length, 1, 'o script precisa ter uma única linha que põe limits');
    const line = putting[0]!;

    const before = JSON.parse(fs.readFileSync(path.join(EXAMPLES, name, 'claude.json'), 'utf8'));
    fs.copyFileSync(path.join(EXAMPLES, name, 'claude.json'), path.join(dir, 'claude.json'));
    execFileSync('sh', ['-euc', line],{ env: { ...process.env, dir } });
    const after = JSON.parse(fs.readFileSync(path.join(dir, 'claude.json'), 'utf8'));
    assert.deepEqual(after, { ...before, limits });
    assert.deepEqual(checkRuntime(after, []), []);

    const ask = lines.find((text) => text.startsWith("printf 'O teste vai chamar o Claude"))!;
    const promised = Number(/até cerca de US\$ ([\d,]+)/.exec(ask)![1]!.replace(',', '.'));
    assert.ok(limits.usd * runs <= promised, `${limits.usd} x ${runs} passa de ${promised}`);

    const order = ['cp -R', line, 'ovenbird check', ask, 'read -r _', '$(ovenbird run '].map((text) => script.indexOf(text));
    assert.ok(order.every((at) => at >= 0));
    assert.deepEqual([...order].sort((a, b) => a - b), order);
  });
}
