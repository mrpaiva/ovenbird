import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { checkFlow } from '../src/run/flow.ts';
import { agent, type Options, RUNTIME } from './agents.ts';
import { freight, proofSteps, ProofWorld } from './proofs.ts';
import { caseText } from './tickets.ts';
import { flow, person, script } from './world.ts';

const errors = (extra: Record<string, object>, drop: string[] = []): string[] => {
  const steps = Object.fromEntries(Object.entries(proofSteps(extra)).filter(([name]) => !drop.includes(name)));
  return checkFlow(flow('approve', steps));
};
const next = (name: string, more: Record<string, string>, extra: object = {}): Record<string, object> => {
  const step = proofSteps()[name] as { next: Record<string, string> };
  return { [name]: { ...step, ...extra, next: { ...step.next, ...more } } };
};

test('P6: o fluxo da spec e o dos testes são aceitos', () => {
  assert.deepEqual(errors({}), []);
  const plan = fs.readFileSync(path.join(import.meta.dirname, '..', '.specs/features/prova/plan.md'), 'utf8');
  assert.deepEqual(checkFlow(JSON.parse(/```json\n([^]*?)```/.exec(plan)![1]!)), []);
});

const refusals: [string, string[], string[]][] = [
  ['dois testadores', errors({ other: agent('tester', { proof_ready: 'prove_old', product_question: 'ask_tester', exhausted: 'ask_proof' }, { max_visits: 1 }), ...next('ask_work', { x: 'other' }) }),
    ['passo other: só pode haver um passo com o papel tester, e já existe write_proof']],
  ['sem a prova no código antigo', errors({ ...next('write_proof', { proof_ready: 'plan' }), ...next('ask_proof', { recheck: 'write_proof' }) }, ['prove_old']), ['o fluxo tem prova, mas falta o passo com "prove": "old"']],
  ['prove com comando e isolated', errors(next('prove', {}, { command: ['x'], isolated: true })),
    ['passo prove: um passo com prove não aceita command: quem roda a prova é o Ovenbird', 'passo prove: um passo com prove não aceita isolated: quem roda a prova é o Ovenbird']],
  ['prove com outro valor', errors(next('prove', {}, { prove: 'novo' })), ['passo prove: prove só pode ser "old" ou "new"', 'o fluxo tem prova, mas falta o passo com "prove": "new"']],
  ['accepts com outro valor', errors(next('ask_unproven', {}, { accepts: 'tudo' })), ['passo ask_unproven: accepts só pode ser "unproven" ou "old_base"']],
  ['proof_ready pula o código antigo', errors(next('write_proof', { proof_ready: 'plan' })).slice(0, 3),
    ['passo write_proof: next.proof_ready precisa levar a prove_old, que roda a prova no código antigo', 'passo implement: é alcançado sem passar por ready nem ready_changed de prove_old', 'passo prove: é alcançado sem passar por ready nem ready_changed de prove_old']],
  ['prova quebrada leva a quem implementa', errors(next('prove_old', { broken_proof: 'plan' })),
    ['passo implement: é alcançado sem passar por ready nem ready_changed de prove_old', 'passo prove: é alcançado sem passar por ready nem ready_changed de prove_old']],
  ['ask_work entrega', errors(next('ask_work', { continue: 'delivered' })),
    ['passo approve: chega a delivered sem passar por passed de prove nem por accept', 'passo implement: chega a delivered sem passar de novo por passed de prove nem por accept']],
  ['outro implementador depois da prova', errors({ ...next('prove', { passed: 'polish' }), polish: agent('implementer', { done: 'review', contradiction: 'ask_work', blocked: 'plan', no_change: 'review', exhausted: 'ask_work' }, { max_visits: 1 }) }),
    ['passo polish: chega a delivered sem passar de novo por passed de prove nem por accept']],
  ['falha que pode ser aceita', errors(next('prove', { failed: 'ask_unproven' })), ['passo prove: next.failed não pode levar a ask_unproven: só o que ficou sem prova em prove pode ser aceito']],
  ['falha repetida que pode ser aceita', errors(next('prove', { repeated: 'ask_unproven' })), ['passo prove: next.repeated não pode levar a ask_unproven: só o que ficou sem prova em prove pode ser aceito']],
  ['passo que aceita sem accept', errors({ ask_unproven: { ...person({ recheck: 'prove', fix: 'plan', cancel: 'cancelled' }), accepts: 'unproven' } }), ['passo ask_unproven: falta o destino de accept em next']],
];
for (const [name, given, expected] of refusals) test(`P6: ${name} é recusado, com o passo`, () => assert.deepEqual(given, expected));

test('P6: um fluxo sem prova não muda', () => {
  assert.deepEqual(checkFlow(flow('a', { a: script('a', { done: 'delivered' }) })), []);
});

function refused(options: Options, text = freight()): (t: Parameters<typeof check>[0]) => string {
  return (t) => check(t, options, text);
}

function check(t: ConstructorParameters<typeof ProofWorld>[0], options: Options, text: string): string {
  const world = new ProofWorld(t, options, text);
  const { code, err } = world.cli('run', 'project.json', 'ticket.md');
  assert.equal(code, 1);
  assert.equal(fs.existsSync(world.path('.local')), false, 'não pode criar nada');
  assert.equal(world.cli('check', 'project.json', 'ticket.md').err, err, 'check diz o mesmo');
  return err;
}

const { ready_changed: _, ...withoutChanged } = (proofSteps().prove_old as { next: Record<string, string> }).next;
const names = '- somaTudo: função nova';
const must = (extra: object = {}): string => caseText('case-1', { old_code: 'fails', level: 'api', ...extra });
const other = caseText('case-2', { criterion: '2', level: 'api' });

for (const [name, run, reason] of [
  ['lado sem um destino', refused({ steps: proofSteps({ prove_old: { kind: 'script', prove: 'old', next: withoutChanged } }) }), /^passo prove_old: falta o destino de ready_changed em next, que o passo com "prove": "old" pode responder\n$/],
  ['lado com destino que sobra', refused({ steps: proofSteps(next('prove', { ready: 'plan' })) }), /^passo prove: next\.ready não é um veredito do passo com "prove": "new"\n$/],
  ['testador com destino que sobra', refused({ steps: proofSteps(next('write_proof', { done: 'ask_tester' })) }), /passo write_proof: next\.done não é um veredito do papel tester/],
  ['projeto sem checks', refused({ project: { checks: undefined } }), /^projeto: falta o campo checks/],
  ['checks repetido', refused({ project: { checks: [{ name: 'a', command: ['node'] }, { name: 'a', command: ['node'] }] } }), /^projeto: checks: a: já existe outro item com esse nome\n$/],
  ['checks sem comando', refused({ project: { checks: [{ name: 'a' }] } }), /^projeto: checks: a: falta o campo command\n$/],
  ['checks que não é lista', refused({ project: { checks: {} } }), /^projeto: checks precisa ser uma lista\n$/],
  ['programa que não existe na caixa', refused({ project: { checks: [{ name: 'a', command: ['nada-disso'] }, { name: 'b', command: ['./nada.sh'] }, { name: 'c', command: ['node'] }, { name: 'd', command: ['src/total.mjs'] }, { name: 'e', command: ['/usr/bin/env'] }] } }),
    /^projeto: checks: a: o programa nada-disso não existe na caixa dos comandos[^\n]*\nprojeto: checks: b: o programa \.\/nada\.sh não existe na caixa[^\n]*\n$/],
  ['revisor sem dizer se roda', refused({ project: { review: undefined } }), /^passo review: falta dizer no projeto se o revisor roda: "review": true ou false\n$/],
  ['revisor ligado sem modelo', refused({ project: { review: true }, runtime: { ...RUNTIME, roles: { ...RUNTIME.roles, tester: RUNTIME.roles.planner } } }), /^RuntimePlan: roles: falta o papel reviewer, que o fluxo usa\n$/],
  ['.ovenbird no commit de partida', refused({ files: { '.ovenbird/a': 'x' } }), /^projeto: o commit de partida já tem \.ovenbird/],
  ['readonly no lugar da prova', refused({ project: { readonly: { '.ovenbird': 'repo' } } }), /^projeto: readonly: \.ovenbird fica em \.ovenbird/],
] as const) {
  test(`P7: ${name} é recusado antes de criar a execução`, (t) => assert.match(run(t), reason));
}

test('P7: checks num fluxo sem prova seria ignorado, e por isso é recusado', (t) => {
  const steps = { approve: { ...(proofSteps().approve as object), next: { approved: 'build', cancel: 'cancelled' } }, build: { ...script('build', { done: 'delivered' }), isolated: true } };
  assert.match(check(t, { steps }, freight()), /^projeto: checks só vale num fluxo com prova/);
});

for (const [name, text, reason] of [
  ['um nome que ainda não existe', freight({ cases: `${must({ uses: 'somaTudo' })}\n${other}`, names }), /^ticket: case-1: precisa falhar no código antigo, mas depende de somaTudo, que ainda não existe nele; use algo que já existe, ou tire old_code: fails se este caso não mostra o defeito\n$/],
  ['só casos de tela', freight({ cases: `${must({ level: 'screen' })}\n${other}`, names: '' }), /^ticket: nenhum caso mostra o defeito no código antigo: case-1 são de tela, e ainda não há quem os execute\n$/],
] as const) {
  test(`P8: ${name} é recusado no run e no check`, (t) => assert.match(check(t, {}, text), reason));
}

test('P8: nome que já existe no código serve, a resposta que muda o ticket confere o mesmo, e um caso sem old_code pode usar nome novo', async (t) => {
  const good = freight({ cases: `${must({ uses: 'frete' })}\n${caseText('case-2', { criterion: '2', level: 'api', uses: 'somaTudo' })}`, names: `${names}\n- frete: a função do frete` });
  const world = new ProofWorld(t, {}, good);
  const id = world.run();
  await world.settled(id);
  fs.writeFileSync(world.path('ticket.md'), good.replace('uses: frete', 'uses: somaTudo'));
  const { code, err } = world.cli('answer', id, 'change_ticket');
  assert.equal(code, 1);
  assert.match(err, /^ticket: case-1: precisa falhar no código antigo, mas depende de somaTudo/);
});

test('P9: na aprovação, o status avisa que um caso de tela não tem quem o execute', async (t) => {
  const world = new ProofWorld(t, {}, freight({ cases: `${must()}\n${caseText('case-2', { criterion: '2', level: 'screen' })}`, names: '' }));
  const id = world.run();
  await world.settled(id);
  const warning = 'aviso: case-2 é de tela, e ainda não há quem o execute: no fim, a execução vai perguntar se você o aceita sem prova';
  assert.ok(world.lines(id).includes(warning), world.lines(id).join('\n'));
  assert.ok(!world.lines(id).some((line) => line.includes('case-1 é de tela')));
  world.approve(id);
  await world.settled(id);
  assert.ok(!world.lines(id).includes(warning));
});
