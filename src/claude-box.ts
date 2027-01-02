import fs from 'node:fs';
import path from 'node:path';
import { homeDir } from './paths.ts';
import { closedBox, HOME, type Mounted, relayArgs, WORK, workArgs } from './sandbox.ts';

export const PROGRAM = '/opt/claude/claude';

/** O que a pessoa lê quando o programa some do PATH no meio de um ticket ou de uma execução. */
export const PROGRAM_GONE = 'o programa claude não está mais no PATH';

/** Desligam o que o Claude Code faria por conta própria: conectores, páginas, troca de modelo e atualização. */
const PROGRAM_ENV = {
  ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
  CLAUDE_CODE_DISABLE_ARTIFACT: '1',
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
  CLAUDE_CODE_DISABLE_REFUSAL_FALLBACK: '1',
  CLAUDE_CODE_DISABLE_MODEL_ACCESS_FALLBACK: '1',
  DISABLE_AUTOUPDATER: '1',
};

/** A caixa do programa do agente: tem o login e a rede, e nenhuma ferramenta que rode comando nela. */
export function programBox(options: {
  boxDir: string;
  /** Programa já resolvido, sem links. */
  program: string;
  login: string;
  /** Para onde vão as conversas. Sem ela, somem com a caixa. */
  sessions?: string;
  work?: Mounted;
  writable?: boolean;
  /** Socket em que o condutor atende a ferramenta de comando. */
  socket?: string;
}): string[] {
  const { boxDir, program, login, sessions, work, writable = false, socket } = options;
  return [
    ...closedBox(boxDir, PROGRAM_ENV, []),
    '--share-net', '--ro-bind-try', '/etc/resolv.conf', '/etc/resolv.conf',
    '--ro-bind', program, PROGRAM,
    ...loginArgs(login, boxDir, sessions),
    ...(socket === undefined ? [] : relayArgs(socket)),
    ...(work === undefined ? ['--dir', WORK, '--chdir', WORK] : workArgs(work, boxDir, writable)),
  ];
}

/**
 * A pasta do login entra inteira, porque a trava que protege a renovação dele fica nela: com só o arquivo,
 * a caixa e a sessão do dia a dia se atropelariam. O resto do que há nela é coberto por algo vazio. A cobertura
 * é a do começo do passo: um arquivo que outra sessão crie ou troque depois aparece para o programa. O agente
 * continua sem alcançá-lo, porque `--restricted` prende as ferramentas de arquivo dele à cópia.
 * Um link não precisa de cobertura: aponta para fora da caixa, ou para algo já coberto.
 */
function loginArgs(login: string, boxDir: string, sessions: string | undefined): string[] {
  const args = ['--bind', login, `${HOME}/.claude`];
  for (const entry of fs.readdirSync(login, { withFileTypes: true })) {
    if (entry.name === '.credentials.json' || entry.name.startsWith('.oauth_refresh.lock') || entry.isSymbolicLink()) continue;
    const target = `${HOME}/.claude/${entry.name}`;
    if (entry.isDirectory()) args.push('--tmpfs', target);
    else args.push('--ro-bind', path.join(boxDir, 'empty'), target);
  }
  // Se `projects` é um link, não dá para montar em cima dele: monta-se no lugar para onde ele aponta.
  const projects = path.join(login, 'projects');
  const link = fs.lstatSync(projects, { throwIfNoEntry: false })?.isSymbolicLink() === true ? fs.readlinkSync(projects) : 'projects';
  args.push(...(sessions === undefined ? ['--tmpfs'] : ['--bind', sessions]), path.resolve(HOME, '.claude', link));
  return args;
}

/** A pasta do login do Claude Code quando o `claude.json` não diz outra. Lida a cada chamada, como a pasta pessoal. */
export function defaultLogin(): string {
  return path.join(homeDir(), '.claude');
}
