// A espera pelas dependências. Quem espera fica com o condutor: confere a partida a cada 5 s e segue sozinho quando todas
// já estão nela. Não há processo central. A espera pode ser a do ticket (`after`), antes do primeiro passo, ou a que um agente
// apontou no meio do trabalho. O que cada item diz vem de `after.ts`. Quando a espera de um agente acaba com a base nova, o
// código antigo é guardado e o trabalho recomeça (`startsOver`, em `state.ts`).
import fs from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { awaitedNames, type Checked, checkAfter, keyOf, nameOf, namesToCome, waitingFor, waitsOn, type Who } from './after.ts';
import { dropCopies, retireCopies, saveWork, workVersion } from './ending.ts';
import { oneLine, Refused } from './errors.ts';
import type { Flow, Project } from './flow.ts';
import type { Journal, PointingRole, WaitsOn } from './journal.ts';
import { checkTicket } from './intake.ts';
import { notify } from './notify.ts';
import { isAwaiting, type RunState, startsOver } from './state.ts';
import { currentTitle, markAlive, type RunDir, type RunView } from './store.ts';
import { readTicket } from './ticket.ts';
import { BrokenCopy, onCopy } from './worktree.ts';

/** De quanto em quanto tempo a espera confere a branch de partida. São 5 s para a execução seguir em até 10 s depois da junção. */
const CHECK_MS = 5000;
/** De quanto em quanto tempo a espera vê se alguém mandou cancelar ou seguir. */
const POLL_MS = 300;

/** `none`: nada a esperar, sem evento. `over`: a espera acabou, e `wait_over` foi gravado. `cancelled`: alguém cancelou enquanto esperava. */
export type WaitOutcome = 'none' | 'over' | 'cancelled';

/** Quem depende, como `after.ts` precisa para conferir: o projeto, a base e a branch de partida que a execução guardou. */
export function whoOf(run: RunDir, project: Project, state: RunState): Who {
  return {
    project,
    ...(state.base === undefined ? {} : { base: state.base }),
    ...(state.from === undefined ? {} : { from: state.from }),
    source: state.ticket?.source ?? '',
    run: run.id,
  };
}

/** Quem falta agora, com a ponta e o nome da branch comparada. É a mesma conta para o condutor, o `status` e o `resume --now`. */
function missingNow(names: readonly string[], who: Who, at?: string, views?: RunView[]): { tip?: string; start?: string; missing: Checked[] } {
  const { items, ...rest } = checkAfter(names, who, at, views);
  return { ...rest, missing: items.filter(({ joined }) => !joined) };
}

/** A mesma conta, para quem não é o condutor. Quem a espera vem de `awaitedNames`, a mesma regra do círculo. */
function missingOf(run: RunDir, project: Project, state: RunState, views?: RunView[]): { start?: string; missing: Checked[] } {
  return missingNow(awaitedNames(run, state), whoOf(run, project, state), undefined, views);
}

const listOf = (missing: readonly Checked[]): WaitsOn[] => missing.map(({ on }) => waitsOn(on));
const reasonOf = (missing: readonly Checked[]): string => `after: ${missing.map(({ on }) => on).join(', ')}`;

/**
 * Espera até as dependências estarem na partida, ou até a pessoa mandar seguir. Devolve `none` se nada precisa de espera
 * e nenhuma está aberta, e grava `waiting_on` quando começa a esperar e `wait_over` quando acaba. Quem chama segue a partir daí.
 * Um nome que ainda não existia na aprovação só é conferido aqui, quando a espera acaba: por isso, sem espera, ele ainda conta.
 * Uma espera que um agente apontou vem com os nomes dela, e o `waiting_on` que a retoma não conta o gasto outra vez.
 */
export async function waitForOthers(
  { run, flow, journal, project, state, text }: { run: RunDir; flow: Flow; journal: Journal; project: Project; state: RunState; text: string },
): Promise<WaitOutcome> {
  // A espera de um agente traz os nomes que ele apontou; a do ticket, os do `after` que ainda faltam.
  const pointed = state.awaits !== undefined && state.awaits.by !== 'ticket'
    ? { by: state.awaits.by, reason: state.awaits.reason, on: state.awaits.on }
    : undefined;
  const names = pointed === undefined ? waitingFor(text, state.released) : awaitedNames(run, state);
  if (names.length === 0 && pointed === undefined) return 'none';
  const who = whoOf(run, project, state);
  const unseen = state.ticket !== undefined && namesToCome(readTicket(text).ticket, state.ticket.found).length > 0;
  // Todas as que esta espera já cobrou, para o wait_over: uma espera já aberta traz as do waiting_on dela.
  let owed: WaitsOn[] = state.awaits?.on ?? names.map(waitsOn);
  // Sem espera aberta e com uma base, o que falta é o que ela ainda não tem. Se ela já tem tudo, a execução nunca precisou esperar, a não ser que um nome ainda seja conferido.
  if (state.awaits === undefined && state.base !== undefined) {
    const { missing } = missingNow(names, who, state.base);
    if (missing.length === 0 && !unseen) return 'none';
    owed = missing.length === 0 ? names.map(waitsOn) : listOf(missing);
  }
  // Um condutor que já está numa espera de agente não grava outro `waiting_on`.
  let waiting = isAwaiting(state);
  // Os motivos que já avisaram esta espera: cada um avisa uma vez, por este condutor.
  const warned = new Set<string>();
  for (;;) {
    const started = performance.now();
    if (fs.existsSync(run.cancel)) return 'cancelled';
    const sent = fs.existsSync(run.now);
    const { tip, missing } = missingNow(names, who);
    const now = listOf(missing);
    if (sent || missing.length === 0) {
      // Sem base, uma execução que já tem tudo e nunca esperou segue como antes, sem evento, a não ser que um nome ainda seja conferido.
      if (!sent && state.base === undefined && state.awaits === undefined && !waiting && !unseen) return 'none';
      // Quem manda seguir solta quem falta agora, e não quem faltava quando a espera começou.
      const on = sent && now.length > 0 ? now : owed;
      return over({ run, flow, journal, project, state, text, base: tip ?? state.base, how: sent ? 'released' : 'ready', on });
    }
    if (!waiting) {
      waiting = true;
      journal.append(pointed === undefined
        ? { type: 'waiting_on', step: state.current, by: 'ticket', reason: reasonOf(missing), on: now }
        // O gasto da visita que apontou já foi contado no primeiro evento: esta volta não o soma outra vez.
        : { type: 'waiting_on', step: state.current, ...pointed, usage: { usd: 0, seconds: 0, models: [] } });
    }
    // Uma dependência já juntada volta a faltar quando outra execução da mesma issue começa.
    const known = new Set(owed.map(keyOf));
    owed = [...owed, ...now.filter((on) => !known.has(keyOf(on)))];
    // Cada motivo que a pessoa precisa resolver avisa uma vez. Um aviso travado não atrasa o cancelamento: a espera sai antes dele.
    for (const { stuck } of missing) {
      if (stuck === null || warned.has(stuck)) continue;
      if (fs.existsSync(run.cancel) || fs.existsSync(run.now)) break;
      warned.add(stuck);
      notify(currentTitle(run, state), `precisa de você: ${stuck}`);
      markAlive(run);
      if (performance.now() - started > CHECK_MS) break;
    }
    // Dorme em passos curtos: um cancelamento ou um pedido para seguir não espera a conferência acabar.
    while (performance.now() - started < CHECK_MS && !fs.existsSync(run.cancel) && !fs.existsSync(run.now)) {
      await sleep(POLL_MS);
      markAlive(run);
    }
  }
}

/**
 * Grava o fim da espera. A versão do ticket é conferida com a base nova: se não passa, o `wait_over` leva os erros e a
 * execução volta à aprovação. As cópias de antes são salvas contra a base antiga, antes de a base mudar. Se a espera de um
 * agente acaba com a base nova (ou com erros), o trabalho dela é guardado em `changes-<versão>-espera-<n>.patch`, contra a
 * base antiga, antes do evento. Uma falha ao guardar sai antes do evento, e a espera continua como estava. Depois do evento,
 * a cópia de trabalho que sobrou some, porque o trabalho já recomeça numa nova. Quem cancela até o evento encerra a espera
 * ainda na base antiga, com a cópia no lugar: é dela que sai o `changes.patch`.
 */
async function over({ run, flow, journal, project, state, text, base, how, on }: {
  run: RunDir; flow: Flow; journal: Journal; project: Project; state: RunState; text: string; base: string | undefined; how: 'ready' | 'released'; on: WaitsOn[];
}): Promise<'over' | 'cancelled'> {
  const facts = await factsOf(text, flow, project, state, base);
  const body = {
    type: 'wait_over' as const, step: state.current, how, on,
    ...(base === undefined ? {} : { base }),
    found: facts.found,
    ...(facts.errors === undefined ? {} : { errors: facts.errors }),
  };
  const restarts = startsOver(state, body);
  // Toda espera que acaba conta, também a que o ticket pediu: o número nunca se repete, nem numa espera que caiu antes do evento.
  const wait = journal.events.filter(({ type }) => type === 'wait_over').length + 1;
  onCopy(() => {
    retireCopies(run, state, project);
    if (restarts) keepWork(run, state, project, wait);
  });
  if (fs.existsSync(run.cancel)) return 'cancelled';
  journal.append(body);
  fs.rmSync(run.now, { force: true });
  if (restarts) dropCopies(run, project, true);
  return 'over';
}

/** Guarda o trabalho antes da espera que acaba. Qualquer falha vira `BrokenCopy`: o condutor a grava como `copy_broken`, sem mudar a base. */
function keepWork(run: RunDir, state: RunState, project: Project, wait: number): void {
  try {
    saveWork(run, state, project, run.waitChanges(workVersion(state), wait));
  } catch (error) {
    if (error instanceof BrokenCopy) throw error;
    throw new BrokenCopy(oneLine(error instanceof Error ? error.message : String(error)));
  }
}

/** O que a versão do ticket diz com a base nova: onde cada nome foi achado, ou as linhas que já não passam. */
async function factsOf(text: string, flow: Flow, project: Project, state: RunState, base: string | undefined): Promise<{ found: Record<string, string>; errors?: string[] }> {
  if (state.ticket === undefined) return { found: {} };
  try {
    const { found } = await checkTicket(text, state.ticket.version, project.repository, flow, base, state.prefixes);
    return { found };
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return { found: {}, errors: error.message.split('\n') };
  }
}

/** Os nomes de uma lista de dependências, separados por vírgula: o que `waiting_on` e `wait_over` mostram. */
export function namesOf(on: readonly WaitsOn[]): string {
  return on.map(nameOf).join(', ');
}

/** O que `resume --now` solta agora. Se nada falta mais, é o que a espera citava. */
export function releasedNow(run: RunDir, project: Project, state: RunState): WaitsOn[] {
  const { missing } = missingOf(run, project, state);
  return missing.length > 0 ? listOf(missing) : (state.awaits?.on ?? []);
}

/** Uma dependência que ainda falta, para o `status` e para `waits_for` do `--json`. `stuck` é o que a pessoa precisa fazer, ou null se a outra anda sozinha. */
export type WaitFor = { issue: string | null; run: string | null; state: string | null; by: 'ticket' | PointingRole; reason: string; stuck: string | null };
/** Quem apontou a espera de um agente, como a linha do `status` o diz. */
const WHO_POINTED: Record<PointingRole, string> = { tester: 'quem escreve a prova', planner: 'quem planeja', implementer: 'quem implementa' };
/** O que o `status` mostra de uma espera: os itens que faltam, e as linhas que os descrevem. */
export type Awaited = { waits_for: WaitFor[]; lines: string[] };

/** De quem uma execução espera agora, e o que cada item diz, sem dar a espera como acabada. `views` são as execuções já lidas, se quem chama tem. */
export function awaitedNow(run: RunDir, project: Project, state: RunState, views?: RunView[]): Awaited {
  const awaits = state.awaits;
  if (awaits === undefined) return { waits_for: [], lines: [] };
  const { start, missing } = missingOf(run, project, state, views);
  // A espera de um agente traz o motivo que ele escreveu; a do ticket, o `after` dele.
  const reason = awaits.by === 'ticket' ? reasonOf(missing) : awaits.reason;
  const waits_for = missing.map((item): WaitFor => ({
    issue: issueOfWait(item),
    run: item.run ?? null,
    state: item.state ?? null,
    by: awaits.by,
    reason,
    stuck: item.stuck,
  }));
  if (missing.length === 0) return { waits_for, lines: [] };
  return {
    waits_for,
    lines: [
      ...missing.flatMap((item) => [
        oneLine(lineOf(item, start)),
        ...(item.stuck === null ? [] : [oneLine(`precisa de você: ${item.stuck}`)]),
      ]),
      awaits.by === 'ticket' ? `motivo: o ticket pede (${oneLine(reason)})` : `motivo: ${WHO_POINTED[awaits.by]} diz: ${oneLine(reason)}`,
      `para seguir sem esperar: ovenbird resume ${run.id} --now`,
    ],
  };
}

function issueOfWait(item: Checked): string | null {
  const on = waitsOn(item.on);
  return 'issue' in on ? on.issue : null;
}

/** A linha de um item que falta: o que se vê dele, e até quando ele é esperado. */
function lineOf(item: Checked, start: string | undefined): string {
  if (!item.known) return `aguardando: ${item.on}: ${item.text}`;
  const named = item.run !== undefined && item.text.startsWith(`execução ${item.run} `);
  return `aguardando: ${named ? '' : `${item.on}: `}${item.text}; continua sozinha quando ela for juntada na ${start ?? 'branch de partida'}`;
}
