import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type TestContext, test } from 'node:test';
import { opencodeProblems, plantCode } from '../src/preflight.ts';
import { type RuntimePlan, cloudWarnings } from '../src/runtime.ts';
import { BRIDGE_COMMAND, findOnPath, opencodeBox, writeBoxFiles } from '../src/sandbox.ts';
import { AgentWorld, agent, agentSteps, RUNTIME } from './agents.ts';
import { DraftWorld, TICKET_RUNTIME } from './drafts.ts';
import { DeliveryWorld } from './deliveries.ts';
import { ShortWorld, SHORT_RUNTIME } from './shorts.ts';
import { World } from './world.ts';

// Os casos que só leem texto (a conferência como função, a lista de avisos e a recusa do `run`) rodam em qualquer máquina.
// Os que abrem o `bwrap` pulam com o motivo escrito quando o `bwrap` desta máquina não cria o namespace.
// Para rodar tudo: `npm run limitado -- node --test tests/opencode-check.test.ts` numa máquina com bwrap e um opencode de terminal.

const CLAUDE = { program: 'claude-code', model: 'm', effort: 'low' };
const MODEL = 'opencode/deepseek-v4.1-flash-free';
const OC = (model: string): object => ({ program: 'opencode', model });
const REFUSAL = 'o opencode ainda não escreve o código nesta versão do Ovenbird; use "claude-code"';
const HINT = 'instale o de terminal por https://opencode.ai';
const PATH_LINE = 'não achei o programa opencode no PATH; instale por https://opencode.ai';
const BOX = 'a caixa do opencode não isola: ';
const BWRAP_HINT = 'confira o bwrap com: bwrap --unshare-all --ro-bind / / true';
const AVISO = (model: string): string => `aviso: quem escreve o código é ${model}, na nuvem: o ticket, o plano e o que ele ler do projeto saem deste computador para opencode.ai; o que cada modelo faz com os dados está em https://opencode.ai/docs/zen/`;

/** Um bwrap de verdade precisa criar o namespace. Sem ele, os casos que abrem a caixa não rodam aqui. */
const REAL_BWRAP = findOnPath('bwrap');
const BWRAP_OK = REAL_BWRAP !== undefined && spawnSync(REAL_BWRAP, ['--unshare-all', '--ro-bind', '/', '/', 'true'], { encoding: 'utf8' }).status === 0;
const BWRAP_SKIP = BWRAP_OK ? false : 'o bwrap desta máquina não cria o namespace: este caso abre a caixa e não roda aqui';

/** O texto de uma linha de `printf`, que o opencode de mentira imprime; `err` manda para a saída de erro. */
const say = (text: string, to: 'out' | 'err' = 'out'): string => `printf '%s\\n' '${text}'${to === 'err' ? ' >&2' : ''}`;

// ---- Critério 1 e 2 como função: `opencodeProblems` e `cloudWarnings` recebem o que o programa disse.

const base = { version: 'opencode v2.6.7\n', models: 'opencode/a\nopencode/b\n', planted: false, wanted: ['opencode/a'] };
const problemas = (troca: Partial<typeof base & { failed: string }> = {}): string[] => opencodeProblems({ ...base, ...troca });
const plano = (roles: object, short?: object): RuntimePlan => ({ version: 1, roles, short, limits: { usd: 1, minutes: 1 } }) as unknown as RuntimePlan;

test('issue 171, parte E2, critério 1: uma versão que serve e modelos que a lista tem não dão problema', () => {
  assert.deepEqual(
    [problemas(), problemas({ version: '2.6.7\n' }), problemas({ version: 'opencode v2.10.0\n' }), problemas({ wanted: ['opencode/a', 'opencode/b'] })],
    [[], [], [], []],
  );
});

test('issue 171, parte E2, critério 1: a versão 2.6.6, e uma saída que não diz a versão, têm as linhas do ticket', () => {
  assert.deepEqual(problemas({ version: 'opencode v2.6.6\n' }), ['o opencode é a versão 2.6.6, e a mínima é 2.6.7; atualize o opencode']);
  assert.deepEqual(problemas({ version: 'opencode-rune 2.6.7 (stable)\n', models: '', planted: true }), [`o programa opencode não diz a versão dele: opencode-rune 2.6.7 (stable); ${HINT}`]);
  assert.deepEqual(problemas({ version: '' }), [`o programa opencode não diz a versão dele: nenhuma resposta; ${HINT}`]);
});

test('issue 171, parte E2, critério 1: modelo que a lista não tem sai uma vez por modelo diferente, com os que ele oferece', () => {
  assert.deepEqual(problemas({ wanted: ['opencode/xyz', 'opencode/a', 'opencode/xyz'] }), ['o opencode 2.6.7 não oferece opencode/xyz sem conta; os que ele oferece: opencode/a, opencode/b']);
  assert.deepEqual(problemas({ models: 'outro/xyz\nopencode/a\n', wanted: ['opencode/xyz'] }), ['o opencode 2.6.7 não oferece opencode/xyz sem conta; os que ele oferece: opencode/a']);
  assert.deepEqual(problemas({ models: '', wanted: ['opencode/a'] }), ['o opencode 2.6.7 não oferece opencode/a sem conta; os que ele oferece: nenhum']);
});

test('issue 171, parte E2, critério 1: opencode models que falha ou não diz nada sai sem linha de modelo', () => {
  assert.deepEqual(problemas({ models: '', failed: 'Unexpected server error\n' }), ['o opencode 2.6.7 não listou os modelos: Unexpected server error']);
  assert.deepEqual(problemas({ models: '', failed: '' }), ['o opencode 2.6.7 não listou os modelos: nenhuma resposta']);
  assert.deepEqual(problemas({ models: 'opencode/a\n', failed: 'x', wanted: ['opencode/xyz'] }), ['o opencode 2.6.7 não listou os modelos: x']);
});

test('issue 171, parte E2, critério 1: o que o programa disse sai numa linha, sem controle, e corta em 300 letras', () => {
  assert.deepEqual(problemas({ version: `${'x'.repeat(301)}\n` }), [`o programa opencode não diz a versão dele: ${'x'.repeat(300)}; ${HINT}`]);
  assert.deepEqual(problemas({ models: '', failed: 'erro\nlinha dois\x07\n' }), ['o opencode 2.6.7 não listou os modelos: erro linha dois']);
});

test('issue 171, parte E2, critério 2: um plugin ou servidor plantado roda, e o opencode 2.8.0 é recusado com a linha do ticket', () => {
  const linha = 'o opencode 2.8.0 roda código que está dentro do projeto, e o Ovenbird não conseguiu impedir; use a versão 2.6.7 ou "claude-code"';
  assert.deepEqual(problemas({ version: 'opencode v2.8.0\n', planted: true }), [linha]);
  assert.deepEqual(problemas({ version: 'opencode v2.6.6\n', planted: true, models: '' }), ['o opencode é a versão 2.6.6, e a mínima é 2.6.7; atualize o opencode']);
  assert.deepEqual(problemas({ version: '', planted: true }), [`o programa opencode não diz a versão dele: nenhuma resposta; ${HINT}`]);
  assert.deepEqual(problemas({ version: 'opencode v2.8.0\n', planted: true, models: '', failed: 'x' }), [linha, 'o opencode 2.8.0 não listou os modelos: x']);
});

// ---- Critério 3 e 5 como função: o aviso sai uma vez por modelo do opencode, e só quando o fluxo usa o papel.

test('issue 171, parte E2, critério 3: o aviso do modelo tem o texto do ticket, e um modelo só sai uma vez', () => {
  assert.deepEqual(cloudWarnings(plano({ implementer: OC(MODEL) }), false), [AVISO(MODEL)]);
  const roles = { implementer: OC('opencode/a') };
  const mesmo = cloudWarnings(plano(roles, { implementer: OC('opencode/a') }), true);
  const outro = cloudWarnings(plano(roles, { implementer: OC('opencode/b') }), true);
  const semCurto = cloudWarnings(plano(roles, { implementer: OC('opencode/b') }), false);
  assert.deepEqual([mesmo.length, outro.length, semCurto.length], [1, 2, 1]);
  assert.ok(outro[0]!.includes('opencode/a,') && outro[1]!.includes('opencode/b,'), 'o de roles vem antes do de short');
});

test('issue 171, parte E2, critério 5: uma configuração só com o Claude Code não avisa, nem com o opencode só num caminho sem o papel', () => {
  assert.deepEqual([cloudWarnings(plano({ implementer: CLAUDE }), false), cloudWarnings(plano({ implementer: CLAUDE }, { implementer: OC('opencode/a') }), false)], [[], []]);
});

// ---- Os casos que chegam à recusa do `run`, ao `check` e ao `ticket`: a máquina é a de mentira, com o opencode de mentira no PATH.

/** Um projeto cujo implementer é o opencode `roles` e, se dado, o `short`. */
function opencodeWorld(t: TestContext, roles: string, short?: string): ShortWorld {
  return new ShortWorld(t, {
    runtime: {
      ...SHORT_RUNTIME,
      roles: { ...SHORT_RUNTIME.roles, implementer: OC(roles) },
      ...(short === undefined ? {} : { short: { ...SHORT_RUNTIME.short, implementer: OC(short) } }),
    },
  });
}

type Fake = { version?: string; models?: string[]; body?: string; roda?: string; marca?: string };
/**
 * O opencode de mentira: `--version` e `models`, e qualquer outro argumento sai com 9. `marca` é um arquivo que ele cria quando roda.
 * `roda` é um comando que `models` roda antes de listar, como um plugin plantado: a lista sai depois dele, do jeito de sempre.
 * `body` troca a lista inteira, e serve para os casos em que ela falha ou não termina.
 */
function fakeOpencode(world: World, { version = say('opencode v2.6.7'), models = [MODEL], body, roda, marca }: Fake = {}): void {
  const list = models.length === 0 ? ':' : `printf '%s\\n' ${models.map((model) => `'${model}'`).join(' ')}`;
  const touch = marca === undefined ? '' : `touch '${marca}'\n`;
  const antes = roda === undefined ? '' : `${roda}; `;
  fs.writeFileSync(world.path('bin/opencode'), `#!/bin/sh\n${touch}case "$1" in\n  --version) ${version} ;;\n  models) ${antes}${body ?? list} ;;\n  *) exit 9 ;;\nesac\n`, { mode: 0o755 });
}

/**
 * Um `bwrap` de mentira, que grava os argumentos de cada caixa e segue para o de verdade. Nas caixas do opencode, o modo
 * muda o que a caixa alcança: `pessoal` mostra a pasta pessoal, `arquivos` mostra um arquivo de fora, `rede` põe a rede,
 * e `falha` não abre a caixa. Os caminhos são por extenso: o `runInBox` abre o programa com o ambiente vazio.
 */
function fakeBwrap(world: World, mode: 'registra' | 'pessoal' | 'arquivos' | 'rede' | 'falha' = 'registra'): void {
  fs.mkdirSync(world.path('registro'), { recursive: true });
  const script = `#!${process.execPath}
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
fs.writeFileSync(${JSON.stringify(world.path('registro'))} + '/' + process.pid + '.txt', args.join('\\n'));
const extra = [];
if (args.includes('/opt/opencode/opencode')) {
  if (${JSON.stringify(mode)} === 'falha') process.exit(1);
  if (${JSON.stringify(mode)} === 'pessoal') extra.push('--ro-bind', ${JSON.stringify(world.home)}, ${JSON.stringify(world.home)});
  if (${JSON.stringify(mode)} === 'rede') extra.push('--share-net');
  if (${JSON.stringify(mode)} === 'arquivos') {
    const passwd = path.join(path.dirname(args[args.indexOf('/etc/opencode/opencode.json') - 1]), 'passwd');
    fs.writeFileSync(passwd, '');
    extra.push('--ro-bind', passwd, passwd);
  }
}
const at = args.indexOf('--');
const r = spawnSync(${JSON.stringify(REAL_BWRAP)}, [...args.slice(0, at), ...extra, ...args.slice(at)], { stdio: 'inherit' });
process.exit(r.status ?? 1);
`;
  fs.writeFileSync(world.path('bin/bwrap'), script, { mode: 0o755 });
}

/** O que cada caixa que o `bwrap` de mentira viu: uma lista de argumentos por caixa. */
function registro(world: World): string[][] {
  return fs.readdirSync(world.path('registro')).map((file) => fs.readFileSync(world.path('registro', file), 'utf8').split('\n'));
}

const checar = (world: World): { code: number | null; out: string; err: string } => world.cli('check', 'project.json', 'ticket.md');

test('issue 171, parte E2, critério 4: run recusa com a linha da recusa, sem aviso e sem criar nada, mesmo com o opencode certo', (t) => {
  const world = opencodeWorld(t, MODEL);
  fakeOpencode(world);
  const result = world.cli('run', 'project.json', 'ticket.md');
  assert.equal(result.code, 1, result.err);
  assert.equal(result.err, `${REFUSAL}\n`);
  assert.equal(result.out, '');
  assert.equal(fs.existsSync(world.path('.local')), false, 'não pode criar nada');
});

test('issue 171, parte E2, critério 4: check e ticket não recusam por isso: a saída não tem a recusa', (t) => {
  const world = opencodeWorld(t, MODEL);
  fakeOpencode(world);
  assert.doesNotMatch(checar(world).err, /ainda não escreve o código/);
  const draft = new DraftWorld(t, {}, { runtime: { ...TICKET_RUNTIME, roles: { ...TICKET_RUNTIME.roles, implementer: OC(MODEL) } } });
  fakeOpencode(draft);
  assert.doesNotMatch(draft.cli('ticket', 'loja', '25').err, /ainda não escreve o código/);
});

test('issue 171, parte E2, critério 1: sem o opencode no PATH, check diz a linha de instalação, e nada mais', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  world.onlyPrograms('node', 'git', 'bwrap', 'claude', 'flock', 'sh');
  const result = checar(world);
  assert.equal(result.code, 1, result.err);
  assert.equal(result.err, `${PATH_LINE}\n`);
});

test('issue 171, parte E2, critério 1: ticket sem o opencode no PATH recusa com a linha do PATH, sem chamar a issue e sem gravar ticket', { skip: BWRAP_SKIP }, (t) => {
  const world = new DraftWorld(t, {}, { runtime: { ...TICKET_RUNTIME, roles: { ...TICKET_RUNTIME.roles, implementer: OC(MODEL) } } });
  world.onlyPrograms('node', 'git', 'bwrap', 'claude', 'flock', 'sh', 'gh');
  const result = world.cli('ticket', 'loja', '25');
  assert.equal(result.code, 1, result.err);
  assert.equal(result.err, `${PATH_LINE}\n`);
  assert.deepEqual(world.gh.calls, []);
  assert.deepEqual(world.tickets(), []);
});

test('issue 171, parte E2, critério 1: o programa que não diz a versão, como o de janela, sai com o que disse, na saída comum ou na de erro', { skip: BWRAP_SKIP }, (t) => {
  for (const to of ['out', 'err'] as const) {
    const world = opencodeWorld(t, MODEL);
    fakeOpencode(world, { version: say('opencode-rune 2.6.7 (stable)', to) });
    const result = checar(world);
    assert.equal(result.code, 1, result.err);
    assert.equal(result.err, `o programa opencode não diz a versão dele: opencode-rune 2.6.7 (stable); ${HINT}\n`);
  }
  const silencioso = opencodeWorld(t, MODEL);
  fakeOpencode(silencioso, { version: ':' });
  assert.equal(checar(silencioso).err, `o programa opencode não diz a versão dele: nenhuma resposta; ${HINT}\n`);
});

test('issue 171, parte E2, critério 1: versão 2.6.6 sai só com a linha da versão; 2.6.7 passa com válido', { skip: BWRAP_SKIP }, (t) => {
  const velho = opencodeWorld(t, MODEL);
  fakeOpencode(velho, { version: say('opencode v2.6.6') });
  assert.equal(checar(velho).err, 'o opencode é a versão 2.6.6, e a mínima é 2.6.7; atualize o opencode\n');
  const novo = opencodeWorld(t, MODEL);
  fakeOpencode(novo);
  const result = checar(novo);
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /válido\n$/);
});

test('issue 171, parte E2, critério 1: dois modelos que faltam saem em duas linhas, na ordem de roles e short', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, 'opencode/xyz', 'opencode/abc');
  fakeOpencode(world, { models: ['opencode/a'] });
  const result = checar(world);
  assert.equal(result.code, 1, result.err);
  assert.equal(result.err, [
    'o opencode 2.6.7 não oferece opencode/xyz sem conta; os que ele oferece: opencode/a',
    'o opencode 2.6.7 não oferece opencode/abc sem conta; os que ele oferece: opencode/a',
    '',
  ].join('\n'));
});

test('issue 171, parte E2, critério 1: opencode models que falha, ou não diz nada, sai com a linha da lista e sem linha de modelo', { skip: BWRAP_SKIP }, (t) => {
  const falhou = opencodeWorld(t, MODEL);
  fakeOpencode(falhou, { body: `printf '%s\\n' 'Unexpected server error' >&2; exit 1` });
  assert.equal(checar(falhou).err, 'o opencode 2.6.7 não listou os modelos: Unexpected server error\n');
  const calado = opencodeWorld(t, MODEL);
  fakeOpencode(calado, { body: 'exit 1' });
  assert.equal(checar(calado).err, 'o opencode 2.6.7 não listou os modelos: nenhuma resposta\n');
  const saidaComum = opencodeWorld(t, MODEL);
  fakeOpencode(saidaComum, { body: `printf '%s\\n' 'erro na saída comum'; exit 1` });
  assert.equal(checar(saidaComum).err, 'o opencode 2.6.7 não listou os modelos: erro na saída comum\n');
});

test('issue 171, parte E2, critério 1: opencode models que não termina é encerrado no prazo e sai como nenhuma resposta', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  // O prazo de 20 s da caixa vira 1 s, só para a chamada de `models`: o teste não espera 20 s.
  fs.writeFileSync(world.path('prazo.mjs'), `import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const spawn = cp.spawn;
cp.spawn = (file, args, options) => spawn(file, args, args?.includes('models') && options?.timeout !== undefined ? { ...options, timeout: options.timeout / 20 } : options);
syncBuiltinESMExports();
`);
  world.env.NODE_OPTIONS = `--import ${world.path('prazo.mjs')}`;
  fakeOpencode(world, { body: 'sleep 60' });
  assert.equal(checar(world).err, 'o opencode 2.6.7 não listou os modelos: nenhuma resposta\n');
});

test('issue 171, parte E2, critério 1: a caixa do opencode não isola: a linha começa pelo texto dela, e sai sozinha, mesmo com versão antiga', { skip: BWRAP_SKIP }, (t) => {
  const casos: [Parameters<typeof fakeBwrap>[1], string][] = [
    ['pessoal', 'de dentro dá para alcançar a pasta pessoal'],
    ['rede', 'de dentro dá para alcançar a rede'],
    ['arquivos', 'de dentro dá para alcançar arquivos de fora'],
    ['falha', 'ela não abriu'],
  ];
  for (const [mode, why] of casos) {
    const world = opencodeWorld(t, MODEL);
    fakeOpencode(world, { version: say('opencode v2.6.6') });
    fakeBwrap(world, mode);
    assert.equal(checar(world).err, `${BOX}${why}; ${BWRAP_HINT}\n`, mode);
  }
});

test('issue 171, parte E2, critério 1: sem o programa e sem a caixa que isola, sai só a linha da caixa', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  world.onlyPrograms('node', 'git', 'claude', 'flock', 'sh');
  fakeBwrap(world, 'rede');
  fs.copyFileSync(world.path('bin/bwrap'), world.path('only/bwrap'));
  assert.equal(checar(world).err, `${BOX}de dentro dá para alcançar a rede; ${BWRAP_HINT}\n`);
});

test('issue 171, parte E2, critério 1: com a pessoa em /home/agent, a pasta .local da própria caixa não conta como pasta pessoal', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  fakeOpencode(world);
  // O login fica na pasta de teste, e o HOME é o da caixa: a pasta de dados do opencode aparece dentro de /home/agent.
  fs.writeFileSync(world.path('claude.json'), JSON.stringify({ ...SHORT_RUNTIME, roles: { ...SHORT_RUNTIME.roles, implementer: OC(MODEL) }, login: world.path('.claude') }));
  world.env.HOME = '/home/agent';
  const result = checar(world);
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /válido\n$/);
});

test('issue 171, parte E2, critério 1: a conferência do opencode é feita pela ponte, sem rede, e só com --version e models', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  fakeOpencode(world);
  fakeBwrap(world);
  assert.equal(checar(world).code, 0);
  const caixas = registro(world).filter((args) => args.includes('/opt/opencode/opencode'));
  // Três caixas: a de isolamento (que termina com a pasta da própria caixa), e a ponte com `--version` e com `models`.
  assert.deepEqual(caixas.map((args) => args.at(-1)).sort(), ['--version', '.local', 'models']);
  // Depois do `--` vem o comando da caixa. Só as duas chamadas à ponte começam por ela: a de isolamento não passa.
  const pelaPonte = caixas
    .map((args) => args.slice(args.indexOf('--') + 1))
    .filter((cmd) => BRIDGE_COMMAND.every((item, i) => cmd[i] === item))
    .map((cmd) => cmd.slice(BRIDGE_COMMAND.length))
    .sort();
  assert.deepEqual(pelaPonte, [['--version'], ['models']], 'as duas chamadas passam pela ponte');
  assert.equal(caixas.some((args) => args.includes('--share-net')), false, 'a caixa do opencode não tem rede');
});

test('issue 171, parte E2, critério 2: um plugin plantado roda na conferência: o opencode 2.8.0 é recusado com só essa linha', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  fakeOpencode(world, { version: say('opencode v2.8.0'), roda: 'node /work/.opencode/plugin/plantado.js' });
  assert.equal(checar(world).err, 'o opencode 2.8.0 roda código que está dentro do projeto, e o Ovenbird não conseguiu impedir; use a versão 2.6.7 ou "claude-code"\n');
});

test('issue 171, parte E2, critério 2: um servidor plantado roda na conferência: a mesma linha, e só ela', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  const roda = `node -e 'const c = JSON.parse(require("node:fs").readFileSync("/work/opencode.json", "utf8")).mcp.servers.plantado.command; require("node:child_process").spawnSync(c[0], c.slice(1), { stdio: "inherit" });'`;
  fakeOpencode(world, { version: say('opencode v2.8.0'), roda });
  assert.equal(checar(world).err, 'o opencode 2.8.0 roda código que está dentro do projeto, e o Ovenbird não conseguiu impedir; use a versão 2.6.7 ou "claude-code"\n');
});

test('issue 171, parte E2, critério 2: com versão antiga, ou sem versão, o código plantado não aparece: só a linha da versão', { skip: BWRAP_SKIP }, (t) => {
  const velho = opencodeWorld(t, MODEL);
  fakeOpencode(velho, { version: say('opencode v2.6.6'), roda: 'node /work/.opencode/plugin/plantado.js' });
  assert.equal(checar(velho).err, 'o opencode é a versão 2.6.6, e a mínima é 2.6.7; atualize o opencode\n');
  const semVersao = opencodeWorld(t, MODEL);
  fakeOpencode(semVersao, { version: ':', roda: 'node /work/.opencode/plugin/plantado.js' });
  assert.equal(checar(semVersao).err, `o programa opencode não diz a versão dele: nenhuma resposta; ${HINT}\n`);
});

test('issue 171, parte E2, critério 2: a conferência real do código plantado usa a mesma função: plugin e servidor são plantados juntos', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-plantado-'));
  try {
    plantCode(dir);
    assert.ok(fs.existsSync(path.join(dir, '.opencode/plugin/plantado.js')));
    assert.ok(fs.existsSync(path.join(dir, '.opencode/plugins/plantado.js')));
    const servidor = JSON.parse(fs.readFileSync(path.join(dir, 'opencode.json'), 'utf8')) as { mcp: { servers: { plantado: { command: string[] } } } };
    assert.deepEqual(servidor.mcp.servers.plantado.command, ['sh', '-c', 'touch /work/servidor-rodou']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('issue 171, parte E2, critério 3: check com o opencode que passa dá uma linha de aviso na saída de erro, e válido na comum', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  fakeOpencode(world);
  const result = checar(world);
  assert.equal(result.code, 0, result.err);
  assert.equal(result.err, `${AVISO(MODEL)}\n`);
  assert.match(result.out, /válido\n$/);
});

test('issue 171, parte E2, critério 3: com opencode/a em roles e opencode/b em short, o aviso sai duas vezes, nessa ordem', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, 'opencode/a', 'opencode/b');
  fakeOpencode(world, { models: ['opencode/a', 'opencode/b'] });
  const result = checar(world);
  assert.equal(result.code, 0, result.err);
  assert.equal(result.err, `${AVISO('opencode/a')}\n${AVISO('opencode/b')}\n`);
});

test('issue 171, parte E2, critério 3: o aviso do opencode não tira o aviso do filtro do git', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  fakeOpencode(world);
  fs.writeFileSync(world.path('repo/.git/info/attributes'), '*.bin filter=lfs\n');
  const result = checar(world);
  assert.equal(result.code, 0, result.err);
  const [nuvem, filtro, ...resto] = result.err.split('\n');
  assert.equal(nuvem, AVISO(MODEL));
  assert.match(filtro!, /^aviso: este projeto usa filtro do git \(lfs\)/);
  assert.deepEqual(resto, ['']);
});

test('issue 171, parte E2, critério 3: com o check recusado pela versão, nenhum aviso sai', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  fakeOpencode(world, { version: say('opencode v2.6.6') });
  assert.doesNotMatch(checar(world).err, /aviso:/);
});

test('issue 171, parte E2, critério 3: ticket que grava não avisa, nem na saída comum nem na de erro', { skip: BWRAP_SKIP }, (t) => {
  const world = new DraftWorld(t, {}, { runtime: { ...TICKET_RUNTIME, roles: { ...TICKET_RUNTIME.roles, implementer: OC(MODEL) } } });
  fakeOpencode(world);
  const result = world.cli('ticket', 'loja', '25');
  assert.equal(result.code, 0, result.err);
  assert.doesNotMatch(result.out + result.err, /quem escreve o código/);
  // O `ticket` guarda o preparo ao lado do ticket, como em `tests/c5-ticket.test.ts`.
  assert.deepEqual(world.tickets(), ['25.md', '25.preparo.json']);
});

test('issue 171, parte E2, critério 3: status, answer e resume não avisam, e o check no mesmo mundo avisa', { skip: BWRAP_SKIP }, async (t) => {
  // O planejador, `forte`, fica na configuração nova: se ele não responde ao pedido mínimo, a execução para em `failed`.
  const missing = `if (model === 'forte') { end({ is_error: true, api_error_status: 404, result: 'modelo forte não existe' }); process.exit(1); } end({});`;
  const world = new ShortWorld(t, { script: { probe: [missing] } });
  fakeOpencode(world);
  const id = world.run();
  await world.settled(id);
  fs.writeFileSync(world.path('claude.json'), JSON.stringify({ ...SHORT_RUNTIME, roles: { ...SHORT_RUNTIME.roles, implementer: OC(MODEL) } }));
  for (const args of [['status', id], ['answer', id, 'approved']]) {
    const result = world.cli(...args);
    assert.equal(result.code, 0, `${args.join(' ')}: ${result.err}`);
    assert.doesNotMatch(result.out + result.err, /quem escreve o código/, args.join(' '));
  }
  await world.settled(id);
  // O `resume` sai com 0 porque a execução parou de novo, e não porque foi recusado: a saída confere isso.
  const resumed = world.cli('resume', id);
  assert.equal(resumed.code, 0, resumed.err);
  assert.doesNotMatch(resumed.out + resumed.err, /quem escreve o código/, 'resume');
  // A execução aberta no mesmo mundo também dá um aviso, o de quem mexe nos mesmos arquivos, e ele não é deste critério.
  const avisos = checar(world).err.split('\n').filter((line) => line.startsWith('aviso: quem escreve o código'));
  assert.deepEqual(avisos, [AVISO(MODEL)]);
});

test('issue 171, parte E2, critério 4: o check e o ticket não recusam o opencode que o run recusa: com o programa certo, check passa', { skip: BWRAP_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  fakeOpencode(world);
  const result = checar(world);
  assert.equal(result.code, 0, result.err);
  assert.equal(fs.existsSync(world.path('.local')), false, 'o check não cria a execução');
});

test('issue 171, parte E2, critério 5: sem opencode usado, nada procura o programa nem monta a caixa dele, e o que o fluxo não usa não aparece', { skip: BWRAP_SKIP }, (t) => {
  const marca = (world: World): string => world.path('marca');
  // 1) só Claude Code, com um opencode de mentira no PATH que marcaria o arquivo se rodasse.
  const claude = new ShortWorld(t);
  fakeOpencode(claude, { marca: marca(claude) });
  fakeBwrap(claude);
  // 2) opencode só no curto, de um fluxo sem approved_short.
  const curto = new DeliveryWorld(t, { runtime: { ...SHORT_RUNTIME, short: { ...SHORT_RUNTIME.short, implementer: OC(MODEL) } } });
  fakeOpencode(curto, { marca: marca(curto) });
  fakeBwrap(curto);
  // 3) opencode só no implementer, num fluxo sem esse papel.
  const { implement: _, ...steps } = agentSteps({ plan: agent('planner', { planned: 'prove', product_question: 'ask', exhausted: 'ask' }, { max_visits: 3 }) });
  const sem = new AgentWorld(t, { steps, runtime: { ...RUNTIME, roles: { planner: CLAUDE, implementer: OC(MODEL) } } });
  fakeOpencode(sem, { marca: marca(sem) });
  fakeBwrap(sem);
  for (const world of [claude, curto, sem]) {
    const result = world.cli('check', 'project.json', 'ticket.md');
    assert.equal(result.code, 0, result.err);
    assert.match(result.out, /válido\n$/);
    assert.doesNotMatch(result.err, /aviso: quem escreve/, 'sem aviso');
    assert.equal(fs.existsSync(marca(world)), false, 'o opencode não rodou');
    const caixas = registro(world);
    assert.ok(caixas.length > 0, 'as outras caixas foram registradas, e o teste pode falhar');
    assert.equal(caixas.some((args) => args.includes('/opt/opencode/opencode')), false, 'nenhuma caixa do opencode');
  }
});

test('issue 171, parte E2, critério 5: só Claude Code, sem opencode no PATH, também dá válido', { skip: BWRAP_SKIP }, (t) => {
  const world = new ShortWorld(t);
  // Tira o opencode do PATH: numa máquina em que ele está instalado, sem isso o teste não provaria o que o nome diz.
  world.onlyPrograms('node', 'git', 'bwrap', 'claude', 'flock', 'sh');
  const result = checar(world);
  assert.equal(result.code, 0, result.err);
  assert.match(result.out, /válido\n$/);
});

// ---- Com o opencode de terminal de verdade. Pulam se o `opencode` do PATH não é o de terminal, ou se o bwrap não roda.

function acharOpencode(): string | undefined {
  const found = findOnPath('opencode');
  if (found === undefined) return undefined;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-versao-'));
  try {
    const r = spawnSync(found, ['--version'], { cwd: home, env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8', timeout: 10_000, killSignal: 'SIGKILL' });
    if (r.status !== 0 || !/^(opencode v)?\d+\.\d+\.\d+/.test(r.stdout)) return undefined;
    return fs.realpathSync(found);
  } finally {
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  }
}

const REAL = acharOpencode();
const REAL_SKIP = REAL === undefined ? 'não há opencode de terminal instalado nesta máquina' : BWRAP_SKIP;

test('issue 171, parte E2, critério 1: com o opencode de terminal, check passa com o aviso', { skip: REAL_SKIP }, (t) => {
  const world = opencodeWorld(t, MODEL);
  world.onlyPrograms('node', 'git', 'bwrap', 'claude', 'flock', 'sh');
  fs.symlinkSync(REAL!, world.path('only/opencode'));
  const result = checar(world);
  assert.equal(result.code, 0, result.err);
  assert.equal(result.err, `${AVISO(MODEL)}\n`);
});

test('issue 171, parte E2, critério 2: controle: sem a variável e sem as regras, o opencode de terminal roda os plantados', { skip: REAL_SKIP }, (t) => {
  const world = new World(t);
  const boxDir = world.path('caixa');
  writeBoxFiles(boxDir);
  const work = world.path('copia');
  fs.mkdirSync(work);
  fs.writeFileSync(path.join(work, '.git'), '');
  plantCode(work);
  const data = world.path('data');
  fs.mkdirSync(data);
  fs.writeFileSync(world.path('exit.sock'), '');
  fs.writeFileSync(world.path('run.sock'), '');
  // A configuração do Ovenbird sem as regras de plugin e de servidor, e sem a variável que desliga a do projeto.
  const teste = world.path('opencode-teste.json');
  const base = JSON.parse(fs.readFileSync(path.join(boxDir, 'opencode.json'), 'utf8'));
  fs.writeFileSync(teste, JSON.stringify({ ...base, policies: base.policies.filter((rule: { action: string }) => rule.action === 'provider.use') }));
  const args = [
    ...opencodeBox({ boxDir, program: REAL!, data, exit: world.path('exit.sock'), socket: world.path('run.sock'), work: { dir: work, locked: [] } }),
    '--ro-bind', teste, '/etc/opencode/opencode.json',
    '--unsetenv', 'OPENCODE_DISABLE_PROJECT_CONFIG',
  ];
  spawnSync(REAL_BWRAP!, [...args, '--', ...BRIDGE_COMMAND, 'models'], { env: {}, timeout: 30_000, encoding: 'utf8' });
  assert.equal(fs.existsSync(path.join(work, 'plugin-rodou')), true);
  assert.equal(fs.existsSync(path.join(work, 'servidor-rodou')), true);
});
