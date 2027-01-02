import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test, type TestContext } from 'node:test';
import { sha256 } from '../src/system/text.ts';
import { commit, ticket } from './tickets.ts';
import { CLI, World } from './world.ts';
import { BOX_WARNING, inBox } from './saved.ts';

/*
 * Pasta da execução que não aceita escrita. A execução é escrita à mão, como em publish-invitation.test.ts: cada caso
 * tira a escrita de um pedaço dela e confere a recusa, sem gravar nada. Quem roda é a pessoa: como root, a escrita
 * continua valendo e o teste recusa rodar, em vez de mostrar um resultado falso.
 */

const ID = 'aaaaaa';
const AT = '2026-01-01T00:00:00.000Z';
const REFUSAL = 'não consigo gravar na pasta da execução aaaaaa: sem permissão de escrita; rode num terminal comum';
const DELIVERY = ['- title: Outra', '- changes: nada', '- check: nada'].join('\n');
const TICKET = ticket({ title: 'Outra', delivery: DELIVERY });
const RENAMED = ticket({ title: 'Outra 2', delivery: DELIVERY });
const FLOW = {
  version: 1,
  flow: 'teste',
  start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Aprova?', approves: 'ticket', next: { approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' } },
    implement: { kind: 'script', command: ['true'], deliver: 'branch', next: { done: 'delivered' } },
  },
};

type Kind = 'waiting' | 'dependent' | 'failed' | 'plain' | 'branch';
type Body = { type: string } & Record<string, unknown>;

/** Uma execução escrita à mão, no estado pedido, com o repositório e o ticket de `source`. */
function build(t: TestContext, kind: Kind): World {
  const world = new World(t);
  commit(world, { 'a.txt': 'x\n' });
  const repo = world.path('repo');
  const base = git(world, repo, 'rev-parse', 'HEAD');
  git(world, repo, 'branch', 'ovenbird/x');
  const dir = world.runPath(ID);
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'flow/flow.json'), JSON.stringify(FLOW, null, 2));
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: repo, flow: 'flow.json' }, null, 2));
  fs.writeFileSync(world.path('fonte.md'), TICKET);
  fs.writeFileSync(path.join(dir, 'ticket.md'), TICKET);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'entrega.md'), 'Entrega de teste.\n');
  const created = { type: 'run_created', project: 'loja', flow: 'teste', base, from: 'refs/heads/main', ticket: { version: 1, sha256: sha256(TICKET), found: {}, source: world.path('fonte.md') } };
  const asked = { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] };
  const answered = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
  const started = { type: 'step_started', step: 'implement', visit: 1, interrupted: false };
  const delivery = { branch: 'ovenbird/x', commit: base, base, from: 'refs/heads/main', attention: [] };
  const bodies: Record<Kind, Body[]> = {
    waiting: [created, asked],
    dependent: [created, answered, started, { type: 'waiting_on', step: 'implement', by: 'ticket', reason: 'x', on: [] }],
    failed: [created, answered, started, { type: 'failed', step: 'implement', reason: 'exit', detail: 'x' }],
    plain: [created, answered, started, { type: 'step_finished', step: 'implement', verdict: 'done', data: {} }, { type: 'ended', state: 'delivered', changes: 'saved' }],
    branch: [created, answered, started, { type: 'step_finished', step: 'implement', verdict: 'done', data: { delivery } }, { type: 'ended', state: 'delivered', changes: 'saved' }],
  };
  fs.writeFileSync(path.join(dir, 'events.jsonl'), bodies[kind].map((body, index) => JSON.stringify({ v: 1, seq: index + 1, at: AT, ...body }) + '\n').join(''));
  return world;
}

function git(world: World, cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, env: world.env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

/** Tira a escrita de `paths` (e do que há dentro, se `deep`) e devolve a função que devolve os modos. Confere que saiu mesmo. */
function lockDown(paths: string[], deep = true): () => void {
  const modes = new Map<string, number>();
  const take = (file: string): void => {
    const stat = fs.statSync(file);
    modes.set(file, stat.mode & 0o7777);
    fs.chmodSync(file, stat.mode & ~0o222);
    if (deep && stat.isDirectory()) for (const name of fs.readdirSync(file)) take(path.join(file, name));
  };
  const restore = (): void => {
    for (const [file, mode] of modes) fs.chmodSync(file, mode);
  };
  try {
    for (const file of paths) take(file);
  } catch (error) {
    restore();
    throw error;
  }
  const writable = paths.filter((file) => {
    try {
      fs.accessSync(file, fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  });
  if (writable.length > 0) {
    restore();
    throw new Error('o teste não pode rodar como root: a pasta ainda aceita escrita');
  }
  return restore;
}

/** Os nomes de todas as profundidades, com o conteúdo de cada arquivo: para ver se algo mudou. */
function snapshot(dir: string, rel = ''): string[] {
  return fs.readdirSync(path.join(dir, rel)).sort().flatMap((name) => {
    const here = path.join(rel, name);
    const stat = fs.lstatSync(path.join(dir, here));
    if (stat.isSymbolicLink()) return [`${here}->${fs.readlinkSync(path.join(dir, here))}`];
    if (stat.isDirectory()) return [`${here}/`, ...snapshot(dir, here)];
    return [`${here}=${fs.readFileSync(path.join(dir, here), 'utf8')}`];
  });
}

/** O que o comando devolveu, com o erro sem a quebra de linha do fim. */
function outcome(world: World, ...args: string[]): { code: number | null; out: string; err: string } {
  const result = world.cli(...args);
  return { code: result.code, out: result.out, err: result.err.trimEnd() };
}

const lastType = (world: World): string => world.events(ID).at(-1)!.type;

// Critério 1: a recusa, sem gravar nada, com a pasta fechada.

test('issue 67, parte 3, critério 1: answer, review, resume, cancel, reprove e publish recusam com a pasta fechada', (t) => {
  const cases: [Kind, string[]][] = [
    ['waiting', ['answer', ID, 'approved']],
    ['waiting', ['cancel', ID]],
    ['branch', ['review', ID, 'recusaria', 'motivo']],
    ['branch', ['review', ID, 'aceitaria']],
    ['branch', ['reprove', ID]],
    ['branch', ['publish', ID, 'dono/loja']],
    ['failed', ['resume', ID]],
    ['dependent', ['resume', ID, '--now']],
  ];
  for (const [kind, args] of cases) {
    const world = build(t, kind);
    const dir = world.runPath(ID);
    const before = snapshot(dir);
    const restore = lockDown([dir]);
    try {
      assert.deepEqual(outcome(world, ...args), { code: 1, out: '', err: REFUSAL }, args.join(' '));
      assert.deepEqual(snapshot(dir), before, args.join(' '));
    } finally {
      restore();
    }
  }
});

test('issue 67, parte 3, critério 1: a recusa vale para a pasta, a trava e o registro, sozinhos', (t) => {
  for (const target of ['', 'lock', 'events.jsonl']) {
    const world = build(t, 'branch');
    const dir = world.runPath(ID);
    const file = path.join(dir, target);
    const restore = lockDown([file], false);
    try {
      assert.deepEqual(outcome(world, 'review', ID, 'recusaria', 'motivo'), { code: 1, out: '', err: REFUSAL }, target);
    } finally {
      restore();
    }
  }
});

test('issue 67, parte 3, critério 1: change_ticket não deixa a versão nova do ticket quando o registro não aceita escrita', (t) => {
  const world = build(t, 'waiting');
  fs.writeFileSync(world.path('fonte.md'), RENAMED);
  const dir = world.runPath(ID);
  const before = snapshot(dir);
  const restore = lockDown([path.join(dir, 'events.jsonl')], false);
  try {
    assert.deepEqual(outcome(world, 'answer', ID, 'change_ticket'), { code: 1, out: '', err: REFUSAL });
    assert.equal(fs.existsSync(path.join(dir, 'ticket-2.md')), false);
    assert.deepEqual(snapshot(dir), before);
  } finally {
    restore();
  }
});

test('issue 67, parte 3, critério 1: review aceitaria não compara nem cria objects sem escrita no registro', (t) => {
  const world = build(t, 'branch');
  const dir = world.runPath(ID);
  const before = snapshot(dir);
  const restore = lockDown([path.join(dir, 'events.jsonl')], false);
  try {
    assert.deepEqual(outcome(world, 'review', ID, 'aceitaria'), { code: 1, out: '', err: REFUSAL });
    assert.equal(fs.existsSync(path.join(dir, 'objects')), false);
    assert.deepEqual(snapshot(dir), before);
  } finally {
    restore();
  }
});

test('issue 67, parte 3, critério 1: trava que é um link para ela mesma dá o código do sistema', (t) => {
  const world = build(t, 'waiting');
  const dir = world.runPath(ID);
  fs.rmSync(path.join(dir, 'lock'));
  fs.symlinkSync('lock', path.join(dir, 'lock'));
  const before = snapshot(dir);
  assert.deepEqual(outcome(world, 'answer', ID, 'approved'), { code: 1, out: '', err: 'não consigo gravar na pasta da execução aaaaaa: ELOOP; rode num terminal comum' });
  assert.deepEqual(snapshot(dir), before);
});

test('issue 67, parte 3, critério 1: EPERM no registro dá a frase de permissão', (t) => {
  const world = build(t, 'waiting');
  // Um módulo de mentira: o registro devolve EPERM, como um arquivo imutável faria. Só este teste o carrega.
  fs.writeFileSync(world.path('eperm.mjs'), [
    "import fs from 'node:fs';",
    'const real = fs.accessSync;',
    'fs.accessSync = (file, mode) => {',
    "  if (String(file).endsWith('/events.jsonl')) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });",
    '  return real(file, mode);',
    '};',
  ].join('\n'));
  world.env.NODE_OPTIONS = `--import ${world.path('eperm.mjs')}`;
  try {
    assert.deepEqual(outcome(world, 'answer', ID, 'approved'), { code: 1, out: '', err: REFUSAL });
  } finally {
    delete world.env.NODE_OPTIONS;
  }
});

test('issue 67, parte 3, critério 1: disco só de leitura dá a frase do disco, dentro de bwrap', (t) => {
  const cases: [Kind, string[]][] = [
    ['waiting', ['answer', ID, 'approved']],
    ['branch', ['review', ID, 'recusaria', 'motivo']],
    ['failed', ['resume', ID]],
  ];
  for (const [kind, args] of cases) {
    const world = build(t, kind);
    const runs = world.path('.local/state/ovenbird/runs');
    const before = snapshot(world.runPath(ID));
    const result = spawnSync('bwrap', ['--dev-bind', '/', '/', '--ro-bind', runs, runs, '--die-with-parent', process.execPath, CLI, ...args], {
      cwd: world.home, env: world.env, encoding: 'utf8',
    });
    assert.equal(result.status, 1, args.join(' ') + '\n' + result.stderr);
    assert.equal(result.stderr.split('\n')[0], 'não consigo gravar na pasta da execução aaaaaa: o disco é só de leitura; rode num terminal comum', args.join(' '));
    assert.deepEqual(snapshot(world.runPath(ID)), before, args.join(' '));
  }
});

// Critério 2: o resto fica como está.

test('issue 67, parte 3, critério 2: as recusas de antes da trava dão a mesma saída com a pasta aberta e fechada', (t) => {
  const cases: [Kind, string[], string][] = [
    ['waiting', ['answer', ID, 'talvez'], '"talvez" não é uma resposta possível'],
    ['waiting', ['resume', ID], 'só dá para retomar uma execução failed ou parada num limite; aaaaaa está waiting'],
    ['waiting', ['resume', ID, '--now'], 'a execução aaaaaa não espera outra execução'],
    ['waiting', ['review', ID, 'recusaria', 'motivo'], 'só dá para avaliar uma entrega; a execução aaaaaa está waiting'],
    ['waiting', ['reprove', ID], 'só dá para refazer a prova de uma entrega; a execução aaaaaa está waiting'],
    ['branch', ['cancel', ID], 'a execução aaaaaa já terminou: delivered'],
    ['plain', ['publish', ID, 'dono/loja'], 'a execução aaaaaa não criou uma branch: '],
  ];
  for (const [kind, args, first] of cases) {
    const world = build(t, kind);
    const dir = world.runPath(ID);
    const open = outcome(world, ...args);
    assert.equal(open.code, 1, args.join(' '));
    assert.ok(open.err.startsWith(first), `${args.join(' ')}: ${open.err}`);
    const restore = lockDown([dir]);
    try {
      assert.deepEqual(outcome(world, ...args), open, args.join(' '));
    } finally {
      restore();
    }
  }
});

test('issue 67, parte 3, critério 2: as recusas de change_ticket de antes da trava dão a mesma saída com a pasta aberta e fechada', (t) => {
  const cases: [string, (world: World) => void, string[], string][] = [
    ['sem mudança', () => {}, [], 'o ticket não mudou desde a versão 1; edite o arquivo antes de responder: '],
    ['com texto', () => {}, ['um texto'], 'esta resposta não aceita texto, porque ele não passaria pela aprovação; escreva no ticket: '],
    ['fonte apagada', (world) => fs.rmSync(world.path('fonte.md')), [], 'não consegui ler o ticket: '],
    ['ticket inválido', (world) => fs.writeFileSync(world.path('fonte.md'), ticket({ title: 'Outra 2', kind: '**Kind**: outro', delivery: DELIVERY })), [], 'ticket: linha 3: **Kind** precisa ser feature ou defect'],
  ];
  for (const [name, change, extra, first] of cases) {
    const world = build(t, 'waiting');
    change(world);
    const dir = world.runPath(ID);
    const before = snapshot(dir);
    const open = outcome(world, 'answer', ID, 'change_ticket', ...extra);
    assert.equal(open.code, 1, name);
    assert.equal(open.out, '', name);
    assert.ok(open.err.startsWith(first), `${name}: ${open.err}`);
    const restore = lockDown([dir]);
    try {
      assert.deepEqual(outcome(world, 'answer', ID, 'change_ticket', ...extra), open, name);
      assert.deepEqual(snapshot(dir), before, name);
    } finally {
      restore();
    }
  }
});

test('issue 67, parte 3, critério 2: publish sem destino dá a mesma saída com a pasta aberta e fechada', (t) => {
  const world = build(t, 'branch');
  const dir = world.runPath(ID);
  const open = outcome(world, 'publish', ID);
  assert.equal(open.code, 0, open.err);
  assert.ok(!open.err.includes('não consigo gravar'));
  const restore = lockDown([dir]);
  try {
    assert.deepEqual(outcome(world, 'publish', ID), open);
  } finally {
    restore();
  }
});

test('issue 67, parte 3, critério 2: status, stats e pending só leem, com a pasta fechada', (t) => {
  const world = build(t, 'branch');
  const dir = world.runPath(ID);
  const before = snapshot(dir);
  const restore = lockDown([dir]);
  try {
    for (const args of [['status'], ['status', ID], ['stats'], ['pending']]) {
      const result = world.cli(...args);
      assert.equal(result.code, 0, args.join(' ') + ': ' + result.err);
      // Só o `pending` avisa, e só numa caixa: `status` e `stats` continuam sem saída de erro.
      assert.equal(result.err, args[0] === 'pending' && inBox(world.env) ? `${BOX_WARNING}\n` : '', args.join(' '));
    }
    assert.deepEqual(snapshot(dir), before);
  } finally {
    restore();
  }
});

test('issue 67, parte 3, critério 2: com escrita, review recusaria grava como antes', (t) => {
  const world = build(t, 'branch');
  const result = outcome(world, 'review', ID, 'recusaria', 'motivo');
  assert.deepEqual({ code: result.code, err: result.err }, { code: 0, err: '' });
  assert.equal(lastType(world), 'reviewed');
});

test('issue 67, parte 3, critério 2: com escrita, change_ticket cria a versão nova', (t) => {
  const world = build(t, 'waiting');
  fs.writeFileSync(world.path('fonte.md'), RENAMED);
  const result = outcome(world, 'answer', ID, 'change_ticket');
  assert.equal(result.code, 0, result.err);
  assert.equal(fs.existsSync(world.runPath(ID, 'ticket-2.md')), true);
  assert.equal(fs.readFileSync(world.runPath(ID, 'ticket-2.md'), 'utf8'), RENAMED);
});

test('issue 67, parte 3, critério 2: sem o arquivo lock, a conferência não recusa por permissão: fica como hoje', (t) => {
  const world = build(t, 'branch');
  fs.rmSync(world.runPath(ID, 'lock'));
  const result = outcome(world, 'review', ID, 'recusaria', 'motivo');
  assert.ok(!result.err.includes('não consigo gravar'), result.err);
});
