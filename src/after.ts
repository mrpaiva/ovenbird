// O `after` de `## Scope`: de que outra issue ou execução o ticket depende, e em que pé ela está. Só lê o git e as execuções; não grava nada, e não espera por nenhuma delas.
import path from 'node:path';
import { branchBehind } from './branch.ts';
import { shortName } from './delivery.ts';
import { oneLine } from './errors.ts';
import { deliverStep, isTerminal, type Project } from './flow.ts';
import type { WaitsOn } from './journal.ts';
import { attempt, Comparison, folderExists, isSamePlace, type Place, repositoryOf, type Target } from './overlap.ts';
import { isAwaiting, type RunState, reviewState } from './state.ts';
import { findRun, listRuns, type RunDir, type RunView, viewRun } from './store.ts';
import type { After } from './ticket.ts';
import { BrokenCopy, onCopy } from './worktree.ts';

/** Um item de `after` com o que se sabe dele: a issue ou o nome da execução como o ticket o escreve, a execução achada e em que pé ela está. */
export type Dependency = { on: string; run?: string; text: string };

/** Quem depende: o projeto, a branch de onde o trabalho parte, e a issue ou execução que é dona do ticket. */
export type Who = { project: Pick<Project, 'repository' | 'base'>; base?: string; from?: string; source: string; run?: string };

/** O resultado de um item: o texto do que se vê, o motivo de não dar para saber, ou a recusa do ticket. `joined` é se a entrega já está na partida. */
type Look = { on: string; run?: string; text?: string; why?: string; refusal?: string; joined?: boolean; state?: RunState['status'] };

/** Um item conferido: o que se vê dele, se a entrega já está na partida, e se deu para conferir. `state` é o da execução achada. */
export type Checked = { on: string; run?: string; text: string; joined: boolean; known: boolean; state?: RunState['status'] };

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

/** As linhas `depende de <item>: <em que pé está>`, uma por item. */
export function dependencyLines(list: readonly Dependency[]): string[] {
  return list.map(({ on, text }) => `depende de ${on}: ${text}`);
}

/**
 * Em que pé está uma execução, no texto da tabela. `start` é a branch de partida, já curta. `delivered` só vale para uma
 * execução entregue: se a entrega já está na partida, se a branch dela existe.
 */
export function standing(id: string, title: string, state: RunState, start: string, delivered?: { joined: boolean; branchExists: boolean }): string {
  const name = `execução ${id} (${oneLine(title)})`;
  const step = oneLine(isTerminal(state.current) ? (state.previous?.step ?? '-') : state.current);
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
 * partida a comparar; sem ele, a ponta é lida uma vez, agora, e volta em `tip` para quem precisa dela.
 */
function look(items: readonly string[], who: Who, at?: string): Looked {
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
    const views = (attempt(listRuns) ?? []).map((run) => viewRun(run));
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
  if (view === undefined) return { on, text: 'nenhuma execução foi iniciada', joined: false };
  if (isLost(view.run)) {
    return (named === undefined ? undefined : endless(on, view)) ?? {
      on,
      run: view.run.id,
      text: lostText(view, ctx, named !== undefined),
      joined: isJoined(ctx, view),
      ...(view.state === undefined ? {} : { state: view.state.status }),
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

/** A execução que conta para a issue: a mais nova, não cancelada, do mesmo repositório, cujo ticket se chama pelo número. Uma de pasta sumida só passa na frente se já está na partida; senão, fica para quando não há outra. */
function latestOf(ctx: Ctx, number: string): RunView | undefined {
  const all = ctx.views.filter(({ run, state }) => run.id !== ctx.who.run && state !== undefined && state.status !== 'cancelled' && issueOf(state.ticket?.source ?? '') === number);
  const sure = all.filter((view) => (isLost(view.run) ? isJoined(ctx, view) : sameRepo(ctx, view.run)));
  return (sure.length > 0 ? sure : all.filter(({ run }) => isLost(run))).sort((a, b) => {
    const when = (b.state?.createdAt ?? '').localeCompare(a.state?.createdAt ?? '');
    return when !== 0 ? when : b.run.id.localeCompare(a.run.id);
  })[0];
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
  const delivery = state.status === 'delivered' ? state.delivery : undefined;
  if (delivery === undefined) return { on, run: id, text: standing(id, title, state, from), joined: false, state: state.status };
  // A branch mora no repositório da execução, que pode ser outro clone deste.
  const repository = repositoryOf(run);
  const place = repository === undefined ? here : comparison.placeOf(repository);
  const delivered = { joined: comparison.isIn(id, delivery, start), branchExists: comparison.branchTip(place, delivery) !== undefined };
  return { on, run: id, text: standing(id, title, state, from, delivered), joined: delivered.joined, state: state.status };
}

/** Para a aprovação e o `check`: as recusas do ticket, as dependências que não dá para saber se foram juntadas, e as linhas do que se vê. */
export function findAfter(after: After | undefined, who: Who): { errors: string[]; unknown: string[]; dependencies: Dependency[] } {
  if (after === undefined) return { errors: [], unknown: [], dependencies: [] };
  const answers = look(after.items, who).answers;
  return {
    errors: answers.flatMap(({ refusal }) => (refusal === undefined ? [] : [`linha ${after.line}: ## Scope: ${refusal}`])),
    unknown: answers.flatMap(({ on, refusal, why }) => (refusal === undefined && why !== undefined ? [`não dá para saber quando ${on} é juntada: ${why}`] : [])),
    dependencies: answers.flatMap(({ on, run, text }) => (text === undefined ? [] : [{ on, ...(run === undefined ? {} : { run }), text }])),
  };
}

/** Para o `status` da aprovação: um item por dependência, com o que se vê agora, ou o motivo de não dar para conferir. */
export function describeAfter(after: After, who: Who): Dependency[] {
  return look(after.items, who).answers.map(({ on, run, text, why, refusal }) => {
    const shown = text ?? `não deu para conferir: ${why ?? refusal ?? ''}`;
    return { on, ...(run === undefined ? {} : { run }), text: shown };
  });
}

/**
 * Confere uma lista de itens com a partida: de cada um, o que se vê e se a entrega já está nela. `at` é a ponta a comparar;
 * sem ele, a de agora. `tip` é a ponta que foi comparada, e `start`, o nome curto da branch de partida.
 */
export function checkAfter(items: readonly string[], who: Who, at?: string): { tip?: string; start?: string; items: Checked[] } {
  const { answers, tip, start } = look(items, who, at);
  return {
    ...(tip === undefined ? {} : { tip }),
    ...(start === undefined ? {} : { start }),
    items: answers.map(checked),
  };
}

function checked({ on, run, text, why, refusal, joined, state }: Look): Checked {
  const base = { on, ...(run === undefined ? {} : { run }), ...(state === undefined ? {} : { state }) };
  if (text === undefined) return { ...base, text: `não deu para conferir: ${why ?? refusal ?? ''}`, joined: false, known: false };
  return { ...base, text, joined: joined === true, known: true };
}
