import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { readTicket } from '../src/ticket/ticket.ts';
import { CHANGES, CHECK, deliverySteps, DeliveryWorld, promise, promised, TITLE } from './deliveries.ts';
import { freight, proofSteps, ProofWorld } from './proofs.ts';
import { NO_RULES } from './tickets.ts';

const HIDDEN = [{ path: '/srv/loja', what: 'a pasta do repositório' }, { path: '/home/ana', what: 'a sua pasta pessoal' }];
/** Os erros da seção, sem o número da linha, que é conferido à parte. */
const problems = (delivery: string): string[] => readTicket(freight({ delivery }), HIDDEN).promiseErrors.map((line) => line.replace(/^linha \d+: /, ''));

test('D8: a seção inteira é lida, com as linhas que continuam um campo', () => {
  assert.deepEqual(readTicket(promised(), HIDDEN).promise, { title: TITLE, changes: CHANGES, check: CHECK });
  assert.deepEqual(readTicket(promised(), HIDDEN).promiseErrors, []);
  assert.match(readTicket(freight({ delivery: promise({ check: 'veja:\n<details>\n<summary>passos</summary>\na' }) })).promiseErrors.join('\n'), /check abre um <details> e não o fecha/);
  assert.match(readTicket(freight({ delivery: promise({ check: 'rode:\n\n    - ```sh\n      a\n    ```' }) })).promiseErrors.join('\n'), /check abre um bloco de código e não o fecha/);
  assert.deepEqual(readTicket(freight({ delivery: promise({ title: 'Fecha o <details> do resumo' }) })).promiseErrors, []);
  assert.deepEqual(readTicket(freight({ delivery: promise({ check: '1. rode\n   ```\n   npm start\n    ```\n2. veja' }) })).promiseErrors, []);
  assert.match(readTicket(freight({ delivery: promise({ check: 'rode:\n\n    ```\n    npm start' }) })).promiseErrors.join('\n'), /check abre um bloco de código e não o fecha/);
  const code = promise({ check: 'rode:\n\n```\n# comentário\nnpm start\n```' });
  assert.equal(readTicket(freight({ delivery: code })).promise.check, 'rode:\n\n```\n# comentário\nnpm start\n```');
  assert.deepEqual(readTicket(freight({ delivery: code })).promiseErrors, []);
});

for (const [name, delivery, expected] of [
  ['falta um campo', promise({ check: undefined }), ['## Delivery: falta o campo check']],
  ['campo repetido', `${promise()}\n- title: outro`, ['## Delivery: o campo title aparece duas vezes: - title: outro']],
  ['campo vazio', promise({ changes: '' }), ['## Delivery: o campo changes está vazio']],
  ['campo desconhecido', `${promise()}\n- risk: baixo\n  mesmo`, ['## Delivery: campo desconhecido risk: - risk: baixo']],
  ['title em duas linhas', promise({ title: 'um\ndois' }), ['## Delivery: title precisa caber numa linha']],
  ['title com 101 letras', promise({ title: 'é'.repeat(101) }), ['## Delivery: title passa de 100 letras']],
  ['changes com 1001 letras', promise({ changes: 'é'.repeat(1001) }), ['## Delivery: changes passa de 1000 letras']],
  ['check com 2001 letras', promise({ check: 'é'.repeat(2001) }), ['## Delivery: check passa de 2000 letras']],
  ['linha solta', `${promise()}\ntexto`, ['## Delivery: não é "- <campo>: <valor>" nem a continuação de um campo, que vem recuada: texto']],
  ['título dentro da seção', `### Notas\n${promise()}`, ['## Delivery: não é "- <campo>: <valor>" nem a continuação de um campo, que vem recuada: ### Notas']],
  ['campo recuado', promise({ changes: 'x\n- check: y', check: undefined }), ['## Delivery: um campo não pode vir recuado:   - check: y', '## Delivery: falta o campo check']],
  ['termo que não dá para observar', promise({ check: 'veja se funciona corretamente', changes: 'aparece como esperado' }), [
    '## Delivery: changes diz "como esperado", que não dá para observar; diga o que aparece', '## Delivery: check diz "corretamente", que não dá para observar; diga o que aparece',
  ]],
  ['uma pasta da máquina', promise({ title: 'Conserta /srv/loja', check: 'rode `/home/ana/bin/x`' }), [
    '## Delivery: title traz a pasta do repositório, e este texto pode ser publicado; use um caminho a partir do projeto: /srv/loja',
    '## Delivery: check traz a sua pasta pessoal, e este texto pode ser publicado; use um caminho a partir do projeto: /home/ana',
  ]],
] as const) {
  test(`D8: ${name}: ${expected.length} erro(s), cada um com a linha`, () => {
    assert.deepEqual(problems(delivery), expected.map((line) => line.replace(':   -', ': -')));
    for (const line of readTicket(freight({ delivery }), HIDDEN).promiseErrors) assert.match(line, /^linha \d+: /);
  });
}

test('D8: no limite exato, o campo é aceito, e uma pasta parecida não é a da pessoa', () => {
  assert.deepEqual(problems(promise({ title: 'é'.repeat(100), changes: 'é'.repeat(1000), check: 'é'.repeat(2000) })), []);
  assert.deepEqual(problems(promise({ check: 'veja /home/ana2, /srv/loja-nova e /mnt/srv/loja' })), []);
});

test('D8: o erro aponta a linha do campo', () => {
  const text = freight({ delivery: promise({ check: 'corretamente' }) });
  const at = text.split('\n').findIndex((line) => line.startsWith('- check:')) + 1;
  assert.match(readTicket(text).promiseErrors[0]!, new RegExp(`^linha ${at}: `));
});

test('D8: num fluxo com deliver, check, run e a resposta que muda o ticket recusam a seção incompleta', async (t) => {
  const world = new DeliveryWorld(t);
  const id = world.run();
  await world.settled(id);
  fs.writeFileSync(world.path('ticket.md'), freight());
  const missing = 'ticket: falta a seção ## Delivery, com "- title: ...", "- changes: ...", "- check: ...": é o que vai na branch e no PR';
  for (const args of [['check', 'project.json', 'ticket.md'], ['run', 'project.json', 'ticket.md'], ['answer', id, 'change_ticket']]) {
    const { code, err } = world.cli(...args);
    assert.deepEqual([code, err.split('\n')[0]], [1, missing], args[0]);
  }
  fs.writeFileSync(world.path('ticket.md'), freight({ delivery: promise({ check: `rode ${world.path('repo')}/x` }) }));
  assert.match(world.cli('check', 'project.json', 'ticket.md').err, /check traz a pasta do repositório/);
});

test('D8: num fluxo sem deliver, a seção é texto livre', async (t) => {
  const world = new ProofWorld(t, { steps: proofSteps() }, freight({ delivery: 'qualquer coisa\n- risk: x' }));
  assert.equal(world.cli('check', 'project.json', 'ticket.md').out, `${NO_RULES}válido\n`);
  const id = world.run();
  const status = await world.settled(id);
  assert.equal(status.ticket.delivery, undefined);
  assert.equal(world.lines(id).some((line) => line.startsWith('o que você vai receber')), false);
});

test('D9: na aprovação, o status mostra a promessa antes dos critérios', async (t) => {
  const world = new DeliveryWorld(t, { steps: deliverySteps() });
  const id = world.run();
  assert.deepEqual((await world.settled(id)).ticket.delivery, { title: TITLE, changes: CHANGES, check: CHECK });
  const lines = world.lines(id);
  const at = lines.indexOf(`o que você vai receber: ${TITLE}`);
  assert.deepEqual(lines.slice(at + 1, at + 4), [
    `o que muda para quem usa: ${CHANGES}`, 'como conferir à mão: abra o carrinho com R$ 100, e o frete aparece como `R$ 0,00`.', '  1. Repita com R$ 99,99: continua `R$ 15,00`.',
  ]);
  assert.ok(at > 0 && at < lines.findIndex((line) => line.startsWith('critério 1:')));
});
