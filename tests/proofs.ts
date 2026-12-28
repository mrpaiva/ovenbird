import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { agent, AgentWorld, finished, type Options, RUNTIME } from './agents.ts';
import { approval, caseText, ticket } from './tickets.ts';
import { person } from './world.ts';

/** Um programa de prova que importa o projeto e grava o que a função devolve. */
export const sees = (call: string, file = '../src/total.mjs'): string =>
  `import fs from 'node:fs';\nimport * as m from '${file}';\nfs.writeFileSync('/out/observed', String(${call}));\n`;
/** Um programa que grava um texto fixo. */
export const says = (text: string): string => `import fs from 'node:fs';\nfs.writeFileSync('/out/observed', ${JSON.stringify(text)});\n`;

/** O defeito: `frete(100)` devolve 15, e devia devolver 0. */
export const SOURCE = 'export const frete = (total) => (total > 100 ? 0 : 15);\n';
export const FIXED = SOURCE.replace('> 100', '>= 100');
export const write = (text: string, file = 'src/total.mjs'): string => `fs.writeFileSync('${file}', ${JSON.stringify(text)});`;
export const done = (text = FIXED): string => `${write(text)} answer('done', { summary: 'mudei a comparação' });`;

export const CASE_1 = [sees('m.frete(100)'), '0'] as const;
export const CASE_2 = [sees('m.frete(50)'), '15'] as const;
/** O testador grava estes programas e responde. */
export const proof = (cases: Record<string, readonly string[] | string> = {}): string => `prove(${JSON.stringify({ 'case-1': CASE_1, 'case-2': CASE_2, ...cases })});`;
export const review = (findings: unknown[] = [], extra: object = {}): string => `review(${JSON.stringify(findings)}, ${JSON.stringify(extra)});`;

type Parts = NonNullable<Parameters<typeof ticket>[0]>;
/** Dois casos: um mostra o defeito, o outro já passa. */
export const freight = (parts: Parts = {}): string => ticket({
  title: 'O frete de 100 reais é cobrado',
  criteria: '1. WHEN o total é 100 THEN the system SHALL cobrar frete `0`\n2. The system SHALL cobrar frete `15` abaixo disso',
  cases: [
    caseText('case-1', { old_code: 'fails', level: 'api', action: 'chamar `frete(100)`', expected: 'devolve `0`' }),
    caseText('case-2', { criterion: '2', level: 'api', action: 'chamar `frete(50)`', expected: 'devolve `15`' }),
  ].join('\n'),
  names: '',
  ...parts,
});

export function proofSteps(extra: Record<string, object> = {}): Record<string, object> {
  return {
    approve: approval({ approved: 'write_proof' }),
    write_proof: agent('tester', { proof_ready: 'prove_old', product_question: 'ask_tester', exhausted: 'ask_proof' }, { max_visits: 2 }),
    prove_old: { kind: 'script', prove: 'old', next: { ready: 'plan', ready_changed: 'prove', not_reproduced: 'ask_proof', broken_proof: 'write_proof', environment: 'ask_proof' } },
    plan: agent('planner', { planned: 'implement', product_question: 'ask_work', exhausted: 'ask_work' }, { max_visits: 3 }),
    implement: agent('implementer', { done: 'prove', contradiction: 'ask_work', blocked: 'plan', no_change: 'prove', exhausted: 'ask_work' }, { max_visits: 3 }),
    prove: {
      kind: 'script', prove: 'new', max_same_failure: 2,
      next: { passed: 'review', failed: 'plan', repeated: 'ask_work', inconclusive: 'ask_unproven', environment: 'ask_unproven' },
    },
    review: agent('reviewer', { clean: 'delivered', skipped: 'delivered', defect: 'plan', repeated: 'ask_review' }, { max_same_failure: 2 }),
    ask_tester: person({ continue: 'write_proof', change_ticket: 'approve', cancel: 'cancelled' }, 'Quem escreve a prova tem uma dúvida. Como seguir?'),
    ask_proof: person({ redo_proof: 'write_proof', recheck: 'prove_old', change_ticket: 'approve', cancel: 'cancelled' }, 'A prova ainda não serve. Como seguir?'),
    ask_work: person({ continue: 'plan', recheck: 'prove', redo_proof: 'write_proof', change_ticket: 'approve', cancel: 'cancelled' }),
    ask_unproven: { ...person({ accept: 'review', recheck: 'prove', fix: 'plan', change_ticket: 'approve', cancel: 'cancelled' }, 'Isto ficou sem prova. Aceita assim?'), accepts: 'unproven' },
    ask_review: person({ deliver: 'delivered', fix: 'plan', change_ticket: 'approve', cancel: 'cancelled' }, 'O mesmo defeito apareceu de novo. Como seguir?'),
    ...extra,
  };
}

const role = (model: string): object => ({ program: 'claude-code', model, effort: 'high' });
export const PROOF_RUNTIME = { ...RUNTIME, roles: { ...RUNTIME.roles, tester: role('provador'), reviewer: role('olhador') } };

/** Um projeto com um defeito de frete e um fluxo que prova. Por padrão, tudo dá certo de primeira e não há revisor. */
export class ProofWorld extends AgentWorld {
  constructor(t: TestContext, { script = {}, steps = proofSteps(), project = {}, files = {}, runtime = PROOF_RUNTIME, scripts = {} }: Options = {}, text = freight()) {
    super(t, {
      script: { tester: [proof()], planner: ['plan();', `plan({ reason: 'a prova falhou' });`], implementer: [done()], reviewer: [review()], ...script },
      steps, runtime, scripts, files: { 'src/total.mjs': SOURCE, ...files }, project: { checks: [], review: false, ...project },
    });
    fs.writeFileSync(this.path('ticket.md'), text);
  }

  /** Aprova e espera parar. */
  async through(): Promise<{ id: string; status: Record<string, any> }> {
    const id = await this.approved();
    return { id, status: await this.settled(id) };
  }

  /** O mesmo, num projeto em que um item de `checks` já falha inteiro: a execução para uma vez, e a pessoa manda seguir. */
  async throughFailing(): Promise<{ id: string; status: Record<string, any> }> {
    const { id, status } = await this.through();
    assertState(status, 'failed', 'checks_failing', 'write_proof');
    assert.equal(this.cli('resume', id).code, 0);
    return { id, status: await this.settled(id) };
  }

  async answer(id: string, ...args: string[]): Promise<Record<string, any>> {
    const { code, err } = this.cli('answer', id, ...args);
    if (code !== 0) throw new Error(err);
    return this.settled(id);
  }

  /** Só os passos que terminaram, com o veredito de cada um. */
  verdicts(id: string): string[] {
    return this.story(id).filter((line) => line.startsWith('step_finished ')).map((line) => line.slice('step_finished '.length));
  }

  /** As linhas do `status`. */
  lines(id: string): string[] {
    return this.cli('status', id).out.trimEnd().split('\n');
  }

  evidence(id: string, step: string, nth = 0): string {
    return this.runPath(id, finished(this, id, step)[nth].data.evidence);
  }
}

/** O caminho inteiro quando tudo dá certo. */
export const STRAIGHT = ['write_proof proof_ready', 'prove_old ready', 'plan planned', 'implement done', 'prove passed', 'review skipped'];

export function assertState(status: Record<string, any>, ...expected: (string | undefined)[]): void {
  assert.deepEqual([status.state, status.reason, status.step].slice(0, expected.length), expected, status.detail);
}

export const read = (...parts: string[]): string => fs.readFileSync(path.join(...parts), 'utf8');
