import { type Flow, isTerminal, own } from './flow.ts';
import { checkWorker } from './programs.ts';
import { checkRuntime, grantedLimits, type Limits, type Role, roleRuntime, type RuntimePlan } from './runtime.ts';
import type { RunState, Share } from './state.ts';
import { lastWrite, readEvents, readRuntime, type RunDir, type RunView } from './store.ts';
import { type Case, type Promised, readTicket } from './ticket.ts';
import { measureTimes, type Times } from './times.ts';
import { readCopy } from './versions.ts';

/** Gasto e tempo dos agentes contra os limites já liberados. `role` e `model` são os do agente que está rodando. */
export type UsageInfo = {
  usd: number; seconds: number; models: string[]; limits?: Limits; estimate: true;
  by_role: Record<string, Share>; role?: string; model?: string;
};

/** O gasto de uma execução, como o terminal e a janela o leem. Vazio antes do primeiro agente. */
export type RunUsage = {
  /** Só quando algum agente já rodou. */
  usage?: UsageInfo;
  /** Uma queda levou o gasto de algum trecho: `usage` é o mínimo. */
  usage_incomplete?: boolean;
};

export function toTimes(run: RunDir, flow: Flow, { status, reason }: RunState): Times {
  const events = readEvents(run);
  if (isTerminal(status)) return measureTimes(flow, events);
  if (reason === 'interrupted') return measureTimes(flow, events, { at: lastWrite(run), state: 'died' });
  return measureTimes(flow, events, { at: Date.now(), state: status === 'running' ? 'running' : 'waiting' });
}

/** Os casos, ou nada se a cópia do ticket não pode ser lida como foi aprovada. */
export function casesIfThere(run: RunDir, { ticket }: RunState): Case[] | undefined {
  const copy = ticket === undefined ? undefined : readCopy(run, ticket);
  return copy?.state === 'ok' ? readTicket(copy.text).ticket.cases : undefined;
}

/** O que o ticket aprovado promete, se a cópia dele ainda é a mesma. */
export function promiseIfThere(run: RunDir, { ticket }: RunState): Promised | undefined {
  const copy = ticket === undefined ? undefined : readCopy(run, ticket);
  return copy?.state === 'ok' ? readTicket(copy.text).promise : undefined;
}

export function toUsage({ run, flow, state }: RunView): RunUsage {
  if (state?.usage === undefined || flow === undefined) return {};
  const { usd, seconds, models, incomplete, byRole } = state.usage;
  const runtime = runtimeIfThere(run);
  const limits = runtime === undefined ? {} : grantedLimits(runtime, state);
  const step = own(flow.steps, state.current);
  const running = state.status === 'running' && state.queued === undefined && state.open && step?.kind === 'agent' ? step.role : undefined;
  return {
    usage: {
      usd: Number(usd.toFixed(4)), seconds: Math.round(seconds), models,
      ...(Object.keys(limits).length === 0 ? {} : { limits }),
      estimate: true,
      by_role: Object.fromEntries([...byRole].map(([role, share]) => [role, { ...share, usd: Number(share.usd.toFixed(4)), seconds: Math.round(share.seconds) }])),
      ...(running === undefined ? {} : { role: running, ...(runtime === undefined ? {} : { model: roleRuntime(runtime, running as Role, state.path)?.model ?? '?' }) }),
    },
    usage_incomplete: incomplete || (state.open && (state.status !== 'running' || state.queued !== undefined)),
  };
}

/** Uma execução com arquivos estragados não pode esconder as outras do `status`. */
export function runtimeIfThere(run: RunDir): RuntimePlan | undefined {
  try {
    const runtime = readRuntime(run);
    return checkRuntime(runtime, [], checkWorker).length === 0 ? runtime : undefined;
  } catch {
    return undefined;
  }
}

export function money(usd: number): string {
  return usd.toFixed(2).replace('.', ',');
}
