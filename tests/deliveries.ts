import type { TestContext } from 'node:test';
import type { Options } from './agents.ts';
import { freight, proofSteps, ProofWorld } from './proofs.ts';
import { agent } from './agents.ts';
import { person } from './world.ts';

/** O fluxo que prova, com a entrega numa branch no lugar de `delivered`. */
export function deliverySteps(extra: Record<string, object> = {}): Record<string, object> {
  return proofSteps({
    review: agent('reviewer', { clean: 'deliver', skipped: 'deliver', defect: 'plan', repeated: 'ask_review' }, { max_same_failure: 2 }),
    ask_review: person({ deliver: 'deliver', fix: 'plan', change_ticket: 'approve', cancel: 'cancelled' }, 'O mesmo defeito apareceu de novo. Como seguir?'),
    deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } },
    ...extra,
  });
}

/** Um projeto que entrega numa branch, em nome da Ana. */
export class DeliveryWorld extends ProofWorld {
  constructor(t: TestContext, { steps = deliverySteps(), ...options }: Options = {}, text = freight()) {
    super(t, { steps, ...options }, text);
    this.git('branch', '-M', 'main');
    this.git('config', 'user.name', 'Ana');
    this.git('config', 'user.email', 'ana@example.com');
  }

  /** As branches que a entrega criou. */
  branches(): string[] {
    return this.git('for-each-ref', '--format=%(refname:short)', 'refs/heads/ovenbird/').split('\n').filter((name) => name !== '');
  }

  /** Tudo o que a entrega não pode mudar: as outras referências, o índice, a pasta aberta e a configuração. */
  untouched(): string[] {
    return [
      this.git('for-each-ref', '--format=%(refname) %(objectname)').split('\n').filter((line) => !line.includes('/ovenbird/')).join('\n'),
      this.git('status', '--porcelain=v2', '--branch'), this.git('diff'), this.git('diff', '--cached'), this.git('config', '--local', '--list'), this.git('stash', 'list'),
    ];
  }

  tree(id: string): string {
    return this.events(id).findLast((event): event is typeof event & { tree: string } => event.type === 'step_started' && event.step === 'prove')!.tree;
  }
}

/** Com um passo novo de entrega, o caminho inteiro quando tudo dá certo. */
export const BRANCH = (id: string): string => `ovenbird/${id}-o-frete-de-100-reais-e-cobrado`;
