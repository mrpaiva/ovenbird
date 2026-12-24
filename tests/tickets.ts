import { flow, person, script } from './world.ts';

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
} = {}): string {
  return [
    `# ${title}`, '', kind, '', '## Problem', '', 'Texto livre.', '',
    '## Criteria', '', '### S1: O botão aparece (P1)', '', '**Acceptance Criteria**', '', criteria, '',
    '## Cases', '', cases, ...(names === '' ? [] : ['', '## Names', '', names]), '',
  ].join('\n');
}

const FIELDS = {
  criterion: '1', level: 'command', action: 'rodar `npm run theme -- dark`', expected: 'a saída contém `button: #0af`', uses: 'none',
};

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
