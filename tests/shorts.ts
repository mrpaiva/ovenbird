import path from 'node:path';
import type { TestContext } from 'node:test';
import type { Options } from './agents.ts';
import { DeliveryWorld, deliverySteps, promise } from './deliveries.ts';
import { freight, PROOF_RUNTIME, write, done, FIXED } from './proofs.ts';
import { approval } from './tickets.ts';

const role = (model: string): object => ({ program: 'claude-code', model, effort: 'low' });
/** No curto, a prova, o plano e a revisão trocam de modelo. Quem implementa é o mesmo. */
export const SHORT_RUNTIME = { ...PROOF_RUNTIME, short: { tester: role('provador-curto'), planner: role('forte-curto'), reviewer: role('olhador-curto') } };

export const scope = (files = 'src/total.mjs', risk = 'none'): string => `\n## Scope\n\n- files: ${files}\n- risk: ${risk}\n`;
/** O mesmo defeito do frete, escrito sem nenhuma palavra de risco. */
export const small = (extra = scope(), parts: Parameters<typeof freight>[0] = {}): string => freight({
  title: 'O limite de 100 conta errado',
  criteria: '1. WHEN o total é 100 THEN the system SHALL devolver `0`\n2. The system SHALL devolver `15` abaixo disso',
  delivery: promise({ title: 'O limite conta a partir de 100', changes: 'Um total de 100 passa a valer como os maiores.', check: 'chame a função com 100: ela devolve 0.' }),
  ...parts,
}) + extra;

export const shortSteps = (extra: Record<string, object> = {}): Record<string, object> => deliverySteps({ approve: approval({ approved: 'write_proof', approved_short: 'write_proof' }), ...extra });

/** Um projeto cujo fluxo oferece o caminho curto, com o revisor ligado. */
export class ShortWorld extends DeliveryWorld {
  constructor(t: TestContext, { steps = shortSteps(), project = {}, ...options }: Options = {}, text = small()) {
    super(t, { steps, runtime: SHORT_RUNTIME, project: { review: true, ...project }, ...options }, text);
  }

  /** Aprova pelo curto e espera parar. */
  async short(): Promise<{ id: string; status: Record<string, any> }> {
    const id = this.run();
    await this.settled(id);
    return { id, status: await this.answer(id, 'approved_short') };
  }

  /** O modelo de cada chamada de um papel. */
  models(id: string, called: 'planner' | 'tester' | 'implementer' | 'reviewer' | 'probe'): string[] {
    return this.calls(id, called).map(({ args }) => args[args.indexOf('--model') + 1]!);
  }
}

/** O conserto, com mais um arquivo. */
export const doneWith = (file: string, text: string): string => `fs.mkdirSync('${path.posix.dirname(file)}', { recursive: true }); ${write(text, file)} ${done(FIXED)}`;
