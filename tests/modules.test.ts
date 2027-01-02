import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

/** Mapa dos módulos do motor e a regra de quem importa o quê. Lê o texto dos arquivos e não importa nenhum: um `.test.ts` importado rodaria os testes dele. */

const ROOT = path.join(import.meta.dirname, '..');

type Source = { file: string; text: string };
type Module = { name: string; uses: string[]; files: string[] };
type Exception = [file: string, target: string];

/** Os módulos na ordem: cada um só usa os que vêm antes dele, e só pela porta `src/<módulo>/index.ts`. `files` são as portas do programa que o chamam, direto em `src/` e sem `.ts`. */
const MODULES: Module[] = [
  { name: 'system', uses: [], files: [] },
  { name: 'run', uses: ['system'], files: [] },
  { name: 'repository', uses: ['system', 'run'], files: [] },
  { name: 'ticket', uses: ['system', 'run', 'repository'], files: [] },
  { name: 'proof', uses: ['system', 'run', 'repository', 'ticket'], files: [] },
  { name: 'delivery', uses: ['system', 'run', 'repository', 'ticket', 'proof'], files: [] },
  { name: 'parallel', uses: ['system', 'run', 'repository', 'ticket', 'proof', 'delivery'], files: [] },
  { name: 'agent', uses: ['system', 'run', 'repository', 'ticket', 'proof', 'delivery', 'parallel'], files: [] },
  { name: 'preparation', uses: ['system', 'run', 'repository', 'ticket', 'delivery', 'parallel', 'agent'], files: [] },
  { name: 'evaluation', uses: ['system', 'run', 'repository', 'ticket', 'delivery', 'agent'], files: [] },
  { name: 'conductor', uses: ['system', 'run', 'repository', 'ticket', 'proof', 'delivery', 'parallel', 'agent'], files: ['after-crash', 'conductor'] },
  { name: 'control', uses: ['system', 'run', 'repository', 'ticket', 'proof', 'delivery', 'parallel', 'agent', 'preparation', 'evaluation'], files: [] },
  { name: 'wave', uses: ['system', 'run', 'repository', 'ticket', 'parallel', 'preparation'], files: [] },
  { name: 'board', uses: ['system', 'run', 'repository', 'proof', 'delivery', 'parallel', 'evaluation'], files: ['board-feed'] },
  { name: 'window', uses: ['system', 'run', 'repository', 'ticket', 'proof', 'delivery', 'parallel', 'preparation', 'evaluation', 'control', 'board'], files: ['run-feed', 'run-order'] },
  { name: 'terminal', uses: ['system', 'run', 'repository', 'ticket', 'proof', 'delivery', 'parallel', 'preparation', 'evaluation', 'control', 'wave'], files: ['cli'] },
];

/** Programas sem módulo: não importam nada do motor, e ninguém os importa. */
const APART = ['src/relay.ts', 'src/bridge.ts'];

/** Pares que importam fora da regra, com o motivo no PR. A lista só pode encolher; uma linha nova pede o sim do dono do projeto. */
const EXCEPTIONS: Exception[] = [];
const MAX_EXCEPTIONS = 0;

/** Os textos que valem como código: o resto (como `watch.sh`) só conta como arquivo, sem import. */
const CODE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
/** Pastas de `app/` que são do programa instalado, e não código do repositório. */
const SKIP = ['app/node_modules', 'app/dist'];

/** Um comentário inteiro, de bloco ou de linha. */
const COMMENT = String.raw`(?:\/\*(?:(?!\*\/)[\s\S])*\*\/|\/\/[^\n]*\n)`;
/** Espaço ou comentário entre duas partes de um import. */
const GAP = String.raw`(?:\s|${COMMENT})*`;
/** O que vem antes de `from`: nomes, chaves, `type` e comentários. Não passa de `;`, parênteses, `=` nem aspas, a não ser num nome entre aspas (`{ 'a-b' as c }`), que só vale se logo depois vem `as`, `,` ou `}`: assim a busca não passa por cima do caminho de outro import. */
const CLAUSE = String.raw`(?:${COMMENT}|(?:'[^'\n]*'|"[^"\n]*")(?=\s*(?:as\b|[,}]))|[^'"\x60;()=/])*?`;
/** Um caminho de texto fixo, sem `${}`: entre aspas ou crases, e logo depois `,` ou `)`. */
const FIXED_PATH = String.raw`\s*(['"\x60])((?:(?!\$\{)[^'"\x60\n])+)\1\s*[,)]`;
/** `import`, `import type`, `export … from` e `import` só pelo efeito, com caminho fixo. Ocupa várias linhas, e aceita comentário no meio. */
const STATIC = new RegExp(String.raw`(?<=^|[;}]|\*\/)[^\S\n]*(?:import|export)\b(?:${CLAUSE}\bfrom)?${GAP}(['"])([^'"\n]+)\1`, 'gm');
/** `import()`, `require()` e `require.resolve()` com caminho fixo. */
const DYNAMIC = new RegExp(String.raw`\b(?:import|require(?:\.resolve)?)${GAP}\(${FIXED_PATH}`, 'g');
/** Um `import()` cujo caminho não é texto fixo: o teste não sabe para onde ele vai. */
const OPEN = new RegExp(String.raw`\bimport${GAP}\((?!${FIXED_PATH})`, 'g');
/** Uma linha que é só comentário até o ponto do achado: nenhum fim de bloco pode tê-lo fechado antes. */
const COMMENT_LINE = /^\s*(?:\/\/|\*\s|\/\*)(?:(?!\*\/).)*$/;

function sources(folder: string): Source[] {
  return fs.readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap((entry) => {
    const file = path.posix.join(folder, entry.name);
    if (SKIP.includes(file)) return [];
    if (entry.isDirectory()) return sources(file);
    return [{ file, text: CODE.test(file) ? fs.readFileSync(path.join(ROOT, file), 'utf8') : '' }];
  });
}

function realSources(): Source[] {
  return [...sources('src'), ...sources('app')];
}

function commentLine(text: string, index: number): boolean {
  const start = text.lastIndexOf('\n', index - 1) + 1;
  return COMMENT_LINE.test(text.slice(start, index));
}

/** Os achados de um padrão fora de comentário. Um achado que começa num comentário pode ir até um import de verdade, então a busca volta para logo à frente do começo dele, em vez de continuar do fim. */
function matches(pattern: RegExp, text: string): RegExpExecArray[] {
  const kept: RegExpExecArray[] = [];
  pattern.lastIndex = 0;
  for (let m = pattern.exec(text); m !== null; m = pattern.exec(text)) {
    if (commentLine(text, m.index)) pattern.lastIndex = m.index + 1;
    else kept.push(m);
  }
  return kept;
}

/** O arquivo que um caminho de import abre: sem `?` nem `#` no fim, e `.js` vira `.ts`. O TypeScript abre `./a.ts` quando o import de tipo diz `./a.js`, e o Node abre o mesmo arquivo com `?` ou `#` no fim. */
function fileOf(target: string): string {
  return target.replace(/[?#].*$/, '').replace(/\.js$/, '.ts');
}

/** Os caminhos relativos que o arquivo importa, já resolvidos a partir da raiz, e se ele tem um `import()` que o teste não sabe seguir. */
function scan({ file, text }: Source): { targets: string[]; isOpen: boolean } {
  const found = [...matches(STATIC, text), ...matches(DYNAMIC, text)].map((m) => m[2]!);
  const isOpen = matches(OPEN, text).length > 0;
  const targets = found.filter((target) => target.startsWith('.')).map((target) => path.posix.join(path.posix.dirname(file), fileOf(target)));
  return { targets, isOpen };
}

/** Um arquivo dentro de uma pasta de `src/` (não a porta, só o arquivo). */
function isInside(file: string): boolean {
  return file.startsWith('src/') && file.split('/').length > 2;
}

/** O módulo de um arquivo de `src/`: o da pasta, ou o do arquivo direto. Sem módulo, `undefined`. */
function homeOf(file: string, modules: Module[]): Module | undefined {
  const parts = file.split('/');
  if (parts.length > 2) return modules.find((m) => m.name === parts[1]);
  return modules.find((m) => m.files.some((f) => `${f}.ts` === parts[1]));
}

/** O nome do módulo de um destino: o da lista, ou o da pasta que não está nela. Arquivo direto sem módulo, `undefined`. */
function nameOf(file: string, modules: Module[]): string | undefined {
  const home = homeOf(file, modules);
  if (home !== undefined) return home.name;
  return isInside(file) ? file.split('/')[1] : undefined;
}

/** Todas as frases de problema, sem repetir uma. Não para na primeira: cada uma sai numa linha. */
function problems(all: Source[], modules: Module[], exceptions: Exception[]): string[] {
  const found: string[] = [];
  const excepted = new Set(exceptions.map((pair) => JSON.stringify(pair)));
  const outside = new Set<string>();
  const scans = all.map((source) => ({ source, ...scan(source) }));

  // Um módulo que usa um que vem depois dele: a lista teria ciclo.
  modules.forEach((mod, index) => {
    for (const used of mod.uses) if (modules.findIndex((m) => m.name === used) > index) found.push(`${mod.name} não pode usar ${used}, que vem depois dele`);
  });

  // Arquivo de src/ sem módulo, ou pasta de src/ fora da lista.
  for (const { file } of all) {
    if (!file.startsWith('src/')) continue;
    const parts = file.split('/');
    if (parts.length > 2) {
      if (!modules.some((m) => m.name === parts[1])) found.push(`diga o módulo de src/${parts[1]} em tests/modules.test.ts`);
    } else if (CODE.test(file) && homeOf(file, modules) === undefined && !APART.includes(file)) {
      found.push(`diga o módulo de ${file} em tests/modules.test.ts`);
    }
  }

  // Um import() que não é texto fixo.
  for (const { source, isOpen } of scans) if (isOpen) found.push(`${source.file} tem um import() com caminho que não é texto fixo`);

  // Cada import de um caminho em src/.
  for (const { source, targets } of scans) {
    const engine = source.file.startsWith('src/');
    const from = engine ? homeOf(source.file, modules) : undefined;
    if (engine && from === undefined) continue;
    for (const target of targets) {
      if (!target.startsWith('src/')) continue;
      const name = nameOf(target, modules);
      // Um destino que o mapa não conhece é acusado: pulá-lo esconderia um furo.
      if (name === undefined) {
        if (!APART.includes(target)) found.push(`diga o módulo de ${target} em tests/modules.test.ts`);
        continue;
      }
      const port = `src/${name}/index.ts`;
      if (from !== undefined) {
        if (from.name === name) {
          if (isInside(source.file) && target === port) found.push(`${source.file} importa a porta do próprio módulo: importe o arquivo direto`);
          continue;
        }
        if (!from.uses.includes(name)) {
          const pair = JSON.stringify([source.file, target]);
          outside.add(pair);
          if (!excepted.has(pair)) found.push(`${source.file} importa ${target}: ${from.name} não pode usar ${name}`);
          continue;
        }
      }
      if (isInside(target) && target !== port) found.push(`${source.file} importa ${target}: use src/${name}/index.ts`);
    }
  }

  // Uma exceção que não acontece mais.
  for (const [file, target] of exceptions) {
    if (!outside.has(JSON.stringify([file, target]))) found.push(`${file} não importa mais ${target}: tire a exceção de tests/modules.test.ts`);
  }
  return [...new Set(found)];
}

/** Lança todas as frases juntas, cada uma inteira numa linha. */
function report(found: string[]): void {
  if (found.length > 0) assert.fail(`\n${found.join('\n')}`);
}

/** Os textos que só `src/system/paths.ts` pode trazer: a pasta pessoal, a pasta do motor e o programa do Node. */
const MACHINE_PATHS = ['import.meta.dirname', 'process.execPath', 'homedir'];

/** Uma frase por arquivo de `src/` (fora `src/system/paths.ts`) e texto de caminho da máquina que ele traz numa linha de código. */
function strayPaths(all: Source[]): string[] {
  const found: string[] = [];
  for (const { file, text } of all) {
    if (!file.startsWith('src/') || file === 'src/system/paths.ts') continue;
    for (const machine of MACHINE_PATHS) {
      // O ponto do texto é literal, e `matches` já deixa de fora as linhas de comentário.
      if (matches(new RegExp(machine.replaceAll('.', '\\.'), 'g'), text).length > 0) found.push(`${file} usa ${machine}: o caminho sai de src/system/paths.ts`);
    }
  }
  return found;
}

/** Os textos que só `src/system` pode trazer: os programas do Linux pelo nome, o sinal de matar e a pasta dos processos. */
const SYSTEM_TEXTS = ["'bwrap'", "'flock'", "'notify-send'", 'process.kill', '/proc/'];
/** `spawn` ou `execFile`, com ou sem `Sync`, cujo primeiro argumento é `'sh'`, mesmo na linha de baixo. O primeiro argumento vai até a vírgula: uma lista, que começa por `[`, não conta. */
const SHELL = new RegExp(String.raw`\b(?:spawn|execFile)(?:Sync)?${GAP}\((?:${COMMENT}|[^,;[/)])*?'sh'`, 'g');

/** Uma frase por texto do sistema, e uma por `sh`, que um arquivo de `src/` fora do módulo `system` traz numa linha de código. */
function straySystem(all: Source[]): string[] {
  const found: string[] = [];
  for (const { file, text } of all) {
    if (!file.startsWith('src/') || homeOf(file, MODULES)?.name === 'system') continue;
    for (const system of SYSTEM_TEXTS) {
      // O ponto do texto é literal, e `matches` já deixa de fora as linhas de comentário.
      if (matches(new RegExp(system.replaceAll('.', '\\.'), 'g'), text).length > 0) found.push(`${file} usa ${system}: o que é do sistema operacional fica no módulo system`);
    }
    if (matches(SHELL, text).length > 0) found.push(`${file} abre um sh: o que é do sistema operacional fica no módulo system`);
  }
  return found;
}

/** O nome do programa do agente, em qualquer caixa: só o módulo agent o traz. */
const VENDOR = /claude/gi;
/** Os nomes de arquivos da pessoa, que não são o programa: `claude.json`, `claude.md` e `.claude` sozinhos entre aspas, e `claude\.md` numa expressão regular, como a de `src/repository/habits.ts`. */
const PERSON_FILES = /(['"])(?:claude\.json|claude\.md|\.claude)\1|claude\\\.md\b/g;

/** Uma frase por arquivo de `src/` fora do módulo agent que traz o nome numa linha de código. Não contam os nomes de arquivos da pessoa nem o caminho de um import. */
function strayVendor(all: Source[]): string[] {
  const found: string[] = [];
  for (const { file, text } of all) {
    if (!file.startsWith('src/') || homeOf(file, MODULES)?.name === 'agent') continue;
    // Os trechos que não valem: o caminho de cada import, e cada nome de arquivo da pessoa.
    const allowed: [number, number][] = [];
    for (const m of [...matches(STATIC, text), ...matches(DYNAMIC, text)]) {
      const start = m.index + m[0]!.lastIndexOf(m[2]!);
      allowed.push([start, start + m[2]!.length]);
    }
    for (const m of matches(PERSON_FILES, text)) allowed.push([m.index, m.index + m[0]!.length]);
    const stray = matches(VENDOR, text).some((m) => !allowed.some(([start, end]) => m.index >= start && m.index < end));
    if (stray) found.push(`${file} usa claude: o programa do agente fica no módulo agent`);
  }
  return found;
}

/** Três módulos de mentira: `meio` usa `base`, e `topo` usa os dois. */
const MOCK: Module[] = [
  { name: 'base', uses: [], files: ['tipo'] },
  { name: 'meio', uses: ['base'], files: ['estado'] },
  { name: 'topo', uses: ['base', 'meio'], files: ['fluxo'] },
];

const at = (file: string, text: string): Source => ({ file, text });

test('módulos, critérios 1 a 5: o motor e o aplicativo seguem a lista de módulos', () => {
  report(problems(realSources(), MODULES, EXCEPTIONS));
});

test('módulos, critérios 1 e 2: a busca acha os imports que a regra precisa ver, ou não prova nada', () => {
  const pairs = realSources().flatMap((source) => scan(source).targets.map((target) => `${source.file} -> ${target}`));
  for (const pair of ['src/run/state.ts -> src/run/flow.ts', 'src/agent/agent.ts -> src/agent/claude.ts', 'src/repository/branch.ts -> src/run/index.ts', 'app/src/news.ts -> src/board/index.ts']) {
    assert.ok(pairs.includes(pair), `a busca precisa achar ${pair}, ou não prova nada`);
  }
});

test('módulos, critério 3: a lista de exceções não passa do máximo, e nenhum par se repete', () => {
  assert.ok(EXCEPTIONS.length <= MAX_EXCEPTIONS, `a lista tem ${EXCEPTIONS.length} pares, e o máximo é ${MAX_EXCEPTIONS}`);
  assert.equal(new Set(EXCEPTIONS.map((pair) => JSON.stringify(pair))).size, EXCEPTIONS.length);
});

test('módulos, critério 1: cada jeito de importar fora da regra é acusado, numa linha ou em várias', () => {
  const texts = [
    "import { a } from './estado.ts';",
    "import type { A } from './estado.ts';",
    "import { type A } from './estado.ts';",
    "export { a } from './estado.ts';",
    "export * from './estado.ts';",
    "const a = () => import('./estado.ts');",
    "import './estado.ts';",
    "import {\n  type A,\n  b,\n} from './estado.ts';",
    "export {\n  a,\n} from './estado.ts';",
    "import {\n  b, // um comentário com 'apóstrofo'; e ponto\n  c,\n} from './estado.ts';",
    "import /* é ' ; */ { b } from './estado.ts';",
    "import { b } /* ' */ from './estado.ts';",
    "const x = 1; import { b } from './estado.ts';",
    "import { 'a-b' as b } from './estado.ts';",
    "export { a as 'a-b' } from './estado.ts';",
    "export {\n  a as 'a-b'\n} from './estado.ts';",
    "\uFEFFimport { a } from './estado.ts';",
    "import type { A } from './estado.js';",
    "import { a } from './estado.js';",
    "const a = import('./estado.ts?x=1');",
    "const a = import('./estado.ts?x=/../tipo.ts');",
    "import './estado.ts#x';",
  ];
  for (const text of texts) assert.deepEqual(problems([at('src/tipo.ts', text)], MOCK, []), ['src/tipo.ts importa src/estado.ts: base não pode usar meio'], text);
});

test('módulos, critério 1: um import dentro da regra passa', () => {
  assert.deepEqual(problems([at('src/estado.ts', "import { a } from './tipo.ts';")], MOCK, []), []);
});

test('módulos, critério 1: dois imports na mesma linha saem uma vez por destino', () => {
  assert.deepEqual(problems([at('src/tipo.ts', "import { a } from './estado.ts'; import { b } from './estado.ts';")], MOCK, []), ['src/tipo.ts importa src/estado.ts: base não pode usar meio']);
  assert.deepEqual(problems([at('src/tipo.ts', "import { a } from './estado.ts'; import { b } from './fluxo.ts';")], MOCK, []), [
    'src/tipo.ts importa src/estado.ts: base não pode usar meio',
    'src/tipo.ts importa src/fluxo.ts: base não pode usar topo',
  ]);
});

test('módulos, critério 1: import que está em comentário não conta', () => {
  for (const text of ["// import { a } from './estado.ts';", "/*\n * import { a } from './estado.ts';\n */", '/* import(nome) */']) {
    assert.deepEqual(problems([at('src/tipo.ts', text)], MOCK, []), [], text);
  }
});

test('módulos, critério 1: um comentário por perto não esconde um import de verdade', () => {
  const texts = [
    "// só o tipo; import de valor abriria o programa\nimport type { A } from './estado.ts';",
    "// depois de } export vem o nome\nexport { a } from './estado.ts';",
    "// um; import\n// dois; export\nimport { a } from './estado.ts';",
    "/* um; import de valor\n * dois; import de tipo */ import { a } from './estado.ts';",
    "/*\n * o caminho */ const a = import('./estado.ts');",
    "/*\n// o caminho */ import './estado.ts';",
  ];
  for (const text of texts) assert.deepEqual(problems([at('src/tipo.ts', text)], MOCK, []), ['src/tipo.ts importa src/estado.ts: base não pode usar meio'], text);
  assert.deepEqual(problems([at('src/tipo.ts', '/*\n * o nome */ const a = import(nome);')], MOCK, []), ['src/tipo.ts tem um import() com caminho que não é texto fixo']);
});

test('módulos, critério 1: import() com caminho que não é texto fixo é acusado', () => {
  for (const text of ['const a = import(nome);', 'const a = import(`./${nome}.ts`);', "const a = import('./fl' + nome);", "const a = import(/* o caminho */ './estado.ts');"]) {
    assert.deepEqual(problems([at('src/tipo.ts', text)], MOCK, []), ['src/tipo.ts tem um import() com caminho que não é texto fixo'], text);
  }
  assert.deepEqual(problems([at('app/src/x.ts', 'const a = import(nome);')], MOCK, []), ['app/src/x.ts tem um import() com caminho que não é texto fixo']);
});

test('módulos, critério 1: crase sem ${} e import() com segundo argumento são lidos como import comum', () => {
  for (const text of ["const a = import(`./estado.ts`);", "const a = import('./estado.ts', { with: {} });"]) {
    assert.deepEqual(problems([at('src/tipo.ts', text)], MOCK, []), ['src/tipo.ts importa src/estado.ts: base não pode usar meio'], text);
  }
});

test('módulos, critério 1: o exemplo do ticket, com os módulos de verdade', () => {
  assert.deepEqual(problems([at('src/run/state.ts', "import type { Proof } from '../proof/index.ts';")], MODULES, []), ['src/run/state.ts importa src/proof/index.ts: run não pode usar proof']);
  assert.deepEqual(problems([at('src/proof/proof.ts', "import type { Side } from '../run/index.ts';")], MODULES, []), []);
});

test('módulos, critério 2: outro módulo sem ser pela porta é acusado, em src/ e em app/', () => {
  const found = problems([
    at('src/estado.ts', "import { a } from './base/a.ts';"),
    at('app/src/news.ts', "import type { a } from '../../src/base/a.ts';"),
    at('app/tests/news.ts', "import type { a } from '../../src/base/a.ts';"),
  ], MOCK, []);
  assert.deepEqual(found, [
    'src/estado.ts importa src/base/a.ts: use src/base/index.ts',
    'app/src/news.ts importa src/base/a.ts: use src/base/index.ts',
    'app/tests/news.ts importa src/base/a.ts: use src/base/index.ts',
  ]);
  assert.deepEqual(problems([at('src/estado.ts', "import type { a } from './base/a.js';")], MOCK, []), ['src/estado.ts importa src/base/a.ts: use src/base/index.ts']);
});

test('módulos, critério 2: pela porta, e o vizinho direto, passam', () => {
  assert.deepEqual(problems([
    at('src/estado.ts', "import { a } from './base/index.ts';"),
    at('app/src/news.ts', "import type { a } from '../../src/base/index.ts';"),
    at('src/base/b.ts', "import { a } from './a.ts';"),
    at('src/fluxo.ts', "import type { a } from './base/index.js';"),
  ], MOCK, []), []);
});

test('módulos, critério 2: a própria porta, de dentro da pasta, é acusada', () => {
  assert.deepEqual(problems([at('src/base/b.ts', "import { a } from './index.ts';")], MOCK, []), ['src/base/b.ts importa a porta do próprio módulo: importe o arquivo direto']);
  assert.deepEqual(problems([at('src/base/b.ts', "import type { a } from './index.js';")], MOCK, []), ['src/base/b.ts importa a porta do próprio módulo: importe o arquivo direto']);
});

test('módulos, critério 2: um arquivo direto em src/ pode importar a porta do próprio módulo', () => {
  assert.deepEqual(problems([at('src/tipo.ts', "import { a } from './base/index.ts';")], MOCK, []), []);
});

test('módulos, critério 2: módulo fora da lista dá só a frase do critério 1', () => {
  assert.deepEqual(problems([at('src/base/a.ts', "import { x } from '../nova/x.ts';")], MOCK, []), ['src/base/a.ts importa src/nova/x.ts: base não pode usar nova']);
});

test('módulos, critério 2: uma exceção deixa passar a frase da porta', () => {
  assert.deepEqual(problems([at('src/tipo.ts', "import { a } from './meio/a.ts';")], MOCK, [['src/tipo.ts', 'src/meio/a.ts']]), []);
  assert.deepEqual(problems([at('src/tipo.ts', "import { a } from './meio/a.ts';")], MOCK, []), ['src/tipo.ts importa src/meio/a.ts: base não pode usar meio']);
});

test('módulos, critério 2: a busca lê src/ e app/, e não tests/', () => {
  const files = realSources().map((source) => source.file);
  assert.ok(files.includes('src/run/state.ts') && files.includes('app/src/news.ts'));
  assert.ok(files.every((file) => !file.startsWith('tests/') && !file.includes('node_modules')));
});

test('módulos, critério 3: a exceção que falta é acusada com a frase do critério 1', () => {
  assert.deepEqual(problems([at('src/tipo.ts', "import { a } from './estado.ts';")], MOCK, []), ['src/tipo.ts importa src/estado.ts: base não pode usar meio']);
});

test('módulos, critério 3: a exceção que não acontece mais é acusada', () => {
  assert.deepEqual(problems([], MOCK, [['src/tipo.ts', 'src/estado.ts']]), ['src/tipo.ts não importa mais src/estado.ts: tire a exceção de tests/modules.test.ts']);
});

test('módulos, critério 3: a que falta e a que sobra saem juntas, e a lista certa não tem problema', () => {
  assert.deepEqual(problems([at('src/tipo.ts', "import { a } from './fluxo.ts';")], MOCK, [['src/tipo.ts', 'src/estado.ts']]), [
    'src/tipo.ts importa src/fluxo.ts: base não pode usar topo',
    'src/tipo.ts não importa mais src/estado.ts: tire a exceção de tests/modules.test.ts',
  ]);
  assert.deepEqual(problems([at('src/tipo.ts', "import { a } from './estado.ts';")], MOCK, [['src/tipo.ts', 'src/estado.ts']]), []);
});

test('módulos, critério 3: uma lista com 40 frases longas sai inteira, uma por linha', () => {
  const lines = Array.from({ length: 40 }, (_, i) => `src/tipo${i}.ts importa src/estado${i}.ts: base não pode usar meio, ${'x'.repeat(120)}`);
  assert.throws(() => report(lines), (error) => lines.every((line) => String(error).includes(line)));
});

test('módulos, critério 4: arquivo novo, e pasta nova sem barra no fim, são acusados', () => {
  assert.deepEqual(problems([at('src/novo.ts', 'export const a = 1;')], MOCK, []), ['diga o módulo de src/novo.ts em tests/modules.test.ts']);
  assert.deepEqual(problems([at('src/nova/b.ts', 'export const b = 1;')], MOCK, []), ['diga o módulo de src/nova em tests/modules.test.ts']);
});

test('módulos, critério 4: um import de src/ que o teste não reconhece é acusado, e não pulado', () => {
  assert.deepEqual(problems([at('src/tipo.ts', "import type { A } from './sumiu.ts';")], MOCK, []), ['diga o módulo de src/sumiu.ts em tests/modules.test.ts']);
  assert.deepEqual(problems([at('src/tipo.ts', "import type { A } from './estado';")], MOCK, []), ['diga o módulo de src/estado em tests/modules.test.ts']);
  assert.deepEqual(problems([at('app/src/x.ts', "import type { A } from '../../src/sumiu.ts';")], MOCK, []), ['diga o módulo de src/sumiu.ts em tests/modules.test.ts']);
  assert.deepEqual(problems([at('src/tipo.ts', "import './relay.ts';")], MOCK, []), []);
});

test('módulos, critério 4: pasta nova só com um .sh também é acusada', () => {
  assert.deepEqual(problems([at('src/nova/x.sh', '')], MOCK, []), ['diga o módulo de src/nova em tests/modules.test.ts']);
});

test('módulos, critério 4: um .sh direto em src/ e o arquivo à parte não têm problema', () => {
  assert.deepEqual(problems([at('src/watch.sh', ''), at('src/relay.ts', 'export const a = 1;')], MOCK, []), []);
  assert.ok(realSources().some((source) => source.file === 'src/watch.sh' && source.text === ''));
});

test('módulos, critério 5: um módulo que usa um que vem depois falha, e a lista em ordem passa', () => {
  const late: Module[] = [{ name: 'base', uses: ['meio'], files: [] }, { name: 'meio', uses: [], files: [] }];
  assert.deepEqual(problems([], late, []), ['base não pode usar meio, que vem depois dele']);
  assert.deepEqual(problems([], MOCK, []), []);
});

test('módulos, critério 6: a regra e a exceção nova estão em uma linha de Código do AGENTS.md', () => {
  const agents = fs.readFileSync(path.join(ROOT, 'AGENTS.md'), 'utf8');
  const section = agents.slice(agents.indexOf('## Código'), agents.indexOf('## Testes'));
  assert.ok(section.split('\n').some((line) => line.includes('tests/modules.test.ts') && line.includes('16 dos 70 arquivos') && line.includes('sim do dono do projeto')), 'a regra, o sim e o motivo precisam estar numa linha de ## Código');
});

/** O que fica direto em `src/`: programas abertos pelo caminho, às vezes por algo que começou antes da mudança. */
const DOORS = ['after-crash.ts', 'board-feed.ts', 'bridge.ts', 'cli.ts', 'conductor.ts', 'relay.ts', 'run-feed.ts', 'run-order.ts', 'watch.sh'];

test('módulos, critério 21: src/ tem só as nove portas do programa e as pastas dos módulos', () => {
  const entries = fs.readdirSync(path.join(ROOT, 'src'), { withFileTypes: true });
  assert.deepEqual(entries.filter((entry) => !entry.isDirectory()).map(({ name }) => name).sort(), DOORS);
  assert.deepEqual(entries.filter((entry) => entry.isDirectory()).map(({ name }) => name).sort(), MODULES.map(({ name }) => name).sort());
});

test('módulos, critério 22: cada porta do programa importa só a porta do módulo dela, e relay e bridge não importam nada do motor', () => {
  const calls: Record<string, string[]> = {
    'src/after-crash.ts': ['src/conductor/index.ts'], 'src/board-feed.ts': ['src/board/index.ts'], 'src/bridge.ts': [],
    'src/cli.ts': ['src/terminal/index.ts'], 'src/conductor.ts': ['src/conductor/index.ts'], 'src/relay.ts': [],
    'src/run-feed.ts': ['src/window/index.ts'], 'src/run-order.ts': ['src/window/index.ts'],
  };
  const found = realSources().filter(({ file }) => /^src\/[^/]+\.ts$/.test(file)).map((source) => [source.file, scan(source).targets]);
  assert.deepEqual(Object.fromEntries(found), calls);
});

test('módulos, critério 23: docs/arquivos.md mostra os módulos na ordem, com o que cada um pode usar e os arquivos dele', () => {
  const doc = fs.readFileSync(path.join(ROOT, 'docs/arquivos.md'), 'utf8');
  const rows = [...doc.matchAll(/^\| \[`([\w-]+)`\]\(#[\w-]+\) \| [^|]+ \| ([^|]+) \|$/gm)].map(([, name, uses]) => ({ name, uses: [...uses!.matchAll(/`([\w-]+)`/g)].map((m) => m[1]) }));
  assert.deepEqual(rows, MODULES.map(({ name, uses }) => ({ name, uses })));
  for (const { name } of MODULES) {
    const section = doc.split(`\n## ${name}\n`)[1]?.split('\n## ')[0] ?? '';
    for (const file of fs.readdirSync(path.join(ROOT, 'src', name))) assert.ok(section.includes(`\`src/${name}/${file}\``), `falta src/${name}/${file} na seção ${name}`);
  }
});

test('módulos, critério 6: a decisão AD-010 do STATE.md traz as portas e o arquivo do teste', () => {
  const state = fs.readFileSync(path.join(ROOT, '.specs/STATE.md'), 'utf8');
  const rows = state.split('\n').filter((line) => line.startsWith('| AD-010 |'));
  assert.equal(rows.length, 1, 'a decisão AD-010 precisa ter uma linha só');
  for (const text of ['src/cli.ts', 'src/conductor.ts', 'src/after-crash.ts', 'src/board-feed.ts', 'src/run-feed.ts', 'src/run-order.ts', 'src/relay.ts', 'src/watch.sh', 'src/<módulo>/index.ts', 'tests/modules.test.ts', '2026-12-30']) {
    assert.ok(rows[0]!.includes(text), `a linha AD-010 precisa trazer ${text}`);
  }
});

test('módulos, critério 15: só src/system/paths.ts procura a pasta pessoal, a pasta do motor e o programa do Node', () => {
  const paths = realSources().find((source) => source.file === 'src/system/paths.ts')!;
  // A busca precisa achar os três textos num arquivo de mentira, ou não prova nada.
  assert.deepEqual(strayPaths([at('src/outro.ts', paths.text)]), MACHINE_PATHS.map((machine) => `src/outro.ts usa ${machine}: o caminho sai de src/system/paths.ts`));
  report(strayPaths(realSources()));
});

test('módulos, critério 15: cada um dos três textos é acusado fora de src/system/paths.ts, e um comentário não', () => {
  const machine = (text: string) => `src/tipo.ts usa ${text}: o caminho sai de src/system/paths.ts`;
  assert.deepEqual(strayPaths([at('src/tipo.ts', 'const a = import.meta.dirname;')]), [machine('import.meta.dirname')]);
  assert.deepEqual(strayPaths([at('src/tipo.ts', 'const a = process.execPath;')]), [machine('process.execPath')]);
  assert.deepEqual(strayPaths([at('src/tipo.ts', 'const a = os.homedir();')]), [machine('homedir')]);
  assert.deepEqual(strayPaths([at('src/tipo.ts', 'const a = os.homedir();\nconst b = os.homedir();')]), [machine('homedir')]);
  assert.deepEqual(strayPaths([at('src/tipo.ts', 'const a = os.homedir();\nconst b = process.execPath;')]), [machine('process.execPath'), machine('homedir')]);
  assert.deepEqual(strayPaths([at('src/tipo.ts', '// homedir\n/* homedir */\n/*\n * homedir\n */')]), []);
  assert.deepEqual(strayPaths([at('src/tipo.ts', 'const a = 1; // homedir')]), [machine('homedir')]);
  assert.deepEqual(strayPaths([at('src/system/paths.ts', 'const a = [import.meta.dirname, process.execPath, homedir];')]), []);
  assert.deepEqual(strayPaths([at('src/base/a.ts', 'const a = os.homedir();')]), ['src/base/a.ts usa homedir: o caminho sai de src/system/paths.ts']);
  assert.deepEqual(strayPaths([at('app/src/x.ts', 'const a = os.homedir();')]), []);
});

test('módulos, critério 14: só o módulo system chama os programas do sistema operacional', () => {
  // A busca precisa achar os textos num arquivo de mentira, ou não prova nada.
  const sample = ['src/system/lock.ts', 'src/system/notify.ts', 'src/system/process.ts', 'src/system/launch.ts'].map((file) => realSources().find((source) => source.file === file)!.text).join('\n');
  assert.deepEqual(straySystem([at('src/outro.ts', sample)]), [
    ...SYSTEM_TEXTS.map((system) => `src/outro.ts usa ${system}: o que é do sistema operacional fica no módulo system`),
    'src/outro.ts abre um sh: o que é do sistema operacional fica no módulo system',
  ]);
  report(straySystem(realSources()));
});

test('módulos, critério 14: cada texto do sistema é acusado fora de system, e um comentário não', () => {
  const sysMsg = (file: string, system: string) => `${file} usa ${system}: o que é do sistema operacional fica no módulo system`;
  const shMsg = (file: string) => `${file} abre um sh: o que é do sistema operacional fica no módulo system`;
  const times = (text: string) => straySystem([at('src/run/times.ts', text)]);
  const CODE_LINES: [string, string][] = [
    ["const a = 'bwrap';", "'bwrap'"],
    ["const a = 'flock';", "'flock'"],
    ["const a = 'notify-send';", "'notify-send'"],
    ['process.kill(1);', 'process.kill'],
    ["const a = '/proc/self';", '/proc/'],
  ];
  for (const [line, system] of CODE_LINES) assert.deepEqual(times(line), [sysMsg('src/run/times.ts', system)], line);
  assert.deepEqual(times("const a = 'bwrap';\nconst b = 'bwrap';"), [sysMsg('src/run/times.ts', "'bwrap'")]);
  assert.deepEqual(times("const a = 1; // 'bwrap'"), [sysMsg('src/run/times.ts', "'bwrap'")]);
  assert.deepEqual(straySystem([at('src/relay.ts', "const a = 'bwrap';")]), [sysMsg('src/relay.ts', "'bwrap'")]);
  for (const call of ["spawn('sh', []);", "spawnSync('sh', []);", "execFile('sh', []);", "execFileSync('sh', []);"]) {
    assert.deepEqual(times(call), [shMsg('src/run/times.ts')], call);
  }
  assert.deepEqual(times("spawnSync(\n  'sh', ['-c', 'true']);"), [shMsg('src/run/times.ts')]);
  assert.deepEqual(times("const a = 1; // spawn('sh', [])"), [shMsg('src/run/times.ts')]);
  // Uma linha só de comentário, começada por `//`, `/*` ou ` * `, não conta.
  assert.deepEqual(times("// 'bwrap'\n/* 'flock' */\n * 'notify-send'\n// process.kill\n/* /proc/ */\n// spawn('sh', [])\n/* spawn('sh', []) */\n * spawn('sh', [])"), []);
  // O mesmo código, no módulo system e fora do motor, não é acusado.
  const all = [...CODE_LINES.map(([line]) => line), "spawn('sh', []);", "spawnSync(\n  'sh', ['-c', 'true']);", "const a = 1; // spawn('sh', [])"].join('\n');
  for (const file of ['src/system/runner.ts', 'src/system/lock.ts', 'app/src/x.ts']) assert.deepEqual(straySystem([at(file, all)]), [], file);
  // `sh` como item de uma lista, ou depois de uma vírgula, não é o primeiro argumento.
  assert.deepEqual(times("const a = ['sh', '-c', 'x'];\nspawnSync(program, ['sh', '-c', 'x']);\nrunInBox(box, ['sh', '-c', 'x']);"), []);
});

test('módulos, critério 16: só o módulo agent traz o nome do Claude', () => {
  // A busca precisa achar o nome num arquivo de mentira, ou não prova nada. O de verdade é o da caixa, que não usa `src/agent/claude.ts`.
  const box = realSources().find((source) => source.file === 'src/agent/claude-box.ts')!;
  assert.deepEqual(strayVendor([at('src/outro.ts', box.text)]), ['src/outro.ts usa claude: o programa do agente fica no módulo agent']);
  report(strayVendor(realSources()));
});

test('módulos, critério 16: o nome do Claude é acusado fora de agent, e cada exceção não', () => {
  const msg = 'src/run/times.ts usa claude: o programa do agente fica no módulo agent';
  const times = (text: string) => strayVendor([at('src/run/times.ts', text)]);
  const FLAGGED = [
    "export const QUEM = 'Claude Code';",
    "const a = 'claude';",
    "const a = 'CLAUDE_CONFIG_DIR';",
    'runClaude();',
    "import { runClaude } from './base.ts';",
    "import { a } from './claude.ts'; const b = 'claude';",
    "const a = ['claude.json', 'claude'];",
    "const a = 'troque em claude.json';",
    "const a = '/x/.claude';",
    "const a = '.claude-box';",
    'const a = /claude.md/;',
    'const a = 1; // claude',
  ];
  for (const line of FLAGGED) assert.deepEqual(times(line), [msg], line);
  // Duas linhas de código com o nome no mesmo arquivo dão uma frase só.
  assert.deepEqual(times("const a = 'claude';\nconst b = 'claude';"), [msg]);
  // Dois arquivos dão duas frases, e `src/relay.ts`, sem módulo, também é acusado.
  assert.deepEqual(strayVendor([at('src/run/times.ts', "const a = 'claude';"), at('src/relay.ts', "const a = 'claude';")]), [msg, 'src/relay.ts usa claude: o programa do agente fica no módulo agent']);
  assert.deepEqual(strayVendor([at('src/relay.ts', "const a = 'claude';")]), ['src/relay.ts usa claude: o programa do agente fica no módulo agent']);
  const EXEMPT = [
    "const a = 'claude.json';",
    "const a = 'claude.md';",
    "const a = '.claude';",
    'const a = "claude.md";',
    'const a = /claude\\.md/i;',
    "import { a } from './claude.ts';",
    "import type { A } from './claude.ts';",
    "export { a } from './claude-box.ts';",
    "import './claude.ts';",
    "const a = import('./claude.ts');",
    "import {\n  a,\n} from './claude.ts';",
    '// Claude Code',
    '/* claude */',
    '/** Claude */',
    '/*\n * claude\n */',
  ];
  for (const text of EXEMPT) assert.deepEqual(times(text), [], text);
  // Um nome em código, fora de `src/`, ou no módulo agent, não é acusado.
  assert.deepEqual(strayVendor([at('src/agent/claude.ts', "const a = 'claude';"), at('src/agent/x.ts', "const a = 'claude';"), at('app/src/x.ts', "const a = 'claude';")]), []);
});
