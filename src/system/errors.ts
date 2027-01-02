/** O pedido foi entendido e recusado: saída 1, com um motivo por linha. */
export class Refused extends Error {
  constructor(...reasons: string[]) {
    super(reasons.join('\n'));
  }
}

/** Os argumentos estão errados: saída 2. */
export class BadUsage extends Error {}

/** Os caracteres de controle, que mandam no terminal, e as quebras de linha e de parágrafo do Unicode. */
const BREAKS = /[\p{Cc}\p{Zl}\p{Zp}]+/gu;
/** Os caracteres que invertem a direção do texto. */
const TURNS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
/** Todos os que `oneLine` troca. Só para `search` e `replace`: com `g`, `test` guarda a posição entre uma chamada e outra. */
const UNSEEN = new RegExp(`${BREAKS.source}|${TURNS.source}`, 'gu');

/**
 * Texto que veio de fora não pode trazer quebra de linha nem sequência de controle ao terminal.
 * Os caracteres que invertem a direção do texto aparecem pelo código: eles fariam a tela mostrar outra coisa.
 */
export function oneLine(text: string): string {
  return text
    .replace(BREAKS, ' ')
    .replace(TURNS, (char) => `<U+${char.charCodeAt(0).toString(16).toUpperCase()}>`)
    .trim();
}

/** Um texto sem as sequências que mudam a cor ou o lugar do que o terminal escreve: um caminho pode vir colado nelas. */
export function plain(text: string): string {
  return text.replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[ -/]*[0-~])/g, '');
}

/**
 * Uma palavra pronta para colar num comando do terminal, sempre numa linha só. Com um caractere que não se vê, sai como
 * `$'...'`, que vale no `bash` e no `zsh`, e não no `dash`; no `ksh`, só com `\n` e `\t`.
 */
export function shellWord(text: string): string {
  if (/^[\p{L}\p{N}_./-]+$/u.test(text)) return text;
  if (text.search(UNSEEN) === -1) return `'${text.replaceAll("'", "'\\''")}'`;
  // `\` e `'` primeiro, para não escapar as barras que os códigos acrescentam.
  const escaped = text.replace(/[\\']/g, '\\$&').replace(UNSEEN, (found) => [...Buffer.from(found)]
    .map((byte) => (byte === 10 ? '\\n' : byte === 9 ? '\\t' : `\\x${byte.toString(16).padStart(2, '0')}`))
    .join(''));
  return `$'${escaped}'`;
}

const literal = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
const AFTER = '(?![\\p{L}\\p{N}_-])';

/**
 * O texto fala desta pasta? `/home/ana` não é achada em `/home/ana2`, nem em `/srv/home/ana` ou `src/home/ana`. Antes dela
 * pode vir colado um sinal ou uma opção, como `-I`.
 */
export function mentions(text: string, dir: string): boolean {
  return new RegExp(`(?<=^|[^\\p{L}\\p{N}_.~-]|\\.{3}|(?<![\\p{L}\\p{N}_./~-])--?[\\p{L}\\p{N}]*)${literal(dir)}${AFTER}`, 'u').test(text);
}

/** Uma barra, como um programa pode escrevê-la: `//`, `\/` ou `\u002F` num JSON, `%2F` num endereço, `&#x2F;` num HTML. */
const SLASH = '(?:\\\\{0,4}\\/{1,4}|\\\\{1,4}u002[Ff]|%(?:25)?2[Ff]|&#(?:x2[Ff]|47);)';
const spelled = (dir: string): string[] => [...dir].map((letter) => (letter === '/' ? SLASH : literal(letter)));

/**
 * Troca `dir` por `name`, e apaga o começo de uma que um corte partiu no meio, logo antes de `cut`. O que vem colado antes não
 * importa, e pode ser qualquer coisa que um programa imprima: aqui, trocar demais custa pouco, e deixar passar publica o caminho.
 */
export function hidePath(text: string, dir: string, name: string, cut: string): string {
  const letters = spelled(dir);
  // O `tar` tira a primeira barra. Numa pasta de um nome só, como `/root`, sem ela sobraria uma palavra comum.
  const whole = `${letters[0]}${dir.indexOf('/', 1) === -1 ? '' : '?'}${letters.slice(1).join('')}`;
  const start = letters.slice(1).reduceRight((rest, letter) => `(?:${letter}${rest})?`, '');
  return text.replace(new RegExp(`${whole}${AFTER}`, 'gu'), () => name).replace(new RegExp(`${letters[0]}${start}(?=${literal(cut)})`, 'gu'), '');
}
