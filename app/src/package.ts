/** O endereço dos arquivos do pacote. Um protocolo próprio, porque `file://` alcança a máquina inteira. */
export const SCHEME = 'ovenbird';
const HOST = 'app';
export const PAGE = `${SCHEME}://${HOST}/index.html`;

export type PackageFile = { body: Uint8Array<ArrayBuffer>; type: string };

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  woff2: 'font/woff2',
  png: 'image/png',
};

/** O tipo do arquivo, pelo fim do nome. Um tipo novo entra na lista antes de entrar no pacote. */
export function typeOf(name: string): string {
  const type = TYPES[name.slice(name.lastIndexOf('.') + 1)];
  if (type === undefined) throw new Error(`o pacote tem um arquivo de tipo desconhecido: ${name}`);
  return type;
}

export function isOurs(url: string): boolean {
  const parsed = URL.parse(url);
  return parsed?.protocol === `${SCHEME}:` && parsed.host === HOST;
}

/** Só o que foi lido do pacote ao abrir pode sair: o endereço escolhe um nome da lista, e nunca um caminho no disco. */
export function find(files: ReadonlyMap<string, PackageFile>, url: string): PackageFile | undefined {
  return isOurs(url) ? files.get(new URL(url).pathname.slice(1)) : undefined;
}

/** A página só carrega o que é do pacote, e não se conecta a nada. */
export const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
};
