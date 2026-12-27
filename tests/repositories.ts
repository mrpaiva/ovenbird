import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import type { Options } from './agents.ts';
import { DeliveryWorld, promise, promised } from './deliveries.ts';

/** O modelo de PR do primeiro repositório em que houve uma entrega de verdade. */
export const TEMPLATE = `## Summary

<!-- What does this PR change and why? -->

## Changes

## <!-- Bullet list of the main changes -->

## Testing

<!-- How did you verify this works? -->

- [ ] Manual test
- [ ] Automated tests added/updated
- [ ] N/A

## Screenshots / Notes

<!-- Optional: UI screenshots, perf numbers, breaking changes, follow-ups -->

## Checklist

- [ ] Self-reviewed the diff
- [ ] No secrets or credentials committed
- [ ] Related issues linked (e.g. \`Closes #123\`)
`;

export const ENGLISH = {
  title: 'fix(cart): stop charging shipping for an order of exactly 100',
  changes: 'Orders of exactly R$ 100 no longer pay the R$ 15 of shipping.',
  check: 'open the cart with R$ 100, and the shipping line shows `R$ 0,00`.',
};
/** O ticket do frete com a seção da entrega em inglês. */
export const english = (fields: Record<string, string | undefined> = {}, parts: Parameters<typeof promised>[0] = {}): string => promised({ delivery: promise({ ...ENGLISH, ...fields }), ...parts });

/** Assuntos no formato `tipo(escopo): assunto`, em inglês. */
export const TYPED = Array.from({ length: 12 }, (_, i) => `feat(cart): add the total of item ${i} to the page`);

/** Um repositório com costumes: regras escritas, modelo de PR, commits em inglês e branches que já foram juntadas. */
export class HabitWorld extends DeliveryWorld {
  constructor(t: TestContext, { files = {}, ...options }: Options = {}, text = english(), subjects: readonly string[] = TYPED) {
    super(t, { files: { 'AGENTS.md': '# Rules\n\nUse the helpers in src/.\n', '.github/pull_request_template.md': TEMPLATE, ...files }, ...options }, text);
    for (const subject of [...subjects].reverse()) this.commits(subject);
  }

  commits(subject: string): void {
    this.git('commit', '-q', '--allow-empty', '--allow-empty-message', '-m', subject);
  }

  /** Uma junção como a que o GitHub faz, de uma branch que já não existe. */
  merged(branch: string, number = 1): void {
    const tree = this.git('rev-parse', 'HEAD^{tree}').trim();
    const side = this.git('commit-tree', tree, '-p', 'HEAD', '-m', 'add the side').trim();
    this.git('update-ref', 'refs/heads/main', this.git('commit-tree', tree, '-p', 'HEAD', '-p', side, '-m', `Merge pull request #${number} from ana/${branch}\n\nadd the side`).trim());
  }

  link(name: string, target: string): void {
    fs.mkdirSync(path.dirname(this.path('repo', name)), { recursive: true });
    fs.symlinkSync(target, this.path('repo', name));
    this.git('add', '--', name);
    this.git('commit', '-q', '-m', 'docs(rules): add the link');
  }

  /** O que o `check` mostra antes de `válido`, e os avisos dele. */
  check(): { code: number | null; lines: string[]; warnings: string[] } {
    const { code, out, err } = this.cli('check', 'project.json', 'ticket.md');
    return { code, lines: out.split('\n').slice(0, -1), warnings: err.split('\n').slice(0, -1) };
  }
}
