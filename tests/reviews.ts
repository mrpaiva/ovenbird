import type { TestContext } from 'node:test';
import type { Flow } from '../src/run/flow.ts';
import type { EventBody, RunEvent, TicketVersion } from '../src/run/journal.ts';
import { computeState } from '../src/run/state.ts';
import { type Facts, projectStats, type Stats } from '../src/evaluation/stats.ts';
import { flow, script, World } from './world.ts';

/** Um mundo em que cada `run` entrega na hora. */
export class Deliveries extends World {
  constructor(t: TestContext, project: object = {}) {
    super(t);
    this.write({ flow: flow('build', { build: script('build', { done: 'delivered', stop: 'cancelled' }) }), scripts: { build: `reply({ verdict: 'done' });` }, project });
  }

  /** Começa uma execução e espera a entrega dela. */
  async deliver(): Promise<string> {
    const id = this.run();
    await this.settled(id);
    return id;
  }

  review(id: string, ...args: string[]): string[] {
    const { code, out, err } = this.cli('review', id, ...args);
    if (code !== 0) throw new Error(`review saiu com ${code}: ${err}`);
    return out.trimEnd().split('\n');
  }

  /** O primeiro projeto do `stats --json`. */
  stats(): Stats {
    return JSON.parse(this.cli('stats', '--json').out).projects[0];
  }

  lines(...args: string[]): string[] {
    return this.cli(...args).out.trimEnd().split('\n');
  }
}

export const single = flow('build', { build: script('build', { done: 'delivered', stop: 'cancelled' }) }) as Flow;

/** Um instante do teste, em minutos. */
export const at = (minute: number): string => new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString();

type Happened = EventBody & { minute?: number };

/** Eventos numerados, cada um um minuto depois do anterior, ou no minuto que ele diz. */
export function story(start: number, ...bodies: Happened[]): RunEvent[] {
  let minute = start - 1;
  return bodies.map(({ minute: given, ...body }, i) => {
    minute = given ?? minute + 1;
    return { v: 1, seq: i + 1, at: at(minute), ...body } as RunEvent;
  });
}

/** Uma execução que terminou no minuto `ended`, seguida do que a pessoa registrou. O primeiro registro é o 5. */
export function delivery(id: string, ended: number, ...after: Happened[]): Facts {
  return run(id, single, ended - 3, [
    { type: 'step_started', step: 'build', visit: 1, interrupted: false },
    { type: 'step_finished', step: 'build', verdict: 'done' },
    { type: 'ended', state: 'delivered' },
    ...after,
  ]);
}

export function run(
  id: string, conducted: Flow, start: number, bodies: Happened[], project = 'loja', repository = '/srv/loja', ticket?: TicketVersion & { source: string },
): Facts {
  const events = story(start, { type: 'run_created', project, flow: 'teste', ...(ticket === undefined ? {} : { ticket }) }, ...bodies);
  return { id, repository, state: computeState(conducted, events) };
}

export const accepted = (minute: number): Happened => ({ type: 'reviewed', result: 'accepted', text: '', minute });

export const refused = (minute: number, text = 'a cor voltou'): Happened => ({ type: 'reviewed', result: 'refused', text, minute });
export const defect = (minute: number, text = 'o total sai errado'): Happened => ({ type: 'reviewed', result: 'defect', text, minute });
export const noCase = (item: number, minute: number): Happened => ({ type: 'case_recorded', item, none: 'não cabe um', minute });
export const mistake = (review: number, minute: number): Happened => ({ type: 'review_withdrawn', review, text: 'engano', minute });

export function measure(...facts: Facts[]): Stats {
  const [only, ...others] = projectStats(facts);
  if (only === undefined || others.length > 0) throw new Error('esperava um projeto só');
  return only;
}
