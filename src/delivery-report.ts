import fs from 'node:fs';
import path from 'node:path';
import { tipOf } from './branch.ts';
import { countOpen, movedText, type OpenCount, openSummary, shortId, shortName } from './delivery.ts';
import { readFacts } from './delivering.ts';
import { oneLine, shellWord } from './errors.ts';
import type { Flow, Project } from './flow.ts';
import { templateWarning } from './habits-report.ts';
import { pendingLine } from './pull-text.ts';
import type { Delivery, RunState } from './state.ts';
import type { RunDir } from './store.ts';
import type { Case } from './ticket.ts';
import { sha256 } from './versions.ts';
import { BrokenCopy } from './worktree.ts';

/** Uma branch que a execução criou, e se ela ainda existe. `null` quando não deu para conferir. */
type Seen = { branch: string; exists: boolean | null; old?: true; abandoned?: true };
export type DeliveryInfo = Partial<Delivery> & {
  /** Só numa entrega. */
  exists?: boolean | null;
  text?: string;
  /** O arquivo com o corpo do PR. Ausente numa entrega de antes dele. */
  pull_path?: string;
  /** Ausente se a cópia do ticket foi mexida: sem os casos, a conta sairia menor. */
  unproven?: OpenCount;
  /** As que uma parada, um cancelamento ou uma mudança depois da prova deixaram no repositório. */
  others?: Seen[];
  /** Os PRs que a pessoa abriu com ela, um por repositório. */
  pull_requests?: { repository: string; into: string; url: string }[];
  /** O que a entrega de antes deixou, numa entrega reaberta: os PRs dela, e os textos que a pessoa editou. */
  earlier?: { pull_requests: string[]; edited_texts: string[] };
};

const MAX_ATTENTION = 20;

function seen(repository: string, branch: string): Seen {
  try {
    return { branch, exists: tipOf(repository, `refs/heads/${branch}`) !== undefined };
  } catch (error) {
    if (!(error instanceof BrokenCopy)) throw error;
    return { branch, exists: null };
  }
}

/** O que há da entrega no repositório da pessoa. Nada, se nenhuma branch dela existe nem é a que vale. */
export function toDeliveryInfo(run: RunDir, flow: Flow, project: Project, state: RunState, cases: Case[] | undefined): DeliveryInfo | undefined {
  const delivery = state.status === 'delivered' ? state.delivery : undefined;
  // Enquanto o passo anda, a branch anunciada é só um plano.
  const others = state.status === 'running' ? [] : state.branches.filter(({ branch }) => branch !== delivery?.branch).map(({ branch, old, reopened, abandoned }) => ({
    ...seen(project.repository, branch), ...(old || reopened ? { old: true as const } : {}), ...(abandoned ? { abandoned: true as const } : {}),
  })).filter(({ exists }) => exists !== false);
  const more = others.length === 0 ? {} : { others };
  if (delivery === undefined) return others.length === 0 ? undefined : more;
  const { pending, ...rest } = delivery;
  const earlier = earlierInfo(run, state);
  return {
    ...rest, exists: seen(project.repository, delivery.branch).exists, text: run.delivery,
    ...(delivery.pull_text === undefined ? {} : { pull_path: run.pull }),
    // Quem já mexeu no arquivo sabe o que completou.
    ...(pending === undefined || !isUntouched(run.pull, delivery.pull_text) ? {} : { pending }),
    ...(cases === undefined ? {} : { unproven: countOpen(readFacts(run, flow, project, state, cases)) }),
    ...(state.published.length === 0 ? {} : { pull_requests: state.published }), ...(earlier === undefined ? {} : { earlier }), ...more,
  };
}

/** Os PRs e os textos editados da entrega que a reabertura deixou para trás. Nada, se não há o que mostrar. */
function earlierInfo(run: RunDir, state: RunState): DeliveryInfo['earlier'] {
  const pull_requests = [...new Set(state.earlier.flatMap(({ published }) => published.map(({ url }) => url)))];
  const edited_texts = state.earlier.flatMap(({ delivery }, index) => {
    const file = path.join(run.deliveries(index + 1), path.basename(run.pull));
    return delivery.pull_text !== undefined && fs.existsSync(file) && !isUntouched(file, delivery.pull_text) ? [file] : [];
  });
  return pull_requests.length === 0 && edited_texts.length === 0 ? undefined : { pull_requests, edited_texts };
}

function isUntouched(file: string, saved: string | undefined): boolean {
  return fs.existsSync(file) && sha256(fs.readFileSync(file)) === saved;
}

export function deliveryLines(run: string, { repository }: Project, state: RunState, info: DeliveryInfo): string[] {
  const at = `git -C ${shellWord(repository)}`;
  const { branch, exists, from, base = '', others = [] } = info;
  const unsure = `, e não deu para conferir se ela ainda existe em ${repository}`;
  const lines: string[] = [];
  if (branch !== undefined) {
    const local = from?.startsWith('refs/heads/') ? shellWord(shortName(from)) : undefined;
    lines.push(
      `branch: ${branch}${exists === null ? unsure : exists ? `, com 1 commit sobre ${from === undefined ? 'o commit' : oneLine(shortName(from))} ${shortId(base)}` : ', que não existe mais no repositório'}`,
      ...(exists ? [
        `para ver: ${at} show ${branch}`,
        `para juntar: ${local === undefined ? `na branch que vai receber a mudança, git merge ${branch}` : `${at} switch ${local} && ${at} merge ${branch}`}`,
      ] : []),
      ...(info.pull_requests ?? []).map(({ url }) => `PR: ${url}`),
      ...summaryLines(info),
    );
  }
  for (const other of others) {
    if (other.abandoned === true && other.exists === true) {
      lines.push(`branch: ${other.branch}, criada numa nova prova que foi abandonada; para apagar: ${at} branch -D ${other.branch}`);
      continue;
    }
    const isPrevious = state.status !== 'cancelled' && (other.old === true || branch !== undefined);
    const end = other.exists === null ? unsure
      : state.status === 'cancelled' ? `, criada antes do cancelamento; para apagar: ${at} branch -D ${other.branch}`
      : isPrevious ? '' : `, criada antes da parada; para terminar: ovenbird resume ${run}`;
    lines.push(`${isPrevious ? 'branch anterior' : 'branch'}: ${other.branch}${end}`);
  }
  return lines;
}

/** O que quem vai juntar ou publicar precisa ver antes: onde está o texto, o que falta provar e o que pede cuidado. */
export function summaryLines(info: DeliveryInfo): string[] {
  const { attention = [], unproven, text, pull_path: pull, pending, unused_template: unused } = info;
  const left = pending === undefined ? undefined : pendingLine(pending);
  const moved = movedText(info as Delivery);
  const marks = attention.map(({ file, why }) => `${oneLine(file)}: ${why}`);
  return [
    ...(info.earlier?.pull_requests ?? []).map((url) => `o PR ${url} é da entrega anterior; feche-o se este o substitui`),
    ...(info.earlier?.edited_texts ?? []).map((file) => `o texto do PR da entrega anterior, com o que você editou, está em ${file}`),
    `texto da entrega: ${text}`,
    `sem prova: ${unproven === undefined ? 'veja o texto da entrega; a cópia do ticket mudou, e não dá para contar' : openSummary(unproven)}`,
    ...(pull === undefined ? [] : [`texto do PR: ${pull}`]),
    ...(left === undefined ? [] : [left]),
    ...(unused === undefined ? [] : [templateWarning(unused)]),
    ...(moved === undefined ? [] : [`atenção: ${moved}`]),
    ...marks.slice(0, MAX_ATTENTION).map((mark) => `atenção: ${mark}`),
    ...(marks.length > MAX_ATTENTION ? [`atenção: e mais ${marks.length - MAX_ATTENTION}`] : []),
  ];
}
