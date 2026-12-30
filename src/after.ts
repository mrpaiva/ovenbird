// O `after` de `## Scope`: de que outra issue ou execução o ticket depende, e em que pé ela está. Só lê o git e as execuções; não grava nada, e não espera por nenhuma delas.
import path from 'node:path';
import { branchBehind } from './branch.ts';
import { shortName } from './delivery.ts';
import { oneLine } from './errors.ts';
import { deliverStep, isTerminal, own, type Project } from './flow.ts';
import type { WaitsOn } from './journal.ts';
import { attempt, Comparison, folderExists, isSamePlace, type Place, repositoryOf, type Target } from './overlap.ts';
import { isAwaiting, type RunState, reviewState } from './state.ts';
import { findRun, listRuns, type RunDir, type RunView, viewRun } from './store.ts';
import { joinItems } from './times.ts';
import { type After, readTicket, type Ticket } from './ticket.ts';
import { readCopy } from './versions.ts';
import { BrokenCopy, onCopy } from './worktree.ts';

/** Um item de `after` com o que se sabe dele: a issue ou o nome da execução como o ticket o escreve, a execução achada e em que pé ela está. */
export type Dependency = { on: string; run?: string; text: string };

/** Quem depende: o projeto, a branch de onde o trabalho parte, e a issue ou execução que é dona do ticket. */
export type Who = { project: Pick<Project, 'repository' | 'base'>; base?: string; from?: string; source: string; run?: string };

/** O resultado de um item: o texto do que se vê, o motivo de não dar para saber, ou a recusa do ticket. `joined` é se a entrega já está na partida. `stuck` é o que a pessoa precisa fazer, se a espera só acaba com ela. */
type Look = { on: string; run?: string; text?: string; why?: string; refusal?: string; joined?: boolean; state?: RunState['status']; stuck?: string };

/** Um item conferido: o que se vê dele, se a entrega já está na partida, e se deu para conferir. `state` é o da execução achada. `stuck` é o que a pessoa precisa fazer para a espera acabar, ou null se ela anda sozinha. */
export type Checked = { on: string; run?: string; text: string; joined: boolean; known: boolean; state?: RunState['status']; stuck: string | null };

/** Uma issue como `#25` ou `dono/repo#25`. O número nunca começa com zero. */
const ISSUE = /^(?:([\w.-]+\/[\w.-]+)?#)([1-9]\d*)$/;

/** O número da issue de um ticket salvo como `25.md` ou `25-2.md`, ou nada, se o nome é outro. */
export function issueOf(file: string): string | undefined {
  return /^([1-9]\d*)(?:-\d+)?\.md$/.exec(path.basename(file))?.[1];
}

/** A dependência como o estado a guarda: a issue como `#25`, sem o dono do repositório; ou o nome da execução. */
export function waitsOn(item: string): WaitsOn {
  const digits = ISSUE.exec(item)?.[2];
  return digits === undefined ? { run: item } : { issue: `#${digits}` };
}

/** A chave de um item de `waiting_on` ou `wait_over`, para não repetir um. */
export const keyOf = (on: WaitsOn): string => JSON.stringify(on);

/** Os itens de `after` que ainda faltam esperar: sem repetidos, e sem os que a pessoa já mandou seguir. */
export function waitingFor(text: string, released: readonly WaitsOn[]): string[] {
  const after = readTicket(text).after;
  if (after === undefined) return [];
  const seen = new Set(released.map(keyOf));
  const names: string[] = [];
  for (const item of after.items) {
    const key = keyOf(waitsOn(item));
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(item);
  }
  return names;
}

/** O nome de uma dependência como o ticket o escreve: a issue como `#25`, ou o nome da execução. */
export const nameOf = (one: WaitsOn): string => ('issue' in one ? one.issue : one.run);

/**
 * Quem uma execução espera agora, pelo nome como o ticket o escreve. Esta é a única regra disso: a espera de um agente sai
 * do `on` do evento; a do ticket, do `after`, em que uma já juntada no começo volta a contar se outra execução da mesma issue
 * começa. Sem uma cópia boa do ticket, só quem o `waiting_on` citou.
 */
export function awaitedNames(run: RunDir, state: RunState): string[] {
  const cited = (state.awaits?.on ?? []).map(nameOf);
  if (state.awaits !== undefined && state.awaits.by !== 'ticket') return cited;
  const copy = state.ticket === undefined ? undefined : readCopy(run, state.ticket);
  return copy?.state === 'ok' ? waitingFor(copy.text, state.released) : cited;
}

/** As linhas `depende de <item>: <em que pé está>`, uma por item. */
export function dependencyLines(list: readonly Dependency[]): string[] {
  return list.map(({ on, text }) => `depende de ${on}: ${text}`);
}

/** O passo em que a execução está, ou em que parou, já curto para uma linha. */
export function stepOf(state: RunState): string {
  return oneLine(isTerminal(state.current) ? (state.previous?.step ?? '-') : state.current);
}

/**
 * Em que pé está uma execução, no texto da tabela. `start` é a branch de partida, já curta. `delivered` só vale para uma
 * execução entregue: se a entrega já está na partida, se a branch dela existe.
 */
export function standing(id: string, title: string, state: RunState, start: string, delivered?: { joined: boolean; branchExists: boolean }): string {
  const name = `execução ${id} (${oneLine(title)})`;
  const step = stepOf(state);
  // Quem espera outra execução não espera a pessoa: a outra é que diz quando ela segue.
  if (isAwaiting(state)) return `${name}, espera outra execução`;
  if (state.status === 'running') return `${name}, em ${step}`;
  if (state.status === 'waiting') return state.reason === undefined ? `${name}, espera você em ${step}` : `${name}, parada em ${step}: ${oneLine(state.reason)}`;
  if (state.status === 'failed') return `${name}, falhou em ${step}`;
  if (state.status === 'cancelled') return `${name}, cancelada`;
  const branch = oneLine(state.delivery?.branch ?? '');
  if (delivered?.joined) return `já está na ${start}`;
  if (reviewState(state.review) === 'refused') return `${name}, entregue em ${branch}, e você recusou`;
  if (delivered?.branchExists === false) return `${name}, entregue, mas a branch ${branch} não existe mais`;
  return `${name}, entregue em ${branch}, e ainda não está na ${start}`;
}

type Ctx = {
  comparison: Comparison;
  who: Who;
  here?: Place;
  /** A branch de partida, com a ponta em que ela está agora. Ausente quando não há o que comparar. */
  start?: Target;
  /** A branch de partida, como nome completo, para dizer o que falta nela. */
  branch?: string;
  /** Por que o trabalho não tem onde comparar, se for o caso: vale para todo item. */
  gap?: string;
  views: RunView[];
};

/** O que `look` devolve: um item por vez, a ponta da partida que foi comparada e o nome curto dela. */
type Looked = { answers: Look[]; tip?: string; start?: string };

const notFound = (on: string): string => `after precisa de uma issue, como #25, ou de uma execução que existe, e tem "${on}"`;

/**
 * Os itens na ordem do ticket. Uma leitura que o git não faz vira o motivo do item, e o resto segue. `at` é a ponta da
 * partida a comparar; sem ele, a ponta é lida uma vez, agora, e volta em `tip` para quem precisa dela. `known` são as
 * execuções já lidas: sem elas, são lidas aqui.
 */
function look(items: readonly string[], who: Who, at?: string, known?: RunView[]): Looked {
  const comparison = new Comparison();
  try {
    const { repository } = who.project;
    const exists = folderExists(repository);
    const here = exists ? attempt(() => comparison.placeOf(repository)) : undefined;
    // Quando o trabalho tem uma cópia, a branch é a dela; senão, é a do projeto, agora.
    const branch = !exists ? undefined : who.base !== undefined ? who.from : attempt(() => branchBehind(repository, who.project.base ?? 'HEAD'));
    const tip = at ?? (here === undefined || branch === undefined ? undefined : attempt(() => comparison.refsOf(here).get(branch)));
    const gap = !exists
      ? 'o repositório deste ticket não existe mais'
      : here === undefined
        ? 'o repositório deste ticket não é um repositório do git'
        : branch === undefined
          ? 'esta execução não parte de uma branch'
          : tip === undefined
            ? `a ${oneLine(shortName(branch))} não existe mais`
            : undefined;
    const views = known ?? (attempt(listRuns) ?? []).map((run) => viewRun(run));
    const ctx: Ctx = {
      comparison,
      who,
      ...(here === undefined ? {} : { here }),
      ...(here === undefined || tip === undefined || branch === undefined ? {} : { start: { place: here, tip }, branch }),
      ...(gap === undefined ? {} : { gap }),
      views,
    };
    const answers = items.map((item): Look => {
      try {
        return onCopy(() => answer(item, ctx));
      } catch (error) {
        if (!(error instanceof BrokenCopy)) throw error;
        return { on: oneLine(item), why: oneLine(error.message) };
      }
    });
    return {
      answers: unique(answers),
      ...(tip === undefined ? {} : { tip }),
      ...(branch === undefined ? {} : { start: oneLine(shortName(branch)) }),
    };
  } finally {
    comparison.close();
  }
}

/**
 * Sem repetidos pelo que é apontado: `#25` e `dono/repo#25` são uma issue, e um nome de execução é outra coisa. Fica o primeiro.
 * Um item recusado só é repetido de outro escrito igual, para a recusa dele nunca sumir.
 */
function unique(answers: Look[]): Look[] {
  const seen = new Set<string>();
  return answers.filter(({ on, run, refusal }) => {
    const digits = ISSUE.exec(on)?.[2];
    const key = refusal !== undefined ? `item:${on}` : digits !== undefined ? `issue:${digits}` : run !== undefined ? `run:${run}` : `item:${on}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** A pasta do repositório da execução sumiu: não dá para conferir pelo lugar se ela é deste. */
function isLost(run: RunDir): boolean {
  const repository = repositoryOf(run);
  return repository !== undefined && !folderExists(repository);
}

/** A entrega já está na branch de partida. Isso basta para a execução ser deste repositório, mesmo que a pasta dela tenha sumido. */
function isJoined(ctx: Ctx, { run, state }: RunView): boolean {
  return ctx.start !== undefined && state?.status === 'delivered' && state.delivery !== undefined && ctx.comparison.isIn(run.id, state.delivery, ctx.start);
}

/** O repositório da execução é este? Nem a pasta sumida nem uma que não é do git contam. */
function sameRepo(ctx: Ctx, run: RunDir): boolean {
  const repository = repositoryOf(run);
  if (repository === undefined || ctx.here === undefined || !folderExists(repository)) return false;
  const place = attempt(() => ctx.comparison.placeOf(repository));
  return place !== undefined && isSamePlace(place, ctx.here);
}

function answer(item: string, ctx: Ctx): Look {
  const { who, here } = ctx;
  const on = oneLine(item);
  const refuse = (refusal: string, why: string): Look => ({ on, refusal, why });
  const issue = ISSUE.exec(item);
  const digits = issue?.[2];
  if (issue !== null) {
    if (issue[1] !== undefined && issue[1].toLowerCase() !== here?.slug) return refuse(`after só aceita uma issue deste repositório, e tem "${on}"`, 'a issue não é deste repositório');
    if (digits === issueOf(who.source)) return refuse(`after aponta a issue do próprio ticket: "${on}"`, 'é a issue do próprio ticket');
  } else if (item === who.run) {
    return refuse(`after aponta a issue do próprio ticket: "${on}"`, 'é a issue do próprio ticket');
  }

  let named: RunDir | undefined;
  if (digits === undefined) {
    named = findRun(item);
    if (named === undefined) return refuse(notFound(on), `a execução ${on} não existe mais`);
    const repository = repositoryOf(named);
    if (repository !== undefined && !isLost(named) && !sameRepo(ctx, named)) return refuse(notFound(on), `a execução ${on} não é deste repositório`);
  }

  if (ctx.gap !== undefined) return { on, why: ctx.gap };
  const view = named === undefined ? latestOf(ctx, digits!) : ctx.views.find(({ run }) => run.id === named!.id);
  if (view === undefined) {
    return { on, text: 'nenhuma execução foi iniciada', joined: false, ...(digits === undefined ? {} : { stuck: `nenhuma execução da #${digits} foi iniciada` }) };
  }
  if (isLost(view.run)) {
    const refused = named === undefined ? undefined : endless(on, view);
    if (refused !== undefined) return refused;
    return {
      on,
      run: view.run.id,
      text: lostText(view, ctx, named !== undefined),
      joined: isJoined(ctx, view),
      ...(view.state === undefined ? {} : { state: view.state.status }),
      stuck: lostStuck(view, on, digits),
    };
  }
  return describe(on, view, ctx);
}

/** O que dá para dizer de uma execução cuja pasta de repositório sumiu. Achada pela issue, ela pode ser de outro projeto: nunca recusa o ticket. */
function lostText(view: RunView, ctx: Ctx, named: boolean): string {
  const { run, state, title } = view;
  if (isJoined(ctx, view)) return `já está na ${oneLine(shortName(ctx.branch!))}`;
  if (!named) return `nenhuma execução foi achada neste repositório; a ${run.id} (${oneLine(title)}) é de um que não existe mais`;
  return state?.status === 'cancelled' ? standing(run.id, title, state, '') : `execução ${run.id} (${oneLine(title)}), de um repositório que não existe mais`;
}

/** O que a pessoa precisa de uma execução cuja pasta sumiu: achada pela issue, diz só que nenhuma foi iniciada; pelo nome, diz se foi cancelada, ou que não dá para conferir. */
function lostStuck(view: RunView, on: string, digits: string | undefined): string {
  if (digits !== undefined) return `nenhuma execução da #${digits} foi iniciada`;
  return view.state?.status === 'cancelled' ? `a execução ${view.run.id} foi cancelada` : `não deu para conferir ${on}: o repositório dela não existe mais`;
}

/** A execução que conta para a issue: a mais nova, não cancelada, do mesmo repositório, cujo ticket se chama pelo número. Uma de pasta sumida só passa na frente se já está na partida; senão, fica para quando não há outra. `except` é a execução que não conta: a que pergunta. */
function latestOf(ctx: Ctx, number: string, except: string | undefined = ctx.who.run): RunView | undefined {
  const all = ctx.views.filter(({ run, state }) => run.id !== except && state !== undefined && state.status !== 'cancelled' && issueOf(state.ticket?.source ?? '') === number);
  const sure = all.filter((view) => (isLost(view.run) ? isJoined(ctx, view) : sameRepo(ctx, view.run)));
  return (sure.length > 0 ? sure : all.filter(({ run }) => isLost(run))).sort((a, b) => {
    const when = (b.state?.createdAt ?? '').localeCompare(a.state?.createdAt ?? '');
    return when !== 0 ? when : b.run.id.localeCompare(a.run.id);
  })[0];
}

/**
 * Quem espera quem, a partir de `first`, até voltar a `me`: a lista começa por `me`, e segue pelas execuções que esperam outra.
 * Uma busca em largura, com as já vistas de fora, para um círculo de que `me` não faz parte não prender a conta.
 */
function circleOf(first: RunView, me: string, ctx: Ctx): string[] | undefined {
  const seen = new Set<string>([first.run.id]);
  const queue: RunView[][] = [[first]];
  for (const cycle of queue) {
    const end = cycle.at(-1)!;
    if (end.state === undefined || !isAwaiting(end.state)) continue;
    for (const on of awaitedNames(end.run, end.state).map(waitsOn)) {
      const next = 'run' in on ? ctx.views.find(({ run }) => run.id === on.run) : latestOf(ctx, on.issue.slice(1), end.run.id);
      if (next === undefined) continue;
      if (next.run.id === me) return [me, ...cycle.map(({ run }) => run.id)];
      if (seen.has(next.run.id)) continue;
      seen.add(next.run.id);
      queue.push([...cycle, next]);
    }
  }
  return undefined;
}

/** O que a pessoa precisa fazer para `me` deixar de esperar esta execução, ou nada, se a outra anda sozinha. `from` é a branch de partida, já curta. */
function stuckOf(view: RunView, ctx: Ctx, from: string): string | undefined {
  const me = ctx.who.run;
  const { run, state } = view;
  if (me === undefined || state === undefined) return undefined;
  const id = run.id;
  if (isAwaiting(state)) {
    const cycle = circleOf(view, me, ctx);
    return cycle === undefined ? undefined : `${joinItems(cycle)} esperam uma pela outra`;
  }
  if (state.status === 'waiting') return `a execução ${id} espera você`;
  if (state.status === 'failed') return `a execução ${id} falhou em ${stepOf(state)}`;
  if (state.status === 'cancelled') return `a execução ${id} foi cancelada`;
  if (state.status === 'delivered') {
    if (reviewState(state.review) === 'refused') return `você recusou a entrega de ${id}`;
    const branch = oneLine(state.delivery?.branch ?? '');
    return `a entrega de ${id} está pronta em ${branch}; junte-a na ${from} deste repositório, ou atualize-a, se já foi juntada no GitHub; se a ${from} daqui já a tem: ovenbird resume ${me} --now`;
  }
  return undefined;
}

/** A execução que nunca poderia ser dita juntada: a ilegível e a que não cria uma branch. */
function endless(on: string, { run: { id }, state, flow, problem }: RunView): Look | undefined {
  if (state === undefined || flow === undefined) return { on, run: id, why: `a execução ${id} não pode ser lida: ${oneLine(problem ?? '')}` };
  if (deliverStep(flow) === undefined || (state.status === 'delivered' && state.delivery === undefined)) return { on, run: id, why: `a execução ${id} não cria uma branch`, state: state.status };
  return undefined;
}

/** O que se vê de uma execução achada. A entrega só conta se a execução cria uma branch. */
function describe(on: string, view: RunView, ctx: Ctx): Look {
  const { run, state, title } = view;
  const id = run.id;
  const refused = endless(on, view);
  if (refused !== undefined || state === undefined) return refused!;
  const { comparison, start, branch, here } = ctx;
  if (start === undefined || branch === undefined || here === undefined) return { on, run: id, why: 'esta execução não parte de uma branch' };
  const from = oneLine(shortName(branch));
  const stuck = stuckOf(view, ctx, from);
  const pending = stuck === undefined ? {} : { stuck };
  const delivery = state.status === 'delivered' ? state.delivery : undefined;
  if (delivery === undefined) return { on, run: id, text: standing(id, title, state, from), joined: false, state: state.status, ...pending };
  // A branch mora no repositório da execução, que pode ser outro clone deste.
  const repository = repositoryOf(run);
  const place = repository === undefined ? here : comparison.placeOf(repository);
  const delivered = { joined: comparison.isIn(id, delivery, start), branchExists: comparison.branchTip(place, delivery) !== undefined };
  return { on, run: id, text: standing(id, title, state, from, delivered), joined: delivered.joined, state: state.status, ...pending };
}

/** Os itens que a espera ainda precisa: os que se veem e não estão na partida, menos os que a pessoa mandou seguir. */
function waitsIn(answers: readonly Look[], released: readonly WaitsOn[]): string[] {
  const skipped = new Set(released.map(keyOf));
  return answers.flatMap(({ on, text, joined }) => (text === undefined || joined === true || skipped.has(keyOf(waitsOn(on))) ? [] : [on]));
}

/** Para a aprovação e o `check`: as recusas do ticket, as dependências que não dá para saber se foram juntadas, as linhas do que se vê, e as que a espera ainda precisa. */
export function findAfter(after: After | undefined, who: Who, released: readonly WaitsOn[] = []): { errors: string[]; unknown: string[]; dependencies: Dependency[]; waits: string[]; start?: string; tip?: string } {
  if (after === undefined) return { errors: [], unknown: [], dependencies: [], waits: [] };
  const { answers, tip, start } = look(after.items, who);
  return {
    errors: answers.flatMap(({ refusal }) => (refusal === undefined ? [] : [`linha ${after.line}: ## Scope: ${refusal}`])),
    unknown: answers.flatMap(({ on, refusal, why }) => (refusal === undefined && why !== undefined ? [`não dá para saber quando ${on} é juntada: ${why}`] : [])),
    dependencies: answers.flatMap(({ on, run, text }) => (text === undefined ? [] : [{ on, ...(run === undefined ? {} : { run }), text }])),
    waits: waitsIn(answers, released),
    ...(start === undefined ? {} : { start }),
    ...(tip === undefined ? {} : { tip }),
  };
}

/** Para o `status` da aprovação: um item por dependência, com o que se vê agora, ou o motivo de não dar para conferir; e as que a espera ainda precisa. */
export function describeAfter(after: After, who: Who, released: readonly WaitsOn[] = []): { dependencies: Dependency[]; waits: string[]; start?: string } {
  const { answers, start } = look(after.items, who);
  return {
    dependencies: answers.map(({ on, run, text, why, refusal }) => {
      const shown = text ?? `não deu para conferir: ${why ?? refusal ?? ''}`;
      return { on, ...(run === undefined ? {} : { run }), text: shown };
    }),
    waits: waitsIn(answers, released),
    ...(start === undefined ? {} : { start }),
  };
}

/** Os nomes que um caso usa e que nem o ticket define nem `found` tem: são os que ainda vão existir. Sem repetidos, na ordem dos casos. */
export function namesToCome({ cases, names }: Pick<Ticket, 'cases' | 'names'>, found: Record<string, string>): string[] {
  const defined = new Set(names.map(({ name }) => name));
  return [...new Set(cases.flatMap(({ uses }) => uses))].filter((name) => !defined.has(name) && own(found, name) === undefined);
}

/** Uma linha por nome que ainda não existe, enquanto a espera dura: de que dependência ele depende, e quando é conferido. Sem espera, não há linha. */
export function pendingNames(ticket: Pick<Ticket, 'cases' | 'names'>, found: Record<string, string>, { waits, start }: { waits: readonly string[]; start?: string }): string[] {
  if (waits.length === 0) return [];
  const when = waits.length === 1 ? `quando ${oneLine(waits[0]!)} ficar pronta` : `quando ${joinItems(waits.map((on) => oneLine(on)))} ficarem prontas`;
  return namesToCome(ticket, found).map((name) => `${oneLine(name)} ainda não existe na ${oneLine(start ?? 'branch de partida')}; será conferido ${when}`);
}

/**
 * Confere uma lista de itens com a partida: de cada um, o que se vê e se a entrega já está nela. `at` é a ponta a comparar;
 * sem ele, a de agora. `tip` é a ponta que foi comparada, e `start`, o nome curto da branch de partida. `known` são as
 * execuções já lidas, para quem confere muitos itens de uma vez.
 */
export function checkAfter(items: readonly string[], who: Who, at?: string, known?: RunView[]): { tip?: string; start?: string; items: Checked[] } {
  const { answers, tip, start } = look(items, who, at, known);
  return {
    ...(tip === undefined ? {} : { tip }),
    ...(start === undefined ? {} : { start }),
    items: answers.map(checked),
  };
}

function checked({ on, run, text, why, refusal, joined, state, stuck }: Look): Checked {
  const base = { on, ...(run === undefined ? {} : { run }), ...(state === undefined ? {} : { state }) };
  if (text === undefined) {
    const reason = why ?? refusal ?? '';
    return { ...base, text: `não deu para conferir: ${reason}`, joined: false, known: false, stuck: `não deu para conferir ${on}: ${reason}` };
  }
  return { ...base, text, joined: joined === true, known: true, stuck: joined === true ? null : (stuck ?? null) };
}
