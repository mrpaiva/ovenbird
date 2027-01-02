import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Flow } from '../src/run/flow.ts';
import { reasonToNotify } from '../src/conductor/notice.ts';
import type { RunState } from '../src/run/state.ts';
import { run, single } from './reviews.ts';
import { flow, person, script, World } from './world.ts';

const NOTIFY = path.join(import.meta.dirname, '..', 'src', 'system', 'notify.ts');
const ENDING = '; veja com ovenbird pending';

const askFlow = (question: string): Flow => flow('build', {
  build: script('build', { done: 'delivered', stop: 'ask' }),
  ask: person({ continue: 'build', cancel: 'cancelled' }, question),
}) as Flow;

const IMPLEMENT = flow('implement', {
  implement: script('implement', { done: 'delivered', stop: 'cancelled' }),
}) as Flow;

const STARTED = { type: 'step_started' as const, step: 'build', visit: 1, interrupted: false };
const STOPPED = { type: 'step_finished' as const, step: 'build', verdict: 'stop' };
const STARTED_I = { type: 'step_started' as const, step: 'implement', visit: 1, interrupted: false };

/** Uma execução esperando a resposta da pergunta `question`, no passo `ask`. */
const asked = (question: string, project = 'loja'): RunState => run('aaaaaa', askFlow(question), 1, [
  STARTED,
  STOPPED,
  { type: 'asked', step: 'ask', question, options: ['continue', 'cancel'] },
], project).state;

/** Uma entrega do projeto `project`, sem branch, no fluxo de um passo só. */
const delivered = (project: string): RunState => run('dddddd', single, 1, [
  STARTED,
  { type: 'step_finished', step: 'build', verdict: 'done' },
  { type: 'ended', state: 'delivered' },
], project).state;

/** O aviso que chega ao `notify-send` para o motivo `reason`, numa pasta nova. */
function shown(t: TestContext, reason: string): string {
  const world = new World(t);
  const code = `import(${JSON.stringify(NOTIFY)}).then(({ notify }) => notify('t', process.argv[1]))`;
  const result = spawnSync(process.execPath, ['-e', code, reason], { env: world.env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return world.notices().at(-1)!.at(-1)!;
}

test('issue 70, critério 1: a pergunta acaba em `; veja com ovenbird pending`', () => {
  assert.equal(reasonToNotify(askFlow('Tento de novo?'), asked('Tento de novo?')), 'espera sua resposta: Tento de novo?; veja com ovenbird pending');
});

test('issue 70, critério 1: um limite e uma falha acabam no mesmo final', () => {
  const paused = run('bbbbbb', IMPLEMENT, 1, [STARTED_I, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x' }]).state;
  assert.equal(reasonToNotify(IMPLEMENT, paused), 'parou no passo implement (cost_limit): x; veja com ovenbird pending');
  const failed = run('cccccc', IMPLEMENT, 1, [STARTED_I, { type: 'failed', step: 'implement', reason: 'exit', detail: 'x' }]).state;
  assert.equal(reasonToNotify(IMPLEMENT, failed), 'parou no passo implement (exit): x; veja com ovenbird pending');
});

test('issue 70, critério 1: checks que já falham dizem a contagem e acabam no final', () => {
  const two = run('eeeeee', IMPLEMENT, 1, [STARTED_I, { type: 'failed', step: 'implement', reason: 'checks_failing', detail: 'um teste caiu\nveja os logs' }]).state;
  assert.equal(reasonToNotify(IMPLEMENT, two), 'parou no passo implement (checks_failing): 1 item de checks já falha no código antigo; veja com ovenbird pending');
  const three = run('ffffff', IMPLEMENT, 1, [STARTED_I, { type: 'failed', step: 'implement', reason: 'checks_failing', detail: 'um teste caiu\noutro caiu\nveja os logs' }]).state;
  assert.equal(reasonToNotify(IMPLEMENT, three), 'parou no passo implement (checks_failing): 2 itens de checks já falham no código antigo; veja com ovenbird pending');
});

test('issue 70, critério 1: a entrega acaba no final, com a branch quando há uma', () => {
  assert.equal(reasonToNotify(single, delivered('loja')), 'terminou (delivered); veja com ovenbird pending');
  const withBranch = { ...delivered('loja'), delivery: { branch: 'fix/frete-k5gfns' } as NonNullable<RunState['delivery']> };
  assert.equal(reasonToNotify(single, withBranch), 'terminou (delivered): fix/frete-k5gfns; veja com ovenbird pending');
});

test('issue 70, critério 2: a pergunta de 251, 252, 253 e 600 letras sai com 299, 300, 300 e 300, e acaba no final', (t) => {
  const bodies = [251, 252, 253, 600].map((n) => shown(t, `espera sua resposta: ${'a'.repeat(n)}${ENDING}`));
  assert.deepEqual(bodies.map((body) => [body.length, body.endsWith(`a${ENDING}`)]), [[299, true], [300, true], [300, true], [300, true]]);
});

test('issue 70, critério 2: o corte é antes de escapar `&`', (t) => {
  assert.equal(shown(t, `espera sua resposta: ${'&'.repeat(600)}${ENDING}`), `espera sua resposta: ${'&amp;'.repeat(252)}${ENDING}`);
});

test('issue 70, critério 2: um aviso sem o final também é cortado em 300, no meio', (t) => {
  const inside = `precisa de você: ${'a'.repeat(300 - 'precisa de você: '.length)}`;
  assert.equal(shown(t, inside), inside);
  assert.equal(shown(t, `${inside}a`), `precisa de você: ${'a'.repeat(182)}…${'a'.repeat(100)}`);
});

test('issue 70, critério 2: um aviso longo sem o final guarda o comando do fim', (t) => {
  const start = 'precisa de você: a entrega de aaaaaa está pronta em ';
  const command = '; se a release/2027.01 daqui já a tem: ovenbird resume k5gfns --now';
  const body = shown(t, `${start}${'b'.repeat(300)}${command}`);
  assert.equal(body.length, 300);
  assert.ok(body.startsWith(start) && body.endsWith(command), body);
});

test('issue 70, critério 2: uma pergunta com quebra de linha perde a sobra antes do final', (t) => {
  assert.equal(shown(t, `espera sua resposta: Aprova?\n${ENDING}`), `espera sua resposta: Aprova?${ENDING}`);
});

test('issue 70, critério 3: a entrega de projeto de exemplo fica sem o final, e a de projeto real leva', () => {
  assert.equal(reasonToNotify(single, delivered('demo')), 'terminou (delivered)');
  assert.equal(reasonToNotify(single, delivered('exemplo-frete')), 'terminou (delivered)');
  assert.equal(reasonToNotify(single, delivered('loja-exemplo')), 'terminou (delivered); veja com ovenbird pending');
});

test('issue 70, critério 3: em projeto de exemplo, a pergunta, o limite e a falha levam o final', () => {
  assert.equal(reasonToNotify(askFlow('Tento de novo?'), asked('Tento de novo?', 'demo')), 'espera sua resposta: Tento de novo?; veja com ovenbird pending');
  const paused = run('bbbbbb', IMPLEMENT, 1, [STARTED_I, { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'x' }], 'demo').state;
  assert.equal(reasonToNotify(IMPLEMENT, paused), 'parou no passo implement (cost_limit): x; veja com ovenbird pending');
  const failed = run('cccccc', IMPLEMENT, 1, [STARTED_I, { type: 'failed', step: 'implement', reason: 'exit', detail: 'x' }], 'demo').state;
  assert.equal(reasonToNotify(IMPLEMENT, failed), 'parou no passo implement (exit): x; veja com ovenbird pending');
});

test('issue 70, critério 3: `precisa de você` continua sem o final', (t) => {
  assert.equal(shown(t, 'precisa de você: junte a branch'), 'precisa de você: junte a branch');
});

test('issue 70, critério 3: o que não avisa continua sem aviso', () => {
  const running = run('aaaaaa', IMPLEMENT, 1, [STARTED_I]).state;
  assert.equal(reasonToNotify(IMPLEMENT, running), undefined);
  const cancelled = run('bbbbbb', IMPLEMENT, 1, [{ type: 'ended', state: 'cancelled' }]).state;
  assert.equal(reasonToNotify(IMPLEMENT, cancelled), undefined);
  const awaiting = { ...running, status: 'waiting', reason: 'dependency' } as RunState;
  assert.equal(reasonToNotify(IMPLEMENT, awaiting), undefined);
  const abandoned = { ...delivered('loja'), abandoned: true } as RunState;
  assert.equal(reasonToNotify(single, abandoned), undefined);
});
