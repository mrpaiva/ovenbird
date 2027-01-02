import { isUtf8 } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import {
  blobAt, branchBehind, filtersIn, gitVersion, hasEntry, isRoot, missingIdentity, readHabits, readPlanned, readPrefixes, readTree, resolveBase,
  writtenRules,
} from '../repository/index.ts';
import { checkTicket, type Planned, readTicket, type Suggestion, suggestionLine, suggestPath } from '../ticket/index.ts';
import { BrokenRoles, checkMachine, checkWorker, cloudWarnings, defaultLogin, findMissing, loadRoles, opencodeModels, type RoleFiles, usesOpencode } from '../agent/index.ts';
import { checkAfter, type Dependency, findAfter, keyOf, pendingNames, waitsOn } from '../parallel/index.ts';
import { oneLine, PROOF_DIR, Refused, shellWord } from '../system/index.ts';
import {
  approvalStep, checkFlow, checkProject, checkRoles, checkRuntime, deliverStep, type Flow, hasProof, isSameTicket, needsCopy, offersShort, type Prefixes,
  type Project, readCopy, readProject, rolesInUse, type RunDir, type RuntimePlan, type TicketState, ticketTitle, type TicketVersion, type WaitsOn,
} from '../run/index.ts';
import { habitsLines, habitWarnings, toHabitsInfo } from '../delivery/index.ts';

const MAX_FLOW_BYTES = 10 * 1024 * 1024;

type FlowFiles = { dirs: string[]; files: { name: string; mode: number }[] };
export type Request = {
  project: Project;
  flow: Flow;
  flowText: string;
  flowFiles: FlowFiles;
  ticket: string;
  /** Só quando o fluxo tem aprovação: sem ela, o ticket é texto livre. */
  version?: TicketVersion & { source: string };
  /** Só quando algum passo trabalha na cópia do projeto: o commit de onde ela parte. */
  base?: string;
  /** A branch que aponta para ele, se há uma. */
  from?: string;
  runtime?: RuntimePlan;
  /** As instruções dos papéis que o fluxo usa. */
  roleFiles?: RoleFiles;
  /** O que não impede de começar, mas a pessoa precisa saber antes de gastar. */
  warnings?: string[];
  /** O costume de nome de branch do repositório, só num fluxo que entrega numa branch. */
  prefixes?: Prefixes;
  /** O jeito do repositório e como a entrega vai sair, para a pessoa ver antes de gastar. */
  habits?: string[];
  /** De que o ticket depende, com o que se vê agora. Só quando o ticket tem `after`. */
  after?: Dependency[];
  /** Os nomes que o ticket usa e que ainda não existem, com a dependência que os traz. Só quando a espera tem o que esperar. */
  pendingNames?: string[];
};

export function loadFlow(flowPath: string): { flow: Flow; text: string } {
  const text = readText(flowPath, 'o fluxo');
  const flow = parse(text, `o fluxo ${flowPath}`);
  const errors = checkFlow(flow);
  if (errors.length > 0) throw new Refused(...errors);
  return { flow: flow as Flow, text };
}

type Work = Pick<Request, 'base' | 'from' | 'runtime' | 'roleFiles' | 'warnings'>;

/**
 * O projeto e o fluxo conferidos, com o que os passos dele precisam da máquina e do repositório.
 */
export async function loadProject(projectPath: string): Promise<{ project: Project; flow: Flow; flowText: string; work: Work }> {
  const project = readProjectFile(projectPath);
  const { flow, text: flowText } = loadFlow(project.flow);
  return { project, flow, flowText, work: needsCopy(flow) ? await prepareWork(project, flow) : {} };
}

/** O `projeto.json` lido e conferido, com os caminhos dele resolvidos. Não lê nenhum dos fluxos nem a máquina. */
export function readProjectFile(projectPath: string): Project {
  const given = parse(readText(projectPath, 'o projeto'), `o projeto ${projectPath}`);
  const errors = checkProject(given);
  if (errors.length > 0) throw new Refused(...errors.map((error) => `projeto: ${error}`));

  // A cópia guardada na execução já não sabe de que pasta partia o caminho relativo.
  const base = path.dirname(path.resolve(projectPath));
  const project = { ...(given as Project) };
  project.repository = path.resolve(base, project.repository);
  project.flow = path.resolve(base, project.flow);
  if (project.runtime !== undefined) project.runtime = path.resolve(base, project.runtime);
  if (project.tools !== undefined) project.tools = project.tools.map((tool) => path.resolve(base, tool));
  if (project.wave !== undefined) project.wave = { flow: path.resolve(base, project.wave.flow) };
  if (project.readonly !== undefined) {
    project.readonly = Object.fromEntries(Object.entries(project.readonly).map(([inside, source]) => [inside, path.resolve(base, source)]));
  }
  if (!fs.statSync(project.repository, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Refused(`projeto: repository não é uma pasta que existe: ${project.repository}`);
  }
  return project;
}

/** O commit de partida do projeto, que é o `base` ou o `HEAD`. Recusa com a mensagem de hoje se ele não é um commit. */
export function findStart(project: Project): string {
  try {
    return resolveBase(project.repository, project.base ?? 'HEAD');
  } catch (error) {
    throw new Refused(`projeto: base: ${oneLine(project.base ?? 'HEAD')} não é um commit de ${project.repository} (${(error as Error).message})`);
  }
}

/** A raiz do repositório, que a execução e `wave check` exigem. Só vale depois de `findStart`, que já mostrou que ali há um repositório. */
export function checkRoot(repository: string): string[] {
  return isRoot(repository) ? [] : [`projeto: repository precisa ser a raiz do repositório, e não uma pasta de dentro dele: ${repository}`];
}

/** Lê e confere tudo o que uma execução precisa. Recusa antes de criar qualquer coisa. */
export async function loadRequest(projectPath: string, ticketPath: string): Promise<Request> {
  const { project, flow, flowText, work } = await loadProject(projectPath);
  const approval = approvalStep(flow) !== undefined;
  const ticket = approval ? readTicketFile(ticketPath) : readText(ticketPath, 'o ticket');
  if (ticket.trim() === '') throw new Refused(`o ticket está vazio: ${ticketPath}`);
  const request: Request = { project, flow, flowText, flowFiles: listFlowFiles(path.dirname(project.flow)), ticket, ...work };
  // O `after` é conferido em qualquer fluxo, também no que não aprova o ticket nem confere o resto de `## Scope`.
  const { after, afterErrors } = readTicket(ticket);
  const found = findAfter(after, { project, base: work.base, from: work.from, source: path.resolve(ticketPath) });
  if (!approval && [...afterErrors, ...found.errors].length > 0) throw new Refused(...[...afterErrors, ...found.errors].map((error) => `ticket: ${error}`));
  let prefixes: Prefixes | undefined;
  if (approval) {
    prefixes = work.base === undefined || deliverStep(flow) === undefined ? undefined : readPrefixes(project.repository, work.base);
    // Com dependência por juntar, um nome que ela ainda vai criar não recusa o ticket: é conferido quando a espera acabar.
    request.version = { ...(await checkTicket(ticket, 1, project.repository, flow, work.base, prefixes, false, found.errors, found.waits.length > 0)), source: path.resolve(ticketPath) };
    const pending = pendingNames(readTicket(ticket).ticket, request.version.found, found);
    if (pending.length > 0) request.pendingNames = pending;
  }
  if (found.unknown.length > 0) throw new Refused(...found.unknown);
  if (after !== undefined) request.after = found.dependencies;
  if (approval && work.base !== undefined && Object.values(flow.steps).some(({ kind }) => kind === 'agent')) Object.assign(request, describeHabits(request, work.base, prefixes));
  return request;
}

/** O que o repositório mostra do jeito dele, com os avisos de onde o ticket foge disso. */
function describeHabits({ project: { repository }, flow, ticket: text, warnings = [] }: Request, base: string, prefixes: Prefixes | undefined): Pick<Request, 'prefixes' | 'habits' | 'warnings'> {
  const tree = readTree(repository, base);
  const habits = readHabits(repository, base, tree);
  const { ticket: { kind }, promise } = readTicket(text);
  const planned: Planned | undefined = deliverStep(flow) === undefined ? undefined : { run: '<execução>', kind, promise, ...(prefixes === undefined ? {} : { prefixes }) };
  const all = [...warnings, ...(planned === undefined ? [] : habitWarnings(habits, planned, writtenRules(tree)))];
  return {
    habits: [...habitsLines(toHabitsInfo(habits, planned), repository), ...(offersShort(flow) ? [suggestionLine(suggest(repository, base, text))] : [])],
    ...(prefixes === undefined ? {} : { prefixes }), ...(all.length === 0 ? {} : { warnings: all }),
  };
}

/** O caminho que o ticket pede. Um risco pode estar no arquivo, e não no ticket, então o commit de partida é lido. */
export function suggest(repository: string, base: string, text: string): Suggestion {
  const { ticket: { cases, criteria }, promise: { title, changes }, scope } = readTicket(text);
  return suggestPath({ scope, cases: cases.length, title: `${ticketTitle(text)}\n${title}`, criteria: criteria.map((one) => one.text), changes }, readPlanned(repository, base, scope?.files ?? []));
}

/** O que os passos que trabalham na cópia do projeto precisam: o commit de partida e quem faz cada papel. */
async function prepareWork(project: Project, flow: Flow): Promise<Work> {
  const roles = rolesInUse(flow, project);
  const errors = [...checkRoles(flow, project), ...checkSetup(flow, project)];
  let roleFiles: RoleFiles = {};
  try {
    roleFiles = loadRoles(roles, offersShort(flow));
  } catch (error) {
    if (!(error instanceof BrokenRoles)) throw error;
    errors.push(...error.message.split('\n'));
  }
  let runtime: RuntimePlan | undefined;
  if (roles.length > 0) {
    if (project.protected === undefined) errors.push('projeto: falta o campo protected: a lista do que o agente não pode mudar, que pode ser vazia');
    if (project.runtime === undefined) errors.push('projeto: falta o campo runtime: o arquivo do RuntimePlan, com o modelo de cada papel e, se você quiser, os limites');
    else {
      const given = parse(readText(project.runtime, 'o RuntimePlan'), `o RuntimePlan ${project.runtime}`);
      const problems = checkRuntime(given, roles, checkWorker);
      errors.push(...problems.map((problem) => `RuntimePlan: ${problem}`));
      if (problems.length === 0) {
        runtime = given as RuntimePlan;
      }
    }
  }
  for (const [inside, source] of Object.entries(project.readonly ?? {})) {
    if (!fs.existsSync(source)) errors.push(`projeto: readonly: ${oneLine(inside)} aponta para ${source}, que não existe`);
  }
  for (const tool of project.tools ?? []) {
    if (!fs.existsSync(tool)) errors.push(`projeto: tools: ${tool} não existe`);
  }
  let base = '';
  try {
    base = findStart(project);
  } catch (error) {
    errors.push((error as Error).message);
  }
  if (base !== '') errors.push(...checkRoot(project.repository));
  if (base !== '' && hasProof(flow) && hasEntry(project.repository, base, PROOF_DIR)) {
    errors.push(`projeto: o commit de partida já tem ${PROOF_DIR}, que é o lugar da prova; tire do repositório ou parta de outro commit`);
  }
  if (base !== '' && deliverStep(flow) !== undefined) errors.push(...checkBranch(project.repository, flow));
  if (errors.length > 0) throw new Refused(...errors);
  if (runtime !== undefined) {
    runtime.login = path.resolve(path.dirname(project.runtime!), runtime.login ?? defaultLogin());
  }
  // Só o opencode que algum papel usa é procurado: sem ele, a máquina não tem o que conferir.
  const models = runtime !== undefined && usesOpencode(runtime, flow, roles) ? opencodeModels(runtime, offersShort(flow)) : [];
  const problems = await checkMachine(runtime, models);
  if (problems.length > 0) throw new Refused(...problems);
  const missing = await findPrograms(project, base);
  if (missing.length > 0) throw new Refused(...missing);
  const from = branchBehind(project.repository, project.base ?? 'HEAD');
  const filters = deliverStep(flow) === undefined ? [] : filtersIn(project.repository, base);
  const warnings = [
    ...(runtime !== undefined && models.length > 0 ? cloudWarnings(runtime, offersShort(flow)) : []),
    ...(filters.length === 0 ? [] : [filterWarning(filters)]),
  ];
  return {
    base, ...(warnings.length === 0 ? {} : { warnings }), ...(from === undefined ? {} : { from }), roleFiles, ...(runtime === undefined ? {} : { runtime }),
  };
}

function filterWarning(filters: string[]): string {
  return `aviso: este projeto usa filtro do git (${filters.map(oneLine).join(', ')}); se a mudança criar ou alterar um arquivo assim, a entrega para sem criar a branch, e ovenbird cancel grava a mudança em changes.patch; se o ticket precisa disso, use um fluxo sem deliver`;
}

/** O que impediria a entrega de criar a branch no fim, quando o trabalho já foi pago. */
function checkBranch(repository: string, flow: Flow): string[] {
  const version = gitVersion();
  const isOld = version !== undefined && (version[0] < 2 || (version[0] === 2 && version[1] < 41));
  return [
    ...(isOld && flow.steps[deliverStep(flow)!]!.next.base_changed !== undefined
      ? [`o git desta máquina é o ${version.join('.')}, e refazer a prova quando a base anda pede o 2.41 ou mais novo; atualize o git, ou tire base_changed e conflict do passo ${oneLine(deliverStep(flow)!)}`]
      : []),
    ...missingIdentity(repository).map((key) => (
      `não sei em nome de quem gravar o commit em ${repository}; diga com: git -C ${shellWord(repository)} config ${key} "${key === 'user.name' ? '<seu nome>' : '<seu email>'}"`
    )),
  ];
}

/** Os campos do projeto que só existem por causa da prova: num fluxo sem ela, seriam ignorados em silêncio. */
function checkSetup(flow: Flow, project: Project): string[] {
  const inside = Object.keys(project.readonly ?? {}).filter((name) => path.posix.normalize(name).split('/')[0] === PROOF_DIR);
  if (!hasProof(flow)) return project.checks === undefined ? [] : ['projeto: checks só vale num fluxo com prova, que tem passos com prove'];
  return [
    ...(project.checks === undefined ? ['projeto: falta o campo checks: os testes que o projeto já tem, que pode ser uma lista vazia'] : []),
    ...inside.map((name) => `projeto: readonly: ${oneLine(name)} fica em ${PROOF_DIR}, que é o lugar da prova`),
  ];
}

/** O programa de cada item de `checks` precisa existir na caixa: sem ele, o erro só apareceria depois da aprovação. */
async function findPrograms({ checks = [], readonly = {}, tools = [], repository }: Project, base: string): Promise<string[]> {
  const say = (name: string, program: string): string => `projeto: checks: ${oneLine(name)}: o programa ${oneLine(program)} não existe na caixa dos comandos; se ele fica fora de /usr, ponha a pasta em tools`;
  // Um caminho relativo parte da raiz do projeto: está no commit ou numa pasta de readonly.
  const isHere = (program: string): boolean => {
    const file = path.posix.relative('/work', path.posix.resolve('/work', program));
    if (blobAt(repository, base, file) !== undefined) return true;
    return Object.entries(readonly).some(([inside, source]) => {
      const rest = path.posix.relative(path.posix.normalize(inside), file);
      return !rest.startsWith('..') && fs.existsSync(path.join(source, rest));
    });
  };
  const isLocal = (program: string): boolean => program.includes('/') && (!program.startsWith('/') || program.startsWith('/work/'));
  const absent = await findMissing(checks.map(({ command }) => command[0]!).filter((program) => !isLocal(program)), tools);
  return checks.flatMap(({ name, command: [program = ''] }) => ((isLocal(program) ? isHere(program) : !absent.has(program)) ? [] : [say(name, program)]));
}

/** Lê de novo o original do ticket, para a resposta que quer mudá-lo. Recusa se ele não serve de versão nova. */
export async function loadNextVersion(run: RunDir, flow: Flow, ticket: TicketState, base?: string, prefixes?: Prefixes, from?: string, released: readonly WaitsOn[] = []): Promise<{ text: string; version: TicketVersion }> {
  const text = readTicketFile(ticket.source);
  // Com erros da base nova, o mesmo texto pode passar agora: o que impedia pode ter sido o repositório, e não o ticket.
  if (ticket.errors === undefined && isSameTicket(text, ticket, readCopy(run, ticket))) {
    throw new Refused(`o ticket não mudou desde a versão ${ticket.version}; edite o arquivo antes de responder: ${ticket.source}`);
  }
  try {
    // Uma dependência que não dá para seguir recusa a versão nova, sem gravá-la: o que vale é o que a pessoa escreveu agora.
    const { after } = readTicket(text);
    const who = { project: readProject(run), base, from, source: ticket.source, run: run.id };
    const found = findAfter(after, who, released);
    // Se a dependência já está na partida de hoje, e não na base da execução, a aprovação parte da de hoje: é nela que o nome é conferido.
    const skipped = new Set(released.map(keyOf));
    const owed = (after?.items ?? []).filter((item) => !skipped.has(keyOf(waitsOn(item))));
    const onlyTodays = base !== undefined && found.tip !== undefined && found.tip !== base && found.waits.length === 0 && owed.length > 0 && checkAfter(owed, who, base).items.some(({ joined }) => !joined);
    const checkedAt = onlyTodays ? found.tip : base;
    const version = await checkTicket(text, ticket.version + 1, readProject(run).repository, flow, checkedAt, prefixes, false, found.errors, found.waits.length > 0);
    if (found.unknown.length > 0) throw new Refused(...found.unknown);
    return { text, version };
  } catch (error) {
    if (error instanceof Refused) throw new Refused(error.message, `corrija o arquivo e responda de novo: ${ticket.source}`);
    throw error;
  }
}

/** Copia a pasta do fluxo. O arquivo do fluxo sai do texto já conferido, não de uma nova leitura. */
export function copyFlow({ project, flowText, flowFiles }: Request, target: string): void {
  const source = path.dirname(project.flow);
  for (const dir of flowFiles.dirs) fs.mkdirSync(path.join(target, dir), { recursive: true });
  for (const { name, mode } of flowFiles.files) {
    // Ler e gravar custa um terço de `copyFileSync` por arquivo, e uma pasta pode ter dezenas de milhares.
    fs.writeFileSync(path.join(target, name), fs.readFileSync(path.join(source, name)), { mode });
  }
  const copy = path.join(target, path.basename(project.flow));
  fs.rmSync(copy, { force: true });
  fs.writeFileSync(copy, flowText);
}

/**
 * Lista a pasta seguindo links, para a cópia não depender de nada que fique fora dela.
 * Para assim que passa do limite, porque a pasta errada pode ser enorme.
 */
function listFlowFiles(root: string): FlowFiles {
  const found: FlowFiles = { dirs: [], files: [] };
  let bytes = 0;
  const walk = (dir: string, parents: string[]): void => {
    const real = fs.realpathSync(path.join(root, dir));
    if (parents.includes(real)) throw new Refused(`a pasta do fluxo tem um link em círculo: ${dir}`);
    found.dirs.push(dir);
    for (const name of fs.readdirSync(path.join(root, dir))) {
      const relative = path.join(dir, name);
      const stat = fs.statSync(path.join(root, relative), { throwIfNoEntry: false });
      if (stat === undefined) throw new Refused(`a pasta do fluxo tem um link quebrado: ${relative}`);
      if (stat.isDirectory()) {
        walk(relative, [...parents, real]);
        continue;
      }
      if (!stat.isFile()) throw new Refused(`a pasta do fluxo tem algo que não é arquivo nem pasta: ${relative}`);
      bytes += stat.size;
      if (bytes > MAX_FLOW_BYTES) throw new Refused(`a pasta do fluxo passa de 10 MiB: ${root}`);
      found.files.push({ name: relative, mode: stat.mode & 0o777 });
    }
  };
  walk('', []);
  return found;
}

/** O ticket que vai à aprovação é relido depois, e a cópia dele precisa ser igual ao original, byte a byte. */
export function readTicketFile(file: string): string {
  if (fs.statSync(file, { throwIfNoEntry: false })?.isFile() === false) throw new Refused(`o ticket precisa ser um arquivo comum: ${file}`);
  const text = readText(file, 'o ticket');
  if (!isUtf8(fs.readFileSync(file))) throw new Refused(`o ticket não está em UTF-8: ${file}`);
  return text;
}

export function readText(file: string, what: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const why = { ENOENT: 'não existe', EISDIR: 'é uma pasta', EACCES: 'sem permissão de leitura' }[code ?? ''];
    throw new Refused(`não consegui ler ${what}: ${oneLine(file)} ${why ?? code}`);
  }
}

export function parse(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Refused(`${oneLine(what)} não é um JSON válido: ${oneLine((error as Error).message)}`);
  }
}
