import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { AgentWorld } from './agents.ts';
import { accepted, defect, Deliveries, delivery, measure, mistake, noCase, refused } from './reviews.ts';
import { commit } from './tickets.ts';

const summary = (...facts: Parameters<typeof measure>): unknown[] => {
  const { streak, held_by } = measure(...facts);
  return [streak, held_by];
};

for (const [args, message] of [
  [[], 'faltam a execução e a avaliação'],
  [['gostei'], 'avaliação desconhecida: gostei; use aceitaria, recusaria, defeito, caso, sem-caso ou engano'],
  [['recusaria'], 'falta o motivo'],
  [['recusaria', '  '], 'falta o motivo'],
  [['recusaria', 'a', 'cor', 'voltou'], 'texto com espaços precisa vir entre aspas'],
  [['aceitaria', 'muito', 'boa'], 'texto com espaços precisa vir entre aspas'],
  [['aceitaria', ' '], 'o texto está vazio'],
  [['defeito'], 'falta dizer o que aconteceu'],
  [['caso'], 'falta o número do item'],
  [['caso', '5'], 'falta o arquivo do caso'],
  [['caso', 'tests/a.ts'], 'o número do item precisa ser só o número, como 14, e veio tests/a.ts'],
  [['sem-caso', '14'], 'falta o motivo'],
  [['sem-caso', '14', 'um', 'dois'], 'texto com espaços precisa vir entre aspas'],
  [['engano', '-1', 'x'], 'o número do item precisa ser só o número, como 14, e veio -1'],
] as [string[], string][]) {
  test(`V4: review ${args.join(' ') || 'sem nada'} sai com 2 e diz o que falta`, async (t) => {
    const world = new Deliveries(t);
    const id = await world.deliver();
    const { code, err } = world.cli('review', id, ...args);
    assert.deepEqual([code, err.split('\n')[0]], [2, message]);
    assert.equal(world.events(id).length, 4);
  });
}

test('V7 V11: recusa abre um item, zera a sequência e diz como fechá-lo', async (t) => {
  const world = new Deliveries(t);
  const good = await world.deliver();
  world.review(good, 'aceitaria');
  const id = await world.deliver();
  assert.deepEqual(world.review(id, 'recusaria', 'a cor voltou'), [
    'avaliação gravada: recusaria (#5)',
    `falta o caso de #5: ovenbird review ${id} caso 5 <arquivo>, ou sem-caso 5 <motivo>`,
    `sequência: 0 de 10, até registrar o caso de ${id} #5`,
  ]);
  assert.deepEqual(world.lines('stats'), [
    'projeto: demo', `sequência: 0 de 10, até registrar o caso de ${id} #5`, 'entregas: 2 (1 aceita, 1 recusada)', 'paradas para perguntar: 0 das últimas 2 execuções', `aceitas sem comparação: ${good}`, 'sem caso:', `  ${id} #5 (recusa): a cor voltou`,
  ]);
  assert.deepEqual(world.lines('status', id).slice(-4), [
    'avaliação: recusada (#5): a cor voltou', 'itens:', '  #5 (recusa): a cor voltou; sem caso ainda', `falta o caso de #5: ovenbird review ${id} caso 5 <arquivo>, ou sem-caso 5 <motivo>`,
  ]);
  assert.deepEqual(world.status(id).review, { state: 'refused', number: 5, text: 'a cor voltou', items: [{ item: 5, kind: 'refusal', text: 'a cor voltou', case: null }] });
});

test('V7: defeito só entra numa entrega aceita, e cada um é um item', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  const early = world.cli('review', id, 'defeito', 'o total sai errado');
  assert.deepEqual([early.code, early.err.trim()], [1, `a entrega ${id} ainda não foi aceita; o que há de errado nela entra com: ovenbird review ${id} recusaria <motivo>`]);
  world.review(id, 'aceitaria');
  assert.equal(world.review(id, 'defeito', 'o total sai errado')[0], 'avaliação gravada: defeito (#6)');
  world.review(id, 'sem-caso', '6', 'já existe um');
  assert.equal(world.review(id, 'defeito', 'a data sai errada').at(-1), `sequência: 0 de 10, até registrar o caso de ${id} #8`);
  assert.deepEqual(world.lines('stats').slice(2), ['entregas: 1 (1 com defeito)', 'defeitos depois do aceite: 2', 'paradas para perguntar: 0 da última execução', 'sem caso:', `  ${id} #8 (defeito): a data sai errada`]);
  assert.deepEqual(world.lines('status', id).slice(-6, -1), [
    'avaliação: aceita (#5), com defeito depois', 'comparação: não deu para comparar: a execução não criou uma branch', 'itens:', '  #8 (defeito): a data sai errada; sem caso ainda', '  #6 (defeito): o total sai errado; fica sem caso: já existe um',
  ]);
  world.review(id, 'recusaria', 'não serve');
  const late = world.cli('review', id, 'defeito', 'mais um');
  assert.deepEqual([late.code, late.err.trim()], [1, `a entrega ${id} foi recusada; o que há de errado nela entra com: ovenbird review ${id} recusaria <motivo>`]);
});

test('V8: só conta a entrega que terminou depois do último item', () => {
  const before = [delivery('a', 10, accepted(11)), delivery('b', 20, accepted(21)), delivery('c', 30, refused(31), noCase(5, 32))];
  assert.deepEqual(summary(...before), [0, null]);
  assert.deepEqual(summary(...before, delivery('d', 40, accepted(41)), delivery('e', 50, accepted(51))), [2, null]);
  // Terminou no mesmo instante em que o item abriu: não é depois.
  assert.deepEqual(summary(...before, delivery('d', 31, accepted(41))), [0, null]);
});

test('V8: recusar a mais nova primeiro e aceitar as dez antigas depois dá 0', () => {
  const old = Array.from({ length: 10 }, (_, i) => delivery(`a${i}`, 10 + i, accepted(100 + i)));
  assert.deepEqual(summary(...old, delivery('z', 50, refused(60), noCase(5, 61))), [0, null]);
});

test('V8: defeito registrado hoje na terceira de oito zera, e a próxima aceita conta 1', () => {
  const eight = Array.from({ length: 8 }, (_, i) => delivery(`a${i}`, 10 * (i + 1), accepted(10 * (i + 1) + 1), ...(i === 2 ? [defect(200), noCase(6, 201)] : [])));
  assert.deepEqual(summary(...eight), [0, null]);
  assert.deepEqual(summary(...eight, delivery('b', 210, accepted(211))), [1, null]);
});

test('V8: uma entrega sem avaliação no meio interrompe, e conta quando é aceita', () => {
  const around = [delivery('a', 10, accepted(11)), delivery('c', 30, accepted(31))];
  assert.deepEqual(summary(...around, delivery('b', 20)), [1, { run: 'b' }]);
  assert.deepEqual(summary(...around, delivery('b', 20, accepted(90))), [3, null]);
});

test('V8: a linha da sequência diz qual entrega falta avaliar', async (t) => {
  const world = new Deliveries(t);
  world.review(await world.deliver(), 'aceitaria');
  const middle = await world.deliver();
  assert.equal(world.review(await world.deliver(), 'aceitaria')[2], `sequência: 1 de 10, até avaliar ${middle}`);
});

test('V8: passar de 10 continua contando', () => {
  assert.deepEqual(summary(...Array.from({ length: 12 }, (_, i) => delivery(`a${i}`, 10 * (i + 1), accepted(10 * (i + 1) + 1)))), [12, null]);
});

test('V9: recusa retirada devolve o que havia antes, e a sequência volta', () => {
  const others = [delivery('a', 10, accepted(11)), delivery('c', 30, accepted(31))];
  assert.deepEqual(summary(...others, delivery('b', 20, refused(40), mistake(5, 41))), [1, { run: 'b' }]);
  assert.deepEqual(summary(...others, delivery('b', 20, accepted(21), refused(40), mistake(6, 41))), [3, null]);
  assert.equal(measure(delivery('b', 20, accepted(21), defect(30), refused(40), mistake(7, 41))).deliveries.defective, 1);
  // Com outra recusa de pé, continua recusada.
  assert.equal(measure(delivery('b', 20, refused(30), noCase(5, 31), refused(40, 'outra'), mistake(5, 41))).deliveries.refused, 1);
  assert.deepEqual(summary(delivery('b', 20, refused(30), noCase(5, 31), refused(40, 'outra'), mistake(7, 41)), delivery('d', 35, accepted(36))), [1, null]);
  // O defeito foi retirado antes da recusa: volta a aceita, e não a com defeito.
  assert.equal(measure(delivery('b', 20, accepted(21), defect(30), refused(40), mistake(6, 41), mistake(7, 42))).deliveries.accepted, 1);
});

test('V9: engano retira só o registro pedido, e tudo continua em events.jsonl', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  world.review(id, 'aceitaria', 'boa');
  world.review(id, 'defeito', 'um');
  world.review(id, 'defeito', 'dois');
  const blocked = world.cli('review', id, 'engano', '5', 'x');
  assert.deepEqual([blocked.code, blocked.err.trim().split('\n')], [1, ['o aceite #5 tem registros depois dele; retire antes:', '#7 (defeito): dois', '#6 (defeito): um']]);
  assert.deepEqual(world.review(id, 'engano', '6', 'era outra'), ['retirado: #6 (defeito): um', `sequência: 0 de 10, até registrar o caso de ${id} #7`]);
  assert.deepEqual(world.status(id).review.items.map(({ item }: any) => item), [7]);
  for (const number of ['6', '99', '1']) {
    const { code, err } = world.cli('review', id, 'engano', number, 'x');
    assert.deepEqual([code, err.trim().split('\n')], [1, [`a entrega ${id} não tem o registro #${number}`, '#7 (defeito): dois']]);
  }
  world.review(id, 'engano', '7', 'também');
  assert.deepEqual(world.review(id, 'engano', '5', 'era outra entrega'), ['retirado: #5 (aceite): boa', 'sequência: 0 de 10']);
  assert.equal(world.status(id).review.state, 'unreviewed');
  assert.deepEqual(world.events(id).slice(4).map(({ type }) => type), ['reviewed', 'reviewed', 'reviewed', 'review_withdrawn', 'review_withdrawn', 'review_withdrawn']);
  assert.equal((world.events(id).at(-1) as any).text, 'era outra entrega');
});

test('V9: outra recusa na mesma entrega abre outro item, com ou sem caso na primeira', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  world.review(id, 'recusaria', 'a cor voltou');
  assert.equal(world.review(id, 'recusaria', 'o total está errado')[0], 'avaliação gravada: recusaria (#6)');
  assert.equal(world.status(id).review.text, 'o total está errado');
  world.review(id, 'sem-caso', '6', 'x');
  assert.equal(world.lines('stats')[1], `sequência: 0 de 10, até registrar o caso de ${id} #5`);
});

test('V10: aceitaria não apaga recusa nem defeito, e mostra como retirar cada um', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  world.review(id, 'aceitaria');
  world.review(id, 'defeito', 'um');
  const one = world.cli('review', id, 'aceitaria');
  assert.deepEqual([one.code, one.err.trim().split('\n')], [1, [
    `a entrega ${id} já tem um registro contra ela; se foi engano, retire antes:`, `#6 (defeito): um: ovenbird review ${id} engano 6 <motivo>`,
  ]]);
  world.review(id, 'recusaria', 'não serve');
  assert.equal(world.cli('review', id, 'aceitaria').err.trim().split('\n').length, 3);
  assert.equal(world.events(id).length, 7);
});

test('V10: repetir a mesma avaliação não grava nada', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  world.review(id, 'aceitaria');
  assert.deepEqual(world.review(id, 'aceitaria'), ['nada mudou']);
  world.review(id, 'defeito', 'um');
  assert.deepEqual(world.review(id, 'defeito', ' um '), ['nada mudou']);
  world.review(id, 'recusaria', 'a');
  world.review(id, 'recusaria', 'b');
  assert.deepEqual(world.review(id, 'recusaria', 'a'), ['nada mudou']);
  assert.equal(world.events(id).length, 8);
  // Retirada, a mesma recusa volta a valer como nova.
  world.review(id, 'engano', '7', 'x');
  assert.equal(world.review(id, 'recusaria', 'a')[0], 'avaliação gravada: recusaria (#10)');
});

test('V11: com o caso registrado, as aceitas de depois passam a contar de uma vez', () => {
  const later = [delivery('b', 30, accepted(31)), delivery('c', 40, accepted(41))];
  assert.deepEqual(summary(delivery('a', 10, refused(20)), ...later), [0, { run: 'a', item: 5 }]);
  assert.deepEqual(summary(delivery('a', 10, refused(20), noCase(5, 50)), ...later), [2, null]);
  // Com mais de um em aberto, aparece o mais novo.
  assert.deepEqual(summary(delivery('a', 10, refused(20)), delivery('d', 12, refused(25)), ...later), [0, { run: 'd', item: 5 }]);
});

/** Um mundo com agentes, em que cada entrega leva `changes.patch` e parte de um commit guardado. */
async function deliverChange(world: AgentWorld): Promise<string> {
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  return id;
}

const WITH_TEST = `fs.writeFileSync('src/color.ts', 'novo\\n'); fs.writeFileSync('src/color.test.ts', 'da entrega\\n'); answer('done', { summary: 'troquei a cor' });`;

test('V12: caso aceita arquivo novo ou mudado desde a partida, e guarda o commit', async (t) => {
  const world = new AgentWorld(t);
  const id = await deliverChange(world);
  const refusal = world.cli('review', id, 'recusaria', 'a cor voltou').out;
  const item = /#(\d+)/.exec(refusal)![1]!;
  const refuse = (file: string): string => {
    const before = world.events(id).length;
    const { code, err } = world.cli('review', id, 'caso', item, file);
    assert.deepEqual([code, world.events(id).length], [1, before]);
    return err.trim();
  };
  const repo = world.path('repo');
  assert.equal(refuse('src/color.ts'), 'src/color.ts está igual ao que era no começo da execução; ponha nele o caso novo e faça o commit antes');
  fs.appendFileSync(world.path('repo/src/color.ts'), '// só no disco\n');
  assert.match(refuse('src/color.ts'), /está igual ao que era no começo da execução/);
  assert.equal(refuse('src/nada.ts'), `o caso precisa ser um arquivo com commit em ${repo}: src/nada.ts não existe`);
  for (const folder of ['src', 'src/']) assert.equal(refuse(folder), `o caso precisa ser um arquivo com commit em ${repo}: src é uma pasta`);
  for (const outside of ['../fora.ts', '/etc/passwd', '.']) assert.equal(refuse(outside), `o caso precisa ser um arquivo de dentro do repositório ${repo}: ${outside}`);
  fs.writeFileSync(world.path('repo/src/caso.ts'), 'x');
  assert.equal(refuse('src/caso.ts'), `o caso precisa ser um arquivo com commit em ${repo}: src/caso.ts ainda não tem commit`);

  commit(world, { 'src/caso.ts': 'um caso\n' });
  const said = world.cli('review', id, 'caso', item, './src/caso.ts').out.trimEnd().split('\n');
  assert.deepEqual(said, [`caso de #${item}: src/caso.ts`, 'sequência: 0 de 10']);
  const { type, file, commit: seen } = world.events(id).at(-1) as any;
  assert.deepEqual([type, file, seen], ['case_recorded', 'src/caso.ts', world.git('rev-parse', 'HEAD').trim()]);

  // Outro caso para o mesmo item toma o lugar do primeiro, que fica no registro.
  world.cli('review', id, 'sem-caso', item, 'pensando melhor');
  assert.deepEqual(world.status(id).review.items[0].case, { none: 'pensando melhor' });
  assert.equal(world.story(id).filter((event) => event === 'case_recorded').length, 2);
  assert.equal(world.cli('review', id, 'caso', '99', 'src/caso.ts').code, 1);

  fs.renameSync(repo, world.path('mudou'));
  assert.equal(refuse('src/caso.ts'), `não consegui ler um commit do repositório do projeto: ${repo}`);
});

test('V12: o teste que a própria entrega escreveu é aceito com um aviso', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [WITH_TEST] } });
  const id = await deliverChange(world);
  const warning = (item: number) => `atenção: src/color.test.ts é o mesmo que a entrega escreveu, ou não mudou depois do registro de #${item}; confira se ele falha sem a correção`;
  const caseOf = (item: number): string[] => world.cli('review', id, 'caso', String(item), 'src/color.test.ts').out.trimEnd().split('\n').slice(0, -1);
  const recorded = (...args: string[]): number => Number(/#(\d+)/.exec(world.cli('review', id, ...args).out)![1]);

  // Recusada antes de a mudança ser aplicada: só `changes.patch` sabe que o arquivo é dela.
  const first = recorded('recusaria', 'a cor voltou');
  commit(world, { 'src/color.test.ts': 'da entrega\n', 'src/color.ts': 'corrigido\n' });
  assert.deepEqual(caseOf(first), [`caso de #${first}: src/color.test.ts`, warning(first)]);
  // Mudado pela pessoa: já não é o da entrega.
  commit(world, { 'src/color.test.ts': 'da entrega\ne mais um\n' });
  assert.deepEqual(caseOf(first), [`caso de #${first}: src/color.test.ts`]);
  // Um registro novo, sem que o arquivo mude depois dele.
  const second = recorded('recusaria', 'outra coisa');
  assert.deepEqual(caseOf(second), [`caso de #${second}: src/color.test.ts`, warning(second)]);
});

test('V12: o caso é procurado na base e em HEAD, e vale o que mudou depois do registro', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [WITH_TEST] }, project: { base: 'principal' } });
  world.git('branch', '-M', 'principal');
  const id = await deliverChange(world);
  commit(world, { 'src/color.test.ts': 'da entrega\n' });
  world.cli('review', id, 'aceitaria');
  const item = /#(\d+)/.exec(world.cli('review', id, 'defeito', 'o total sai errado').out)![1]!;
  world.git('switch', '-q', '-c', 'conserto');
  commit(world, { 'src/color.test.ts': 'da entrega\nmais o caso novo\n' });
  assert.equal(world.cli('review', id, 'caso', item, 'src/color.test.ts').out, `caso de #${item}: src/color.test.ts\nsequência: 0 de 10\n`);
  assert.equal((world.events(id).at(-1) as any).commit, world.git('rev-parse', 'conserto').trim());
});

test('V12: sem commit de partida, basta ter commit, e a resposta diz que não deu para saber', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  assert.equal('commit' in world.events(id)[0]!, false);
  world.review(id, 'recusaria', 'a cor voltou');
  assert.equal('commit' in world.events(id).at(-1)!, false);
  commit(world, { 'caso.ts': 'x\n' });
  assert.deepEqual(world.review(id, 'caso', '5', world.path('repo/caso.ts')).slice(0, 3), [
    'caso de #5: caso.ts',
    'atenção: não deu para saber se caso.ts é novo: a execução não tem um commit de partida que ainda exista',
    'atenção: não deu para comparar caso.ts com o registro de #5',
  ]);
});

test('V12: sem-caso fecha o item com o motivo', async (t) => {
  const world = new Deliveries(t);
  const id = await world.deliver();
  world.review(id, 'recusaria', 'a cor voltou');
  assert.deepEqual(world.review(id, 'sem-caso', '5', 'o ticket é que estava errado'), ['#5 fica sem caso: o ticket é que estava errado', 'sequência: 0 de 10']);
  assert.equal(world.lines('status', id).at(-1), '  #5 (recusa): a cor voltou; fica sem caso: o ticket é que estava errado');
});

test('V13: uma execução ilegível não esconde as outras, e o aviso vem junto do número', async (t) => {
  const world = new Deliveries(t);
  const good = await world.deliver();
  const bad = await world.deliver();
  fs.writeFileSync(world.runPath(bad, 'events.jsonl'), 'lixo\n{}\n');
  const warning = `aviso: não consegui ler ${bad}: linha 1 de events.jsonl é ilegível; se ela era deste projeto, a sequência pode ser menor`;
  assert.deepEqual(world.review(good, 'aceitaria').slice(1), ['comparação: não deu para comparar: a execução não criou uma branch', 'sequência: 1 de 10', warning]);
  const { code, out } = world.cli('stats');
  assert.equal(code, 0);
  assert.deepEqual(out.trimEnd().split('\n'), ['projeto: demo', 'sequência: 1 de 10', 'entregas: 1 (1 aceita)', 'paradas para perguntar: 0 da última execução', `aceitas sem comparação: ${good}`, warning]);
  assert.deepEqual(JSON.parse(world.cli('stats', '--json').out).unreadable, [{ run: bad, problem: 'linha 1 de events.jsonl é ilegível' }]);
});
