import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { sha256 } from '../src/system/text.ts';
import { BRANCH, DeliveryWorld } from './deliveries.ts';
import { assertState, done } from './proofs.ts';
import { commit } from './tickets.ts';
import { flow, person, script, World } from './world.ts';
import { BOX_WARNING, inBox } from './saved.ts';

/*
 * `--said <palavras>`: as palavras da pessoa vão só para o evento. A execução é escrita à mão, como em seen.test.ts:
 * cada caso parte de um estado conhecido, com o número de eventos que o critério pede.
 */

const ID = 'aaaaaa';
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
const LUGAR = '--said só vale em answer, review e resume, depois da execução';
const MAIS = '--said veio mais de uma vez';
const PALAVRAS = '--said precisa das palavras da pessoa, entre aspas';
const SEM_SEEN = '--said só vale junto com --seen';
const NOW = '--said não vale com --now';
const NUMERO = '--seen precisa do número de um evento, como 8';
const LONGO = 'as palavras passam de 2000 caracteres';

type Kind = 'waiting' | 'failed' | 'delivered' | 'second';
type Body = { type: string } & Record<string, unknown>;

/** Os eventos de cada estado, do começo: `created` é o `run_created`, e o resto segue a ordem da spec. */
function bodies(kind: Kind, created: Body): Body[] {
  const asked = { type: 'asked', step: 'approve', question: 'Aprova?', options: ['approved', 'change_ticket', 'cancel'] };
  const approved = { type: 'answered', step: 'approve', verdict: 'approved', text: '' };
  const started = { type: 'step_started', step: 'implement', visit: 1, interrupted: false };
  const walking = [created, asked, approved, started];
  switch (kind) {
    case 'waiting':
      return [created, asked];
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

/** Uma execução escrita à mão. `extra` vem depois dos eventos do estado. */
function build(t: TestContext, kind: Kind, { extra = [] }: { extra?: Body[] } = {}): World {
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
  const all = [...bodies(kind, created), ...extra];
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

/** A recusa com a saída 2, a primeira linha do erro, e nada gravado. */
function refusedAs(world: World, args: string[], first: string): void {
  const before = snapshot(world);
  const result = outcome(world, ...args);
  assert.equal(result.code, 2, args.join(' '));
  assert.equal(result.err.split('\n')[0], first, args.join(' '));
  assert.equal(snapshot(world), before, args.join(' '));
}

const big = (char: string, count: number): string => char.repeat(count);

// Critério 1: o registro guarda o que a pessoa disse, no próprio evento.

test('issue 68, parte 1, critério 1: answer grava as palavras sem as pontas e com a quebra de linha, e a resposta igual à de hoje', (t) => {
  const world = build(t, 'second');
  assert.deepEqual(outcome(world, 'answer', ID, 'cancel', 'x y', '--seen', '10', '--said', '  deixa pra lá,\nvou refazer  '), {
    code: 0, out: `resposta gravada; a execução ${ID} continua\n`, err: inBox(world.env) ? BOX_WARNING : '',
  });
  const answered = eventsOf(world)[10]!;
  assert.deepEqual([answered.type, answered.verdict, answered.text, answered.conversation], ['answered', 'cancel', 'x y', { said: 'deixa pra lá,\nvou refazer' }]);
  assert.deepEqual(Object.keys(answered).sort(), ['at', 'conversation', 'seq', 'step', 'text', 'type', 'v', 'verdict']);
});

const refused: Body = { type: 'reviewed', result: 'refused', text: 'x' };
// Um defeito só se acha depois do aceite: por isso o aceite entra antes dele.
const accepted: Body = { type: 'reviewed', result: 'accepted', text: '', compared: { problem: 'a execução não criou uma branch' } };
const forms: [string[], Body[]][] = [
  [['aceitaria', 'bom'], []],
  [['recusaria', 'motivo'], []],
  [['defeito', 'o que aconteceu'], [accepted]],
  [['sem-caso', '7', 'motivo'], [refused]],
  [['engano', '7', 'motivo'], [refused]],
  [['caso', '7', 'caso.txt'], [refused]],
];
// Uma forma por teste, para cada um caber na meta de 2 s.
for (const [form, extra] of forms) {
  test(`issue 68, parte 1, critério 1: review ${form[0]} grava as palavras, com a mesma saída que sem elas`, (t) => {
    const plain = build(t, 'delivered', { extra });
    const said = build(t, 'delivered', { extra });
    // `caso` pede um arquivo com commit, novo desde a partida da execução: ele entra nas duas.
    if (form[0] === 'caso') {
      commit(plain, { 'caso.txt': 'novo\n' });
      commit(said, { 'caso.txt': 'novo\n' });
    }
    const seen = String(6 + extra.length);
    const without = outcome(plain, 'review', ID, ...form, '--seen', seen);
    const withWords = outcome(said, 'review', ID, ...form, '--seen', seen, '--said', 'sim');
    assert.equal(without.code, 0, form.join(' ') + ': ' + without.err);
    assert.deepEqual([withWords.code, withWords.out, withWords.err], [without.code, without.out, without.err], form.join(' '));
    assert.deepEqual(eventsOf(said).at(-1)!.conversation, { said: 'sim' }, form.join(' '));
    assert.equal(Object.hasOwn(eventsOf(plain).at(-1)!, 'conversation'), false, form.join(' '));
  });
}

test('issue 68, parte 1, critério 1: sem --said, nenhum evento novo tem conversation', (t) => {
  const world = build(t, 'second');
  assert.equal(outcome(world, 'answer', ID, 'cancel', 'x y', '--seen', '10').code, 0);
  assert.equal(Object.hasOwn(eventsOf(world)[10]!, 'conversation'), false);
  const delivered = build(t, 'delivered');
  assert.equal(outcome(delivered, 'review', ID, 'recusaria', 'motivo', '--seen', '6').code, 0);
  assert.equal(Object.hasOwn(eventsOf(delivered)[6]!, 'conversation'), false);
});

test('issue 68, parte 1, critério 1: review aceitaria que não muda nada dá nada mudou, e não grava evento', (t) => {
  const world = build(t, 'delivered', { extra: [accepted] });
  assert.deepEqual(outcome(world, 'review', ID, 'aceitaria', '--seen', '7', '--said', 'sim'), { code: 0, out: 'nada mudou\n', err: '' });
  assert.equal(eventsOf(world).length, 7);
});

test('issue 68, parte 1, critério 1: as palavras de dentro de um texto entre aspas não são --said, e um --seen dentro delas não vale', (t) => {
  const world = build(t, 'second');
  assert.equal(outcome(world, 'answer', ID, 'cancel', 'o --said confundiu', '--seen', '10').code, 0);
  assert.equal(eventsOf(world)[10]!.text, 'o --said confundiu');
  assert.equal(Object.hasOwn(eventsOf(world)[10]!, 'conversation'), false);
  const usei = build(t, 'delivered');
  assert.equal(outcome(usei, 'review', ID, 'recusaria', 'motivo', '--seen', '6', '--said', 'usei --seen 8').code, 0);
  assert.deepEqual(eventsOf(usei)[6]!.conversation, { said: 'usei --seen 8' });
});

test('issue 68, parte 1, critério 1: resume --seen 5 --said sim numa falhada grava resumed como #6, com conversation', (t) => {
  const world = build(t, 'failed');
  assert.deepEqual(outcome(world, 'resume', ID, '--seen', '5', '--said', 'sim'), { code: 0, out: `a execução ${ID} foi retomada\n`, err: inBox(world.env) ? BOX_WARNING : '' });
  assert.deepEqual([eventsOf(world)[5]!.type, eventsOf(world)[5]!.conversation], ['resumed', { said: 'sim' }]);
});

test('issue 68, parte 1, critério 1: review grava sem-caso e engano com as palavras, e engano sai como review_withdrawn', (t) => {
  const world = build(t, 'delivered', { extra: [refused] });
  assert.equal(outcome(world, 'review', ID, 'sem-caso', '7', 'motivo', '--seen', '7', '--said', 'um').code, 0);
  assert.equal(outcome(world, 'review', ID, 'engano', '7', 'motivo', '--seen', '8', '--said', 'dois').code, 0);
  const [caseEvent, withdrawn] = eventsOf(world).slice(7);
  assert.deepEqual([caseEvent!.type, caseEvent!.conversation, withdrawn!.type, withdrawn!.conversation], ['case_recorded', { said: 'um' }, 'review_withdrawn', { said: 'dois' }]);
});

// Critério 2: o --said que não serve sai com 2, na ordem do ticket, e não grava nada.

test('issue 68, parte 1, critério 2: --said sem palavras que sirvam sai com 2, com a frase das palavras, e não grava nada', (t) => {
  const world = build(t, 'waiting');
  const cases: [string[], string][] = [
    // Sem nada depois, vazio, só com espaços, escrito junto, ou seguido de outra opção.
    [['answer', ID, 'approved', '--seen', '2', '--said'], PALAVRAS],
    [['answer', ID, 'approved', '--seen', '2', '--said', ''], PALAVRAS],
    [['answer', ID, 'approved', '--seen', '2', '--said', '  '], PALAVRAS],
    [['answer', ID, 'approved', '--said', '--seen', '2'], PALAVRAS],
    // As palavras são separadas antes do número: depois, `foo` viraria as palavras.
    [['answer', ID, 'approved', '--said', '--seen', '2', 'foo'], PALAVRAS],
    [['answer', ID, 'approved', '--seen', '2', '--said=sim'], PALAVRAS],
    [['answer', ID, 'approved', '--seen', '2', '--said', '--now'], PALAVRAS],
    [['answer', ID, 'approved', 'a', 'b', '--seen', '2', '--said', '--now'], PALAVRAS],
  ];
  for (const [args, first] of cases) refusedAs(world, args, first);
});

test('issue 68, parte 1, critério 2: --said duas vezes, sem --seen ou com --now sai com 2, com a frase de cada um, e não grava nada', (t) => {
  const world = build(t, 'waiting');
  const cases: [string[], string][] = [
    // Duas vezes.
    [['answer', ID, 'approved', '--seen', '2', '--said', 'a', '--said', 'b'], MAIS],
    [['answer', ID, 'approved', '--seen', '2', '--said', 'a', '--said'], MAIS],
    // Sem --seen, e com --now em resume.
    [['answer', ID, 'approved', '--said', 'sim'], SEM_SEEN],
    [['resume', ID, '--now', '--said', 'sim'], SEM_SEEN],
    [['resume', ID, '--now', '--seen', '2', '--said', 'sim'], NOW],
  ];
  for (const [args, first] of cases) refusedAs(world, args, first);
});

test('issue 68, parte 1, critério 2: --said antes da execução sai com 2, com a frase de lugar, e não grava nada', (t) => {
  const world = build(t, 'waiting');
  const cases: [string[], string][] = [
    // Antes da execução.
    [['answer', '--said', 'sim', ID, 'approved', '--seen', '2'], LUGAR],
    [['answer', '--said=sim', ID, 'approved', '--seen', '2'], LUGAR],
    [['resume', '--now', '--said', 'sim', ID, '--seen', '2'], LUGAR],
    [['resume', '--said', 'sim', ID, '--seen', '2'], LUGAR],
    [['review', '--said', 'x', ID, 'recusaria', 'motivo', '--seen', '2'], LUGAR],
  ];
  for (const [args, first] of cases) refusedAs(world, args, first);
});

// Os outros comandos saem em três testes, para cada um caber na meta de 2 s.
for (const commands of [
  ['setup', 'ticket', 'check', 'run'],
  ['status', 'pending', 'cancel', 'reprove'],
  ['publish', 'stats', 'help', '--help', '-h'],
]) {
  test(`issue 68, parte 1, critério 2: --said em ${commands.join(', ')} sai com a frase de lugar`, (t) => {
    const world = build(t, 'waiting');
    for (const command of commands) {
      refusedAs(world, [command, ID, '--said', 'x'], LUGAR);
      refusedAs(world, [command, ID, '--said=x'], LUGAR);
    }
  });
}

test('issue 68, parte 1, critério 2: a ordem das frases é lugar, mais de uma vez, palavras, sem --seen, depois --now', (t) => {
  const world = build(t, 'waiting');
  const order: [string[], string][] = [
    [['cancel', ID, '--said', 'a', '--said', 'b'], LUGAR],
    [['answer', '--said', 'a', '--said', 'b', ID, 'approved', '--seen', '2'], LUGAR],
    [['answer', ID, 'approved', '--seen', '2', '--said', 'a', '--said'], MAIS],
    [['answer', ID, 'approved', '--said', ''], PALAVRAS],
    [['answer', ID, 'approved', '--said', '', '--now'], PALAVRAS],
    [['resume', ID, '--now', '--said', 'sim'], SEM_SEEN],
  ];
  for (const [args, first] of order) refusedAs(world, args, first);
});

test('issue 68, parte 1, critério 2: um --seen errado vence as frases de --said, e as de --said vencem o texto sem aspas', (t) => {
  const world = build(t, 'waiting');
  refusedAs(world, ['answer', ID, 'approved', '--said', '', '--seen', 'x'], NUMERO);
  refusedAs(world, ['answer', ID, 'approved', '--said', 'sim', '--seen', 'x'], NUMERO);
  refusedAs(world, ['answer', ID, 'approved', '--said', 'sim', '--seen'], NUMERO);
  refusedAs(world, ['answer', ID, 'approved', 'a', 'b', '--seen', '2', '--said'], PALAVRAS);
  refusedAs(world, ['answer', ID, 'approved', 'a', 'b', '--said', '--seen', '2'], PALAVRAS);
  refusedAs(world, ['answer', ID, 'approved', 'a', 'b', '--seen', '2', '--said', 'sim'], 'texto com espaços precisa vir entre aspas');
  refusedAs(world, ['answer', ID, 'approved', 'a', 'b', '--said', 'sim'], SEM_SEEN);
});

test('issue 68, parte 1, critério 2: um comando que não existe continua comando desconhecido', (t) => {
  const world = build(t, 'waiting');
  refusedAs(world, ['nada', ID, '--said', 'x'], 'comando desconhecido: nada');
});

// Critério 3: as palavras passam de 2000 caracteres, e a recusa vem depois das recusas de argumentos.

test('issue 68, parte 1, critério 3: 2000 caracteres são aceitos, sem contar as pontas, e um emoji conta 1', (t) => {
  for (const said of [`  ${big('a', 2000)}  `, big('😀', 2000)]) {
    const world = build(t, 'delivered');
    const result = outcome(world, 'review', ID, 'recusaria', 'motivo', '--seen', '6', '--said', said);
    assert.deepEqual([result.code, result.err, eventsOf(world).length], [0, '', 7]);
    assert.equal(eventsOf(world)[6]!.conversation.said, said.trim());
  }
});

test('issue 68, parte 1, critério 3: 2001 caracteres saem com 1, com a frase do limite, e não gravam nada', (t) => {
  for (const said of [big('a', 2001), big('😀', 2001), `  ${big('a', 2001)}  `]) {
    const world = build(t, 'delivered');
    const before = snapshot(world);
    assert.deepEqual(outcome(world, 'review', ID, 'recusaria', 'motivo', '--seen', '6', '--said', said), {
      code: 1, out: '', err: `${LONGO}: são 2001; nada foi gravado`,
    });
    assert.equal(snapshot(world), before);
  }
});

test('issue 68, parte 1, critério 3: em answer, review e resume, um erro de argumentos vence o limite, com saída 2', (t) => {
  const world = build(t, 'waiting');
  const long = big('a', 2001);
  const cases: [string[], string][] = [
    [['answer', ID, '--seen', '2', '--said', long], 'faltam a execução e a resposta'],
    [['review', ID, '--seen', '6', '--said', long], 'faltam a execução e a avaliação'],
    [['resume', ID, '--now', '--seen', '2', '--said', long], NOW],
  ];
  for (const [args, first] of cases) {
    const result = outcome(world, ...args);
    assert.equal(result.code, 2, args.join(' '));
    assert.equal(result.err.split('\n')[0], first, args.join(' '));
  }
});

test('issue 68, parte 1, critério 3: o limite vence a execução que não existe', (t) => {
  const world = build(t, 'waiting');
  assert.deepEqual(outcome(world, 'answer', 'bbbbbb', 'approved', '--seen', '2', '--said', big('a', 2001)), {
    code: 1, out: '', err: `${LONGO}: são 2001; nada foi gravado`,
  });
});

test('issue 68, parte 1, critério 3: numa execução esperando, a falta da resposta vence o limite, e o limite vence a execução ausente', (t) => {
  const world = build(t, 'waiting');
  const big2001 = big('a', 2001);
  assert.equal(outcome(world, 'answer', ID, '--seen', '2', '--said', big2001).code, 2);
  assert.equal(outcome(world, 'answer', 'bbbbbb', 'approved', '--seen', '2', '--said', big2001).code, 1);
});

// Critério 4: as palavras só vão para o registro. Os agentes, a entrega e o que segue recebem o texto da resposta.

test('issue 68, parte 1, critério 4: as palavras ficam só em events.jsonl, na execução inteira', async (t) => {
  const world = build(t, 'second');
  assert.equal(outcome(world, 'answer', ID, 'cancel', 'use o azul', '--seen', '10', '--said', 'aquele azul la').code, 0);
  assert.equal((await world.settled(ID)).state, 'cancelled');
  const files = names(world.runPath(ID)).filter((name) => !name.endsWith('/') && fs.readFileSync(world.runPath(ID, name), 'utf8').includes('aquele azul la'));
  assert.deepEqual(files, ['events.jsonl']);
});

test('issue 68, parte 1, critério 4: o passo seguinte recebe o texto da resposta, e não as palavras de --said', async (t) => {
  const world = new World(t).write({
    ticket: '# Trocar a cor\n',
    flow: flow('prove', {
      prove: script('prove', { failed: 'ask', passed: 'delivered' }),
      ask: person({ continue: 'fix', cancel: 'cancelled' }, 'Tento de novo?'),
      fix: script('fix', { done: 'delivered' }),
    }),
    scripts: {
      prove: `reply({ verdict: 'failed', summary: 'a cor não mudou' });`,
      fix: `reply({ verdict: 'done' });`,
    },
  });
  const id = world.run();
  assert.equal((await world.settled(id)).state, 'waiting');
  const { seen } = world.status(id);
  const answered = world.cli('answer', id, 'continue', 'use o azul', '--seen', String(seen), '--said', 'aquele azul lá');
  assert.equal(answered.code, 0, answered.err);
  assert.equal((await world.settled(id)).state, 'delivered');
  const input = JSON.stringify(world.seen('fix'));
  assert.equal(input.includes('use o azul'), true);
  assert.equal(input.includes('aquele azul lá'), false);
});

test('issue 68, parte 1, critério 4: a entrega não grava as palavras, e nenhum agente as recebe', async (t) => {
  const world = new DeliveryWorld(t, {
    script: { implementer: ["answer('contradiction', { summary: 'azul ou verde?' });", done()] },
    project: { review: true },
  });
  const { id, status } = await world.through();
  assert.equal(status.state, 'waiting');
  const answered = await world.answer(id, 'continue', 'use o azul', '--seen', String(status.seen), '--said', 'aquele azul lá');
  assertState(answered, 'delivered');

  const delivered = ['pr.md', 'entrega.md'].map((name) => world.runPath(id, name));
  assert.equal(delivered.every((file) => fs.existsSync(file)), true);
  assert.equal(delivered.some((file) => fs.readFileSync(file, 'utf8').includes('aquele azul lá')), false);
  assert.equal(world.git('log', '-1', '--format=%B', BRANCH(id)).includes('aquele azul lá'), false);
  const roles = ['tester', 'planner', 'implementer', 'reviewer'] as const;
  assert.equal(roles.some((role) => JSON.stringify(world.calls(id, role)).includes('aquele azul lá')), false);
  assert.equal(JSON.stringify(world.calls(id, 'planner').at(-1)).includes('use o azul'), true);
  assert.deepEqual((world.events(id).findLast((event) => event.type === 'answered') as Record<string, any>).conversation, { said: 'aquele azul lá' });
});
