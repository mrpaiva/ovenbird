import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import type { Board } from '../src/board/board.ts';
import * as figures from '../src/evaluation/figures.ts';
import * as report from '../src/terminal/report.ts';
import { World } from './world.ts';

const ROOT = path.join(import.meta.dirname, '..');
const NAMES = ['casesIfThere', 'money', 'runtimeIfThere', 'toTimes', 'toUsage'];
/** Hora fixa dos eventos: o leitor usa o relógio só para dizer há quanto tempo, e o teste não confere isso. */
const AT = '2026-01-01T11:59:00.000Z';

test('módulos, critério 13: o leitor do quadro abre e escreve o quadro sem report.ts nem cli.ts', async (t) => {
  const world = new World(t);
  const motor = world.path('motor');
  fs.cpSync(path.join(ROOT, 'src'), path.join(motor, 'src'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(motor, 'package.json'));
  fs.rmSync(path.join(motor, 'src', 'terminal'), { recursive: true });
  fs.rmSync(path.join(motor, 'src', 'cli.ts'));

  const dir = world.runPath('aaaaa1');
  fs.mkdirSync(path.join(dir, 'flow'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'ticket.md'), '# T\n');
  fs.writeFileSync(path.join(dir, 'lock'), '');
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: world.path('repo'), flow: 'flow.json' }));
  fs.writeFileSync(path.join(dir, 'runtime.json'), JSON.stringify({ version: 1, roles: {}, limits: { usd: 5, minutes: 45 } }));
  const flow = JSON.parse(fs.readFileSync(path.join(ROOT, 'examples', 'entrega', 'flow', 'flow.json'), 'utf8'));
  fs.writeFileSync(path.join(dir, 'flow', 'flow.json'), JSON.stringify({ ...flow, start: 'implement' }));
  const eventos = [
    { type: 'run_created', project: 'loja', flow: 'f' },
    { type: 'baseline', checks: [], evidence: 'x' },
    { type: 'step_started', step: 'implement', visit: 1, interrupted: false },
    { type: 'paused', step: 'implement', reason: 'cost_limit', detail: 'd' },
  ];
  fs.writeFileSync(path.join(dir, 'events.jsonl'), eventos.map((evento, i) => `${JSON.stringify({ v: 1, seq: i + 1, at: AT, ...evento })}\n`).join(''));

  world.program = path.join(motor, 'src', 'board-feed.ts');
  const { code, out, err } = world.cli();
  assert.equal(code, 0, err);
  const quadro = JSON.parse(out) as Board;
  const cartao = quadro.cards.find(({ run }) => run === 'aaaaa1');
  assert.equal(cartao?.wait?.why, 'Continuar libera mais US$ 5,00.');
});

test('módulos, critério 24: as cinco contas estão em figures.ts, e report.ts não as declara nem as exporta', () => {
  for (const name of NAMES) assert.equal(typeof (figures as Record<string, unknown>)[name], 'function', `figures.ts exporta ${name}`);
  const exported = Object.keys(report);
  for (const name of NAMES) assert.ok(!exported.includes(name), `report.ts não exporta ${name}`);
  const text = fs.readFileSync(path.join(ROOT, 'src', 'terminal', 'report.ts'), 'utf8');
  for (const name of NAMES) assert.doesNotMatch(text, new RegExp(`\\b(?:function|const|let)\\s+${name}\\b`), `report.ts não declara ${name}`);
  assert.equal(figures.money(1234.5), '1234,50');
});
