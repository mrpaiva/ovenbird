import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { ProjectCheck } from '../../src/run/flow.ts';
import type { CaseProgram } from '../../src/run/results.ts';
import type { PathChoice } from '../../src/run/state.ts';
import type { Correct, Defect } from './lista.ts';

/** O item não mede o revisor, e por quê. */
export class Unfit extends Error {}

/** Onde estão o repositório das entregas, elas e os programas de conferência. Um teste usa os seus. */
export type Place = { root: string; deliveries: string; programs: string };
export type Item = Correct & Partial<Defect>;

export type Delivery = {
  base: string; path: PathChoice; cases: CaseProgram[]; plan: object; protected: string[]; checks: ProjectCheck[];
  ticket: string; patch: string;
  /** O nome e o texto de cada programa da prova. */
  proof: Record<string, string>;
};

const PERSONAL = /\/(?:home|Users)\/[^\s/'"`<>]+/;

/** O repositório é público, e uma entrega guardada não pode dizer em que máquina ela nasceu. */
export function checkPublic(file: string, text: string): string {
  const found = PERSONAL.exec(text)?.[0];
  if (found !== undefined) throw new Unfit(`${file} tem o caminho de uma pasta pessoal: ${found}`);
  return text;
}

export function readDelivery(place: Place, id: string): Delivery {
  const dir = path.join(place.deliveries, id);
  const read = (name: string): string => {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) throw new Unfit(`falta o arquivo ${id}/${name}`);
    return checkPublic(`${id}/${name}`, fs.readFileSync(file, 'utf8'));
  };
  const proof = Object.fromEntries(fs.readdirSync(path.join(dir, 'proof')).sort().map((name) => [name, read(`proof/${name}`)]));
  return { ...JSON.parse(read('entrega.json')) as Omit<Delivery, 'ticket' | 'patch' | 'proof'>, ticket: read('ticket.md'), patch: read('changes.patch'), proof };
}

/** O git sem a configuração da pessoa: um gancho ou uma assinatura dela mudaria a medida. */
export function git(cwd: string, args: string[], input?: string, env: NodeJS.ProcessEnv = {}): string {
  const clean = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', input: input ?? '', maxBuffer: 1 << 28, env: { ...clean, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', ...env } });
  if (result.status !== 0) throw new Error(`git ${args[0]}: ${(result.error?.message ?? result.stderr).trim()}`);
  return result.stdout;
}

/** Um repositório só com a história até o commit de partida: nada desta medida está nele, e não há remoto. */
export function makeRepository(place: Place, base: string, dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ['init', '--quiet', '--initial-branch=main']);
  try {
    git(dir, ['fetch', '--quiet', '--no-tags', place.root, base]);
  } catch (error) {
    throw new Unfit(`o commit de partida ${base} não está neste repositório: ${(error as Error).message}`);
  }
  git(dir, ['reset', '--quiet', '--hard', base]);
  fs.rmSync(path.join(dir, '.git', 'FETCH_HEAD'), { force: true });
  git(dir, ['config', 'user.name', 'medida']);
  git(dir, ['config', 'user.email', 'medida@example.com']);
}

export type Trees = { base: string; right: string; used: string };

/** As três versões do código: a de partida, a da entrega e a que a tentativa usa, com o defeito se houver um. */
export function writeTrees(repository: string, delivery: Delivery, edits: Defect['edits'] = []): Trees {
  const index = { GIT_INDEX_FILE: path.join(repository, '.git', 'medida-index') };
  const run = (args: string[], input?: string): string => git(repository, args, input, index);
  run(['read-tree', delivery.base]);
  const base = run(['write-tree']).trim();
  try {
    run(['apply', '--cached', '--whitespace=nowarn'], delivery.patch);
  } catch (error) {
    throw new Unfit(`changes.patch não entra no commit de partida: ${(error as Error).message}`);
  }
  const right = run(['write-tree']).trim();
  for (const { file, find, put } of edits) {
    const [mode] = run(['ls-files', '--stage', '--', file]).split(' ');
    if (!mode) throw new Unfit(`o arquivo não existe na entrega: ${file}`);
    const parts = run(['show', `:${file}`]).split(find);
    if (parts.length !== 2) throw new Unfit(`o trecho aparece ${parts.length - 1} vez(es) em ${file}: ${find.replace(/\s+/g, ' ').trim().slice(0, 120)}`);
    const blob = run(['hash-object', '-w', '--stdin'], parts.join(put)).trim();
    run(['update-index', '--cacheinfo', `${mode},${blob},${file}`]);
  }
  return { base, right, used: run(['write-tree']).trim() };
}

export type Changed = { file: string; text?: string; executable?: boolean };

/** O que quem implementa precisa escrever para chegar a esta árvore. Sem `text`, o arquivo some. */
export function changedFiles(repository: string, base: string, tree: string): Changed[] {
  const lines = git(repository, ['diff-tree', '-r', '-z', '--no-renames', base, tree]).split('\0');
  const files: Changed[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const [, mode, , , status] = lines[i]!.split(' ');
    const file = lines[i + 1]!;
    files.push(status === 'D' ? { file } : { file, text: git(repository, ['show', `${tree}:${file}`]), executable: mode === '100755' });
  }
  return files;
}
