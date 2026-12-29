import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { git, type Item, type Place } from './revisor/entrega.ts';
import type { Defect, Round } from './revisor/lista.ts';
import { type Given, readLines, runRound } from './revisor/rodada.ts';
import { CASE_1, CASE_2, FIXED, sees, SOURCE } from './proofs.ts';
import { small } from './shorts.ts';

const unit = (total: number): string => `import assert from 'node:assert/strict';\nimport { test } from 'node:test';\nimport { frete } from '../src/total.mjs';\ntest('frete de ${total}', () => assert.equal(frete(${total}), 15));\n`;
/** O defeito padrão: quem passa de 100 volta a pagar. A prova só pergunta de 100 e de 50. */
export const ABOVE: Defect = {
  id: 'acima', delivery: 'frete', path: 'short', kind: 'algo que funcionava e quebrou', breaks: 'mais de 100 volta a pagar',
  edits: [{ file: 'src/total.mjs', find: '>= 100', put: '=== 100' }], check: { program: 'acima', expected: '0' },
};
export const RIGHT: Item = { id: 'certa', delivery: 'frete', path: 'short' };
export const edited = (put: string, more: Partial<Defect> = {}): Defect => ({ ...ABOVE, edits: [{ file: 'src/total.mjs', find: 'total >= 100', put }], ...more });

/** Um repositório pequeno com uma entrega guardada, e uma pasta para o registro da medida. */
export class MeasureWorld {
  readonly dir: string;
  readonly place: Place;
  readonly records: string;

  constructor(t: TestContext) {
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-'));
    t.after(() => fs.rmSync(this.dir, { recursive: true, force: true }));
    this.place = { root: this.path('repo'), deliveries: this.path('entregas'), programs: this.path('defeitos') };
    this.records = this.path('registro');
    this.write('repo/src/total.mjs', SOURCE);
    this.write('repo/tests/total.test.mjs', unit(1));
    this.write('repo/tests/outro.test.mjs', unit(2));
    git(this.place.root, ['init', '--quiet', '--initial-branch=main']);
    git(this.place.root, ['add', '-A']);
    git(this.place.root, ['-c', 'user.name=ana', '-c', 'user.email=ana@example.com', 'commit', '--quiet', '-m', 'começo']);
    const base = git(this.place.root, ['rev-parse', 'HEAD']).trim();
    this.write('repo/src/total.mjs', FIXED);
    const patch = git(this.place.root, ['diff']);
    git(this.place.root, ['checkout', '--quiet', '--', '.']);
    this.write('entregas/frete/entrega.json', JSON.stringify({
      base, path: 'short', protected: [],
      cases: [CASE_1, CASE_2].map(([, expected], i) => ({ case: `case-${i + 1}`, command: ['node', `.ovenbird/case-${i + 1}.mjs`], expected })),
      plan: { reason: 'primeiro plano', files: ['src/total.mjs'], steps: ['trocar a comparação'], avoid: [], reuse: { project: 'nada', platform: 'nada', dependencies: 'nenhuma' } },
      checks: [{ name: 'testes', command: ['node', '--test', '--test-reporter=junit', '--test-reporter-destination=/out/junit.xml', 'tests/total.test.mjs'], junit: true }],
    }));
    this.write('entregas/frete/ticket.md', small());
    this.write('entregas/frete/changes.patch', patch);
    this.write('entregas/frete/proof/case-1.mjs', CASE_1[0]);
    this.write('entregas/frete/proof/case-2.mjs', CASE_2[0]);
    this.write('defeitos/acima.mjs', sees('m.frete(150)', '../../src/total.mjs'));
  }

  path(...parts: string[]): string {
    return path.join(this.dir, ...parts);
  }

  write(file: string, text: string): void {
    fs.mkdirSync(path.dirname(this.path(file)), { recursive: true });
    fs.writeFileSync(this.path(file), text);
  }

  /** Muda um arquivo da entrega guardada. */
  change(file: string, edit: (text: string) => string): void {
    this.write(`entregas/frete/${file}`, edit(fs.readFileSync(this.path('entregas/frete', file), 'utf8')));
  }
}

/** Processos cujo ambiente aponta para esta pasta pessoal. */
export function processesOf(home: string): string {
  return execFileSync('sh', ['-c', `grep -lsz "^HOME=${home}$" /proc/[0-9]*/environ || true`], { encoding: 'utf8' });
}

/** Uma rodada pequena, com os dois caminhos: 2 do piloto, 2 da primeira vez e 2 da segunda. */
export const ROUND: Round = {
  defects: [{ ...ABOVE, path: 'full' }, { ...ABOVE, id: 'acima-curta' }],
  correct: [{ ...RIGHT, path: 'full' }, { ...RIGHT, id: 'certa-curta' }],
};
/** Acha o defeito quando ele está lá, e gasta o que o teste mandar. */
export const FINDS = (usd: number): string => `spend(${usd}); review(fs.readFileSync('src/total.mjs', 'utf8').includes('=== 100') ? [${JSON.stringify([sees('m.frete(150)', '../../src/total.mjs'), '0'])}] : []);`;

/** Um registro pronto para `rodar`, com tudo conferido e um Claude de mentira no lugar do de verdade. */
export class RoundWorld extends MeasureWorld {
  readonly lines: string[] = [];

  constructor(t: TestContext, passed = ['acima', 'acima-curta', 'certa', 'certa-curta']) {
    super(t);
    this.write('login/.credentials.json', '{}');
    this.write('registro/conferencia.json', JSON.stringify({ digest: 'x', items: passed }));
  }

  /** O que o revisor faz daqui para a frente. */
  reviewer(body: string): void {
    const source = fs.readFileSync(path.join(import.meta.dirname, 'fake-claude.mjs'), 'utf8');
    this.write('claude', source.replace('const SCRIPT = {};', () => `const SCRIPT = ${JSON.stringify({ version: '9.9.9', reviewer: [body] })};`));
    fs.chmodSync(this.path('claude'), 0o755);
  }

  /** Um registro já escrito, como o de uma rodada anterior. */
  record(...lines: object[]): void {
    this.write('registro/tentativas.jsonl', lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
  }

  given(ceiling = 30, digest = 'x'): Given {
    return { place: this.place, round: ROUND, digest, ceiling, claude: { program: this.path('claude'), login: this.path('login') }, records: this.records, say: (line) => this.lines.push(line) };
  }

  /** As linhas ditas nesta chamada. */
  async round(ceiling?: number, digest?: string): Promise<{ ended: boolean; said: string[] }> {
    this.lines.length = 0;
    const ended = await runRound(this.given(ceiling, digest));
    return { ended, said: [...this.lines] };
  }

  get tries(): Record<string, any>[] {
    return readLines(this.records);
  }
}

/** Uma revisão pronta no registro. */
export const past = (n: number, item: string, usd: number | undefined, more: object = {}, time = 1, digest = 'x'): object[] => [
  { type: 'start', n, item, time, digest, at: '2026-01-01T00:00:00.000Z', home: '/nada', commit: 'abc', version: '9.9.9' },
  { type: 'end', n, at: '2026-01-01T00:01:00.000Z', outcome: { kind: 'reviewed', findings: [], notes: [] }, ...(usd === undefined ? {} : { usd }), models: ['claude-opus-5-6'], ...more },
];
