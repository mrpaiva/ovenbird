import { isUtf8 } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { oneLine, Refused } from './errors.ts';
import { approvalStep, checkFlow, checkProject, type Flow, own, type Project } from './flow.ts';
import type { TicketVersion } from './journal.ts';
import { findNames } from './names.ts';
import { readTicket } from './ticket.ts';
import type { TicketState } from './state.ts';
import { readProject, type RunDir } from './store.ts';
import { isSameTicket, readCopy, sha256 } from './versions.ts';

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
};

export function loadFlow(flowPath: string): { flow: Flow; text: string } {
  const text = readText(flowPath, 'o fluxo');
  const flow = parse(text, `o fluxo ${flowPath}`);
  const errors = checkFlow(flow);
  if (errors.length > 0) throw new Refused(...errors);
  return { flow: flow as Flow, text };
}

/** Lê e confere tudo o que uma execução precisa. Recusa antes de criar qualquer coisa. */
export async function loadRequest(projectPath: string, ticketPath: string): Promise<Request> {
  const request = await checkRequest(projectPath, ticketPath);
  const agents = Object.entries(request.flow.steps).filter(([, step]) => step.kind === 'agent');
  if (agents.length > 0) {
    throw new Refused(...agents.map(([name]) => `passo ${oneLine(name)}: passos agent ainda não são executados`));
  }
  return request;
}

/** Confere projeto, fluxo e ticket. Aceita passos agent, que o `check` já aceita e o `run` ainda não. */
export async function checkRequest(projectPath: string, ticketPath: string): Promise<Request> {
  const given = parse(readText(projectPath, 'o projeto'), `o projeto ${projectPath}`);
  const errors = checkProject(given);
  if (errors.length > 0) throw new Refused(...errors.map((error) => `projeto: ${error}`));

  // A cópia guardada na execução já não sabe de que pasta partia o caminho relativo.
  const base = path.dirname(path.resolve(projectPath));
  const project = { ...(given as Project) };
  project.repository = path.resolve(base, project.repository);
  project.flow = path.resolve(base, project.flow);
  if (!fs.statSync(project.repository, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Refused(`projeto: repository não é uma pasta que existe: ${project.repository}`);
  }

  const { flow, text: flowText } = loadFlow(project.flow);
  const approval = approvalStep(flow) !== undefined;
  const ticket = approval ? readTicketFile(ticketPath) : readText(ticketPath, 'o ticket');
  if (ticket.trim() === '') throw new Refused(`o ticket está vazio: ${ticketPath}`);
  const request: Request = { project, flow, flowText, flowFiles: listFlowFiles(path.dirname(project.flow)), ticket };
  if (approval) {
    request.version = { ...(await checkTicket(ticket, 1, project.repository)), source: path.resolve(ticketPath) };
  }
  return request;
}

/** Lê de novo o original do ticket, para a resposta que quer mudá-lo. Recusa se ele não serve de versão nova. */
export async function loadNextVersion(run: RunDir, ticket: TicketState): Promise<{ text: string; version: TicketVersion }> {
  const text = readTicketFile(ticket.source);
  if (isSameTicket(text, ticket, readCopy(run, ticket))) {
    throw new Refused(`o ticket não mudou desde a versão ${ticket.version}; edite o arquivo antes de responder: ${ticket.source}`);
  }
  try {
    return { text, version: await checkTicket(text, ticket.version + 1, readProject(run).repository) };
  } catch (error) {
    if (error instanceof Refused) throw new Refused(error.message, `corrija o arquivo e responda de novo: ${ticket.source}`);
    throw error;
  }
}

/** Confere um ticket que vai à aprovação e devolve o que o evento guarda dele. */
async function checkTicket(text: string, version: number, repository: string): Promise<TicketVersion> {
  const { ticket, errors } = readTicket(text);
  const defined = new Set(ticket.names.map(({ name }) => name));
  const wanted = new Set(ticket.cases.flatMap(({ uses }) => uses).filter((name) => !defined.has(name)));
  // Com o formato errado, os nomes lidos podem não ser os que a pessoa quis escrever.
  const found = errors.length > 0 ? {} : await findNames(repository, [...wanted]);
  if (errors.length === 0) {
    for (const { id, uses } of ticket.cases) {
      for (const name of uses.filter((name) => wanted.has(name) && own(found, name) === undefined)) {
        errors.push(
          `caso ${oneLine(id)}: ${name} não existe no último commit de ${repository}; defina o nome em ## Names, ou use algo público no caso`,
        );
      }
    }
  }
  if (errors.length > 0) throw new Refused(...errors.map((error) => `ticket: ${error}`));
  return { version, sha256: sha256(text), found };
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
function readTicketFile(file: string): string {
  if (fs.statSync(file, { throwIfNoEntry: false })?.isFile() === false) throw new Refused(`o ticket precisa ser um arquivo comum: ${file}`);
  const text = readText(file, 'o ticket');
  if (!isUtf8(fs.readFileSync(file))) throw new Refused(`o ticket não está em UTF-8: ${file}`);
  return text;
}

function readText(file: string, what: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    const why = { ENOENT: 'não existe', EISDIR: 'é uma pasta', EACCES: 'sem permissão de leitura' }[code ?? ''];
    throw new Refused(`não consegui ler ${what}: ${file} ${why ?? code}`);
  }
}

function parse(text: string, what: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Refused(`${what} não é um JSON válido: ${oneLine((error as Error).message)}`);
  }
}
