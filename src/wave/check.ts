import path from 'node:path';
import { checkAfter, pendingNames } from '../parallel/index.ts';
import { checkRoot, findConfigured, findProject, findStart, loadFlow, parse, readProjectFile, readText, readTicketFile } from '../preparation/index.ts';
import { blobAt, branchBehind, git, readBlobs, readPrefixes, shortName, tipOf } from '../repository/index.ts';
import type { Flow, Prefixes, Project } from '../run/index.ts';
import { oneLine, Refused, shortId } from '../system/index.ts';
import { checkTicket, readTicket } from '../ticket/index.ts';
import {
  afterProblems, checkFormat, flowProblems, joinedIssues, listProblems, type Outside, specProblems, waveLines, type Wave, type WaveIssue,
} from './wave.ts';

/** O que se sabe do projeto, do commit de partida e do fluxo da onda, quando eles servem. `outside` é o que se viu das issues de `after` fora da lista. */
type Source = { project: Project; commit: string; flow: Flow; outside: Outside };

/**
 * Confere o arquivo da onda, o projeto, as branches, o fluxo da onda, a spec e o ticket de cada issue. Devolve as linhas que
 * mostram a ordem, e os avisos do que ainda não dá para conferir. Lê o disco e o git, e não grava nada.
 */
export async function checkWave(file: string): Promise<{ lines: string[]; warnings: string[] }> {
  const value = parse(readText(file, 'a onda'), `a onda ${file}`);
  const format = checkFormat(value);
  if (format.length > 0) throw new Refused(...format);
  const wave = value as Wave;
  const source = readSource(file, wave);
  // Os tickets só são lidos quando o projeto e o fluxo servem: sem eles, não há com o que conferir.
  const tickets = source.source === undefined ? { errors: [], warnings: [] } : await readTickets(file, wave, source.source);
  const outside = source.outside;
  const problems = [...listProblems(wave.issues, outside), ...source.problems, ...tickets.errors];
  if (problems.length > 0) throw new Refused(...problems);
  return { lines: waveLines(wave, outside), warnings: tickets.warnings };
}

/**
 * Os erros do projeto, das branches, do fluxo da onda e da spec, nessa ordem. Com o projeto errado, nada mais é lido; com
 * o fluxo errado, a spec ainda é. `source` só existe quando o projeto e o fluxo servem, mesmo que a spec tenha erro.
 * `outside` só volta quando o projeto pode ser lido: sem ele não há onde olhar as issues de fora da lista.
 */
function readSource(file: string, wave: Wave): { problems: string[]; source?: Source; outside?: Outside } {
  let commit: string;
  let project: Project;
  let projectPath: string;
  try {
    // Um nome configurado vale primeiro, mesmo que termine em .json, como em findProject. O caminho parte da pasta do arquivo da onda, e não da atual.
    const isPath = wave.project.includes('/') || wave.project.endsWith('.json');
    const found = isPath ? findProject(wave.project) : findConfigured(wave.project);
    projectPath = path.resolve(path.dirname(path.resolve(file)), found);
    project = readProjectFile(projectPath);
    commit = findStart(project);
  } catch (error) {
    if (error instanceof Refused) return { problems: [error.message] };
    throw error;
  }
  const root = checkRoot(project.repository);
  if (root.length > 0) return { problems: root };
  const outside = readOutside(project, commit, wave);
  const waveFlow = readWaveFlow(project, projectPath);
  return {
    problems: [...takenName(project.repository, wave.name), ...waveFlow.problems, ...readSpec(project.repository, commit, wave)],
    outside,
    ...(waveFlow.flow === undefined ? {} : { source: { project, commit, flow: waveFlow.flow, outside } }),
  };
}

/**
 * O que se vê de cada issue de `after` que não está na lista, no commit de partida. Junta uma vez só, sem repetir, e não
 * chama `checkAfter` quando não há nada de fora. `source` é vazio: um nome como `45.md` faria a `#45` ser recusada como a
 * issue do próprio ticket, que não é este.
 */
function readOutside(project: Project, commit: string, wave: Wave): Outside {
  const listed = new Set(wave.issues.map(({ issue }) => issue));
  const outside = [...new Set(wave.issues.flatMap(({ after = [] }) => after))].filter((id) => !listed.has(id));
  if (outside.length === 0) return { items: [] };
  return checkAfter(outside, { project, source: '' }, commit);
}

/**
 * As branches que ocupam o nome da onda, no repositório (o remoto não conta): a branch `onda`, ou uma `onda/<nome>` ou
 * dentro de `onda/<nome>/`. Uma linha por caso, a primeira achada na ordem do git.
 */
function takenName(repository: string, name: string): string[] {
  if (tipOf(repository, 'refs/heads/onda') !== undefined) {
    return [`já existe uma branch chamada onda em ${oneLine(repository)}, e o git não aceita outra que comece por onda/; troque o nome dela`];
  }
  const ref = git(['for-each-ref', '--count=1', '--format=%(refname)', `refs/heads/onda/${name}`], { cwd: repository }).trim();
  return ref === '' ? [] : [`já existe a branch ${oneLine(shortName(ref))} em ${oneLine(repository)}; troque o nome da onda`];
}

/** O fluxo da onda: a falta dele no projeto, ou o que o arquivo tem de errado, cada linha com o prefixo que diz de onde vem. */
function readWaveFlow(project: Project, projectPath: string): { problems: string[]; flow?: Flow } {
  if (project.wave === undefined) return { problems: [`falta o fluxo da onda em ${oneLine(projectPath)}`] };
  try {
    const { flow } = loadFlow(project.wave.flow);
    const problems = flowProblems(flow);
    if (problems.length > 0) return { problems: problems.map((problem) => `fluxo da onda: ${problem}`) };
    return { problems: [], flow };
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    return { problems: error.message.split('\n').map((problem) => `fluxo da onda: ${problem}`) };
  }
}

/** A spec no commit de partida do projeto, conferida contra a lista da onda. */
function readSpec(repository: string, commit: string, wave: Wave): string[] {
  const blob = blobAt(repository, commit, wave.spec);
  if (blob === undefined) return [`a spec ${oneLine(wave.spec)} não existe no commit ${shortId(commit)} de ${oneLine(repository)}`];
  return specProblems(wave, readBlobs(repository, [blob]).get(blob)!.toString('utf8'));
}

/**
 * O ticket de cada issue, na ordem do arquivo da onda. Um caminho que já foi conferido para outra issue só sai como repetido.
 * Os erros e os avisos vêm com a issue antes.
 */
async function readTickets(file: string, wave: Wave, source: Source): Promise<{ errors: string[]; warnings: string[] }> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const prefixes = readPrefixes(source.project.repository, source.commit);
  const behind = branchBehind(source.project.repository, source.project.base ?? 'HEAD');
  const start = behind === undefined ? undefined : shortName(behind);
  const seen = new Map<string, string>();
  for (const item of wave.issues) {
    const shown = path.isAbsolute(item.ticket) ? item.ticket : path.join(path.dirname(file), item.ticket);
    const key = path.resolve(shown);
    const first = seen.get(key);
    if (first !== undefined) {
      errors.push(`${item.issue}: o ticket ${oneLine(item.ticket)} já é o da ${first}`);
      continue;
    }
    seen.set(key, item.issue);
    const one = await checkOne(item, shown, wave.issues, { ...source, prefixes, start, joined: joinedIssues(source.outside) });
    errors.push(...one.errors);
    warnings.push(...one.warnings);
  }
  return { errors, warnings };
}

/**
 * O ticket de uma issue: se ele existe, não está vazio e passa na conferência com o fluxo da onda, e se o `after` dele é o que a onda diz.
 * As issues de `after` já juntadas na partida não contam como espera: um nome que falta no ticket continua sendo erro.
 */
async function checkOne(
  item: WaveIssue,
  shown: string,
  issues: readonly WaveIssue[],
  { project, commit, flow, prefixes, start, joined }: Source & { prefixes: Prefixes | undefined; start?: string; joined: Set<string> },
): Promise<{ errors: string[]; warnings: string[] }> {
  const prefix = `${item.issue}: `;
  let text: string;
  try {
    text = readTicketFile(shown);
  } catch (error) {
    return { errors: [`${prefix}${oneLine((error as Error).message)}`], warnings: [] };
  }
  if (text.trim() === '') return { errors: [`${prefix}o ticket está vazio: ${oneLine(shown)}`], warnings: [] };
  const waits = (item.after ?? []).filter((id) => !joined.has(id));
  const { ticket, after } = readTicket(text);
  const errors: string[] = [];
  const warnings: string[] = [];
  try {
    const version = await checkTicket(text, 1, project.repository, flow, commit, prefixes, false, [], waits.length > 0);
    warnings.push(...pendingNames(ticket, version.found, { waits, ...(start === undefined ? {} : { start }) }));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    errors.push(...error.message.split('\n'));
  }
  errors.push(...afterProblems(issues, item.issue, after));
  return {
    errors: [...new Set(errors)].map((error) => `${prefix}${error}`),
    warnings: warnings.map((warning) => `${prefix}${warning}`),
  };
}
