import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import type { Seen } from './agents.ts';
import { SHORT_RUNTIME, ShortWorld } from './shorts.ts';
import type { Options, Script } from './agents.ts';

const model = (name: string): object => ({ program: 'claude-code', model: name, effort: 'low' });
export const TICKET_RUNTIME = { ...SHORT_RUNTIME, ticket: { writer: model('escritor'), reader: model('leitor'), limits: { usd: 1.5, minutes: 10 } } };

/** O ticket do frete, como quem o escreve responde. */
export const DRAFT = {
  title: 'O limite de 100 conta errado', kind: 'defect', problem: 'Quem chega a 100 ainda recebe 15.\n\nQuando estiver pronto, recebe 0.',
  criteria: [{ id: '1', text: 'WHEN o total é 100 THEN the system SHALL devolver `0`' }, { id: '2', text: 'The system SHALL devolver `15` abaixo disso' }],
  cases: [
    { id: 'case-1', criterion: '1', level: 'api', action: 'chamar `frete(100)`', expected: 'devolve `0`', uses: [], fails_before: true },
    { id: 'case-2', criterion: '2', level: 'api', action: 'chamar `frete(50)`', expected: 'devolve `15`', uses: [], fails_before: false },
  ],
  names: [], delivery: { title: 'O limite conta a partir de 100', changes: 'Um total de 100 passa a valer como os maiores.', check: 'chame a função com 100:\nela devolve 0.' },
  scope: { files: ['src/total.mjs'], risk: [] },
};
export const LAST_CASE = { id: 'case-3', criterion: '2', level: 'api', action: 'chamar `frete(99)`', expected: 'devolve `15`', uses: [], fails_before: false };
export const WRONG = ['trocar o limite por 99', 'nenhum caso testa 99'];

type GhIssue = { title: string; body: string | null; state?: string; pull_request?: object; comments?: object[] };
export type Gh = { login: boolean; repos: object; pulls: unknown[]; calls: string[][]; issues: Record<string, GhIssue> };
export const comment = (login: string, body: string, role = 'NONE'): object => ({ user: { login }, author_association: role, created_at: '2026-12-01T10:00:00Z', body });

/** Um projeto configurado com o nome `loja`, com uma issue no GitHub de mentira. */
export class DraftWorld extends ShortWorld {
  constructor(t: TestContext, script: Script = {}, options: Options = {}) {
    super(t, { runtime: TICKET_RUNTIME, ...options, script: { ticket: DRAFT, writer: ['spend(0.3); draft();'], reader: ['spend(0.1); doubt();'], ...script } });
    fs.copyFileSync(path.join(import.meta.dirname, 'fake-gh.mjs'), this.path('bin/gh'));
    fs.chmodSync(this.path('bin/gh'), 0o755);
    this.gh = { login: true, repos: {}, pulls: [], calls: [], issues: { 'dono/loja#25': { title: 'Limite errado', body: 'Com 100 vem 15.', comments: [comment('bia', 'Aqui também.')] } } };
    this.git('remote', 'add', 'origin', 'git@github.com:dono/loja.git');
    const project = JSON.parse(fs.readFileSync(this.path('project.json'), 'utf8'));
    fs.mkdirSync(this.config(), { recursive: true });
    fs.writeFileSync(this.config('project.json'), JSON.stringify({ ...project, name: 'loja', repository: this.path('repo'), flow: this.path('flow/flow.json'), runtime: this.path('claude.json') }));
  }

  config(...parts: string[]): string {
    return this.path('.config/ovenbird/loja', ...parts);
  }

  /** Um arquivo da pasta dos tickets. */
  ticket(name = '25.md'): string {
    return this.config('tickets', name);
  }

  tickets(): string[] {
    return fs.existsSync(this.config('tickets')) ? fs.readdirSync(this.config('tickets')).sort() : [];
  }

  get gh(): Gh {
    return JSON.parse(fs.readFileSync(this.path('gh.json'), 'utf8'));
  }

  set gh(value: Gh) {
    fs.writeFileSync(this.path('gh.json'), JSON.stringify(value));
  }

  /** O que cada chamada de quem escreve, ou de quem lê, recebeu, em todos os preparos. */
  asked(role: 'writer' | 'reader'): Seen[] {
    const root = this.path('.local/state/ovenbird/tickets');
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root).map((name) => path.join(root, name)).sort((a, b) => fs.statSync(a).birthtimeMs - fs.statSync(b).birthtimeMs).flatMap((dir) => {
      const seen = path.join(dir, 'sessions/seen');
      return fs.existsSync(seen) ? fs.readdirSync(seen).filter((name) => name.startsWith(`${role}-`)).sort().map((name) => JSON.parse(fs.readFileSync(path.join(seen, name), 'utf8')) as Seen) : [];
    });
  }
}
