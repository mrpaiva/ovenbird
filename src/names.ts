import { spawn } from 'node:child_process';
import path from 'node:path';
import { oneLine, Refused } from './errors.ts';

/**
 * Procura nomes no último commit do repositório e devolve onde cada um foi achado: `arquivo:linha`, ou só o
 * arquivo quando o nome é o caminho dele. Quem não foi achado fica de fora.
 *
 * A busca é por palavra inteira e não entende o código: um comentário também serve. Por isso o lugar é guardado,
 * para a pessoa conferir. Documentos `.md` não contam, porque o próprio ticket pode estar lá.
 */
export async function findNames(repository: string, names: string[]): Promise<Record<string, string>> {
  const found = new Map<string, string>();
  if (names.length === 0) return {};
  const paths = new Map(names.map((name) => [path.posix.normalize(name), name]));
  await git(repository, ['ls-tree', '-z', 'HEAD', '--', ...paths.keys()], '\0', (entry) => {
    const [, type, file] = /^\d+ (\w+) [0-9a-f]+\t(.*)$/s.exec(entry) ?? [];
    const name = paths.get(file ?? '');
    if (type === 'blob' && name !== undefined && !file!.startsWith('../')) found.set(name, file!);
    return true;
  });

  // Onde dois nomes se sobrepõem, como `Color` e `Color.parse`, o git mostra só um: procura de novo os que faltam.
  for (let before = -1; before !== found.size && found.size < names.length;) {
    before = found.size;
    const missing = names.filter((name) => !found.has(name));
    const args = [
      'grep', '-z', '-n', '-o', '-I', '-F', '-w', '--no-color', '--no-column', '--no-recurse-submodules',
      ...missing.flatMap((name) => ['-e', name]), 'HEAD', '--', ':(exclude,icase)*.md',
    ];
    await git(repository, args, '\n', (entry) => {
      const [where = '', line, name = ''] = entry.split('\0');
      if (missing.includes(name) && !found.has(name)) found.set(name, `${where.slice('HEAD:'.length)}:${line}`);
      return found.size < names.length;
    });
  }
  return Object.fromEntries(found);
}

/** Entrega cada pedaço da saída a `each`, que devolve `false` quando não precisa de mais. */
function git(repository: string, args: string[], separator: string, each: (entry: string) => boolean): Promise<void> {
  // Chamado de dentro de um gancho do git, estas variáveis apontariam para outro repositório.
  const { GIT_DIR: _, GIT_WORK_TREE: __, GIT_INDEX_FILE: ___, ...env } = process.env;
  const child = spawn('git', args, { cwd: repository, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let stopped = false;
  let rest = '';
  let problem = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    if (stopped) return;
    const entries = (rest + chunk).split(separator);
    rest = entries.pop()!;
    if (entries.every((entry) => entry === '' || each(entry))) return;
    stopped = true;
    child.kill();
  });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (problem += chunk));
  return new Promise((resolve, reject) => {
    child.on('error', (error) => reject(new Refused(`não consegui usar o git para procurar os nomes do ticket: ${error.message}`)));
    child.on('close', (code) => {
      // O `git grep` sai com 1 quando não acha nada, e isso não é um defeito.
      if (stopped || code === 0 || code === 1) resolve();
      else reject(new Refused(`não consegui procurar os nomes do ticket no último commit de ${repository}: ${oneLine(problem)}`));
    });
  });
}
