import type { Flow } from './flow.ts';
import { own } from './flow.ts';
import type { RunEvent } from './journal.ts';
import { listRuns, type RunDir, readEvents, readRuntime } from './store.ts';

/** Uma parada do plano que pode valer para outras execuções: a de `usage_limit` ou a de `paid_credits`. */
export type PlanStop = { run: string; at: number; reason: 'usage_limit' | 'paid_credits'; model?: string; resets_at?: string };
/** O que as respostas e as paradas de uma execução dizem. `since` é a hora do começo de cada trecho que respondeu. */
export type PlanFacts = { stops: PlanStop[]; replies: { since: number; models: string[] }[] };
/** Uma parada da cota gratuita de um modelo do opencode: vale para todas as execuções que chamariam esse modelo. */
export type QuotaStop = { run: string; at: number; reason: 'free_limit'; model: string; resets_at?: string };
/** O que as paradas e as respostas de uma execução dizem sobre a cota gratuita do opencode. */
export type QuotaFacts = { stops: QuotaStop[]; replies: { since: number; models: string[] }[] };

/** Um motivo que vale para as outras execuções, e não só para a que bateu no limite. */
export function isPlanLimit(reason: string): reason is 'usage_limit' | 'paid_credits' {
  return reason === 'usage_limit' || reason === 'paid_credits';
}

/** A família do modelo, pela palavra no nome, sem distinguir maiúsculas. Um nome sem nenhuma é uma família só dele. */
function familyOf(model: string): string | undefined {
  return /fable|opus|sonnet|haiku/i.exec(model)?.[0].toLowerCase();
}

/** A chave de comparação: a família, ou o próprio nome quando não há família. */
function keyOf(model: string): string {
  return familyOf(model) ?? model;
}

/** Um modelo do opencode. Ele não usa a conta do Claude: nem o limite do plano nem a família dizem nada sobre ele. */
function isOpencode(model: string): boolean {
  return model.startsWith('opencode/');
}

/** A parada mais nova. Em empate, fica a primeira. */
function latestOf<T extends { at: number }>(stops: readonly T[]): T | undefined {
  return stops.reduce<T | undefined>((best, stop) => (best === undefined || stop.at > best.at ? stop : best), undefined);
}

/** Se a hora de `resets_at` já passou. Sem hora, nunca passou. */
function isBack(stop: { resets_at?: string }, now: Date): boolean {
  return stop.resets_at !== undefined && Date.parse(stop.resets_at) <= now.getTime();
}

/** O que os eventos de uma execução dizem sobre o limite do plano. Função pura: quem lê o disco fica em `readPlanFacts`. */
export function planFacts(run: string, events: readonly RunEvent[]): PlanFacts {
  const facts: PlanFacts = { stops: [], replies: [] };
  let since: number | undefined;
  for (const event of events) {
    if (event.type === 'paused' && isPlanLimit(event.reason) && event.from_run === undefined) {
      if (event.model !== undefined || event.reason === 'paid_credits') {
        facts.stops.push({
          run, at: Date.parse(event.at), reason: event.reason,
          ...(event.model === undefined ? {} : { model: event.model }),
          ...(event.resets_at === undefined ? {} : { resets_at: event.resets_at }),
        });
      }
    }
    const usage = 'usage' in event ? event.usage : undefined;
    const limitPause = event.type === 'paused' && isPlanLimit(event.reason);
    // A resposta de um modelo do opencode não diz nada sobre o limite do plano do Claude: ele é outro plano.
    const models = usage?.models.filter((model) => !isOpencode(model)) ?? [];
    if (usage !== undefined && models.length > 0 && !limitPause && since !== undefined) {
      facts.replies.push({ since, models });
    }
    if (event.type === 'probing' || event.type === 'step_started') since = Date.parse(event.at);
  }
  return facts;
}

/** Se a parada ainda vale para o modelo: acabou se a hora de `resets_at` passou, ou se alguém respondeu depois dela. */
function ended(stop: PlanStop, facts: readonly PlanFacts[], model: string, now: Date): boolean {
  if (isBack(stop, now)) return true;
  return facts.some(({ replies }) => replies.some(({ since, models }) => {
    if (since <= stop.at) return false;
    if (stop.reason === 'paid_credits') return true;
    if (stop.model !== undefined && familyOf(stop.model) === undefined) return true;
    return models.some((reply) => keyOf(reply) === keyOf(model));
  }));
}

/**
 * A parada do plano que ainda impede `model`, ou `undefined`. A mais recente entre todas decide, e nunca se passa para uma
 * mais antiga. `self` é a execução que pergunta: se a mais recente é dela, nada a pausa. As respostas dela contam.
 */
export function activeStop(facts: readonly PlanFacts[], model: string, now: Date, self?: string): PlanStop | undefined {
  const stops = facts.flatMap(({ stops }) => stops)
    .filter((stop) => stop.reason === 'paid_credits' || (stop.model !== undefined && keyOf(stop.model) === keyOf(model)));
  const latest = latestOf(stops);
  if (latest === undefined || latest.run === self || ended(latest, facts, model, now)) return undefined;
  return latest;
}

/**
 * O que os eventos de uma execução dizem sobre a cota gratuita do opencode. Função pura: quem lê o disco fica em
 * `readQuotaFacts`. Só a pausa `free_limit` com o modelo conta; uma pausa de outra execução não é parada nova.
 */
export function quotaFacts(run: string, events: readonly RunEvent[]): QuotaFacts {
  const facts: QuotaFacts = { stops: [], replies: [] };
  let since: number | undefined;
  for (const event of events) {
    if (event.type === 'paused' && event.reason === 'free_limit' && event.from_run === undefined && event.model !== undefined) {
      facts.stops.push({
        run, at: Date.parse(event.at), reason: 'free_limit', model: event.model,
        ...(event.resets_at === undefined ? {} : { resets_at: event.resets_at }),
      });
    }
    const usage = 'usage' in event ? event.usage : undefined;
    const freeLimit = event.type === 'paused' && event.reason === 'free_limit';
    // A pausa da própria cota não é resposta, mesmo com gasto: o modelo parou no meio. As outras pausas com gasto são.
    const models = usage?.models.filter(isOpencode) ?? [];
    if (usage !== undefined && models.length > 0 && !freeLimit && since !== undefined) {
      facts.replies.push({ since, models });
    }
    if (event.type === 'step_started') since = Date.parse(event.at);
  }
  return facts;
}

/**
 * A parada de cota gratuita que ainda impede `model`, ou `undefined`. Compara o nome inteiro e não olha o login: o opencode
 * não usa conta, e a cota é de um modelo só. A mais recente decide, e nunca se passa para uma mais antiga. `self` é a
 * execução que pergunta: se a mais recente é dela, nada a pausa.
 */
export function quotaStop(facts: readonly QuotaFacts[], model: string, now: Date, self?: string): QuotaStop | undefined {
  const latest = latestOf(facts.flatMap(({ stops }) => stops).filter((stop) => stop.model === model));
  if (latest === undefined || latest.run === self || isBack(latest, now)) return undefined;
  const answered = facts.some(({ replies }) => replies.some(({ since, models }) => since > latest.at && models.includes(model)));
  return answered ? undefined : latest;
}

/**
 * Se o `resume` conta como a tentativa da pessoa: o último `resumed`, `probing` ou `step_started` de um agente, entre os
 * eventos da execução, é um `resumed`.
 */
export function isRetry(flow: Flow, events: readonly RunEvent[]): boolean {
  const last = events.findLast((event) => event.type === 'resumed' || event.type === 'probing'
    || (event.type === 'step_started' && own(flow.steps, event.step)?.kind === 'agent'));
  return last?.type === 'resumed';
}

/**
 * O que `read` acha em cada execução, sem as que devolvem `undefined`. Uma execução que não pode ser lida não para as outras:
 * segue sem ela.
 */
function readRuns<T>(read: (run: RunDir) => T | undefined): T[] {
  const found: T[] = [];
  for (const run of listRuns()) {
    try {
      const value = read(run);
      if (value !== undefined) found.push(value);
    } catch {
      // Outra execução com arquivo estragado não pode parar esta: ela só não conta.
    }
  }
  return found;
}

/** As paradas de cada execução do login. Uma execução que não pode ser lida não para esta: segue sem ela. */
export function readPlanFacts(login: string): PlanFacts[] {
  return readRuns((run) => {
    if (readRuntime(run).login !== login) return undefined;
    return planFacts(run.id, readEvents(run));
  });
}

/**
 * As paradas e as respostas de cada execução, para a cota do opencode. Não olha o login nem lê o `runtime.json`: a cota vale
 * para todas as execuções, com qualquer conta do Claude.
 */
export function readQuotaFacts(): QuotaFacts[] {
  return readRuns((run) => quotaFacts(run.id, readEvents(run)));
}

/** Os avisos de `ovenbird ticket`: uma linha por execução que para algum dos modelos, na ordem dos modelos. */
export function limitWarnings(login: string, models: readonly string[], now: Date): string[] {
  const facts = readPlanFacts(login);
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const model of models) {
    const stop = activeStop(facts, model, now);
    if (stop === undefined || seen.has(stop.run)) continue;
    seen.add(stop.run);
    const when = stop.resets_at === undefined
      ? `e não se sabe quando volta`
      : `e volta em: ${new Date(stop.resets_at).toLocaleString('pt-BR')}`;
    lines.push(`aviso: o limite de uso do plano acabou na execução ${stop.run}, ${when}`);
  }
  return lines;
}
