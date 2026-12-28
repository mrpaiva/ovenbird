import fs from 'node:fs';
import path from 'node:path';
import type { Role } from './runtime.ts';

/** As instruções dos papéis moram fora do código, um arquivo por papel e um com o que vale para todos. */
const SOURCE = path.join(import.meta.dirname, '..', 'roles');
const COMMON = 'comum.md';
/** O que a revisão do caminho curto acrescenta à do completo. */
const LIGHT = 'reviewer-curto.md';

/** Partes de `comum.md`, pelo título de cada uma. */
const PARTS = {
  everyone: 'Para todos',
  goOn: 'Ao continuar',
  refused: 'Depois de uma resposta recusada',
  lost: 'Quando a conversa se perdeu',
  revise: 'Ao revisar o plano',
  noPlan: 'Quando não há plano',
  bigDiff: 'Quando a mudança é grande demais',
} as const;
export type Instructions = { role: string } & Record<keyof typeof PARTS, string>;
/** O texto de cada arquivo, pelo nome dele. */
export type RoleFiles = Record<string, string>;

/** A instrução de um papel falta, ou não está inteira. */
export class BrokenRoles extends Error {}

/** Lê e confere as instruções dos papéis que o fluxo usa. O que a execução copia é o texto lido aqui. */
export function loadRoles(roles: readonly Role[], short = false): RoleFiles {
  return roles.length === 0 ? {} : readRoles(SOURCE, roles, short);
}

/** Grava as instruções na execução, que só usa as dela: editar as do Ovenbird não muda um trabalho em andamento. */
export function saveRoles(files: RoleFiles, target: string): void {
  if (Object.keys(files).length === 0) return;
  fs.mkdirSync(target);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(target, name), text, { flush: true });
}

/** O que vai a um papel, das instruções guardadas na execução. */
export function readInstructions(dir: string, role: Role, short = false): Instructions {
  const files = readRoles(dir, [role], short);
  const parts = splitParts(files[COMMON]!);
  const common = Object.fromEntries(Object.entries(PARTS).map(([name, title]) => [name, parts.get(title)!])) as Record<keyof typeof PARTS, string>;
  const light = files[LIGHT];
  return { role: `${files[`${role}.md`]!.trim()}${light === undefined ? '' : `\n\n${light.trim()}`}`, ...common };
}

/** A instrução de quem trabalha antes de haver uma execução: um arquivo só, sem a parte comum. */
export function readRole(name: 'writer' | 'reader'): string {
  return fs.readFileSync(path.join(SOURCE, `${name}.md`), 'utf8').trim();
}

function readRoles(dir: string, roles: readonly Role[], short: boolean): RoleFiles {
  const problems: string[] = [];
  const files: RoleFiles = {};
  for (const name of [COMMON, ...roles.map((role) => `${role}.md`), ...(short && roles.includes('reviewer') ? [LIGHT] : [])]) {
    const file = path.join(dir, name);
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      // Sumiu, virou pasta ou não pode ser lido: para quem conserta dá no mesmo.
    }
    if (text.trim() === '') problems.push(`a instrução ${file} falta, está vazia ou não pode ser lida`);
    files[name] = text;
  }
  if (problems.length === 0) {
    const parts = splitParts(files[COMMON]!);
    for (const title of Object.values(PARTS)) if ((parts.get(title) ?? '') === '') problems.push(`falta a parte "# ${title}" em ${path.join(dir, COMMON)}`);
  }
  if (problems.length > 0) throw new BrokenRoles(problems.join('\n'));
  return files;
}

function splitParts(text: string): Map<string, string> {
  return new Map(text.split(/^# /m).slice(1).map((part) => {
    const [title = '', ...body] = part.split('\n');
    return [title.trim(), body.join('\n').trim()];
  }));
}
