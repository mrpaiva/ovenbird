// A documentação do opencode: o exemplo, os números, os nomes e a lista de arquivos conferem com o código. Não repete as frases dela.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { emptyStream, findStall } from '../src/agent/claude.ts';
import { afterTurn, emptyTurn, isStuck, startPulse, turnOutcome } from '../src/agent/opencode.ts';
import { checkWorker, cloudWarnings } from '../src/agent/programs.ts';
import { checkRuntime, ROLES, type RuntimePlan } from '../src/run/runtime.ts';

const ROOT = path.join(import.meta.dirname, '..');
const read = (file: string): string => fs.readFileSync(path.join(ROOT, file), 'utf8');
const TITLE = '## Escrever com o opencode';

/** O texto de docs/fluxo.md depois de `## Escrever com o opencode`, até a próxima `## ` ou o fim. */
function section(): string {
  const lines = read('docs/fluxo.md').split('\n');
  const start = lines.findIndex((line) => line.trimEnd() === TITLE);
  assert.notEqual(start, -1, `docs/fluxo.md não tem a seção "${TITLE}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

/** O parágrafo de docs/fluxo.md que começa por `prefix`. */
function paragraph(prefix: string): string {
  const found = read('docs/fluxo.md').split('\n').find((line) => line.startsWith(prefix));
  assert.ok(found, `docs/fluxo.md não tem o parágrafo que começa por "${prefix}"`);
  return found;
}

/** Os nomes de `names` que não aparecem, como `src/<nome>`, na primeira coluna de nenhuma linha de tabela de `page`. */
function withoutRow(names: string[], page: string): string[] {
  const listed = new Set<string>();
  for (const line of read(page).split('\n')) {
    if (!line.startsWith('|')) continue;
    const first = line.split('|')[1] ?? '';
    for (const [, name] of first.matchAll(/`src\/([^`]+)`/g)) listed.add(name!);
  }
  return names.filter((name) => !listed.has(name));
}

/** Os arquivos de `dir` e das pastas dentro dela, pelo caminho a partir de `dir`. */
function sourceNames(dir = path.join(ROOT, 'src')): string[] {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)));
}

test('issue 171, parte J, critério 1: a instalação dá a versão que o preflight confere e o endereço do opencode', () => {
  const found = /const MIN_OPENCODE = '([^']+)'/.exec(read('src/agent/preflight.ts'))?.[1];
  assert.equal(found, '2.6.7');
  const install = read('docs/instalacao.md');
  assert.ok(install.includes('2.6.7'), 'docs/instalacao.md não diz a versão 2.6.7');
  assert.ok(install.includes('https://opencode.ai'), 'docs/instalacao.md não diz https://opencode.ai');
});

test('issue 171, parte J, critério 2: o exemplo da Seção é um RuntimePlan que checkRuntime aceita, e só o implementador usa o opencode', () => {
  const text = section();
  assert.equal(text.match(/^```json\s*$/gm)?.length, 1, 'a Seção precisa de exatamente um bloco json');
  const [block] = [...text.matchAll(/^```json\s*\n([^]*?)^```\s*$/gm)].map((match) => match[1]!);
  assert.ok(block !== undefined, 'o bloco json da Seção não fecha');
  const plan = JSON.parse(block) as RuntimePlan;
  assert.deepEqual(checkRuntime(plan, ROLES, checkWorker), []);
  assert.deepEqual(plan.roles.implementer, { program: 'opencode', model: 'opencode/deepseek-v4.1-flash-free' });
  for (const role of ['planner', 'tester', 'reviewer'] as const) {
    assert.equal(plan.roles[role]?.program, 'claude-code', `o papel ${role} deveria ser do Claude Code`);
  }
  const warnings = cloudWarnings(plan, false);
  assert.equal(warnings.length, 1, 'o aviso de saída para a nuvem devia ser uma linha só');
  for (const [url] of warnings[0]!.matchAll(/https:\/\/\S+/g)) {
    assert.ok(text.includes(url), `a Seção não diz o endereço ${url}`);
  }
});

test('issue 171, parte J, critério 3: a Seção diz os 10 minutos, os dois lembretes, os motivos e o ovenbird resume', () => {
  assert.equal(isStuck(startPulse(), 599), false);
  assert.equal(isStuck(startPulse(), 600), true);
  const text = section();
  assert.ok(text.includes('10 minutos'));

  const failed = { kind: 'failed', reason: 'invalid_verdict', detail: 'x' } as const;
  assert.deepEqual(afterTurn(failed, 0), { remind: 'x' });
  assert.deepEqual(afterTurn(failed, 1), { remind: 'x' });
  const last = afterTurn(failed, 2);
  assert.ok('end' in last);
  assert.equal(last.end.kind, 'failed');
  assert.equal((last.end as { reason?: string }).reason, 'invalid_verdict');
  assert.ok(text.includes('dois lembretes'));

  const silent = turnOutcome({ turn: emptyTurn(), listed: true, stop: 'provider_silent', model: '', run: '', problem: '' });
  assert.equal((silent as { reason?: string }).reason, 'agent_unavailable');
  assert.ok(text.includes('invalid_verdict'));
  assert.ok(text.includes('agent_unavailable'));
  assert.ok(text.includes('ovenbird resume'));

  const money = paragraph('**Quanto gasta.**');
  assert.ok(money.includes('Claude Code'), 'o parágrafo Quanto gasta não diz que o login e o limite são do Claude Code');
  assert.ok(money.includes('(#escrever-com-o-opencode)'), 'o parágrafo Quanto gasta não aponta para a Seção');
});

test('issue 171, parte J, critério 4: 15 minutos e 400 usos de ferramenta são do Claude Code, com o que vale para o opencode', () => {
  const idle = { ...emptyStream(), used: new Set<string>() };
  assert.equal(findStall(idle, 899), undefined);
  assert.equal(findStall(idle, 900), 'agent_idle');
  const used = (count: number) => ({ ...emptyStream(), used: new Set(Array.from({ length: count }, (_, i) => `id${i}`)) });
  assert.equal(findStall(used(400), 0), undefined);
  assert.equal(findStall(used(401), 0), 'agent_endless');

  for (const file of ['docs/fluxo.md', 'docs/design.md']) {
    const rows = read(file).split('\n').filter((line) => line.includes('15 minutos') && line.includes('400 usos de ferramenta'));
    assert.ok(rows.length >= 1, `${file} não tem a linha dos 15 minutos e dos 400 usos`);
    for (const row of rows) {
      for (const word of ['Claude Code', 'opencode', '10 minutos']) {
        assert.ok(row.includes(word), `em ${file}, a linha com 15 minutos não diz "${word}": ${row.slice(0, 120)}`);
      }
    }
  }
});

test('issue 171, parte J, critério 5: cada arquivo de src/ tem uma linha em docs/arquivos.md', () => {
  const missing = withoutRow(sourceNames(), 'docs/arquivos.md');
  assert.deepEqual(missing, [], `faltam linhas em docs/arquivos.md para: ${missing.join(', ')}`);
});

test('issue 171, parte J, critério 5: um arquivo novo em src/ sem linha faz a conferência falhar com o nome dele', () => {
  assert.deepEqual(withoutRow([...sourceNames(), 'arquivo-novo.ts'], 'docs/arquivos.md'), ['arquivo-novo.ts']);
});

test('issue 171, parte J, critério 5: uma pasta dentro de src/ não conta como arquivo, e os arquivos dela contam', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-docs-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'modulo'));
  fs.writeFileSync(path.join(dir, 'solto.ts'), '');
  fs.writeFileSync(path.join(dir, 'modulo', 'index.ts'), '');
  assert.deepEqual(sourceNames(dir).sort(), ['modulo/index.ts', 'solto.ts']);
});

test('issue 171, parte J, critério 5: docs/arquivos.md diz que a conversa do opencode fica na pasta opencode/', () => {
  assert.ok(read('docs/arquivos.md').includes('`opencode/`'));
});

test('issue 171, parte J, critério 6: visão, design e situação apontam para a Seção, e o design diz o endereço do opencode', () => {
  for (const file of ['docs/visao.md', 'docs/design.md', 'docs/situacao.md']) {
    assert.ok(read(file).includes('fluxo.md#escrever-com-o-opencode'), `${file} não aponta para a Seção`);
  }
  const contract = read('docs/design.md').split('\n').find((line) => line.includes('O condutor entrega ao agente o papel'));
  assert.ok(contract, 'docs/design.md não tem o parágrafo do Contrato da fatia Agente');
  assert.ok(contract.includes('opencode.ai'), 'o Contrato do design não diz que o opencode só fala com opencode.ai');
});
