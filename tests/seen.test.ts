import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { sha256 } from '../src/system/text.ts';
import { commit, ticket } from './tickets.ts';
import { flow, script, until, World } from './world.ts';
import { BOX_WARNING, inBox } from './saved.ts';

/*
 * `--seen <n>`: a resposta só vale para o que a pessoa viu. A execução é escrita à mão, como em unwritable-run.test.ts:
 * cada caso parte de um estado conhecido, com o número de eventos que o critério pede.
 */

const ID = 'aaaaaa';
const AT = '2026-01-01T00:00:00.000Z';
const TICKET = '# Outra\n';
const FLOW = {
  version: 1,
  flow: 'f',
  start: 'approve',
  steps: {
    approve: { kind: 'person', question: 'Aprova?', approves: 'ticket', next: { approved: 'implement', change_ticket: 'approve', cancel: 'cancelled' } },
    implement: { kind: 'script', command: ['true'], next: { done: 'delivered', failed: 'ask' } },
    ask: { kind: 'person', question: 'Tento de novo?', next: { continue: 'implement', cancel: 'cancelled' } },
  },
};
const LUGAR = '--seen só vale em answer, review e resume, depois da execução';
const MAIS = '--seen veio mais de uma vez';
const NUMERO = '--seen precisa do número de um evento, como 8';

type Kind = 'waiting' | 'dependent' | 'failed' | 'delivered' | 'second';
type Body = { type: string } & Record<string, unknown>;

/** Os eventos de cada estado, do começo: `created` é o `run_created`, e o resto segue a ordem da spec. */
function bodies(kind: Kind, created: Body, on: unknown[]): Body[] {
  const asked = { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] };
  const approved = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
  const started = { type: 'step_started', step: 'implement', visit: 1, interrupted: false };
  const walking = [created, asked, approved, started];
  switch (kind) {
    case 'waiting':
      return [created, asked];
    case 'dependent':
      return [created, asked, approved, { type: 'waiting_on', step: 'implement', by: 'ticket', reason: 'x', on }];
    case 'failed':
      return [...walking, { type: 'failed', step: 'implement', reason: 'exit', detail: 'x' }];
    case 'delivered':
      return [...walking, { type: 'step_finished', step: 'implement', verdict: 'done', data: {} }, { type: 'ended', state: 'delivered', changes: 'saved' }];
    case 'second':
      return [
        ...walking,
        { type: 'step_finished', step: 'implement', verdict: 'failed', data: {} },
        { type: 'asked', step: 'ask', question: 'Tento de novo?', options: ['continue', 'cancel'] },
        { type: 'answered', step: 'ask', verdict: 'continue', text: '' },
        { type: 'step_started', step: 'implement', visit: 2, interrupted: false },
        { type: 'step_finished', step: 'implement', verdict: 'failed', data: {} },
        { type: 'asked', step: 'ask', question: 'Tento de novo?', options: ['continue', 'cancel'] },
      ];
  }
}

function git(world: World, cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, env: world.env, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr);
  return result.stdout.trim();
}

/** Uma execução escrita à mão. `extra` vem depois dos eventos do estado; `on` é de quem a espera. */
function build(t: TestContext, kind: Kind, { extra = [], on = [] }: { extra?: Body[]; on?: unknown[] } = {}): World {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  const repo = world.path('repo');
  git(world, repo, 'init', '-q', '-b', 'main');
  commit(world, { 'a.txt': 'x\n' });
  const base = git(world, repo, 'rev-parse', 'HEAD');
  const dir = world.runPath(ID);
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), JSON.stringify(FLOW, null, 2));
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: repo, flow: 'flow.json' }, null, 2));
  fs.writeFileSync(path.join(dir, 'ticket.md'), TICKET);
  fs.writeFileSync(path.join(dir, 'lock'), '');
  const created: Body = {
    type: 'run_created', project: 'loja', flow: 'f', base, from: 'refs/heads/main',
    ticket: { version: 1, sha256: sha256(TICKET), found: {}, source: path.join(dir, 'ticket.md') },
  };
  const all = [...bodies(kind, created, on), ...extra];
  // Um segundo entre os eventos, num horário escrito: o teste de prazo não deixa ler o relógio aqui.
  fs.writeFileSync(path.join(dir, 'events.jsonl'), all.map((body, index) => JSON.stringify({ v: 1, seq: index + 1, at: `2026-01-01T00:00:${String(index).padStart(2, '0')}.000Z`, ...body }) + '\n').join(''));
  return world;
}

/** O que o comando devolveu, com o erro sem a quebra do fim. */
function outcome(world: World, ...args: string[]): { code: number | null; out: string; err: string } {
  const result = world.cli(...args);
  return { code: result.code, out: result.out, err: result.err.trimEnd() };
}

/** Os nomes de todas as profundidades das execuções, e o conteúdo do registro: para ver se algo mudou. */
function snapshot(world: World): string {
  return names(world.path('.local', 'state', 'ovenbird', 'runs')).join('\n') + '\n---\n' + fs.readFileSync(world.runPath(ID, 'events.jsonl'), 'utf8');
}

function names(dir: string, rel = ''): string[] {
  return fs.readdirSync(path.join(dir, rel)).sort().flatMap((name) => {
    const here = path.join(rel, name);
    return fs.statSync(path.join(dir, here)).isDirectory() ? [`${here}/`, ...names(dir, here)] : [here];
  });
}

/** Os eventos da execução, sem tipagem: cada teste lê só o que precisa. */
const eventsOf = (world: World): Record<string, any>[] => world.events(ID) as Record<string, any>[];

/** Um módulo em NODE_OPTIONS que grava `line` no registro na primeira vez em que o Ovenbird confere a escrita dele: entre a leitura e a trava. */
function hookEvents(world: World, line: object): void {
  fs.writeFileSync(world.path('late.mjs'), [
    "import fs from 'node:fs';",
    `const line = ${JSON.stringify(JSON.stringify(line) + '\n')};`,
    'const real = fs.accessSync;',
    'let done = false;',
    'fs.accessSync = (file, mode) => {',
    "  if (!done && String(file).endsWith('/events.jsonl')) {",
    '    done = true;',
    '    fs.appendFileSync(file, line);',
    '  }',
    '  return real(file, mode);',
    '};',
  ].join('\n'));
  world.env.NODE_OPTIONS = `--import ${world.path('late.mjs')}`;
}

const mudou = (era: number, agora: number): string => `a execução ${ID} mudou desde que você a viu: era #${era} e agora está em #${agora}; nada foi gravado`;

// Critério 1: a conferência vem antes de qualquer outra recusa, e não grava nada.

test('issue 65, critério 1: answer com um --seen antigo sai com 1, com as duas linhas, e não grava nada', (t) => {
  const world = build(t, 'second');
  const before = snapshot(world);
  assert.deepEqual(outcome(world, 'answer', ID, 'cancel', '--seen', '6'), {
    code: 1, out: '', err: `${mudou(6, 10)}\nveja de novo: ovenbird status ${ID}`,
  });
  assert.equal(eventsOf(world).length, 10);
  assert.equal(world.status(ID).state, 'waiting');
  assert.equal(snapshot(world), before);
});

test('issue 65, critério 1: a recusa vem antes das outras, e nada muda na pasta', (t) => {
  const cases: [Kind, string[], number, number, Body[]?][] = [
    ['waiting', ['answer', ID, 'talvez', '--seen', '1'], 1, 2],
    ['waiting', ['resume', ID, '--seen', '1'], 1, 2],
    ['waiting', ['review', ID, 'aceitaria', '--seen', '1'], 1, 2],
    ['dependent', ['resume', ID, '--now', '--seen', '3'], 3, 4],
    ['dependent', ['resume', ID, '--seen', '3'], 3, 4],
    ['dependent', ['answer', ID, 'approved', '--seen', '3'], 3, 4],
    ['failed', ['answer', ID, 'approved', '--seen', '4'], 4, 5],
    ['failed', ['resume', ID, '--now', '--seen', '4'], 4, 5],
    ['delivered', ['review', ID, 'recusaria', 'x', '--seen', '6'], 6, 7, [{ type: 'reviewed', result: 'refused', text: 'x' }]],
  ];
  for (const [kind, args, era, now, extra] of cases) {
    const world = build(t, kind, { extra });
    const before = snapshot(world);
    assert.deepEqual(outcome(world, ...args), { code: 1, out: '', err: `${mudou(era, now)}\nveja de novo: ovenbird status ${ID}` }, args.join(' '));
    assert.equal(fs.existsSync(world.runPath(ID, 'now')), false, args.join(' '));
    assert.equal(snapshot(world), before, args.join(' '));
  }
});

test('issue 65, critério 1: review aceitaria com --seen antigo, numa entrega já aceita, dá a recusa nova, e não "nada mudou"', (t) => {
  const accepted: Body = { type: 'reviewed', result: 'accepted', text: '', compared: { problem: 'a execução não criou uma branch' } };
  const world = build(t, 'delivered', { extra: [accepted] });
  assert.deepEqual(outcome(world, 'review', ID, 'aceitaria', '--seen', '6'), { code: 1, out: '', err: `${mudou(6, 7)}\nveja de novo: ovenbird status ${ID}` });
});

test('issue 65, critério 1: resume --seen 9 numa falhada em #5 é recusado, e nada é gravado', (t) => {
  const world = build(t, 'failed');
  const before = snapshot(world);
  assert.deepEqual(outcome(world, 'resume', ID, '--seen', '9'), { code: 1, out: '', err: `${mudou(9, 5)}\nveja de novo: ovenbird status ${ID}` });
  assert.equal(eventsOf(world).length, 5);
  assert.equal(snapshot(world), before);
});

test('issue 65, critério 1: uma execução que não existe, uma ilegível e uma máquina inválida dão a mesma saída com --seen', (t) => {
  const world = build(t, 'waiting');
  const without = outcome(world, 'answer', 'nope', 'approved');
  assert.equal(without.code, 1);
  assert.deepEqual(outcome(world, 'answer', 'nope', 'approved', '--seen', '1'), without);

  fs.writeFileSync(world.runPath(ID, 'events.jsonl'), 'x\n');
  const unreadable = outcome(world, 'answer', ID, 'approved');
  assert.equal(unreadable.code, 1);
  assert.deepEqual(outcome(world, 'answer', ID, 'approved', '--seen', '1'), unreadable);

  const other = build(t, 'waiting');
  fs.mkdirSync(other.path('.config', 'ovenbird'), { recursive: true });
  fs.writeFileSync(other.path('.config', 'ovenbird', 'machine.json'), '{');
  const broken = outcome(other, 'answer', ID, 'approved');
  assert.equal(broken.code, 1);
  assert.deepEqual(outcome(other, 'answer', ID, 'approved', '--seen', '2'), broken);
});

test('issue 65, critério 1: a execução que muda entre a leitura e a trava recusa com a frase de hoje', (t) => {
  const world = build(t, 'second');
  hookEvents(world, { v: 1, seq: 11, at: AT, type: 'answered', step: 'ask', verdict: 'continue', text: '' });
  try {
    assert.deepEqual(outcome(world, 'answer', ID, 'cancel', '--seen', '10'), { code: 1, out: '', err: `a execução ${ID} mudou agora há pouco; veja o status` });
  } finally {
    delete world.env.NODE_OPTIONS;
  }
  assert.equal(eventsOf(world).length, 11);
});

test('issue 65, critério 1: resume --now que muda entre a leitura e a trava segue com a resposta de hoje, com 0', (t) => {
  const world = build(t, 'dependent', { on: [{ issue: '#25' }] });
  const { base } = eventsOf(world)[0]!;
  hookEvents(world, { v: 1, seq: 5, at: AT, type: 'wait_over', step: 'implement', how: 'ready', on: [{ issue: '#25' }], base, found: {} });
  try {
    assert.deepEqual(outcome(world, 'resume', ID, '--now', '--seen', '4'), { code: 0, out: `a execução ${ID} vai seguir sem esperar #25\n`, err: inBox(world.env) ? BOX_WARNING : '' });
  } finally {
    delete world.env.NODE_OPTIONS;
  }
  assert.equal(eventsOf(world).length, 5);
  assert.equal(fs.existsSync(world.runPath(ID, 'now')), false);
});

test('issue 65, critérios 1 e 2: com o condutor vivo, resume --now com --seen errado não deixa pedido; com o certo, a espera acaba', async (t) => {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  git(world, world.path('repo'), 'init', '-q', '-b', 'main');
  commit(world, { 'a.txt': 'a\n' });
  const scriptTicket = `${ticket({ names: '' })}\n## Scope\n\n- files: a.txt\n- risk: none\n- after: #25\n`;
  world.write({ flow: flow('a', { a: script('a', { done: 'delivered' }) }), scripts: { a: "reply({ verdict: 'done' });" }, ticket: scriptTicket });
  const id = world.run();
  await until(() => world.events(id).some((event) => event.type === 'waiting_on'));
  const last = world.events(id).length;

  const wrong = world.cli('resume', id, '--now', '--seen', String(last - 1));
  assert.equal(wrong.code, 1);
  assert.equal(wrong.err.trimEnd(), `${mudou(last - 1, last).replace(ID, id)}\nveja de novo: ovenbird status ${id}`);
  assert.equal(fs.existsSync(world.runPath(id, 'now')), false);
  await sleep(700);
  assert.equal(world.events(id).length, last);
  const waiting = world.status(id);
  assert.deepEqual([waiting.state, waiting.reason], ['waiting', 'dependency']);

  const right = world.cli('resume', id, '--now', '--seen', String(last));
  assert.equal(right.code, 0, right.err);
  await until(() => world.events(id).some((event) => event.type === 'wait_over'));
  assert.equal((world.events(id).find((event) => event.type === 'wait_over') as Record<string, any>).how, 'released');
});

// Critério 2: com o número certo, nada muda para quem não usa `--seen`, e o registro sai como hoje.

test('issue 65, critério 2: review com --seen certo, antes ou depois do motivo, dá a mesma saída e o mesmo registro', (t) => {
  const shapes = [
    ['review', ID, 'recusaria', 'motivo'],
    ['review', ID, '--seen', '6', 'recusaria', 'motivo'],
    ['review', ID, 'recusaria', 'motivo', '--seen', '6'],
  ];
  const results = shapes.map((args) => {
    const world = build(t, 'delivered');
    const result = outcome(world, ...args);
    const last = eventsOf(world).at(-1)!;
    return { result, record: [last.type, last.result, last.text, Object.keys(last).sort()] };
  });
  for (const { result, record } of results) {
    assert.deepEqual([result.code, result.err], [0, '']);
    assert.deepEqual(record, ['reviewed', 'refused', 'motivo', ['at', 'commit', 'result', 'seq', 'text', 'type', 'v']]);
  }
});

test('issue 65, critério 2: review aceitaria com --seen atual, numa entrega já aceita, diz nada mudou', (t) => {
  const accepted: Body = { type: 'reviewed', result: 'accepted', text: '', compared: { problem: 'a execução não criou uma branch' } };
  const world = build(t, 'delivered', { extra: [accepted] });
  assert.deepEqual(outcome(world, 'review', ID, 'aceitaria', '--seen', '7'), { code: 0, out: 'nada mudou\n', err: '' });
});

test('issue 65, critério 2: answer e resume com --seen atual dão as recusas de hoje', (t) => {
  const waiting = build(t, 'waiting');
  assert.deepEqual(outcome(waiting, 'answer', ID, 'talvez', '--seen', '2'), { code: 1, out: '', err: '"talvez" não é uma resposta possível\nrespostas possíveis: approved, change_ticket, cancel' });
  const delivered = build(t, 'delivered');
  assert.deepEqual(outcome(delivered, 'resume', ID, '--seen', '6'), { code: 1, out: '', err: `só dá para retomar uma execução failed ou parada num limite; ${ID} está delivered` });
});

test('issue 65, critério 2: answer com --seen 10 grava a resposta com os campos de hoje, e o texto com espaços', (t) => {
  const world = build(t, 'second');
  assert.deepEqual(outcome(world, 'answer', ID, '--seen', '10', 'cancel', 'x y'), { code: 0, out: `resposta gravada; a execução ${ID} continua\n`, err: inBox(world.env) ? BOX_WARNING : '' });
  const answered = eventsOf(world)[10]!;
  assert.deepEqual([answered.type, answered.verdict, answered.text, Object.keys(answered).sort()], ['answered', 'cancel', 'x y', ['at', 'seq', 'step', 'text', 'type', 'v', 'verdict']]);
});

test('issue 65, critério 2: resume --seen 5 numa falhada retoma, e grava resumed como #6', (t) => {
  const world = build(t, 'failed');
  assert.deepEqual(outcome(world, 'resume', ID, '--seen', '5'), { code: 0, out: `a execução ${ID} foi retomada\n`, err: inBox(world.env) ? BOX_WARNING : '' });
  assert.equal(eventsOf(world)[5]!.type, 'resumed');
});

test('issue 65, critério 2: o texto que cita --seen grava inteiro, e o --seen depois dele vale', (t) => {
  const world = build(t, 'second');
  assert.equal(outcome(world, 'answer', ID, 'cancel', 'o --seen confundiu', '--seen', '10').code, 0);
  assert.equal(eventsOf(world)[10]!.text, 'o --seen confundiu');
});

// Critério 3: o --seen que não serve, ou no lugar errado, sai com 2 e não grava nada.

test('issue 65, critério 3: um número que não serve sai com 2 e a frase do número, sem gravar nada', (t) => {
  const world = build(t, 'waiting');
  const before = snapshot(world);
  const tails = [['--seen'], ['--seen', '0'], ['--seen', '-1'], ['--seen', '1.5'], ['--seen', '02'], ['--seen', 'x'], ['--seen=8'], ['--seen=']];
  for (const tail of tails) {
    const result = outcome(world, 'answer', ID, 'approved', ...tail);
    assert.equal(result.code, 2, tail.join(' '));
    assert.equal(result.err.split('\n')[0], NUMERO, tail.join(' '));
  }
  assert.equal(snapshot(world), before);
});

test('issue 65, critério 3: --seen duas vezes sai com 2 e a frase de mais de uma vez', (t) => {
  const world = build(t, 'waiting');
  const before = snapshot(world);
  for (const args of [['answer', ID, 'approved', '--seen', '2', '--seen', '2'], ['answer', ID, 'approved', '--seen', '2', '--seen=2'], ['answer', ID, '--seen', 'x', '--seen']]) {
    const result = outcome(world, ...args);
    assert.equal(result.code, 2, args.join(' '));
    assert.equal(result.err.split('\n')[0], MAIS, args.join(' '));
  }
  assert.equal(snapshot(world), before);
});

test('issue 65, critério 3: --seen antes da execução, ou em outro comando, sai com 2 e a frase de lugar', (t) => {
  const world = build(t, 'waiting');
  const before = snapshot(world);
  const wrong: string[][] = [
    ['answer', '--seen', '2', ID, 'approved'],
    ['answer', '--seen=2', ID, 'approved'],
    ['resume', '--now', '--seen', '2', ID],
    ['cancel', ID, '--seen', '2'],
    ['cancel', ID, '--seen=2'],
    ['status', ID, '--seen', '2'],
    ['publish', ID, '--seen', '2'],
    ['ticket', 'loja', '5', '--seen'],
    ['pending', '--seen', '2'],
    ['help', '--seen', '2'],
    ['setup', ID, '--seen', '2'],
    ['run', ID, '--seen', '2'],
    ['check', ID, '--seen'],
    ['reprove', ID, '--seen', '2'],
    ['stats', '--seen', '2'],
    ['--help', '--seen', '2'],
    ['-h', '--seen', '2'],
  ];
  for (const args of wrong) {
    const result = outcome(world, ...args);
    assert.equal(result.code, 2, args.join(' '));
    assert.equal(result.err.split('\n')[0], LUGAR, args.join(' '));
  }
  assert.equal(snapshot(world), before);
});

test('issue 65, critério 3: a ordem das frases é lugar errado, depois mais de uma vez, depois número', (t) => {
  const world = build(t, 'waiting');
  const before = snapshot(world);
  const order: [string[], string][] = [
    [['cancel', ID, '--seen', 'x', '--seen'], LUGAR],
    [['answer', ID, '--seen', 'x', '--seen'], MAIS],
    [['answer', ID, '--seen', 'x'], NUMERO],
    [['--seen', '2', 'answer', ID, 'approved'], 'comando desconhecido: --seen'],
    [['nada', ID, '--seen', '2'], 'comando desconhecido: nada'],
  ];
  for (const [args, first] of order) {
    const result = outcome(world, ...args);
    assert.equal(result.err.split('\n')[0], first, args.join(' '));
  }
  assert.equal(snapshot(world), before);
});

test('issue 65, critério 3: resume --now aaaaaa --seen 3 numa espera em #4 é aceito no lugar, e dá a recusa do critério 1', (t) => {
  const world = build(t, 'dependent');
  assert.deepEqual(outcome(world, 'resume', '--now', ID, '--seen', '3'), { code: 1, out: '', err: `${mudou(3, 4)}\nveja de novo: ovenbird status ${ID}` });
  assert.equal(fs.existsSync(world.runPath(ID, 'now')), false);
});

// Critério 4: `status <execução> --json` traz `seen` e `dir`; o resto da saída não muda.

test('issue 65, critério 4: status <execução> --json traz seen, e dir como caminho inteiro', (t) => {
  const world = build(t, 'waiting');
  const status = world.status(ID);
  assert.deepEqual([status.seen, status.dir], [2, world.runPath(ID)]);
});

test('issue 65, critério 4: com o registro ilegível, status --json traz dir e não traz seen', (t) => {
  const world = build(t, 'waiting');
  fs.writeFileSync(world.runPath(ID, 'events.jsonl'), 'x\n');
  const status = world.status(ID);
  assert.equal(status.dir, world.runPath(ID));
  assert.equal(Object.hasOwn(status, 'seen'), false);
});

test('issue 65, critério 4: a lista do status --json não traz seen nem dir, e o texto não mostra a pasta', (t) => {
  const world = build(t, 'waiting');
  const list = world.cli('status', '--json').out;
  assert.deepEqual([list.includes('"seen"'), list.includes('"dir"')], [false, false]);
  const text = world.cli('status', ID).out;
  assert.equal(/^(seen|dir)\b/m.test(text), false);
  // O caminho pode aparecer dentro de outra linha, como já aparecia; sozinho numa linha, não.
  assert.equal(text.split('\n').includes(world.runPath(ID)), false);
});

test('issue 65, critério 4: pending --json mantém as chaves de hoje, com seen, e sem dir', (t) => {
  const world = build(t, 'waiting');
  const [item] = JSON.parse(world.cli('pending', '--json').out).items;
  assert.equal(item.seen, 2);
  assert.equal(Object.hasOwn(item, 'dir'), false);
});

// Daqui para baixo se testa `src/board/seen.ts`: a leitura de uma execução fora do leitor do quadro. Um programa de fora importa o arquivo e grava o que viu.

const SRC = path.join(import.meta.dirname, '..', 'src');

/** Grava o programa na pasta do teste, aponta o mundo para ele e roda. */
function programa(world: World, corpo: string): void {
  fs.writeFileSync(world.path('programa.mjs'), corpo);
  world.program = world.path('programa.mjs');
}

test('janela, critério 11: importar src/board/seen.ts não escreve nada, e look e workOf são funções', (t) => {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  programa(
    world,
    [
      "import fs from 'node:fs';",
      `import * as seen from ${JSON.stringify(path.join(SRC, 'board/seen.ts'))};`,
      `fs.writeFileSync(${JSON.stringify(world.path('resposta.json'))}, JSON.stringify([typeof seen.look, typeof seen.workOf]));`,
      '',
    ].join('\n'),
  );
  assert.deepEqual(world.cli(), { code: 0, out: '', err: '' });
  assert.equal(fs.readFileSync(world.path('resposta.json'), 'utf8'), '["function","function"]');
});

test('janela, critério 5: look e workOf leem uma execução fora do leitor do quadro', (t) => {
  const world = new World(t);
  world.env.GIT_CONFIG_GLOBAL = '/dev/null';
  const dir = world.runPath(ID);
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ticket.md'), '# Um ticket\n');
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: world.path('repo'), flow: 'flow.json' }));
  fs.writeFileSync(
    path.join(dir, 'flow', 'flow.json'),
    JSON.stringify({
      version: 1,
      flow: 'f',
      start: 'a',
      steps: {
        a: { kind: 'script', command: ['true'], next: { done: 'b' } },
        b: { kind: 'person', question: 'Segue?', next: { yes: 'delivered', cancel: 'cancelled' } },
      },
    }),
  );
  const events = [
    { at: '2026-12-01T12:00:00.000Z', type: 'run_created', project: 'loja', flow: 'f' },
    { at: '2026-12-01T12:00:00.000Z', type: 'step_started', step: 'a', visit: 1, interrupted: false },
    { at: '2026-12-01T12:01:30.000Z', type: 'step_finished', step: 'a', verdict: 'done', summary: 'feito' },
    { at: '2026-12-01T12:01:30.000Z', type: 'asked', step: 'b' },
  ];
  fs.writeFileSync(path.join(dir, 'events.jsonl'), events.map((event, i) => `${JSON.stringify({ v: 1, seq: i + 1, ...event })}\n`).join(''));
  programa(
    world,
    [
      "import fs from 'node:fs';",
      `import { look, workOf } from ${JSON.stringify(path.join(SRC, 'board/seen.ts'))};`,
      `import { findRun, viewRun } from ${JSON.stringify(path.join(SRC, 'run/store.ts'))};`,
      `const view = viewRun(findRun(${JSON.stringify(ID)}));`,
      'const one = look(view, [view], undefined);',
      'const work = workOf(view);',
      `fs.writeFileSync(${JSON.stringify(world.path('resposta.json'))}, JSON.stringify([one.run, one.title, one.project?.name, one.state?.status, one.state?.current, work.times?.total, work.spent === undefined]));`,
      '',
    ].join('\n'),
  );
  const result = world.cli();
  assert.equal(result.code, 0, result.err);
  assert.equal(fs.readFileSync(world.path('resposta.json'), 'utf8'), '["aaaaaa","Um ticket","loja","waiting","b",90,true]');
});
