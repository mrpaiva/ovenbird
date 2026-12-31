import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { DeliveryWorld } from './deliveries.ts';

/** Onde fica o que o motor do commit `f708152` gravou, e o que ele mostrou ao ler. `record.ts`, na mesma pasta, diz como. */
export const SAVED = path.join(import.meta.dirname, 'fixtures', 'f708152');
export type Name = 'waiting' | 'crashed' | 'delivered';
/** `files` vai do caminho, dentro da pasta das execuções, ao texto; uma pasta termina em barra. `objects` são os do git, em base64. `branch` é a entrega, como o `git fast-export` a escreve. */
export type SavedRuns = { ids: Record<Name, string>; base: string; branch: string; files: Record<string, string>; objects: Record<string, string> };

/** O aviso que `pending`, `answer` e `resume` dão numa caixa. Escrito à mão, e não importado de `src/`: o teste diz o texto que a pessoa lê. */
export const BOX_WARNING = 'aviso: este comando roda numa caixa que encerra tudo ao fechar; uma execução continuada daqui para no meio. Rode num terminal comum';

/** Se o teste roda numa caixa, pelos mesmos dois sinais do programa, lidos aqui por conta própria. */
export function inBox(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.SANDBOX_RUNTIME === '1') return true;
  try {
    return fs.readFileSync('/proc/1/comm', 'utf8').trim() === 'bwrap';
  } catch {
    return false;
  }
}

/** O que muda de uma máquina para outra. No arquivo gravado, a pasta pessoal do teste vira isto. */
export const HOME = '<casa>';
const RUNS = '.local/state/ovenbird/runs';
const DAY = 86_400_000;
const FIXED = '2026-01-01T12:00:00Z';

/** Um mundo cujo primeiro commit é sempre o mesmo: autor, mensagem e data fixos. */
export class SavedWorld extends DeliveryWorld {
  /** Quanto as datas gravadas andaram, em milissegundos, para caber no dia de hoje. */
  #later = 0;

  constructor(t: TestContext, options: ConstructorParameters<typeof DeliveryWorld>[1] = {}) {
    super(t, options);
    this.env.GIT_COMMITTER_DATE = FIXED;
    this.git('commit', '-q', '--amend', '--no-edit', '--date', FIXED);
    // O Ovenbird usa a data de verdade.
    delete this.env.GIT_COMMITTER_DATE;
  }

  /** Põe no lugar as execuções gravadas e a branch que uma delas entregou. A última escrita passa a ser de dois dias atrás, para o quadro mostrar sempre o mesmo. */
  restore({ branch, files, objects }: SavedRuns): this {
    const last = (run: string): number => {
      const { at } = JSON.parse(files[`${run}/events.jsonl`]!.trimEnd().split('\n').at(-1)!) as { at: string };
      return Date.parse(at);
    };
    const runs = [...new Set(Object.keys(files).map((name) => name.split('/')[0]!))];
    this.#later = Date.now() - 2 * DAY - Math.max(...runs.map(last));
    for (const [name, text] of Object.entries(files)) {
      const file = this.path(RUNS, name);
      fs.mkdirSync(name.endsWith('/') ? file : path.dirname(file), { recursive: true });
      if (name.endsWith('/')) continue;
      fs.writeFileSync(file, moved(text.replaceAll(HOME, this.home), this.#later));
      // A hora do arquivo diz quando parou uma execução que caiu.
      const at = new Date(last(name.split('/')[0]!) + this.#later);
      fs.utimesSync(file, at, at);
    }
    for (const [name, text] of Object.entries(objects)) {
      fs.mkdirSync(path.dirname(this.path(RUNS, name)), { recursive: true });
      fs.writeFileSync(this.path(RUNS, name), text, 'base64');
    }
    const result = spawnSync('git', ['-C', this.path('repo'), 'fast-import', '--quiet'], { env: this.env, input: branch, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr);
    return this;
  }

  /** O que a pessoa e a janela leem, com o motor da pasta `src`. Só o tempo que passou, as datas e as pastas da máquina são trocados. */
  async readings(ids: SavedRuns['ids'], src: string): Promise<Record<string, unknown>> {
    const read = async (program: string, ...args: string[]): Promise<string> => {
      this.program = path.join(src, program);
      const { code, out, err } = await this.cliAsync(...args);
      // Só o `pending` numa caixa traz o aviso: é a única leitura que o programa avisa.
      const expected = program === 'cli.ts' && args[0] === 'pending' && inBox(this.env) ? `${BOX_WARNING}\n` : '';
      if (code !== 0 || err !== expected) throw new Error(`${program} ${args.join(' ')} saiu com ${code}: ${err}`);
      return moved(out.replaceAll(this.home, HOME), -this.#later).replace(/("(?:idle|waiting)_seconds": ?)\d+/g, '$10');
    };
    const lines = async (...args: string[]): Promise<unknown> => (await read('cli.ts', ...args)).split('\n');
    const json = async (...args: string[]): Promise<unknown> => JSON.parse(await read('cli.ts', ...args, '--json'));
    const board = async (): Promise<object> => ({ ...JSON.parse(await read('board-feed.ts')) as object, at: '<agora>' });
    const asked: Record<string, Promise<unknown>> = { 'status': lines('status'), 'status --json': json('status'), 'pending --json': json('pending'), 'board-feed': board() };
    for (const [name, id] of Object.entries(ids)) {
      asked[`status ${name}`] = lines('status', id);
      asked[`status ${name} --json`] = json('status', id);
    }
    return Object.fromEntries(await Promise.all(Object.entries(asked).map(async ([name, answer]) => [name, await answer] as const)));
  }
}

/** O mesmo texto, com cada data `by` milissegundos adiante. */
function moved(text: string, by: number): string {
  return text.replace(/\b20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, (at) => new Date(Date.parse(at) + by).toISOString());
}
