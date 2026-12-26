import fs from 'node:fs';
import path from 'node:path';
import { oneLine, Refused } from './errors.ts';
import type { Project } from './flow.ts';
import type { Item } from './state.ts';
import { blobAt, BrokenCopy, patchedBlob, resolveBase } from './worktree.ts';

/** O que se sabe da entrega, para dizer se um arquivo é um caso novo. */
type Delivered = { start?: string; patch?: string };

/** Confere que o arquivo tem commit e é novo desde a partida da execução. Não diz se ele prova o defeito. */
export function findCase(given: string, { repository, base = 'HEAD' }: Project, item: Item, { start, patch }: Delivered): { file: string; commit: string; warnings: string[] } {
  const file = inside(repository, given);
  const shown = oneLine(file);
  const commits = [...new Set([commitOf(repository, base), commitOf(repository, 'HEAD')])].filter((commit) => commit !== undefined);
  if (commits.length === 0) throw new Refused(`não consegui ler um commit do repositório do projeto: ${repository}`);

  const known = start === undefined ? undefined : commitOf(repository, start);
  const before = known === undefined ? undefined : blobAt(repository, known, file);
  const found = commits.map((commit) => ({ commit, blob: blobAt(repository, commit, file) })).filter((one) => one.blob !== undefined);
  if (found.length === 0) throw new Refused(`o caso precisa ser um arquivo com commit em ${repository}: ${shown} ${whyMissing(path.join(repository, file))}`);
  const fresh = found.filter(({ blob }) => blob !== before);
  if (fresh.length === 0) {
    throw new Refused(`${shown} está igual ao que era no começo da execução; ponha nele o caso novo e faça o commit antes`);
  }

  const recorded = item.commit === undefined ? undefined : commitOf(repository, item.commit);
  const old = [
    recorded === undefined ? undefined : blobAt(repository, recorded, file),
    known === undefined || patch === undefined ? undefined : patchedBlob(repository, known, patch, file),
  ].filter((blob) => blob !== undefined);
  const best = fresh.find(({ blob }) => !old.includes(blob!)) ?? fresh[0]!;
  const warnings: string[] = [];
  if (known === undefined) warnings.push(`atenção: não deu para saber se ${shown} é novo: a execução não tem um commit de partida que ainda exista`);
  if (old.includes(best.blob!)) {
    warnings.push(`atenção: ${shown} é o mesmo que a entrega escreveu, ou não mudou depois do registro de #${item.seq}; confira se ele falha sem a correção`);
  } else if (recorded === undefined) warnings.push(`atenção: não deu para comparar ${shown} com o registro de #${item.seq}`);
  return { file, commit: best.commit, warnings };
}

/** O commit que a base do projeto aponta agora, ou nada se o repositório não puder ser lido. */
export function currentCommit({ repository, base = 'HEAD' }: Project): string | undefined {
  return commitOf(repository, base);
}

function commitOf(repository: string, name: string): string | undefined {
  try {
    return resolveBase(repository, name);
  } catch (error) {
    if (error instanceof BrokenCopy) return undefined;
    throw error;
  }
}

/** O caminho a partir do repositório. Um caminho absoluto também serve, se estiver dentro dele. */
function inside(repository: string, given: string): string {
  const file = path.relative(repository, path.resolve(repository, given));
  if (file === '' || file === '..' || file.startsWith('../')) throw new Refused(`o caso precisa ser um arquivo de dentro do repositório ${repository}: ${oneLine(given)}`);
  return file;
}

function whyMissing(file: string): string {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (stat === undefined) return 'não existe';
  return stat.isDirectory() ? 'é uma pasta' : 'ainda não tem commit';
}
