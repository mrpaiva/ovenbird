import os from 'node:os';
import path from 'node:path';

/** Onde a prova aparece dentro da pasta de trabalho. */
export const PROOF_DIR = '.ovenbird';

/** A pasta pessoal. Lida a cada chamada, porque os testes trocam o `HOME`. */
export function homeDir(): string {
  return os.homedir();
}

/** Onde o Ovenbird guarda o estado: `~/.local/state/ovenbird`. */
export function stateRoot(): string {
  return path.join(homeDir(), '.local', 'state', 'ovenbird');
}

/** Onde o Ovenbird guarda a configuração: `~/.config/ovenbird`. */
export function configRoot(): string {
  return path.join(homeDir(), '.config', 'ovenbird');
}

/** O vigia que o lançador abre pelo caminho. */
export const WATCH_FILE = path.join(import.meta.dirname, '..', 'watch.sh');
/** O repasse da ferramenta de comando, que a caixa abre pelo caminho. */
export const RELAY_FILE = path.join(import.meta.dirname, '..', 'relay.ts');
/** A ponte que a caixa do opencode abre pelo caminho. */
export const BRIDGE_FILE = path.join(import.meta.dirname, '..', 'bridge.ts');
/** As instruções dos papéis moram fora do código, um arquivo por papel e um com o que vale para todos. */
export const ROLES_DIR = path.join(import.meta.dirname, '..', '..', 'roles');
/** O fluxo e os modelos de que toda configuração parte. */
export const EXAMPLE_DIR = path.join(import.meta.dirname, '..', '..', 'examples', 'entrega');
/** O programa do Node que está rodando. */
export const NODE_FILE = process.execPath;
