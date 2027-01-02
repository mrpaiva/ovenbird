import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkFlow } from '../src/run/flow.ts';
import { flow, person, script } from './world.ts';

/** Exige exatamente estas linhas, em qualquer ordem. */
function refuses(value: unknown, ...expected: RegExp[]): void {
  const errors = checkFlow(value);
  assert.equal(errors.length, expected.length, JSON.stringify(errors, null, 2));
  for (const pattern of expected) assert.ok(errors.some((e) => pattern.test(e)), `${pattern} em ${JSON.stringify(errors)}`);
}
const accepts = (value: unknown) => assert.deepEqual(checkFlow(value), []);

const DOOR_1 = JSON.parse(
  '{"version":1,"flow":"software-change","start":"plan","steps":{"plan":{"kind":"agent","role":"planner","next":{"planned":"implement"}},"implement":{"kind":"agent","role":"implementer","max_visits":3,"next":{"done":"prove","blocked":"plan","exhausted":"ask"}},"prove":{"kind":"script","command":["node","steps/prove.mjs"],"timeout_seconds":1800,"max_same_failure":2,"next":{"passed":"delivered","failed":"plan","repeated":"ask"}},"ask":{"kind":"person","question":"Como seguir?","next":{"continue":"plan","cancel":"cancelled"}}}}',
);
const loop = (exhausted: string) =>
  flow('implement', {
    implement: script('i', { done: 'prove', exhausted }, { max_visits: 3 }),
    prove: script('p', { passed: 'delivered', failed: 'implement' }),
    ask: person({ continue: 'implement', cancel: 'cancelled' }),
  });

test('9: ciclo com max_visits que esgota numa pessoa é válido', () => accepts(loop('ask')));

test('9: exhausted que volta para o ciclo é recusado, com os passos do ciclo', () => {
  // `ask` também fica solto, porque ninguém mais leva a ele.
  refuses(loop('prove'), /^passo implement: repetição sem limite em implement → prove → implement$/, /^passo ask: não pode ser alcançado/);
});

test('9: ciclo sem limite nenhum é recusado', () => {
  refuses(
    flow('deliver', {
      deliver: script('d', { done: 'delivered', base_changed: 'prove' }),
      prove: script('p', { passed: 'deliver' }),
    }),
    /repetição sem limite em deliver → prove → deliver$/,
  );
  refuses(flow('a', { a: script('a', { again: 'a', done: 'delivered' }) }), /repetição sem limite em a → a$/);
});

test('9: max_same_failure sozinho não limita o ciclo', () => {
  refuses(
    flow('a', {
      a: script('a', { done: 'delivered', failed: 'a', repeated: 'ask' }, { max_same_failure: 2 }),
      ask: person({ stop: 'cancelled' }),
    }),
    /repetição sem limite em a → a$/,
  );
});

test('9: dois passos limitados cujos exhausted se apontam são recusados', () => {
  refuses(
    flow('a', {
      a: script('a', { done: 'delivered', exhausted: 'b' }, { max_visits: 1 }),
      b: script('b', { done: 'delivered', exhausted: 'a' }, { max_visits: 1 }),
    }),
    /repetição sem limite em a → b → a$/,
  );
});

test('9: dois ciclos separados dão duas linhas', () => {
  refuses(
    flow('a', { a: script('a', { x: 'a', y: 'b' }), b: script('b', { x: 'b', y: 'delivered' }) }),
    /em a → a$/, /em b → b$/,
  );
});

test('9: ciclos que dividem um passo aparecem cada um na sua linha', () => {
  refuses(
    flow('a', { a: script('a', { x: 'b', y: 'c', z: 'delivered' }), b: script('b', { x: 'a' }), c: script('c', { x: 'a' }) }),
    /em a → b → a$/, /em a → c → a$/,
  );
});

test('10: cada defeito de caminho vira uma linha com o nome do passo', () => {
  const ok = script('x', { done: 'delivered' });
  refuses(flow('a', { a: ok, solto: ok }), /^passo solto: não pode ser alcançado a partir de a$/);
  refuses(flow('a', { a: script('a', { done: 'nada' }) }), /^passo a: next\.done leva a nada, que não existe$/);
  refuses(flow('a', { a: script('a', {}) }), /^passo a: next está vazio/);
  refuses(flow('a', { a: script('a', { done: 'delivered' }, { max_visits: 2 }) }), /^passo a: .*max_visits.*exhausted/);
  refuses(flow('a', { a: script('a', { done: 'delivered' }, { max_same_failure: 2 }) }), /^passo a: .*max_same_failure.*repeated/);
  refuses(flow('nada', { a: ok }), /^start: o passo nada não existe$/);
  refuses(
    flow('a', { a: person({ go: 'b' }), b: person({ back: 'a' }) }),
    /^passo a: nenhum caminho/, /^passo b: nenhum caminho/,
  );
});

test('10: vários defeitos no mesmo arquivo aparecem todos', () => {
  refuses(
    flow('a', { a: script('a', { done: 'nada', other: 'delivered' }), solto: script('s', {}) }),
    /^passo a: next\.done leva a nada/, /^passo solto: next está vazio/, /^passo solto: não pode ser alcançado/,
  );
});

test('11: campo desconhecido, version, limite e nome reservado são recusados pelo nome', () => {
  const steps = { a: script('a', { done: 'delivered' }) };
  refuses({ ...flow('a', steps), cor: 'azul' }, /campo desconhecido: cor/);
  refuses(flow('a', { a: script('a', { done: 'delivered' }, { retries: 2 }) }), /^passo a: campo desconhecido: retries/);
  refuses(flow('a', { a: { ...person({ ok: 'delivered' }), max_visits: 1 } }), /^passo a: campo desconhecido: max_visits/);
  refuses({ ...flow('a', steps), version: 2 }, /^version /);
  refuses({ ...flow('a', steps), version: '1' }, /^version /);
  const { version: _, ...noVersion } = flow('a', steps) as Record<string, unknown>;
  refuses(noVersion, /falta o campo version/);
  for (const bad of [0, -1, 1.5, '3', null]) {
    const next = { done: 'delivered', exhausted: 'delivered', repeated: 'delivered' };
    refuses(flow('a', { a: script('a', next, { max_visits: bad }) }), /^passo a: max_visits /);
    refuses(flow('a', { a: script('a', next, { max_same_failure: bad }) }), /^passo a: max_same_failure /);
    refuses(flow('a', { a: script('a', next, { timeout_seconds: bad }) }), /^passo a: timeout_seconds /);
  }
  refuses(flow('delivered', { delivered: script('a', { done: 'cancelled' }) }), /^passo delivered: .*reservado/);
  refuses(flow('cancelled', { cancelled: script('a', { done: 'delivered' }) }), /^passo cancelled: .*reservado/);
});

test('11: nomes que existem no protótipo dos objetos não passam por engano', () => {
  refuses(flow('a', { a: script('a', { done: 'constructor' }) }), /leva a constructor, que não existe/);
  refuses(flow('a', { a: script('a', { done: 'delivered' }, { toString: 1 }) }), /campo desconhecido: toString/);
  accepts(flow('constructor', { constructor: script('a', { valueOf: 'delivered' }) }));
});

test('11: formas erradas são recusadas sem derrubar o programa', () => {
  for (const value of [null, 1, 'x', [], {}, { version: 1, flow: 'x', start: 'a', steps: [] }]) assert.ok(checkFlow(value).length > 0);
  for (const step of [null, 1, [], {}, { kind: 'robô' }, { kind: 'script' }, { kind: 'script', command: [], next: [] }]) {
    assert.ok(checkFlow(flow('a', { a: step as object })).some((e) => e.startsWith('passo a: ')));
  }
});

test('12: o exemplo da spec, com planner e implementer, é válido', () => accepts(DOOR_1));

test('31: agent sem role, ou com modelo ou programa, é recusado com o passo e o campo', () => {
  const withPlan = (plan: object) => ({ ...DOOR_1, steps: { ...DOOR_1.steps, plan } });
  const next = { planned: 'implement' };
  accepts(withPlan({ kind: 'agent', role: 'planner', next }));
  refuses(withPlan({ kind: 'agent', next }), /^passo plan: falta o campo role$/);
  for (const field of ['model', 'command', 'program', 'effort']) {
    refuses(withPlan({ kind: 'agent', role: 'planner', [field]: 'x', next }), new RegExp(`^passo plan: campo desconhecido: ${field}`));
  }
});
