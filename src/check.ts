// A conferência de um ticket contra o repositório e o fluxo, sem preparar a execução que vai usá-lo.
import { tipOf } from './branch.ts';
import { oneLine, Refused } from './errors.ts';
import { deliverStep, type Flow, hasProof, offersShort, own } from './flow.ts';
import type { TicketVersion } from './journal.ts';
import { findNames } from './names.ts';
import { plannedBranch } from './planned.ts';
import { homeDir } from './paths.ts';
import type { Prefixes } from './results.ts';
import { sha256 } from './text.ts';
import { type Hidden, type Promised, readTicket, type Ticket } from './ticket.ts';
import { git } from './worktree.ts';

/** Uma branch que ocupa o começo do nome da entrega: com ela, o git não criaria a da entrega. */
function takenStart(repository: string, kind: Ticket['kind'], promise: Promised, prefixes: Prefixes | undefined): { start: string; branch: string } | undefined {
  const parts = plannedBranch({ run: 'x', kind, promise, ...(prefixes === undefined ? {} : { prefixes }) }).split('/').slice(0, -1);
  const starts = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
  const here = starts.find((start) => tipOf(repository, `refs/heads/${start}`) !== undefined);
  if (here !== undefined) return { start: here, branch: here };
  // Com o nome que a pessoa escolheu, uma branch que só está no remoto também impede: o envio seria recusado, depois de tudo pago.
  if (promise.branch === undefined || starts.length === 0) return undefined;
  const far = git(['for-each-ref', '--format=%(refname:lstrip=2)', ...starts.map((start) => `refs/remotes/*/${start}`)], { cwd: repository }).split('\n')[0]!;
  return far === '' ? undefined : { start: far.replace(/^[^/]*\//, ''), branch: far };
}

const describeTaken = (repository: string, { start, branch }: { start: string; branch: string }): string => `já existe uma branch chamada ${branch} em ${repository}, e o git não aceita outra que comece por ${start}/`;

/** O repositório impede a entrega, qualquer que seja o texto do ticket. */
export class Blocked extends Refused {}

/** O que já se sabe que impediria a entrega de um ticket que ainda não existe, dos dois tipos. */
export function checkUnwritten(repository: string, flow: Flow, prefixes: Prefixes | undefined): void {
  if (deliverStep(flow) === undefined) return;
  const taken = ['defect', 'feature'].map((kind) => takenStart(repository, kind, { title: 'x', changes: '', check: '' }, prefixes));
  if (taken[0] !== undefined && taken[1] !== undefined) throw new Blocked(`${describeTaken(repository, taken[0])}; troque o nome dela`);
}

/**
 * Confere um ticket que vai à aprovação e devolve o que o evento guarda dele. O que um modelo escreveu (`generated`) traz
 * sempre as seções que a pessoa precisa ver, e nenhuma que a aprovação não mostre.
 */
export async function checkTicket(text: string, version: number, repository: string, flow: Flow, base?: string, prefixes?: Prefixes, generated = false, wrong: readonly string[] = [], awaited = false): Promise<TicketVersion> {
  const { ticket, errors, promise, promiseErrors, scopeErrors, afterErrors, others } = readTicket(text, privateDirs(repository));
  // `wrong` são as recusas de `after` que quem chama já achou: elas valem em qualquer fluxo.
  errors.push(...(generated || offersShort(flow) ? scopeErrors : afterErrors), ...wrong);
  if (generated || deliverStep(flow) !== undefined) errors.push(...promiseErrors);
  if (generated) errors.push(...others.map((name) => `um ticket gerado não pode ter a seção ${name}: só ## Problem e as que a conferência lê`));
  const taken = deliverStep(flow) === undefined || errors.length > 0 ? undefined : takenStart(repository, ticket.kind, promise, prefixes);
  if (taken !== undefined) {
    const why = describeTaken(repository, taken);
    // Só a que a pessoa escolheu se resolve no ticket.
    if (promise.branch === undefined) throw new Blocked(`${why}; troque o nome dela`);
    errors.push(`${why}; escolha outro nome`);
  }
  const defined = new Set(ticket.names.map(({ name }) => name));
  const wanted = new Set(ticket.cases.flatMap(({ uses }) => uses).filter((name) => !defined.has(name)));
  const mustFail = hasProof(flow) ? ticket.cases.filter(({ old_code }) => old_code === 'fails') : [];
  const early = new Set(mustFail.flatMap(({ uses }) => uses).filter((name) => defined.has(name)));
  // Com o formato errado, os nomes lidos podem não ser os que a pessoa quis escrever.
  const all = errors.length > 0 ? {} : await findNames(repository, [...wanted, ...early], base);
  const found = Object.fromEntries(Object.entries(all).filter(([name]) => wanted.has(name)));
  if (errors.length === 0) {
    for (const { id, uses } of ticket.cases) {
      for (const name of uses.filter((name) => wanted.has(name) && own(found, name) === undefined)) {
        // Com uma dependência por juntar, o nome que ela cria ainda não existe aqui: a espera o confere quando acabar.
        if (awaited) continue;
        errors.push(
          `caso ${oneLine(id)}: ${name} não existe ${base === undefined ? 'no último commit' : `no commit ${base.slice(0, 12)}`} de ${repository}; defina o nome em ## Names, ou use algo público no caso`,
        );
      }
    }
    // Sem o nome, o programa do caso só mostraria que ele não existe, e nunca o defeito.
    for (const { id, uses } of mustFail) {
      for (const name of uses.filter((name) => early.has(name) && own(all, name) === undefined)) {
        errors.push(`${oneLine(id)}: precisa falhar no código antigo, mas depende de ${name}, que ainda não existe nele; use algo que já existe, ou tire old_code: fails se este caso não mostra o defeito`);
      }
    }
    if (mustFail.length > 0 && mustFail.every(({ level }) => level === 'screen')) {
      errors.push(`nenhum caso mostra o defeito no código antigo: ${mustFail.map(({ id }) => oneLine(id)).join(', ')} são de tela, e ainda não há quem os execute`);
    }
  }
  if (errors.length > 0) throw new Refused(...errors.map((error) => `ticket: ${error}`));
  return { version, sha256: sha256(text), found };
}

/** O que não pode ir para um texto que será publicado. */
export function privateDirs(repository: string): Hidden[] {
  const dirs = [{ path: repository, what: 'a pasta do repositório' }, { path: homeDir(), what: 'a sua pasta pessoal' }];
  // Uma pasta pessoal na raiz do disco casaria com qualquer caminho.
  return dirs.filter(({ path: dir }) => dir.length > 1);
}
