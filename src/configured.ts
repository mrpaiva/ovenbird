import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { missingIdentity, tipOf } from './branch.ts';
import { oneLine, Refused, shellWord } from './errors.ts';
import { readBlobs, readTree } from './repository.ts';
import { deduce } from './setup.ts';
import { git, isRoot } from './worktree.ts';

/** O fluxo e os modelos de que toda configuração parte. */
const MODEL = path.join(import.meta.dirname, '..', 'examples', 'entrega');

function configRoot(): string {
  return path.join(os.homedir(), '.config', 'ovenbird');
}

/** Onde fica cada coisa da configuração de um projeto. */
export function configDir(name: string) {
  const dir = path.join(configRoot(), name);
  return { dir, project: path.join(dir, 'project.json'), runtime: path.join(dir, 'claude.json'), flow: path.join(dir, 'flow', 'flow.json'), tickets: path.join(dir, 'tickets') };
}

function configured(): string[] {
  const root = configRoot();
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter((name) => !name.startsWith('.') && fs.existsSync(configDir(name).project)).sort();
}

/** O `projeto.json` que a pessoa disse, pelo caminho ou pelo nome que o `setup` deu. */
export function findProject(given: string): string {
  const names = configured();
  if (names.includes(given)) return configDir(given).project;
  // Um caminho que não existe é recusado por quem o lê, com o motivo.
  if (given.includes('/') || given.endsWith('.json') || fs.statSync(given, { throwIfNoEntry: false })?.isFile() === true) return given;
  throw new Refused(`não há uma configuração com o nome ${oneLine(given)}`, names.length === 0
    ? 'nenhum projeto foi configurado; para configurar um: ovenbird setup <repositório>'
    : `as que existem: ${names.join(', ')}`);
}

/** A branch de onde o trabalho parte: a que o remoto diz ser a principal, ou a que está aberta. */
function defaultBranch(repository: string): { base: string; why: string } | undefined {
  const remote = git(['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD'], { cwd: repository, ok: [0, 1] }).trim().replace(/^refs\/remotes\//, '');
  if (remote !== '') {
    const local = remote.slice('origin/'.length);
    if (tipOf(repository, `refs/heads/${local}`) !== undefined) return { base: local, why: 'a branch principal do origin' };
    if (tipOf(repository, `refs/remotes/${remote}`) !== undefined) return { base: remote, why: 'a branch principal do origin, que não existe aqui' };
  }
  const known = ['main', 'master'].find((name) => tipOf(repository, `refs/heads/${name}`) !== undefined);
  if (known !== undefined) return { base: known, why: 'o origin não diz qual é a principal' };
  const open = git(['symbolic-ref', '--quiet', '--short', 'HEAD'], { cwd: repository, ok: [0, 1] }).trim();
  return open === '' || tipOf(repository, 'HEAD') === undefined ? undefined : { base: open, why: 'a branch que está aberta; não há main nem master' };
}

function isRepositoryRoot(dir: string): boolean {
  try {
    return isRoot(dir);
  } catch {
    return false;
  }
}

/** Grava a configuração de um repositório e devolve o que dizer. Lê arquivos e nada mais: nenhum comando dele é executado. */
export function setup(given: string): { lines: string[]; warnings: string[] } {
  if (!fs.statSync(given, { throwIfNoEntry: false })?.isDirectory()) throw new Refused(`não é uma pasta que existe: ${given}`);
  const repository = fs.realpathSync(given);
  if (!isRepositoryRoot(repository)) throw new Refused(`não é a raiz de um repositório do git: ${repository}`);
  // O nome vira uma pasta e uma palavra do terminal.
  const name = path.basename(repository).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w.-]+/g, '-').replace(/^[.-]+|-+$/g, '');
  if (name === '') throw new Refused(`não dá para tirar um nome de projeto desta pasta: ${repository}`);
  const place = configDir(name);
  if (fs.existsSync(place.dir)) throw taken(name, place.dir);
  const start = defaultBranch(repository);
  if (start === undefined) throw new Refused(`o repositório ainda não tem uma branch com commit: ${repository}`);

  const commit = tipOf(repository, start.base)!;
  const modules = path.join(repository, 'node_modules');
  const hasModules = fs.statSync(modules, { throwIfNoEntry: false })?.isDirectory() === true;
  const tree = readTree(repository, commit);
  const blob = tree.find(({ file, link }) => file === 'package.json' && link === undefined)?.id;
  const packageJson = blob === undefined ? undefined : readBlobs(repository, [blob]).get(blob)!.toString('utf8');
  const { deduced, warnings, ...fields } = deduce({ files: tree.map(({ file }) => file), hasModules, ...(packageJson === undefined ? {} : { packageJson }) });
  const runtime = fs.readFileSync(path.join(MODEL, 'claude.json'), 'utf8');
  const project = {
    version: 1, name, repository, base: start.base, flow: 'flow/flow.json', runtime: 'claude.json', ...(hasModules ? { readonly: { node_modules: modules } } : {}), ...fields, review: true,
  };

  fs.mkdirSync(configRoot(), { recursive: true });
  // A pasta só aparece inteira: uma queda no meio não deixa uma configuração pela metade com o nome do projeto.
  const draft = fs.mkdtempSync(path.join(configRoot(), '.novo-'));
  try {
    fs.cpSync(path.join(MODEL, 'flow'), path.join(draft, 'flow'), { recursive: true });
    fs.writeFileSync(path.join(draft, 'claude.json'), runtime);
    fs.writeFileSync(path.join(draft, 'project.json'), `${JSON.stringify(project, null, 2)}\n`);
    fs.mkdirSync(path.join(draft, 'tickets'));
    fs.renameSync(draft, place.dir);
  } catch (error) {
    fs.rmSync(draft, { recursive: true, force: true });
    if (['ENOTEMPTY', 'EEXIST', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) throw taken(name, place.dir);
    throw error;
  }
  const { limits } = JSON.parse(runtime) as { limits: { usd: number; minutes: number } };
  return {
    lines: [
      `projeto ${name} configurado em ${place.dir}`,
      `confira em ${place.project}:`,
      `  base: ${oneLine(start.base)} (${start.why})`,
      ...deduced.map(({ field, text }) => `  ${field}: ${text}`),
      '  review: true (outro agente revisa a mudança)',
      `confira em ${place.runtime}:`,
      `  limits: até US$ ${limits.usd} e ${limits.minutes} min por execução, com os modelos de cada papel`,
      `para conferir um ticket: ovenbird check ${name} <ticket.md>`,
    ],
    warnings: [
      ...warnings,
      ...missingIdentity(repository).map((key) => `aviso: a entrega precisa saber em nome de quem gravar; diga com: git -C ${shellWord(repository)} config ${key} "${key === 'user.name' ? '<seu nome>' : '<seu email>'}"`),
    ],
  };
}

function taken(name: string, dir: string): Refused {
  return new Refused(`já existe uma configuração com o nome ${name}: ${dir}`, 'edite os arquivos dela, ou tire a pasta do lugar para começar de novo');
}
