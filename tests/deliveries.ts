import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { agent, type Options } from './agents.ts';
import { freight, proofSteps, ProofWorld } from './proofs.ts';
import { person, until } from './world.ts';

export const TITLE = 'Frete grátis a partir de R$ 100';
export const CHANGES = 'Quem compra exatamente R$ 100 deixa de pagar os R$ 15 de frete.';
export const CHECK = 'abra o carrinho com R$ 100, e o frete aparece como `R$ 0,00`.\n1. Repita com R$ 99,99: continua `R$ 15,00`.';
/** A seção `## Delivery` do ticket. A linha que continua um campo vem recuada. */
export const promise = (fields: Record<string, string | undefined> = {}): string =>
  Object.entries({ title: TITLE, changes: CHANGES, check: CHECK, ...fields }).filter(([, value]) => value !== undefined).map(([name, value]) => `- ${name}: ${value!.replaceAll('\n', '\n  ')}`).join('\n');
export const promised = (parts: Parameters<typeof freight>[0] = {}): string => freight({ delivery: promise(), ...parts });

/** O fluxo que prova, com a entrega numa branch no lugar de `delivered`. */
export function deliverySteps(extra: Record<string, object> = {}): Record<string, object> {
  return proofSteps({
    review: agent('reviewer', { clean: 'deliver', skipped: 'deliver', defect: 'plan', repeated: 'ask_review' }, { max_same_failure: 2 }),
    ask_review: person({ deliver: 'deliver', fix: 'plan', change_ticket: 'approve', cancel: 'cancelled' }, 'O mesmo defeito apareceu de novo. Como seguir?'),
    deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered' } },
    ...extra,
  });
}

/** O mesmo, refazendo a prova quando a base anda. */
export const movingSteps = (extra: Record<string, object> = {}): Record<string, object> => deliverySteps({
  deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered', base_changed: 'prove_old', conflict: 'ask_base' } },
  ask_base: { ...person({ as_is: 'deliver', cancel: 'cancelled' }, 'A base mudou, e a prova não vale para ela. Entrega na base em que a prova rodou?'), accepts: 'old_base' },
  ...extra,
});

/** Um projeto que entrega numa branch, em nome da Ana. */
export class DeliveryWorld extends ProofWorld {
  constructor(t: TestContext, { steps = deliverySteps(), ...options }: Options = {}, text = promised()) {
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

  /**
   * Põe um `git` de mentira no caminho, que passa tudo ao de verdade. Na primeira vez que o condutor chama `command`, ele
   * roda `action` no shell, antes ou depois do git, e mais nada. `$PPID` é o condutor.
   */
  trap(command: string, when: 'before' | 'after', action: string, file = 'git'): void {
    const real = this.env.PATH!.split(':').filter((dir) => dir !== this.path('bin')).map((dir) => path.join(dir, 'git')).find((file) => fs.existsSync(file))!;
    const run = when === 'before' ? `${action}\n${real} "$@"\nexit $?` : `${real} "$@"\ncode=$?\n${action}\nexit $code`;
    fs.writeFileSync(this.path('bin', file), `#!/bin/sh\ncase " $* " in *" ${command} "*)\n  if mkdir "$HOME/armadilha" 2>/dev/null; then\n${run}\n  fi;;\nesac\nexec ${real} "$@"\n`, { mode: 0o755 });
  }

  /** Só depois que o condutor chama `first`, a armadilha passa a esperar por `command`, e o mata nele. */
  dieAfter(first: string, command: string): void {
    this.trap(command, 'before', DIE, 'git-depois');
    this.trap(first, 'after', 'mv "$HOME/bin/git-depois" "$HOME/bin/git"; rmdir "$HOME/armadilha"');
  }

  /** Um commit a mais na branch que está aberta no repositório da pessoa. */
  advance(files: Record<string, string>): string {
    for (const [name, text] of Object.entries(files)) fs.writeFileSync(this.path('repo', name), text);
    this.git('add', '--', ...Object.keys(files));
    this.git('commit', '-q', '-m', 'andou');
    return this.git('rev-parse', 'HEAD').trim();
  }

  /** Uma entrega que refaz a prova roda o dobro de caixas. */
  override async settled(id: string): Promise<Record<string, any>> {
    await until(() => this.status(id).state !== 'running' && this.processes().length === 0, 35);
    return this.status(id);
  }

  tree(id: string): string {
    return this.events(id).findLast((event): event is typeof event & { tree: string } => event.type === 'step_started' && event.step === 'prove')!.tree;
  }
}

/** Mata o condutor como uma queda de energia faria, e não deixa o git seguir. */
export const DIE = 'kill -9 $PPID; exit 1';

/** O nome da branch quando ninguém o ocupou. */
export const BRANCH = (id: string): string => `ovenbird/${id}-frete-gratis-a-partir-de-r-100`;
