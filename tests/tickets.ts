import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { flow, person, script, type World } from './world.ts';

/** Um ticket válido, que não depende do repositório. Cada parte pode ser trocada. */
export function ticket({
  title = 'A cor do botão some no tema escuro',
  kind = '**Kind**: defect',
  criteria = [
    '1. WHEN o tema é escuro THEN the system SHALL desenhar o botão com a cor `#0af`',
    '2. The system SHALL manter a cor do botão no tema claro',
    '   - tema claro → `#036`',
  ].join('\n'),
  cases = [
    caseText('case-1', { old_code: 'fails' }),
    caseText('case-2', { criterion: '2', level: 'api', action: 'chamar `formatColor`', expected: 'devolve `#036`', uses: 'formatColor' }),
  ].join('\n'),
  names = '- formatColor: função exportada em `src/color.ts`; recebe o tema',
  delivery = '',
} = {}): string {
  return [
    `# ${title}`, '', kind, '', '## Problem', '', 'Texto livre.', '',
    '## Criteria', '', '### S1: O botão aparece (P1)', '', '**Acceptance Criteria**', '', criteria, '',
    '## Cases', '', cases, ...(names === '' ? [] : ['', '## Names', '', names]), ...(delivery === '' ? [] : ['', '## Delivery', '', delivery]), '',
  ].join('\n');
}

const FIELDS = {
  criterion: '1', level: 'command', action: 'rodar `npm run theme -- dark`', expected: 'a saída contém `button: #0af`', uses: 'none',
};

/** O que o `check` diz de um repositório sem nenhum arquivo de regras, num fluxo com agente. */
export const NO_RULES = 'regras do repositório: nenhum arquivo de regras; vale o costume do código\n';

/** Um caso no formato do ticket. Campo com `undefined` some do texto. */
export function caseText(id: string, fields: Record<string, string | undefined> = {}): string {
  const lines = Object.entries({ ...FIELDS, ...fields }).filter(([, value]) => value !== undefined);
  return [`### ${id}`, '', ...lines.map(([name, value]) => `- ${name}: ${value}`), ''].join('\n');
}

export function approval(next: Record<string, string> = {}): object {
  return { ...person({ approved: 'build', change_ticket: 'approve', cancel: 'cancelled', ...next }, 'Aprova o ticket e o roteiro?'), approves: 'ticket' };
}

/** Aprova, constrói e prova. Quando a prova falha, uma pessoa decide. */
export function approvedFlow(extra: Record<string, object> = {}): object {
  return flow('approve', {
    approve: approval(),
    build: script('build', { done: 'prove', contradiction: 'ask' }),
    prove: script('prove', { passed: 'delivered', failed: 'ask' }),
    ask: person({ continue: 'build', change_ticket: 'approve', cancel: 'cancelled' }),
    ...extra,
  });
}

export const approvedScripts = {
  build: `reply({ verdict: 'done' });`,
  prove: `reply({ verdict: 'passed' });`,
};

/** Depois de um commit, um git novo arruma o repositório em segundo plano, e um arquivo dele aparece e some no meio do teste. */
export const ALONE = ['-c', 'maintenance.auto=false'];

/** Grava os arquivos no repositório do projeto e faz um commit. */
export function commit(world: World, files: Record<string, string>): void {
  const repo = world.path('repo');
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true });
    fs.writeFileSync(path.join(repo, name), text);
  }
  const git = (...args: string[]) => {
    const result = spawnSync('git', [...ALONE, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo, env: world.env, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
  };
  git('init', '-q');
  git('add', '--', ...Object.keys(files).slice(0, 1000), ...(Object.keys(files).length > 1000 ? ['.'] : []));
  git('commit', '-q', '-m', 'x');
}
