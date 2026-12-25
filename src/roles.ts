import fs from 'node:fs';
import path from 'node:path';
import type { Role } from './runtime.ts';

/** As instruções dos papéis moram fora do código, um arquivo por papel e um com o que vale para todos. */
const SOURCE = path.join(import.meta.dirname, '..', 'roles');
const COMMON = 'comum';

/** Partes de `comum.md`, pelo título de cada uma. */
const PARTS = {
  everyone: 'Para todos',
  goOn: 'Ao continuar',
  refused: 'Depois de uma resposta recusada',
  lost: 'Quando a conversa se perdeu',
  revise: 'Ao revisar o plano',
} as const;
export type Instructions = { role: string } & Record<keyof typeof PARTS, string>;

/** O que falta nas instruções dos papéis que o fluxo usa. */
export function checkInstructions(roles: readonly Role[]): string[] {
  if (roles.length === 0) return [];
  const missing = [COMMON, ...roles].map((name) => path.join(SOURCE, `${name}.md`)).filter((file) => !fs.existsSync(file));
  if (missing.length > 0) return missing.map((file) => `falta a instrução ${file}, que faz parte do Ovenbird`);
  const parts = readParts(SOURCE);
  return Object.values(PARTS).filter((title) => (parts.get(title) ?? '') === '').map((title) => `falta a parte "# ${title}" em ${path.join(SOURCE, `${COMMON}.md`)}`);
}

/** Copia as instruções para a execução, que só usa as dela: editar as do Ovenbird não muda um trabalho em andamento. */
export function copyInstructions(roles: readonly Role[], target: string): void {
  if (roles.length === 0) return;
  fs.mkdirSync(target);
  for (const name of [COMMON, ...roles]) fs.copyFileSync(path.join(SOURCE, `${name}.md`), path.join(target, `${name}.md`));
}

export function readInstructions(dir: string, role: Role): Instructions {
  const parts = readParts(dir);
  const common = Object.fromEntries(Object.entries(PARTS).map(([name, title]) => [name, parts.get(title)!])) as Record<keyof typeof PARTS, string>;
  return { role: fs.readFileSync(path.join(dir, `${role}.md`), 'utf8').trim(), ...common };
}

function readParts(dir: string): Map<string, string> {
  const text = fs.readFileSync(path.join(dir, `${COMMON}.md`), 'utf8');
  return new Map(text.split(/^# /m).slice(1).map((part) => {
    const [title = '', ...body] = part.split('\n');
    return [title.trim(), body.join('\n').trim()];
  }));
}
