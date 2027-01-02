import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { checkFlow } from '../src/run/flow.ts';
import { readTicket } from '../src/ticket/ticket.ts';
import { approval, approvedFlow, approvedScripts, caseText, commit, ticket } from './tickets.ts';
import { flow, person, script, World } from './world.ts';

const errorsOf = (parts: Parameters<typeof ticket>[0]) => readTicket(ticket(parts)).errors;
/** Critérios com o texto dado, cada um com o seu caso, para o erro ser só o da linha testada. */
const withCriteria = (criteria: string, ids = ['1']) =>
  readTicket(ticket({ criteria, names: '', cases: ids.map((id) => caseText(`c${id}`, { criterion: id, old_code: 'fails' })).join('\n') }));
const withCase = (fields: Record<string, string | undefined>) =>
  errorsOf({ criteria: '1. The system SHALL x', names: '', cases: caseText('case-1', { old_code: 'fails', ...fields }) });
const lineOf = (text: string, part: string) => text.split('\n').findIndex((line) => line.includes(part)) + 1;

test('T7: run recusa critério sem caso, uma linha para cada, e não cria pasta', (t) => {
  const text = ticket({
    criteria: '1. The system SHALL a\n2. The system SHALL b\n3. The system SHALL c', cases: caseText('case-1', { old_code: 'fails' }), names: '',
  });
  const world = new World(t).write({ ticket: text, flow: approvedFlow(), scripts: approvedScripts });
  const result = world.cli('run', 'project.json', 'ticket.md');
  assert.deepEqual(result, {
    code: 1, out: '', err: 'ticket: critério 2: nenhum caso o prova\nticket: critério 3: nenhum caso o prova\n',
  });
  assert.equal(fs.existsSync(world.path('.local')), false);
});

for (const [name, fields, expected] of [
  ['critério que não existe', { criterion: '9' }, /caso case-1: criterion aponta para o critério 9, que não existe/],
  ['dois critérios num caso', { criterion: '1, 2' }, /caso case-1: criterion precisa ser um só número/],
  ['level fora da lista', { level: 'unit' }, /caso case-1: level precisa ser command, api, screen/],
  ['campo desconhecido', { owner: 'x' }, /caso case-1: campo desconhecido owner/],
  ['campo vazio', { action: '' }, /caso case-1: o campo action está vazio/],
  ['old_code que não é fails', { old_code: 'passes' }, /caso case-1: old_code só pode ser fails/],
  ['uses com none e um nome', { uses: 'none, a' }, /caso case-1: uses é none ou uma lista/],
  ['uses com nome vazio', { uses: 'a,, b' }, /caso case-1: uses tem um nome vazio/],
  ['uses com uma frase', { uses: 'a função nova' }, /caso case-1: uses: "a função nova" não é um nome/],
  ...['criterion', 'level', 'action', 'expected', 'uses'].map(
    (field) => [`falta de ${field}`, { [field]: undefined }, new RegExp(`caso case-1: falta o campo ${field}`)] as const,
  ),
] as [string, Record<string, string | undefined>, RegExp][]) {
  test(`T8: ${name} é recusado com a linha e o caso`, () => {
    const errors = withCase(fields);
    assert.ok(errors.some((error) => /^linha \d+: /.test(error) && expected.test(error)), errors.join('\n'));
  });
}

test('T8: caso e campo repetidos são recusados na linha da repetição', () => {
  const text = ticket({ criteria: '1. The system SHALL x', names: '', cases: `${caseText('a', { old_code: 'fails' })}\n${caseText('a')}- level: api\n` });
  const { errors } = readTicket(text);
  const second = text.split('\n').lastIndexOf('### a') + 1;
  assert.deepEqual(errors.map((error) => error.split(': ').slice(0, 2).join(': ')), [
    `linha ${second}: o caso a aparece duas vezes`, `linha ${lineOf(text, '- level: api')}: caso a`,
  ]);
  assert.match(errors[1]!, /o campo level aparece duas vezes/);
});

test('T9: cada parte que falta, está vazia ou se repete é dita pelo nome', () => {
  const good = ticket();
  const cut = (from: string, to: string) => good.slice(0, good.indexOf(from)) + good.slice(good.indexOf(to));
  for (const [text, expected] of [
    [good.replace(/^# .*\n/, ''), 'falta o título: uma linha que começa com "# "'],
    [good.replace('**Kind**: defect', ''), 'falta a linha **Kind**: feature, ou **Kind**: defect, antes da primeira seção'],
    [good.replace('defect', 'bug'), 'linha 3: **Kind** precisa ser feature ou defect, e está "bug"'],
    [cut('## Criteria', '## Cases'), 'falta a seção ## Criteria'],
    [cut('## Cases', '## Names'), 'falta a seção ## Cases'],
    [cut('1. WHEN', '## Cases'), 'a seção ## Criteria está vazia'],
    [cut('### case-1', '## Names'), 'a seção ## Cases está vazia'],
    [`${good}\n## Cases\n`, `linha ${good.split('\n').length + 1}: a seção ## Cases aparece duas vezes`],
    [`${good}\n## Names\n`, `linha ${good.split('\n').length + 1}: a seção ## Names aparece duas vezes`],
  ] as const) {
    assert.ok(readTicket(text).errors.includes(expected), `${expected}\n---\n${readTicket(text).errors.join('\n')}`);
  }
});

for (const [name, criteria] of [
  ['critério recuado', '1. The system SHALL a\n 2. The system SHALL b'],
  ['critério recuado depois de linha em branco', '1. The system SHALL a\n\n   2) The system SHALL b'],
  ['linha colada ao critério', '1. The system SHALL a\ne manter o texto'],
  ['número sem ponto', '1. The system SHALL a\n\n2 The system faz b'],
  ['marcador no lugar do número', '1. The system SHALL a\n\n- o botão fica azul'],
  ['SHALL num parágrafo', '1. The system SHALL a\n\nThe system SHALL b'],
  ['SHALL num subtítulo', '1. The system SHALL a\n\n### The system SHALL b'],
  ['número repetido', '1. The system SHALL a\n1. The system SHALL b'],
  ['número sem texto', '1. The system SHALL a\n2.'],
  ['linha colada à continuação depois de um branco', '1. The system SHALL a\n\n   segundo parágrafo\ne apagar o log'],
  ['marcador recuado sem critério acima', '1. The system SHALL a\n\nUm contexto.\n\n  - o botão fica azul'],
  ['número em negrito', '1. a\n\n**2.** b'],
  ['número numa citação', '1. a\n\n> 2. b'],
  ['número depois de espaço de largura zero', '1. a\n\n\u200b2. b'],
] as const) {
  test(`T10: em Criteria, ${name} é recusado com o número da linha`, () => {
    const text = ticket({ criteria });
    const bad = lineOf(text, '**Acceptance Criteria**') + 1 + criteria.split('\n').length;
    const errors = readTicket(text).errors.filter((error) => error.startsWith('linha '));
    assert.ok(errors.some((error) => error.startsWith(`linha ${bad}: `)), `linha ${bad}\n${errors.join('\n')}`);
  });
}

test('T10: número com letra, subtítulo, rótulo, parágrafo e continuação valem', () => {
  const { ticket: read, errors } = withCriteria(
    'Contexto solto.\n\n4. The system SHALL a:\n   - um\n   - dois\n\n     recuado depois de branco\n4a. The system SHALL b\n\n### S2: Outra\n\n**Acceptance Criteria**\n\n5. The system SHALL c',
    ['4', '4a', '5'],
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(read.criteria, [
    { id: '4', text: 'The system SHALL a:\n- um\n- dois\n\n  recuado depois de branco' },
    { id: '4a', text: 'The system SHALL b' },
    { id: '5', text: 'The system SHALL c' },
  ]);
});

for (const [name, line] of [
  ['texto solto', 'um texto qualquer'],
  ['campo sem marcador', 'level: api'],
  ['campo recuado', '  - old_code: fails'],
  ['subtítulo de outro nível', '#### case-9'],
  ['caso com espaço no nome', '### case 9'],
  ['caso recuado', '  ### case-9'],
] as const) {
  test(`T10: em Cases, ${name} é recusado com o número da linha`, () => {
    const text = ticket({ cases: `${caseText('case-1', { old_code: 'fails' })}${line}\n\n${caseText('case-2', { criterion: '2' })}` });
    const errors = readTicket(text).errors;
    assert.ok(errors.some((error) => error.startsWith(`linha ${lineOf(text, line)}: `)), errors.join('\n'));
  });
}

test('T10: em Names, linha fora do formato e nome repetido são recusados', () => {
  for (const names of ['formatColor é uma função', '- formatColor', '- formatColor: a\n- `formatColor`: b', '  - formatColor: a', '- formatColor: a\n  - outro: b']) {
    const text = ticket({ names });
    const bad = lineOf(text, '## Names') + 1 + names.split('\n').length;
    assert.ok(readTicket(text).errors.some((error) => error.startsWith(`linha ${bad}: `)), names);
  }
});

test('T10: seção dentro de bloco de código não conta, e bloco sem fim é recusado', () => {
  const example = '```markdown\n## Cases\n### x\n```';
  const text = ticket().replace('Texto livre.', example);
  assert.deepEqual(readTicket(text).errors, []);
  assert.equal(readTicket(text).ticket.cases.length, 2);
  const open = ticket().replace('Texto livre.', '~~~\naberto');
  assert.ok(readTicket(open).errors.includes('linha 7: o bloco de código aberto aqui não foi fechado'));
});

test('T10: quebras de linha do Windows e BOM dão o mesmo ticket', () => {
  const windows = readTicket(`\uFEFF${ticket().replaceAll('\n', '\r\n')}`);
  assert.deepEqual(windows, readTicket(ticket()));
  assert.deepEqual(windows.errors, []);
});

test('T11: defeito sem caso que falhe no código antigo é recusado; funcionalidade não', () => {
  const cases = `${caseText('a')}\n${caseText('b', { criterion: '2' })}`;
  assert.deepEqual(errorsOf({ cases }), ['um defeito precisa de ao menos um caso com "old_code: fails", que falhe no código antigo']);
  assert.deepEqual(errorsOf({ cases, kind: '**Kind**: feature' }), []);
});

test('T12: expected vago é recusado com o caso e o termo; entre crases é texto literal', () => {
  for (const term of ['corretamente', 'como esperado', 'conforme esperado', 'adequadamente', 'normalmente', 'correctly', 'as expected', 'properly', 'Corretamente', 'como\n  esperado']) {
    const errors = withCase({ expected: `o botão funciona ${term}.` });
    assert.equal(errors.length, 1, term);
    assert.ok(errors[0]!.includes(`caso case-1: expected diz "${term.replace(/\s+/, ' ')}"`), errors[0]);
  }
  for (const expected of ['mostra `salvo corretamente`', 'mostra ``a `b` como esperado``', 'a tela `incorretamente` some', 'incorretamente some', 'aparece anormalmente grande: 40px']) {
    assert.deepEqual(withCase({ expected }), [], expected);
  }
});

test('T13: check com projeto e ticket confere tudo sem criar nada', (t) => {
  const world = new World(t).write({ ticket: ticket(), flow: approvedFlow(), scripts: approvedScripts });
  assert.deepEqual(world.cli('check', 'project.json', 'ticket.md'), { code: 0, out: 'válido\n', err: '' });
  world.write({ ticket: ticket({ kind: '**Kind**: bug', names: 'solto' }) });
  const result = world.cli('check', 'project.json', 'ticket.md');
  assert.equal(result.code, 1);
  assert.equal(result.out, '');
  assert.equal(result.err.split('\n').length, 3, result.err);
  assert.equal(world.cli('check', 'project.json', 'nada.md').code, 1);
  assert.equal(world.cli('check', 'a', 'b', 'c').code, 2);
  assert.equal(fs.existsSync(world.path('.local')), false);
});

test('T13: check e run recusam pelos mesmos motivos um passo agent sem o que ele precisa', (t) => {
  const world = new World(t).write({
    ticket: ticket(), flow: approvedFlow({ build: { kind: 'agent', role: 'implementer', next: { done: 'prove' } } }), scripts: approvedScripts,
  });
  const { code, err } = world.cli('check', 'project.json', 'ticket.md');
  assert.equal(code, 1);
  assert.match(err, /passo build: falta o destino de contradiction[^]*projeto: falta o campo runtime/);
  assert.equal(world.cli('run', 'project.json', 'ticket.md').err, err);
});

test('T14: cada defeito da aprovação no fluxo vira uma linha com o nome do passo', () => {
  assert.deepEqual(checkFlow(approvedFlow()), []);
  const build = (next: Record<string, string>) => script('build', next);
  const ask = person({ change_ticket: 'approve', cancel: 'cancelled' });
  for (const [value, expected] of [
    [approvedFlow({ approve: { ...approval(), approves: 'spec' } }), ['passo approve: approves só pode ser "ticket"']],
    [approvedFlow({ ask: { ...(approval({ approved: 'build' }) as object), next: { approved: 'build', cancel: 'cancelled' } } }),
      ['passo ask: só pode haver um passo de aprovação, e já existe approve']],
    [{ ...approvedFlow(), start: 'build' }, ['passo approve: a aprovação precisa ser o start do fluxo']],
    [flow('approve', { approve: { ...approval(), next: { change_ticket: 'approve', cancel: 'cancelled' } } }), ['passo approve: falta o destino de approved em next']],
    [flow('approve', { approve: approval({ approved: 'approve' }) }), ['passo approve: next.approved volta à própria aprovação']],
    [flow('approve', { approve: approval({ details: 'explain' }), build: build({ done: 'delivered' }), explain: script('explain', { done: 'build' }) }),
      ['passo approve: next.details só pode levar a approve ou cancelled, porque nada roda sem aprovação']],
    [flow('approve', { approve: approval({ skip: 'delivered' }), build: build({ done: 'delivered' }) }),
      ['passo approve: next.skip só pode levar a approve ou cancelled, porque nada roda sem aprovação']],
    [flow('approve', { approve: approval({ later: 'ask' }), ask, build: build({ done: 'delivered', no: 'ask' }) }),
      ['passo approve: next.later só pode levar a approve ou cancelled, porque nada roda sem aprovação']],
    [flow('approve', { approve: approval(), build: build({ done: 'delivered', changed: 'approve' }) }),
      ['passo build: next.changed leva à aprovação, e só a resposta de uma pessoa pode levar a ela']],
    [flow('approve', { approve: approval(), build: { ...build({ done: 'delivered', exhausted: 'approve' }), max_visits: 2 } }),
      ['passo build: next.exhausted leva à aprovação, e só a resposta de uma pessoa pode levar a ela']],
    [approvedFlow({ build: { ...build({ done: 'prove', contradiction: 'ask' }), approves: 'ticket' } }), ['passo build: campo desconhecido: approves']],
  ] as [object, string[]][]) {
    assert.deepEqual(checkFlow(value), expected);
  }
});

test('T15: sem passo de aprovação, o ticket é texto livre e nada ganha campo novo', async (t) => {
  const world = new World(t).write({
    ticket: 'só uma frase corretamente vaga', flow: flow('a', { a: script('a', { done: 'delivered' }) }), scripts: { a: `reply({ verdict: 'done' });` },
  });
  assert.equal(world.cli('check', 'project.json', 'ticket.md').out, 'válido\n');
  const id = world.run();
  const status = await world.settled(id);
  assert.equal(status.state, 'delivered');
  assert.equal('ticket' in status, false);
  assert.deepEqual(Object.keys(world.events(id)[0]!), ['v', 'seq', 'at', 'type', 'project', 'flow']);
  assert.equal('approved' in world.seen('a')[0]!, false);
  assert.doesNotMatch(world.cli('status', id).out, /versão do ticket/);
});

test('T13: o exemplo de docs/ticket.md é um ticket válido', (t) => {
  const doc = fs.readFileSync(new URL('../docs/ticket.md', import.meta.url), 'utf8');
  const example = /````markdown\n([^]*?)````/.exec(doc)![1]!;
  const world = new World(t).write({ ticket: example, flow: approvedFlow(), scripts: approvedScripts });
  commit(world, { 'src/color.ts': '' });
  assert.deepEqual(world.cli('check', 'project.json', 'ticket.md'), { code: 0, out: 'válido\n', err: '' });
});

test('T10: título recuado é parte do item, e o que vem depois dele não some', () => {
  const read = withCriteria('1. The system SHALL a\n   ## Observação\n   # nota\n   vale no claro\n\n2. The system SHALL b', ['1', '2']);
  assert.deepEqual(read.errors, []);
  assert.deepEqual(read.ticket.criteria, [
    { id: '1', text: 'The system SHALL a\n## Observação\n# nota\nvale no claro' }, { id: '2', text: 'The system SHALL b' },
  ]);
  const cases = readTicket(ticket({ cases: `${caseText('case-1', { action: 'rodar:\n  # nota' })}- old_code: fails\n\n${caseText('case-2', { criterion: '2' })}` }));
  assert.deepEqual(cases.errors, []);
  assert.deepEqual(cases.ticket.cases.map((c) => [c.id, c.old_code, c.action]), [
    ['case-1', 'fails', 'rodar:\n# nota'], ['case-2', undefined, 'rodar `npm run theme -- dark`'],
  ]);
});

test('T10: texto depois de um parágrafo ou subtítulo não gruda no critério de antes', () => {
  const { ticket: read, errors } = withCriteria('1. The system SHALL a\n\nUm contexto.\n\n   recuado do contexto\n\n### S2\n\n   recuado do subtítulo');
  assert.deepEqual(errors, []);
  assert.deepEqual(read.criteria, [{ id: '1', text: 'The system SHALL a' }]);
});

test('T10: caso ou critério que ficou fora da seção, por um título errado, é recusado', () => {
  const lostCase = ticket({ cases: `${caseText('case-1', { old_code: 'fails' })}\n${caseText('case-2', { criterion: '2' })}\n#${caseText('case-3').slice(2)}` });
  assert.ok(readTicket(lostCase).errors.some((error) => /^linha \d+: um caso fora de ## Cases/.test(error)), readTicket(lostCase).errors.join('\n'));
  const lostCriterion = ticket({ criteria: '1. The system SHALL a\n\n## S2: Outra\n\n2. The system SHALL b' });
  assert.ok(readTicket(lostCriterion).errors.some((error) => /^linha \d+: um critério fora de ## Criteria/.test(error)));
});

test('T10: só a mesma marca fecha um bloco de código', () => {
  for (const [open, inner] of [['~~~', '```'], ['````', '```']]) {
    const text = ticket().replace('Texto livre.', `${open}\n${inner}\n## Cases\n${inner}\n${open}`);
    assert.deepEqual(readTicket(text).errors, [], open);
  }
});

test('T9: Kind só vale uma vez, antes da primeira seção e fora de bloco de código', () => {
  const errors = (kind: string, body = 'Texto livre.') => readTicket(ticket({ kind }).replace('Texto livre.', body)).errors;
  assert.deepEqual(errors('**Kind**: defect\n**Kind**: feature'), ['linha 4: **Kind** aparece duas vezes']);
  assert.match(errors('', '**Kind**: defect').join(), /falta a linha \*\*Kind\*\*/);
  assert.match(errors('```\n**Kind**: defect\n```').join(), /falta a linha \*\*Kind\*\*/);
  assert.deepEqual(errors('```\n**Kind**: feature\n```\n**Kind**: defect'), []);
});

test('T12: ênfase do Markdown não esconde o termo vago', () => {
  for (const expected of ['funciona _corretamente_', 'funciona **corretamente**']) assert.equal(withCase({ expected }).length, 1, expected);
});

test('T13: ticket que não é arquivo comum, ou não está em UTF-8, é recusado', (t) => {
  const world = new World(t).write({ ticket: ticket(), flow: approvedFlow(), scripts: approvedScripts });
  fs.writeFileSync(world.path('latin.md'), Buffer.from(ticket(), 'latin1'));
  assert.match(world.cli('check', 'project.json', 'latin.md').err, /o ticket não está em UTF-8/);
  assert.match(world.cli('run', 'project.json', '/dev/stdin').err, /o ticket precisa ser um arquivo comum/);
  assert.match(world.cli('run', 'project.json', 'repo').err, /o ticket precisa ser um arquivo comum/);
});
