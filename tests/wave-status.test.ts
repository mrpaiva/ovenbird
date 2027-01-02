import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { UnreadableJournal } from '../src/run/journal.ts';
import { parseWave } from '../src/wave/events.ts';
import { currentWave, type WaveState } from '../src/wave/state.ts';
import { CLI, World } from './world.ts';

type Event = Record<string, unknown>;
type Ran = { code: number | null; out: string[]; err: string[] };

const issue = (number: number, ...after: number[]): Event => ({
  issue: `#${number}`, criteria: [1], ...(after.length === 0 ? {} : { after: after.map((one) => `#${one}`) }),
});
/** O começo da onda: as issues na ordem do arquivo, com `after` só onde o caso pede. */
const started = (issues: Event[] = [issue(46), issue(47, 46)], name = 'n'): Event => ({
  type: 'wave_started', name, project: 'loja', repository: '/x/repo', spec: 'docs/spec.md', base: 'a'.repeat(40),
  from: 'refs/heads/main', branch: 'onda/n', issues,
});
const runStarted = (part: string, run: string): Event => ({ type: 'run_started', part, run });
/** "Entrou": a execução começa e a parte é juntada. */
const joined = (part: string, run: string): Event[] => [runStarted(part, run), { type: 'part_joined', part, run, commit: 'b'.repeat(40) }];
const aside = (part: string, reason: string): Event => ({ type: 'part_aside', part, reason });
const ended = (state: string): Event => ({ type: 'wave_ended', state });

const lines = (text: string): string[] => (text === '' ? [] : text.replace(/\n$/, '').split('\n'));

const waveDir = (mundo: World, id: string): string => mundo.path('.local', 'state', 'ovenbird', 'waves', id);

/** O texto de `events.jsonl`: uma linha por evento, com uma quebra no fim de cada um. `tail` vai no fim, sem quebra. */
function journalText(events: Event[], { day = 30, tail = '' } = {}): string {
  const body = events.map((event, index) => {
    const seq = index + 1;
    return `${JSON.stringify({ v: 1, seq, at: `2026-12-${day}T10:00:${String(seq).padStart(2, '0')}.000Z`, ...event })}\n`;
  }).join('');
  return body + tail;
}

/** Uma pasta de onda escrita à mão: `lock` vazio e `events.jsonl` com o texto de `journalText`. */
function writeWave(mundo: World, id: string, events: Event[], { day = 30, tail = '' } = {}): void {
  writeRaw(mundo, id, journalText(events, { day, tail }));
}

/** Confere que o erro é um registro ilegível com exatamente esta mensagem. */
const unreadable = (message: string) => (error: unknown): boolean => error instanceof UnreadableJournal && error.message === message;

/** A pasta com o `lock` e o texto dado para `events.jsonl`, sem nenhum evento escrito pelo programa. */
function writeRaw(mundo: World, id: string, body: string): void {
  writeLock(mundo, id);
  fs.writeFileSync(path.join(waveDir(mundo, id), 'events.jsonl'), body);
}

function writeLock(mundo: World, id: string): void {
  fs.mkdirSync(waveDir(mundo, id), { recursive: true });
  fs.writeFileSync(path.join(waveDir(mundo, id), 'lock'), '');
}

/** `ovenbird wave status …`. Com `lockOf`, roda pelo `flock` com a trava dessa onda, como um condutor que a segura. */
function status(mundo: World, args: string[], { lockOf }: { lockOf?: string } = {}): Ran {
  const command = [process.execPath, CLI, 'wave', 'status', ...args];
  const [program, ...rest] = lockOf === undefined ? command : ['flock', path.join(waveDir(mundo, lockOf), 'lock'), ...command];
  const result = spawnSync(program!, rest, { cwd: mundo.home, env: mundo.env, encoding: 'utf8' });
  return { code: result.status, out: lines(result.stdout), err: lines(result.stderr) };
}

/** Cada arquivo de `waves/`, com a data de mudança e o tamanho: o que um comando de leitura não pode mudar. */
function snapshot(mundo: World): Record<string, string> {
  const root = mundo.path('.local', 'state', 'ovenbird');
  if (!fs.existsSync(root)) return {};
  const found: Record<string, string> = {};
  for (const name of fs.readdirSync(root, { recursive: true, encoding: 'utf8' })) {
    const file = path.join(root, name);
    const info = fs.statSync(file);
    if (info.isFile()) found[name] = `${info.mtimeMs} ${info.size} ${fs.readFileSync(file, 'utf8')}`;
    else found[name] = 'pasta';
  }
  return found;
}

test('issue 115, parte 6, critério 1: o estado sai dos eventos, uma linha por issue na ordem do arquivo', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [
    started([issue(46), issue(47, 46), issue(48, 46, 47), issue(51, 50), issue(49), issue(50, 49)]),
    ...joined('46', 'aaaaaa'),
    runStarted('47', 'bbbbbb'),
    runStarted('49', 'cccccc'),
    aside('49', 'o ticket se contradiz'),
  ]);
  assert.deepEqual(status(mundo, ['abc123'], { lockOf: 'abc123' }), {
    code: 0,
    out: [
      'onda n (abc123): running',
      'projeto loja, na branch onda/n, a partir de main',
      '1. #46: joined, pela execução aaaaaa',
      '2. #47, depois de #46: running, na execução bbbbbb',
      '3. #48, depois de #46 e #47: waiting',
      '4. #51, depois de #50: blocked',
      '5. #49: aside, pela execução cccccc: o ticket se contradiz',
      '6. #50, depois de #49: blocked',
    ],
    err: [],
  });
});

test('issue 115, parte 6, critério 1: aside sem execução sai sem o trecho "pela execução"', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started([issue(46)]), aside('46', 'o ticket se contradiz'), ended('cancelled')]);
  assert.equal(status(mundo, ['abc123']).out[2], '1. #46: aside: o ticket se contradiz');
});

test('issue 115, parte 6, critério 1: aside com execução mostra a última que começou, e outra execução depois volta a running', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started([issue(46)]), runStarted('46', 'aaaaaa'), aside('46', 'motivo'), ended('cancelled')]);
  assert.equal(status(mundo, ['abc123']).out[2], '1. #46: aside, pela execução aaaaaa: motivo');
  writeWave(mundo, 'def456', [started([issue(46)]), runStarted('46', 'aaaaaa'), aside('46', 'motivo'), runStarted('46', 'bbbbbb')], { day: 31 });
  assert.equal(status(mundo, ['def456'], { lockOf: 'def456' }).out[2], '1. #46: running, na execução bbbbbb');
});

test('issue 115, parte 6, critério 1: um after fora da lista não espera; a espera vale em cadeia nas duas ordens do arquivo', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started([issue(46, 99)]), ended('cancelled')]);
  assert.equal(status(mundo, ['abc123']).out[2], '1. #46, depois de #99: waiting');
  writeWave(mundo, 'def456', [started([issue(46), issue(47, 46), issue(48, 47)]), aside('46', 'motivo'), ended('cancelled')], { day: 31 });
  assert.deepEqual(status(mundo, ['def456']).out.slice(2), [
    '1. #46: aside: motivo', '2. #47, depois de #46: blocked', '3. #48, depois de #47: blocked',
  ]);
  writeWave(mundo, 'ghi789', [started([issue(48, 47), issue(47, 46), issue(46)]), aside('46', 'motivo'), ended('cancelled')], { day: 29 });
  assert.deepEqual(status(mundo, ['ghi789']).out.slice(2), [
    '1. #48, depois de #47: blocked', '2. #47, depois de #46: blocked', '3. #46: aside: motivo',
  ]);
});

test('issue 115, parte 6, critério 1: uma parte que já começou não vira blocked, mesmo com a dependência de lado', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [
    started([issue(46), issue(47, 46)]), runStarted('46', 'aaaaaa'), aside('46', 'motivo'), runStarted('47', 'bbbbbb'), ended('cancelled'),
  ]);
  assert.equal(status(mundo, ['abc123']).out[3], '2. #47, depois de #46: running, na execução bbbbbb');
});

test('issue 115, parte 6, critério 1: uma parte que entrou mostra a execução que entrou, não a última que começou', (t) => {
  const mundo = new World(t);
  const entered = joined('46', 'aaaaaa')[1]!;
  writeWave(mundo, 'abc123', [started([issue(46)]), runStarted('46', 'aaaaaa'), runStarted('46', 'bbbbbb'), entered, ended('finished')]);
  assert.equal(status(mundo, ['abc123']).out[2], '1. #46: joined, pela execução aaaaaa');
});

test('issue 115, parte 6, critério 1: nome, projeto, branches e execução com quebra saem numa linha só', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [
    { ...started([issue(46), issue(47)], 'n\num'), project: 'lo\nja', from: 'refs/heads/ma\nin', branch: 'onda/\nn' },
    runStarted('46', 'aaa\naaa'), ...joined('47', 'bbb\nbbb'), ended('cancelled'),
  ]);
  assert.deepEqual(status(mundo, ['abc123']).out, [
    'onda n um (abc123): cancelled', 'projeto lo ja, na branch onda/ n, a partir de ma in',
    '1. #46: running, na execução aaa aaa', '2. #47: joined, pela execução bbb bbb',
  ]);
  assert.deepEqual(status(mundo, []).out, ['abc123  n um  cancelled  1 de 2 issues na branch']);
  assert.deepEqual(status(mundo, ['x\ny']).err, ['não há uma onda x y']);
});

test('issue 115, parte 6, critério 2: uma onda que terminou sai com o fim que os eventos dizem, sem trava', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started(), ...joined('46', 'aaaaaa'), ...joined('47', 'bbbbbb'), ended('finished')]);
  writeWave(mundo, 'def456', [started(), ended('cancelled')], { day: 31 });
  const finished = status(mundo, ['abc123']);
  assert.equal(finished.code, 0);
  assert.equal(finished.out[0], 'onda n (abc123): finished');
  assert.equal(finished.out.at(-1), '2. #47, depois de #46: joined, pela execução bbbbbb');
  const cancelled = status(mundo, ['def456']);
  assert.equal(cancelled.out[0], 'onda n (def456): cancelled');
  assert.equal(cancelled.out.at(-1), '2. #47, depois de #46: waiting');
});

test('issue 115, parte 6, critério 3: uma onda que anda sem trava segurada sai como failed (interrupted); com a trava, running', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started(), runStarted('46', 'aaaaaa')]);
  const fallen = status(mundo, ['abc123']);
  assert.equal(fallen.code, 0);
  assert.equal(fallen.out[0], 'onda n (abc123): failed (interrupted)');
  assert.equal(fallen.out[2], '1. #46: running, na execução aaaaaa');
  const held = status(mundo, ['abc123'], { lockOf: 'abc123' });
  assert.equal(held.out[0], 'onda n (abc123): running');
  assert.equal(held.out[2], '1. #46: running, na execução aaaaaa');
});

test('issue 115, parte 6, critério 4: sem nenhuma onda, sai com nenhuma onda', (t) => {
  const mundo = new World(t);
  assert.deepEqual(status(mundo, []), { code: 0, out: ['nenhuma onda'], err: [] });
});

test('issue 115, parte 6, critério 4: uma linha por onda, da mais nova para a mais antiga, com a que não pode ser lida no fim', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started(), ...joined('46', 'aaaaaa'), ended('finished')]);
  writeWave(mundo, 'def456', [started([issue(46), issue(47, 46)], 'm'), ended('cancelled')], { day: 31 });
  writeWave(mundo, 'ghi789', [started([issue(46), issue(47, 46)], 'o')], { day: 29 });
  writeWave(mundo, 'zzz999', [started(), { type: 'foo' }]);
  assert.deepEqual(status(mundo, []), {
    code: 0,
    out: [
      'def456  m  cancelled  0 de 2 issues na branch',
      'abc123  n  finished  1 de 2 issues na branch',
      'ghi789  o  failed (interrupted)  0 de 2 issues na branch',
      'zzz999  não consegui ler: linha 2 de events.jsonl não é um evento conhecido',
    ],
    err: [],
  });
});

test('issue 115, parte 6, critério 4: a lista conta só as que entraram, e as ilegíveis vão pelo identificador', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started(), ...joined('46', 'aaaaaa'), aside('47', 'motivo'), ended('finished')]);
  writeWave(mundo, 'zzz999', [{ type: 'foo' }]);
  writeLock(mundo, 'bbb999');
  assert.deepEqual(status(mundo, []).out, [
    'abc123  n  finished  1 de 2 issues na branch',
    'bbb999  não consegui ler: events.jsonl não existe',
    'zzz999  não consegui ler: linha 1 de events.jsonl não é um evento conhecido',
  ]);
});

test('issue 115, parte 6, critério 4: com a mesma hora, a lista vai pelo identificador, e uma issue só diz "issue"', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'bbbbbb', [started([issue(46)]), ended('cancelled')]);
  writeWave(mundo, 'aaaaaa', [started([issue(46)]), ended('cancelled')]);
  assert.deepEqual(status(mundo, []).out, [
    'aaaaaa  n  cancelled  0 de 1 issue na branch',
    'bbbbbb  n  cancelled  0 de 1 issue na branch',
  ]);
});

test('issue 115, parte 6, critério 4: uma pasta cujo nome não é um identificador não aparece na lista', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'ABCDEF', [started(), ended('cancelled')]);
  assert.deepEqual(status(mundo, []), { code: 0, out: ['nenhuma onda'], err: [] });
});

test('issue 115, parte 6, critério 5: o identificador ou o nome acha a onda; a ambiguidade e a ausência saem com 1', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started(), ended('cancelled')]);
  const byName = status(mundo, ['n']);
  assert.equal(byName.code, 0);
  assert.equal(byName.out[0], 'onda n (abc123): cancelled');
  assert.deepEqual(status(mundo, ['x']), { code: 1, out: [], err: ['não há uma onda x'] });
  writeWave(mundo, 'def456', [started(), ended('cancelled')], { day: 31 });
  assert.deepEqual(status(mundo, ['n']), {
    code: 1, out: [], err: ['há mais de uma onda com o nome n: def456, abc123; use o identificador'],
  });
  writeWave(mundo, 'ghi789', [started([issue(46)], 'abc123'), ended('cancelled')]);
  const byId = status(mundo, ['abc123']);
  assert.equal(byId.code, 0);
  assert.equal(byId.out[0], 'onda n (abc123): cancelled');
});

test('issue 115, parte 6, critério 6: uma onda que não pode ser lida diz a linha, e sai com 1', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'zzz999', [started(), { type: 'foo' }]);
  assert.deepEqual(status(mundo, ['zzz999']), {
    code: 1, out: [], err: ['a onda zzz999 não pode ser lida: linha 2 de events.jsonl não é um evento conhecido'],
  });
  writeWave(mundo, 'yyy999', [started(), runStarted('99', 'aaaaaa')]);
  assert.deepEqual(status(mundo, ['yyy999']), {
    code: 1, out: [], err: ['a onda yyy999 não pode ser lida: linha 2 de events.jsonl cita a parte 99, que não está na onda'],
  });
  writeWave(mundo, 'xxx999', [started(), runStarted('46', 'aaaaaa')], { tail: '{"v":1,"se' });
  assert.deepEqual(status(mundo, ['xxx999'], { lockOf: 'xxx999' }), {
    code: 0,
    out: [
      'onda n (xxx999): running',
      'projeto loja, na branch onda/n, a partir de main',
      '1. #46: running, na execução aaaaaa',
      '2. #47, depois de #46: waiting',
    ],
    err: [],
  });
});

const PROBLEMS: [string, Event[], string][] = [
  ['linha 1 de events.jsonl não é o começo de uma onda', [runStarted('46', 'aaaaaa')], 'linha 1 de events.jsonl não é o começo de uma onda'],
  ['linha 3 de events.jsonl começa a onda de novo', [started(), runStarted('46', 'aaaaaa'), started()], 'linha 3 de events.jsonl começa a onda de novo'],
  ['linha 3 de events.jsonl vem depois do fim da onda', [started(), ended('finished'), runStarted('46', 'aaaaaa')], 'linha 3 de events.jsonl vem depois do fim da onda'],
  ['linha 3 de events.jsonl vem depois do fim da onda, mesmo que seja outro começo', [started(), ended('finished'), started()], 'linha 3 de events.jsonl vem depois do fim da onda'],
];

for (const [name, events, expected] of PROBLEMS) {
  test(`issue 115, parte 6, critério 6: ${name}`, (t) => {
    const mundo = new World(t);
    writeWave(mundo, 'abc123', events);
    assert.deepEqual(status(mundo, ['abc123']), { code: 1, out: [], err: [`a onda abc123 não pode ser lida: ${expected}`] });
  });
}

test('issue 115, parte 6, critério 6: um registro sem nenhum evento, ou sem o arquivo, é recusado', (t) => {
  const mundo = new World(t);
  writeRaw(mundo, 'abc123', '');
  assert.deepEqual(status(mundo, ['abc123']), { code: 1, out: [], err: ['a onda abc123 não pode ser lida: events.jsonl não tem nenhum evento'] });
  writeLock(mundo, 'def456');
  assert.deepEqual(status(mundo, ['def456']), { code: 1, out: [], err: ['a onda def456 não pode ser lida: events.jsonl não existe'] });
  fs.mkdirSync(path.join(waveDir(mundo, 'def456'), 'events.jsonl'));
  assert.deepEqual(status(mundo, ['def456']).err, ['a onda def456 não pode ser lida: não consegui abrir events.jsonl: EISDIR']);
});

test('issue 115, parte 6, critério 6: seq errado e linha que não é JSON têm os textos do registro de uma execução', (t) => {
  const mundo = new World(t);
  writeRaw(mundo, 'abc123', [
    { v: 1, seq: 1, at: '2026-12-30T10:00:01.000Z', ...started() },
    { v: 1, seq: 5, at: '2026-12-30T10:00:02.000Z', ...ended('finished') },
  ].map((event) => `${JSON.stringify(event)}\n`).join(''));
  assert.deepEqual(status(mundo, ['abc123']).err, ['a onda abc123 não pode ser lida: linha 2 de events.jsonl tem seq 5, e o esperado era 2']);
  writeRaw(mundo, 'def456', `${JSON.stringify({ v: 1, seq: 1, at: '2026-12-30T10:00:01.000Z', ...started() })}\nisso não é JSON\n${JSON.stringify({ v: 1, seq: 3, at: '2026-12-30T10:00:03.000Z', ...ended('finished') })}\n`);
  assert.deepEqual(status(mundo, ['def456']).err, ['a onda def456 não pode ser lida: linha 2 de events.jsonl é ilegível']);
});

test('issue 115, parte 6, critério 6: a última linha cortada é ignorada, com ou sem quebra, e a que sobra conta', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started(), runStarted('46', 'aaaaaa')], { tail: '{"v":1,"se\n' });
  assert.equal(status(mundo, ['abc123'], { lockOf: 'abc123' }).out[2], '1. #46: running, na execução aaaaaa');
  writeWave(mundo, 'def456', [started(), runStarted('46', 'aaaaaa')], { tail: '{"v":1,"se' });
  assert.equal(status(mundo, ['def456'], { lockOf: 'def456' }).out[2], '1. #46: running, na execução aaaaaa');
});

test('issue 115, parte 6, critério 6: cada campo que falta, ou que é de outro tipo, é recusado com a linha dele', () => {
  const base: Record<string, Event> = {
    wave_started: started(),
    run_started: runStarted('46', 'aaaaaa'),
    part_joined: joined('46', 'aaaaaa')[1]!,
    part_aside: aside('46', 'motivo'),
    wave_ended: ended('finished'),
  };
  const fields: Record<string, string[]> = {
    wave_started: ['name', 'project', 'repository', 'spec', 'base', 'from', 'branch', 'issues'],
    run_started: ['part', 'run'],
    part_joined: ['part', 'run', 'commit'],
    part_aside: ['part', 'reason'],
    wave_ended: ['state'],
  };
  /** Os eventos de um caso: o começo quando o caso é o começo; senão, o começo e depois o evento, que é a linha 2. */
  const eventsOf = (type: string, event: Event): Event[] => (type === 'wave_started' ? [event] : [started(), event]);

  // Antes de tirar campos, prova que cada evento de `base` é aceito sem mudança: a recusa abaixo é do campo, não de outra coisa.
  for (const type of Object.keys(fields)) {
    const events = eventsOf(type, base[type]!);
    const parsed = parseWave(Buffer.from(journalText(events)));
    assert.deepEqual(parsed.map(({ v, seq, at, ...rest }) => rest), events, type);
  }

  for (const [type, names] of Object.entries(fields)) {
    for (const field of names) {
      for (const value of [undefined, 1]) {
        const changed: Event = { ...base[type]! };
        if (value === undefined) delete changed[field];
        else changed[field] = value;
        const line = type === 'wave_started' ? 1 : 2;
        assert.throws(
          () => parseWave(Buffer.from(journalText(eventsOf(type, changed)))),
          unreadable(`linha ${line} de events.jsonl não é um evento conhecido`),
          `${type}.${field}=${String(value)}`,
        );
      }
    }
  }
  const badIssues: unknown[] = [
    [], 'x', [{ issue: '#46' }], [{ issue: '46', criteria: [1] }], [{ issue: '#46', criteria: [0] }],
    [{ issue: '#46', criteria: [1], after: 'x' }], [{ issue: '#46', criteria: [1], allows: 'x' }],
    [{ issue: '#46x', criteria: [1] }], [{ issue: '#46', criteria: [1.5] }],
    [{ issue: '#46', criteria: [1], after: ['x'] }], [{ issue: '#46', criteria: [1], allows: [1] }],
  ];
  for (const issues of badIssues) {
    assert.throws(
      () => parseWave(Buffer.from(journalText([started(issues as Event[])]))),
      unreadable('linha 1 de events.jsonl não é um evento conhecido'),
      JSON.stringify(issues),
    );
  }
  assert.throws(
    () => parseWave(Buffer.from(journalText([started(), ended('other')]))),
    unreadable('linha 2 de events.jsonl não é um evento conhecido'),
  );
});

test('issue 115, parte 6, critério 6: um campo errado chega à pessoa com a onda e a linha, e sai com 1', (t) => {
  const mundo = new World(t);
  // `name: undefined` não vai para o JSON: a linha fica sem o campo.
  writeWave(mundo, 'abc123', [{ ...started(), name: undefined }]);
  writeWave(mundo, 'def456', [started(), { type: 'run_started', part: 46, run: 'aaaaaa' }], { day: 31 });
  assert.deepEqual(status(mundo, ['abc123']), {
    code: 1, out: [], err: ['a onda abc123 não pode ser lida: linha 1 de events.jsonl não é um evento conhecido'],
  });
  assert.deepEqual(status(mundo, ['def456']), {
    code: 1, out: [], err: ['a onda def456 não pode ser lida: linha 2 de events.jsonl não é um evento conhecido'],
  });
});

test('issue 115, parte 6, critério 6: campo a mais num evento é aceito, como no registro de uma execução', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started(), { ...runStarted('46', 'aaaaaa'), extra: 'sobra' }]);
  assert.equal(status(mundo, ['abc123'], { lockOf: 'abc123' }).out[2], '1. #46: running, na execução aaaaaa');
});

test('issue 115, parte 6, critério 6: uma linha que não é evento conhecido, no meio, é recusada mesmo com a última cortada', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started(), { type: 'foo' }], { tail: '{"v":1,"se' });
  assert.deepEqual(status(mundo, ['abc123']).err, ['a onda abc123 não pode ser lida: linha 2 de events.jsonl não é um evento conhecido']);
});

test('issue 115, parte 6, critério 6: o texto de um evento sai numa linha só, no nome e no motivo', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started([issue(46)], 'n\ntexto'), runStarted('46', 'aaaaaa'), aside('46', 'um\ndois'), ended('cancelled')]);
  assert.deepEqual(status(mundo, ['abc123']), {
    code: 0,
    out: ['onda n texto (abc123): cancelled', 'projeto loja, na branch onda/n, a partir de main', '1. #46: aside, pela execução aaaaaa: um dois'],
    err: [],
  });
});

const state = (status: WaveState['status'], lastSeq: number): WaveState => ({
  name: 'n', project: 'loja', branch: 'onda/n', from: 'refs/heads/main', startedAt: '2026-12-30T10:00:01.000Z', lastSeq, status, parts: [],
});

/** As leituras de uma onda, uma a uma: a última repete quando acabam. */
function reads(...seen: WaveState[]): () => WaveState {
  let at = 0;
  return () => seen[Math.min(at++, seen.length - 1)]!;
}

test('issue 115, parte 6, critério 2: uma onda que termina entre a trava e os eventos sai como terminou', () => {
  assert.equal(currentWave(() => false, reads(state('finished', 4))).status, 'finished');
});

test('issue 115, parte 6, critério 2: uma onda que termina na segunda leitura sai como terminou', () => {
  assert.equal(currentWave(() => false, reads(state('running', 3), state('finished', 4))).status, 'finished');
});

test('issue 115, parte 6, critério 3: uma trava presa sem dono à vista deixa a onda running', () => {
  assert.equal(currentWave(() => false, reads(state('running', 3)), () => true).status, 'running');
});

test('issue 115, parte 6, critério 3: uma onda que não muda em duas leituras, sem trava, sai como interrompida; com condutor, não', () => {
  const fallen = currentWave(() => false, reads(state('running', 3)));
  assert.equal(fallen.status, 'failed');
  assert.equal(fallen.reason, 'interrupted');
  assert.equal(currentWave(() => true, reads(state('running', 3))).status, 'running');
});

test('issue 115, parte 6, critério 3: o comando não cria nem muda nada em waves/', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started(), runStarted('46', 'aaaaaa')]);
  writeWave(mundo, 'def456', [started(), ended('cancelled')], { day: 31 });
  const before = snapshot(mundo);
  status(mundo, []);
  status(mundo, ['abc123']);
  status(mundo, ['abc123'], { lockOf: 'abc123' });
  status(mundo, ['def456']);
  status(mundo, ['x']);
  assert.deepEqual(snapshot(mundo), before);
});

test('issue 115, parte 6, critério 1: --json, antes ou depois do nome, e dois argumentos saem com 2', (t) => {
  const mundo = new World(t);
  writeWave(mundo, 'abc123', [started(), ended('cancelled')]);
  for (const args of [['--json'], ['abc123', '--json'], ['--json', 'abc123'], ['abc123', 'extra']]) {
    const result = status(mundo, args);
    assert.equal(result.code, 2, args.join(' '));
    assert.ok(result.err.includes('  ovenbird wave status [onda]'), result.err.join('\n'));
    assert.equal(result.err[0], `argumento inesperado: ${args.find((arg) => arg.startsWith('-')) ?? args[1]}`);
  }
});
