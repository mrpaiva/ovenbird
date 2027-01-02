import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody } from '../src/run/journal.ts';
import { AgentWorld } from './agents.ts';
import { accepted, Deliveries, delivery, measure, noCase, refused, run } from './reviews.ts';
import { commit } from './tickets.ts';
import { flow, person, script } from './world.ts';

// Os defeitos que a revisão da fatia achou, cada um pela classe dele.

test('V14 V15: a pausa no pedido mínimo, antes do primeiro passo, conta como parada', async (t) => {
  const event = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1798200000, isUsingOverage: false } };
  const world = new AgentWorld(t, { script: { probe: [`say(${JSON.stringify(event)}); end({ is_error: true, api_error_status: 429 });`] } });
  const id = await world.approved();
  await world.settled(id);
  assert.deepEqual(world.story(id).filter((line) => line.startsWith('step_started')), []);
  const stops = (): string[] => world.cli('stats').out.trimEnd().split('\n').slice(-2);
  assert.deepEqual(stops(), ['paradas para perguntar: 1 da última execução', '  limite de uso do plano: 1']);
  world.cli('cancel', id);
  assert.deepEqual(stops(), ['paradas para perguntar: 1 da última execução', '  limite de uso do plano: 1']);
});

const started = (step: string): EventBody => ({ type: 'step_started', step, visit: 1, interrupted: false });
const finished = (step: string, verdict: string, extra: object = {}): EventBody => ({ type: 'step_finished', step, verdict, ...extra });
const asked: EventBody = { type: 'asked', step: 'ask', question: '?', options: [] };

test('V15: scripts que rodam entre o limite e a pergunta não escondem o limite, nem quando escolhem', () => {
  const conducted = flow('lint', {
    lint: script('lint', { clean: 'delivered', dirty: 'lint', repeated: 'format' }, { max_same_failure: 2 }),
    format: script('format', { done: 'diagnose' }),
    diagnose: script('diagnose', { small: 'note', big: 'ask' }),
    note: script('note', { written: 'ask' }),
    ask: person({ go: 'lint', stop: 'cancelled' }),
  }) as Flow;
  const dirty = finished('lint', 'dirty', { failure: 'a.ts' });
  const limit = [started('lint'), dirty, started('lint'), dirty, started('format'), finished('format', 'done'), started('diagnose')];
  const reasons = (...bodies: EventBody[]): Record<string, number> => measure(run('a', conducted, 1, [...limit, ...bodies, asked])).stops.last.reasons;
  assert.deepEqual(reasons(finished('diagnose', 'big')), { 'lint: repeated': 1 });
  assert.deepEqual(reasons(finished('diagnose', 'small'), started('note'), finished('note', 'written')), { 'lint: repeated': 1 });
});

test('V8: com o relógio atrasado, uma recusa interrompe a sequência sem pedir avaliação', () => {
  const { streak, held_by } = measure(delivery('a', 10, refused(5), noCase(5, 6)), delivery('b', 20, accepted(21)));
  assert.deepEqual([streak, held_by], [1, null]);
});

/** Uma entrega recusada, e o que registra um caso para ela. As linhas são só os avisos. */
async function refusedChange(world: AgentWorld): Promise<(file: string) => { code: number | null; err: string; lines: string[] }> {
  const id = await world.approved();
  assert.equal((await world.settled(id)).state, 'delivered');
  const item = /#(\d+)/.exec(world.cli('review', id, 'recusaria', 'a cor voltou').out)![1]!;
  return (file) => {
    const { code, out, err } = world.cli('review', id, 'caso', item, file);
    return { code, err: err.trim(), lines: out.trimEnd().split('\n').slice(1, -1) };
  };
}

test('V12: um link simbólico com commit não serve de caso, aponte para arquivo ou pasta', async (t) => {
  const world = new AgentWorld(t);
  const record = await refusedChange(world);
  fs.symlinkSync('src', world.path('repo/pasta'));
  fs.symlinkSync('src/color.ts', world.path('repo/atalho.ts'));
  world.git('add', 'pasta', 'atalho.ts');
  commit(world, { 'src/caso.ts': 'um caso\n' });
  for (const link of ['pasta', 'atalho.ts', 'pasta/caso.ts']) {
    const { code, err } = record(link);
    assert.deepEqual([code, err], [1, `o caso precisa ser um arquivo com commit em ${world.path('repo')}: ${link} passa por um link; use o arquivo que ele aponta`]);
  }
  assert.equal(record('src/caso.ts').code, 0);
});

test('V12: o aviso do teste da entrega sai também com nome que o git leria como padrão', async (t) => {
  const names = [':(top)a.ts', '*.test.ts', 'à.ts'];
  const writes = names.map((name) => `fs.writeFileSync(${JSON.stringify(name)}, 'da entrega\\n');`).join(' ');
  const world = new AgentWorld(t, { script: { implementer: [`fs.writeFileSync('src/color.ts', 'novo\\n'); ${writes} answer('done', { summary: 'troquei a cor' });`] } });
  const record = await refusedChange(world);
  for (const name of names) fs.writeFileSync(world.path('repo', name), 'da entrega\n');
  world.git('add', '-A');
  commit(world, { 'outro.txt': '' });
  for (const name of names) assert.match(record(name).lines.join('\n'), /é o mesmo que a entrega escreveu/, name);
});

test('V12: procurar o caso não escreve no repositório, nem com índice dividido', async (t) => {
  const world = new AgentWorld(t);
  const record = await refusedChange(world);
  commit(world, { 'src/caso.ts': 'um caso\n' });
  world.git('config', 'core.splitIndex', 'true');
  const all = (): string[] => (fs.readdirSync(world.path('repo'), { recursive: true }) as string[]).sort();
  const before = all();
  assert.equal(record('src/caso.ts').code, 0);
  assert.deepEqual(all(), before);
});

test('V12: sem conseguir comparar com a entrega, o caso é aceito com um aviso', async (t) => {
  const world = new AgentWorld(t, { script: { implementer: [`fs.writeFileSync('src/caso.ts', 'da entrega\\n'); fs.writeFileSync('src/color.ts', 'novo\\n'); answer('done', { summary: 'troquei a cor' });`] } });
  const record = await refusedChange(world);
  commit(world, { 'src/caso.ts': 'da entrega\n' });
  const same = /é o mesmo que a entrega escreveu/;
  assert.match(record('src/caso.ts').lines.join('\n'), same);
  world.env.TMPDIR = '.';
  assert.match(record('src/caso.ts').lines.join('\n'), same);
  for (const place of [world.path('não-existe'), world.path('project.json')]) {
    world.env.TMPDIR = place;
    const { code, err, lines } = record('src/caso.ts');
    assert.deepEqual([code, err, lines.length], [0, '', 1], place);
    assert.match(lines[0]!, /^atenção: não deu para comparar src\/caso\.ts com o registro de #\d+$/);
  }
});

test('V12: caminho absoluto por um link que leva ao repositório é de dentro dele', async (t) => {
  const world = new AgentWorld(t);
  const record = await refusedChange(world);
  commit(world, { 'src/caso.ts': 'um caso\n' });
  fs.symlinkSync(world.path('repo'), world.path('atalho'));
  assert.equal(record(world.path('atalho/src/caso.ts')).code, 0);
  assert.match(record(world.path('atalho/../fora.ts')).err, /precisa ser um arquivo de dentro do repositório/);
});

test('V12: nome que o sistema recusa recebe a mesma resposta, sem erro em inglês', async (t) => {
  const world = new AgentWorld(t);
  const record = await refusedChange(world);
  const long = 'a'.repeat(300);
  const { code, err } = record(long);
  assert.deepEqual([code, err], [1, `o caso precisa ser um arquivo com commit em ${world.path('repo')}: ${long} não existe`]);
  assert.match(record('package.json/caso.ts').err, /package\.json\/caso\.ts não existe$/);
});

test('V13: stats de um projeto que não pôde ser lido mostra o aviso junto da recusa', async (t) => {
  const world = new Deliveries(t);
  const bad = await world.deliver();
  fs.writeFileSync(world.runPath(bad, 'events.jsonl'), 'lixo\n{}\n');
  const { code, err } = world.cli('stats', 'demo');
  assert.deepEqual([code, err.trimEnd().split('\n')], [1, [
    'nenhuma execução do projeto demo', 'projetos: nenhum',
    `aviso: não consegui ler ${bad}: linha 1 de events.jsonl é ilegível; se ela era deste projeto, a sequência pode ser menor`,
  ]]);
});
