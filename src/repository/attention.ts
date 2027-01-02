import type { Attention } from '../run/index.ts';

/**
 * Um arquivo que a mudança cria, altera ou apaga. `erases`: uma linha nova dele fala em apagar dados; `access`: ele tem
 * `session` ou `token` no nome e trata de quem entra, antes ou depois da mudança; `rule`: ele diz como trabalhar no projeto.
 */
export type Changed = { file: string; erases: boolean; state?: 'new' | 'deleted'; access?: true; rule?: true };

/** Palavras que apagam dados. O git procura com a primeira forma, e cada linha nova é conferida com a segunda. */
const ERASES = [['drop', 'table'], ['drop', 'column'], ['truncate', 'table'], ['delete', 'from'], ['droptable'], ['dropcolumn']];
export const ERASES_POSIX = ERASES.map((words) => words.map((word) => [...word].map((letter) => `[${letter}${letter.toUpperCase()}]`).join('')).join('[[:space:]]+')).join('|');
export const ERASES_LINE = new RegExp(ERASES.map((words) => words.join('\\s+')).join('|'), 'i');

const plural = (words: readonly string[]): string[] => words.flatMap((word) => [word, `${word}s`]);
const ACCESS = new Set([...plural(['auth', 'oauth', 'login', 'password', 'senha', 'permission', 'permissao']), 'permissoes']);
/** Palavras que também falam de outras coisas, como a sessão de um terminal ou a cor de um tema. */
const UNSURE = new Set(plural(['session', 'token']));
/** Um sinal de que o arquivo trata de quem entra, em qualquer lugar do texto. */
const SIGNS = /cookie|jwt|jws|bearer|passwor|passwd|senha|credential|credencia|oauth|csrf|authenticat|authoriz|autentica|autoriza|secret/i;
const GAP = '[^a-z0-9]{0,2}';
/** Os que só valem como palavras inteiras, num texto já separado em partes. */
const SIGN_WORDS = new RegExp(`(?<![a-z0-9])(?:auth|sign${GAP}in|sign${GAP}out|log${GAP}out|current${GAP}user|belongs${GAP}to${GAP}user|user${GAP}id|session${GAP}key|(?:access|refresh|bootstrap|api|admin|personal)${GAP}(?:access${GAP})?tokens?)(?![a-z0-9])`);

/** O nome não basta para dizer se este arquivo é de login: é preciso olhar o que há nele. */
export function isUnsure(file: string): boolean {
  const words = pathWords(file);
  return words.some((word) => UNSURE.has(word)) && !words.some((word) => ACCESS.has(word)) && !/\.(md|txt|rst|adoc)$/i.test(file);
}

/** Um caminho ou um conteúdo que fala de quem entra. `signInWithGoogle` é lido como `sign in with google`. */
export function speaksOfAccess(text: string): boolean {
  const apart = text.replace(/([a-z0-9])([A-Z])/g, '$1 $2');
  // `IAuthService` só vira `i auth service` se a sigla do começo também se separa.
  return SIGNS.test(text) || [apart, apart.replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')].some((words) => SIGN_WORDS.test(words.toLowerCase()));
}

const UPDATER = new Set(['updater', 'autoupdate', 'autoupdater']);
const RUNS_ALONE = new Set(['.github', '.husky', '.vscode', '.claude']);

/** O que pede cuidado numa mudança, pelos nomes. Só acrescenta aviso: a falta de marca não quer dizer que não há risco. */
export function readAttention(changes: readonly Changed[]): Attention[] {
  return changes.flatMap(({ file, erases, access, rule }) => {
    const parts = file.toLowerCase().split('/');
    const name = parts.at(-1)!;
    const dirs = parts.slice(0, -1);
    const words = pathWords(file);
    const why = [
      ...(erases || name.endsWith('.sql') || dirs.some((dir) => dir === 'migration' || dir === 'migrations') ? ['dados'] : []),
      ...(access === true || words.some((word) => ACCESS.has(word)) ? ['login ou permissão'] : []),
      ...(words.some((word) => UPDATER.has(word)) || name.startsWith('electron-builder.') ? ['atualização automática'] : []),
      ...(dirs.some((dir) => RUNS_ALONE.has(dir)) || name.startsWith('.gitlab-ci') || name.startsWith('azure-pipelines') ? ['roda sozinho no CI ou na máquina de quem baixa'] : []),
      ...(rule === true ? ['muda uma regra do repositório'] : []),
    ];
    return why.map((reason) => ({ file, why: reason }));
  });
}

/** `src/AuthToken.cs` tem `auth`, `token` e também `authtoken`, sem acento e sem maiúscula. */
export function pathWords(file: string): string[] {
  const plain = file.normalize('NFD').replace(/\p{M}/gu, '');
  return (plain.match(/[A-Za-z0-9]+/g) ?? []).flatMap((piece) => [piece, ...(piece.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? [])]).map((word) => word.toLowerCase());
}
