import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_DIFF_BYTES } from '../src/agent/agent.ts';
import { AgentWorld, EDIT, type Script } from './agents.ts';

const DONE = `${EDIT} answer('done');`;
const edit = (text: string): string => `fs.writeFileSync('src/color.ts', ${JSON.stringify(text)}); answer('done');`;
const finished = (world: AgentWorld, id: string, step: string): any[] =>
  world.events(id).filter((event) => event.type === 'step_finished' && event.step === step);

for (const [name, scripts, step] of [
  ['product_question do planejador', { planner: [`answer('product_question', { summary: 'azul ou verde?' });`, 'plan();'] }, 'plan'],
  ['contradiction do implementador', { implementer: [`answer('contradiction', { summary: 'azul ou verde?' });`, DONE] }, 'implement'],
] as [string, Script, string][]) {
  test(`A19: ${name} vira pergunta com a dúvida no status, e a resposta chega aos passos seguintes`, async (t) => {
    const world = new AgentWorld(t, { script: scripts });
    const id = await world.approved();
    const status = await world.settled(id);
    assert.deepEqual([status.state, status.step, status.previous.step, status.previous.summary], ['waiting', 'ask', step, 'azul ou verde?']);
    assert.match(world.cli('status', id).out, new RegExp(`passo anterior: ${step} \\(\\w+\\): azul ou verde\\?`));
    world.cli('answer', id, 'continue', 'verde');
    assert.equal((await world.settled(id)).state, 'delivered');
    for (const role of ['planner', 'implementer'] as const) assert.match(world.calls(id, role).at(-1)!.prompt, /- em ask: continue, com o texto: verde/);
    assert.match(world.calls(id, 'planner').at(-1)!.prompt, /```dado\nO passo \w+ respondeu \w+\.\n\nazul ou verde\?\n\nO que já foi tentado:\n- procurei no projeto\n```\n\nDepois disso, a pessoa respondeu:\n\n```dado\n- em ask: continue/);
  });
}

test('A20, A21: depois da falha, o planejador recebe plano, resultado, respostas e diferença, e o implementador só a revisão nova', async (t) => {
  const world = new AgentWorld(t, {
    script: {
      planner: [`plan({ reason: 'primeiro', steps: ['passo da revisão um'] });`, `plan({ reason: 'a prova falhou', steps: ['passo da revisão dois'] });`, `plan({ reason: 'a pessoa pediu', steps: ['passo da revisão três'] });`],
      implementer: [edit('tentativa 1\n'), edit('tentativa 2\n'), `if (fs.readFileSync('src/color.ts', 'utf8') !== 'tentativa 2\\n') process.exit(9); ${edit('tentativa 3\n')}`],
    },
    scripts: { prove: `reply(input.answers.some(({ verdict }) => verdict === 'continue') ? { verdict: 'passed' } : { verdict: 'failed', failure: 'case-1', summary: 'a cor saiu #000' });` },
  });
  const id = await world.approved();
  assert.equal((await world.settled(id)).step, 'ask');
  world.cli('answer', id, 'continue', 'tente de novo');
  assert.equal((await world.settled(id)).state, 'delivered');
  assert.deepEqual(finished(world, id, 'plan').map(({ data }) => [data.plan.revision, data.plan.reason]), [[1, 'primeiro'], [2, 'a prova falhou'], [3, 'a pessoa pediu']]);

  const [first, second, third] = world.calls(id, 'planner').map(({ prompt }) => prompt);
  assert.ok(!/Plano anterior|O que aconteceu|O que já mudou/.test(first!));
  assert.match(second!, /# Plano anterior, a revisar\n\n```dado\nRevisão 1: primeiro[^]*passo da revisão um/);
  assert.match(second!, /O passo prove respondeu failed, com a falha case-1\.\n\na cor saiu #000\n```/);
  assert.match(second!, /# O que já mudou na pasta de trabalho[^]*\+tentativa 1/);
  assert.match(third!, /Revisão 2: a prova falhou/);
  assert.ok(!third!.includes('passo da revisão um'));
  // A segunda falha igual chamou a pessoa: o planejador recebe a falha de prove, e não a resposta no lugar dela.
  assert.match(third!, /O passo prove respondeu failed, com a falha case-1\.[^]*Depois disso, a pessoa respondeu:\n\n```dado\n- em ask: continue, com o texto: tente de novo/);
  assert.match(third!, /\+tentativa 2/);

  const works = world.calls(id, 'implementer').map(({ prompt }) => prompt);
  assert.deepEqual(works.map((prompt) => prompt.match(/passo da revisão \S+/g)), [['passo da revisão um'], ['passo da revisão dois'], ['passo da revisão três']]);
});

test('A20: diferença de até 100 KiB vai inteira; maior, vai a lista de arquivos com o tamanho de cada mudança', async (t) => {
  assert.equal(MAX_DIFF_BYTES, 102400);
  const world = new AgentWorld(t, {
    script: {
      planner: ['plan();', `plan({ reason: 'x' });`, `answer('product_question');`],
      implementer: [`fs.writeFileSync('grande.txt', 'linha\\n'.repeat(1000)); answer('blocked');`, `fs.writeFileSync('grande.txt', 'linha\\n'.repeat(20000)); answer('blocked');`],
    },
  });
  const id = await world.approved();
  await world.settled(id);
  const [, whole, cut] = world.calls(id, 'planner').map(({ prompt }) => prompt);
  assert.equal(whole!.match(/^\+linha$/gm)!.length, 1000);
  assert.match(cut!, /# O que já mudou na pasta de trabalho\n\nA mudança é grande demais para vir inteira\. [^\n]*\n\n```dado\n[^`]*grande\.txt \| 20000 \+/);
  assert.equal(cut!.match(/^\+linha$/gm), null);
});

test('A20: diferença de exatamente 100 KiB vai inteira; com um byte a mais, não', async (t) => {
  const head = 'diff --git a/g.txt b/g.txt\nnew file mode 100644\nindex 0000000..1234567\n--- /dev/null\n+++ b/g.txt\n@@ -0,0 +1 @@\n+';
  const size = 102400 - head.length - 1;
  const write = (length: number): string => `fs.writeFileSync('g.txt', 'x'.repeat(${length}) + '\\n'); answer('blocked');`;
  const world = new AgentWorld(t, {
    script: { planner: ['plan();', `plan({ reason: 'x' });`, `answer('product_question');`], implementer: [write(size), write(size + 1)] },
  });
  const id = await world.approved();
  await world.settled(id);
  const [, exact, over] = world.calls(id, 'planner').map(({ prompt }) => prompt);
  assert.equal(exact!.match(/^\+(x+)$/m)?.[1]?.length, size);
  assert.match(over!, /A mudança é grande demais para vir inteira/);
  assert.equal(over!.match(/^\+x+$/m), null);
});

test('A21: plano revisado sem reason é invalid_verdict', async (t) => {
  const world = new AgentWorld(t, { script: { planner: ['plan();', `plan({ reason: ' ' });`], implementer: [`answer('blocked', { failure: 'sem-saida', summary: 'não deu' });`] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason, status.step], ['failed', 'invalid_verdict', 'plan']);
  assert.match(status.detail, /reason/);
  assert.match(world.calls(id, 'planner')[1]!.prompt, /O passo implement respondeu blocked, com a falha sem-saida\.\n\nnão deu\n\nO que já foi tentado:\n- procurei no projeto\n```/);
});

for (const [name, body] of [
  ['não mudou nada', `answer('done', { summary: 'pronto' });`],
  ['só mudou um arquivo que o git ignora', `fs.writeFileSync('x.tmp', ''); answer('done', { summary: 'pronto' });`],
  ['reescreveu o mesmo texto', `fs.writeFileSync('src/color.ts', fs.readFileSync('src/color.ts')); answer('done', { summary: 'pronto' });`],
] as const) {
  test(`A22: done de quem ${name} vira no_change`, async (t) => {
    const world = new AgentWorld(t, { script: { implementer: [body, DONE], planner: ['plan();', `plan({ reason: 'x' });`] } });
    const id = await world.approved();
    assert.equal((await world.settled(id)).state, 'delivered');
    assert.deepEqual(finished(world, id, 'implement').map(({ verdict }) => verdict), ['no_change', 'done']);
    assert.match(finished(world, id, 'implement')[0].summary, /^pronto/);
  });
}

test('A22: o que vale é a mudança desta visita, e não a de uma tentativa anterior', async (t) => {
  const world = new AgentWorld(t, {
    script: { planner: ['plan();', `plan({ reason: 'x' });`, `answer('product_question');`], implementer: [DONE, `answer('done');`] },
    scripts: { prove: `reply({ verdict: 'failed', failure: 'case-1' });` },
  });
  const id = await world.approved();
  await world.settled(id);
  assert.deepEqual(finished(world, id, 'implement').map(({ verdict }) => verdict), ['done', 'no_change']);
});

for (const [name, body, reason, detail] of [
  ['no_change vindo do agente', `answer('no_change');`, 'invalid_verdict', /no_change.*done, contradiction, blocked/],
  ['veredito de outro papel', `answer('planned');`, 'invalid_verdict', /planned/],
  ['resposta sem veredito', `end({ result: 'terminei!' });`, 'invalid_verdict', /terminei!/],
  ['respostas fora do formato', `end({ subtype: 'error_max_structured_output_retries', is_error: true });`, 'invalid_verdict', /formato/],
  ['saída 0 sem resultado', `console.error('o disco sumiu');`, 'agent_broken', /sem resultado: o disco sumiu/],
  ['saída com erro', `process.exit(4);`, 'agent_broken', /saiu com 4/],
  ['login vencido', `end({ is_error: true, api_error_status: 401, result: 'login vencido' }); process.exit(1);`, 'agent_broken', /login vencido/],
] as const) {
  test(`A23: ${name} é ${reason}, e o status traz a mensagem`, async (t) => {
    const world = new AgentWorld(t, { script: { implementer: [body] } });
    const id = await world.approved();
    const status = await world.settled(id);
    assert.deepEqual([status.state, status.reason, status.step], ['failed', reason, 'implement']);
    assert.match(status.detail, detail);
  });
}

test('A24: modelo trocado pelo programa encerra o passo; os que responderam ficam em usage.models', async (t) => {
  const world = new AgentWorld(t, { script: { planner: ['speak("oi"); plan();'], implementer: [`speak('oi', 'forte'); await sleep(60000);`] } });
  const id = await world.approved();
  const status = await world.settled(id);
  assert.deepEqual([status.state, status.reason], ['failed', 'agent_broken']);
  assert.match(status.detail, /trocou de modelo, para forte/);
  assert.deepEqual(finished(world, id, 'plan')[0].usage.models, ['forte']);
});
