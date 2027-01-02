import { spawn } from 'node:child_process';
import path from 'node:path';
import { oneLine, Refused } from '../system/index.ts';

/**
 * Procura nomes num commit do repositório e devolve onde cada um foi achado: `arquivo:linha`, ou só o
 * arquivo quando o nome é o caminho dele. Quem não foi achado fica de fora.
 *
 * A busca é por palavra inteira e não entende o código: um comentário também serve. Por isso o lugar é guardado,
 * para a pessoa conferir. Documentos `.md` não contam, porque o próprio ticket pode estar lá.
 */
export async function findNames(repository: string, names: string[], commit = 'HEAD'): Promise<Record<string, string>> {
  const found = new Map<string, string>();
  // Um nome pode ser um caminho dentro do repositório, e o mesmo caminho pode estar escrito de dois jeitos.
  const paths = Map.groupBy(names, (name) => path.posix.normalize(name));
  const inside = [...paths.keys()].filter((file) => !/^(\.|\.\.|\/.*|\.\.\/.*)$/s.test(file));
  if (inside.length > 0) {
    await git(repository, ['ls-tree', '-z', commit, '--', ...inside.map((file) => `./${file}`)], '\0', (entry) => {
      const [, type, file = ''] = /^\d+ (\w+) [0-9a-f]+\t(.*)$/s.exec(entry) ?? [];
      if (type === 'blob') for (const name of paths.get(file) ?? []) found.set(name, file);
      return true;
    });
  }

  const missing = new Set(names.filter((name) => !found.has(name)));
  if (missing.size === 0) return Object.fromEntries(found);
  const args = [
    'grep', '-z', '-n', '-I', '-F', '-w', '--no-color', '--no-column', '--no-recurse-submodules',
    ...[...missing].flatMap((name) => ['-e', name]), commit, '--', ':(exclude,icase)*.md',
  ];
  await git(repository, args, '\n', (entry) => {
    const [where = '', line, text = ''] = entry.split('\0');
    for (const name of missing) {
      if (!hasWord(text, name)) continue;
      found.set(name, `${where.slice(commit.length + 1)}:${line}`);
      missing.delete(name);
    }
    return missing.size > 0;
  });
  return Object.fromEntries(found);
}

/** O git trata letra acentuada como fim de palavra, e acharia `forma` em `formação`. */
function hasWord(text: string, word: string): boolean {
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    const end = at + word.length;
    // Duas unidades bastam para uma letra fora do plano básico.
    if (!/[\p{L}\p{N}\p{M}_]$/u.test(text.slice(Math.max(0, at - 2), at)) && !/^[\p{L}\p{N}\p{M}_]/u.test(text.slice(end, end + 2))) {
      return true;
    }
  }
  return false;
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
