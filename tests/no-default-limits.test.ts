import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { checkWorker } from '../src/agent/programs.ts';
import { checkRuntime, ROLES } from '../src/run/runtime.ts';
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
  assert.deepEqual(checkRuntime(runtime, [...ROLES], checkWorker), []);
});

test('issue 114, parte 5, critério 2: os três exemplos não trazem limite, e checkRuntime os aceita', () => {
  for (const name of ['agente', 'prova', 'entrega']) {
    const runtime = JSON.parse(fs.readFileSync(path.join(EXAMPLES, name, 'claude.json'), 'utf8'));
    assert.equal('limits' in runtime, false, `${name} traz limits`);
    assert.equal('limits' in (runtime.ticket ?? {}), false, `${name} traz ticket.limits`);
    assert.deepEqual(checkRuntime(runtime, [], checkWorker), []);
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
    execFileSync('sh', ['-euc', line], { env: { ...process.env, dir } });
    const after = JSON.parse(fs.readFileSync(path.join(dir, 'claude.json'), 'utf8'));
    assert.deepEqual(after, { ...before, limits });
    assert.deepEqual(checkRuntime(after, [], checkWorker), []);

    const ask = lines.find((text) => text.startsWith("printf 'O teste vai chamar o Claude"))!;
    const promised = Number(/até cerca de US\$ ([\d,]+)/.exec(ask)![1]!.replace(',', '.'));
    assert.ok(limits.usd * runs <= promised, `${limits.usd} x ${runs} passa de ${promised}`);
    // Só o roteiro de `agente` roda mais de uma vez, num `for`.
    const rounds = /^for round in (.+); do$/m.exec(script)?.[1]!.split(' ').length ?? 1;
    assert.equal(rounds, runs, 'as voltas do script mudaram: a promessa precisa somar todas');

    const order = ['cp -R', line, 'ovenbird check', ask, 'read -r _', '$(ovenbird run '].map((text) => script.indexOf(text));
    assert.ok(order.every((at) => at >= 0));
    assert.deepEqual([...order].sort((a, b) => a - b), order);
  });
}

/** Anota o que o `testar.sh` pediu e os limites da cópia naquela hora. O `run` falha, e o script para ali. */
const FAKE_CLI = `
import fs from 'node:fs';
const [command, project] = process.argv.slice(2);
const file = project.replace(/project\\.json$/, 'claude.json');
let limits = null;
try { limits = JSON.parse(fs.readFileSync(file, 'utf8')).limits ?? null; } catch {}
fs.appendFileSync(process.env.CALLS, JSON.stringify({ command, limits }) + '\\n');
if (command === 'run') process.exit(1);
`;

/** Roda o `testar.sh` de verdade até o primeiro `run`, numa pasta com espaço, com um `ovenbird` falso. */
function rehearse(t: { after: (done: () => void) => void }, name: string, broken: boolean) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'roteiro com espaço-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.cpSync(path.join(EXAMPLES, name), path.join(root, 'examples', name), { recursive: true });
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'cli.ts'), FAKE_CLI);
  if (broken) fs.writeFileSync(path.join(root, 'examples', name, 'claude.json'), '{');
  const calls = path.join(root, 'calls');
  fs.writeFileSync(calls, '');
  const { status } = spawnSync('sh', [path.join(root, 'examples', name, 'testar.sh'), path.join(root, 'copia')], {
    env: { ...process.env, HOME: root, CALLS: calls }, input: '\n', stdio: ['pipe', 'ignore', 'ignore'],
    // Um script que segue depois de um `run` que falhou espera para sempre.
    timeout: 10_000,
  });
  assert.ok(status, 'o script precisa parar sozinho, com erro, no primeiro run');
  return fs.readFileSync(calls, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

for (const [name, { limits }] of Object.entries(PUT)) {
  test(`issue 114, parte 5, critério 2: o testar.sh de ${name} só chega ao run com o limite posto`, (t) => {
    assert.deepEqual(rehearse(t, name, false), [{ command: 'check', limits }, { command: 'run', limits }]);
    assert.deepEqual(rehearse(t, name, true), [], 'sem conseguir pôr o limite, o script precisa parar antes de tudo');
  });
}
