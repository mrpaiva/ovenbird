import { spawnSync, type StdioOptions } from 'node:child_process';
import fs from 'node:fs';
import { contains, tipOf } from './branch.ts';
import { shortName } from './delivery.ts';
import { shortId } from './text.ts';
import { oneLine, Refused, shellWord } from './errors.ts';
import type { Project } from './flow.ts';
import type { EventBody } from './journal.ts';
import { type Delivery, reviewState, type RunState } from './state.ts';
import type { RunDir } from './store.ts';
import { git } from './worktree.ts';

/** O GitHub aceita 65536 no corpo de um PR. */
const MAX_BODY = 65_000;

/** Um repositório do GitHub que é remoto do projeto, e o endereço para onde o envio vai. */
type Remote = { name: string; slug: string; url: string };
type Published = EventBody & { type: 'published' };

/** O `<dono/repositório>` de um endereço do GitHub. Nada, para qualquer outro lugar. */
export function toSlug(url: string): string | undefined {
  const [, slug] = /^(?:(?:https?|ssh|git):\/\/(?:[^@/]*@)?(?:www\.|ssh\.)?github\.com(?::\d+)?\/|(?:[^@/:]+@)?github\.com(?:-[\w.-]+)?:\/?)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url.trim()) ?? [];
  return slug;
}

/** Os remotos do projeto que ficam no GitHub, um por repositório. */
function listRemotes(repository: string): Remote[] {
  const lines = (args: string[]): string[] => git(args, { cwd: repository, ok: [0, 1] }).split('\n').filter((line) => line !== '');
  const found = new Map<string, Remote>();
  for (const name of lines(['remote'])) {
    const own = lines(['config', '--get-all', `remote.${name}.pushurl`]);
    const written = own.length > 0 ? own : lines(['config', '--get-all', `remote.${name}.url`]);
    // Um atalho da pessoa, como `gh:dono/loja`, só mostra o lugar depois de trocado.
    const real = lines(['remote', 'get-url', '--push', '--all', name]);
    written.forEach((url, i) => {
      const slug = toSlug(url) ?? toSlug(real[i] ?? '');
      if (slug !== undefined && !found.has(slug.toLowerCase())) found.set(slug.toLowerCase(), { name, slug, url });
    });
  }
  return [...found.values()];
}

/** O repositório do GitHub por trás do `origin`, de onde a pessoa busca. */
export function originSlug(repository: string): string | undefined {
  const url = (args: string[]): string => git(args, { cwd: repository, ok: [0, 1, 2] }).split('\n')[0]!;
  return toSlug(url(['config', '--get', 'remote.origin.url'])) ?? toSlug(url(['ls-remote', '--get-url', 'origin']));
}

/** Aqui o git e o `gh` são os da pessoa, com o login, os ganchos e a configuração dela. */
export function personal(program: string, args: string[], cwd: string, stdio: StdioOptions = ['ignore', 'pipe', 'pipe']): { status: number | null; out: string; err: string; missing: boolean } {
  // Chamado de dentro de um gancho do git, estas variáveis apontariam para outro repositório.
  const { GIT_DIR: _, GIT_WORK_TREE: __, GIT_INDEX_FILE: ___, ...env } = process.env;
  const { status, stdout, stderr, error } = spawnSync(program, args, { cwd, env: { ...env, GH_PROMPT_DISABLED: '1', GH_HOST: 'github.com' }, encoding: 'utf8', stdio, maxBuffer: 2 ** 26 });
  return { status, out: stdout ?? '', err: stderr ?? '', missing: (error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT' };
}

export type Shipment = { run: RunDir; project: Project; state: RunState; delivery: Delivery };

/** O que impede de publicar uma execução, qualquer que seja o destino. */
export function checkDelivered(run: RunDir, state: RunState): Delivery {
  const { delivery } = state;
  if (state.status !== 'delivered') throw new Refused(`só dá para publicar uma entrega; a execução ${run.id} está ${state.status}`);
  if (delivery === undefined) throw new Refused(`a execução ${run.id} não criou uma branch: o fluxo dela não tem um passo com deliver; a mudança está em ${run.changes}`);
  return delivery;
}

/** O arquivo que vai no corpo do PR. Se ele sumiu, o outro nunca entra no lugar: o da pessoa tem o que o PR não leva. */
function bodyOf({ run, delivery }: Shipment): string {
  return delivery.pull_text === undefined ? run.delivery : run.pull;
}

/** O que só importa se ainda vai sair daqui: a pessoa não a recusou, a branch como foi criada, e o texto dela. */
function checkIntact(shipment: Shipment): void {
  const { run, state, project: { repository }, delivery: { branch, commit } } = shipment;
  if (reviewState(state.review) === 'refused') throw new Refused(`você recusou esta entrega; se foi um engano, retire a recusa com ovenbird review ${run.id} engano`);
  const tip = tipOf(repository, `refs/heads/${branch}`);
  if (tip === undefined) throw new Refused(`a branch ${branch} não existe mais em ${repository}; para criar de novo: git -C ${shellWord(repository)} branch ${branch} ${shortId(commit)}`);
  if (tip !== commit) throw new Refused(`a branch ${branch} já não é a que foi provada: ela está em ${shortId(tip)}, e a entrega é ${shortId(commit)}; envie você mesmo, ou volte a branch para a entrega`);
  const body = bodyOf(shipment);
  const text = fs.existsSync(body) ? fs.readFileSync(body, 'utf8') : undefined;
  if (text === undefined) throw new Refused(`o texto ${body === run.pull ? 'do PR' : 'da entrega'} sumiu: ${body}`);
  if (text.length > MAX_BODY) throw new Refused(`o texto passa do que o GitHub aceita; encurte ${body} e repita`);
}

/** O assunto do commit, que é o do ticket aprovado. */
function readTitle({ repository }: Project, { commit }: Delivery): string {
  const raw = git(['cat-file', 'commit', commit], { cwd: repository });
  return raw.slice(raw.indexOf('\n\n') + 2).split('\n')[0]!;
}

function isPublic(slug: string, cwd: string): boolean {
  const { status, out } = personal('gh', ['repo', 'view', slug, '--json', 'visibility', '--jq', '.visibility'], cwd);
  return status === 0 && out.trim().toUpperCase() === 'PUBLIC';
}

/** Para onde dá para publicar, com o comando inteiro de cada lugar. Não envia nada. */
export function destinations(shipment: Shipment, into: string | undefined): string[] {
  const { run, project: { repository }, delivery } = shipment;
  checkIntact(shipment);
  const remotes = listRemotes(repository);
  if (remotes.length === 0) return [`nenhum remoto de ${repository} é do GitHub; para acrescentar um: git -C ${shellWord(repository)} remote add origin https://github.com/<dono>/<repositório>.git`];
  const target = into === undefined ? (delivery.from === undefined ? ' --into <branch>' : '') : ` --into ${shellWord(into)}`;
  return remotes.flatMap(({ slug }) => [`para abrir o PR em ${slug}: ovenbird publish ${run.id} ${slug}${target}`, ...(isPublic(slug, repository) ? ['aviso: o repositório é público'] : [])]);
}

/**
 * Envia só a branch, só para um repositório, e abre o PR. Repetido, continua de onde parou. Quem chama tem a trava.
 * `opened` diz que o PR nasceu nesta chamada; um que já existia pode estar fechado.
 */
export function publish(shipment: Shipment, wanted: string, into: string | undefined, say: (line: string) => void): { event: Published; opened: boolean } {
  const { run, project: { repository }, delivery } = shipment;
  const remotes = listRemotes(repository);
  const remote = remotes.find(({ slug }) => slug.toLowerCase() === wanted.toLowerCase());
  if (remote === undefined) {
    throw new Refused(`${oneLine(wanted)} não é um remoto de ${repository} no GitHub`, `os que são: ${remotes.map(({ slug }) => slug).join(', ') || 'nenhum'}`);
  }
  const { slug, url } = remote;
  const gh = (args: string[]): ReturnType<typeof personal> => personal('gh', args, repository);
  const login = gh(['auth', 'status', '--hostname', 'github.com']);
  if (login.missing) throw new Refused('falta o gh, o programa do GitHub que abre o PR; instale por https://cli.github.com');
  if (login.status !== 0) throw new Refused('o gh ainda não entrou no GitHub; entre com: gh auth login');

  // Antes de tudo: com o PR aberto, o que aconteceu depois com a branch daqui não importa.
  const open = findPull(gh, slug, delivery.branch);
  if (open !== undefined) return { event: { type: 'published', repository: slug, into: open.into, url: open.url }, opened: false };
  checkIntact(shipment);
  const target = into ?? targetOf(repository, delivery);
  if (target === undefined) throw new Refused(`a execução não partiu de uma branch; diga para onde vai o PR com --into <branch>`);

  const listed = personal('git', ['ls-remote', url, `refs/heads/${target}`, `refs/heads/${delivery.branch}`], repository);
  if (listed.status !== 0) throw new Refused(`não consegui ler ${slug}: ${oneLine(listed.err)}`);
  const heads = new Map(listed.out.split('\n').filter((line) => line !== '').map((line) => line.split('\t').reverse() as [string, string]));
  const tip = heads.get(`refs/heads/${target}`);
  if (tip === undefined) throw new Refused(`a branch ${oneLine(target)} não existe em ${slug}; escolha outra com --into`);
  checkContains(repository, remote, target, tip, delivery.base);
  const sent = heads.get(`refs/heads/${delivery.branch}`);
  if (sent !== undefined && sent !== delivery.commit) {
    throw new Refused(`a branch ${delivery.branch} já existe em ${slug} com outro commit (${shortId(sent)}), e nada foi enviado; apague a de lá, se ela não serve, e repita`);
  }
  if (isPublic(slug, repository)) say('aviso: o repositório é público');
  if (sent === undefined) send(repository, url, slug, delivery);

  const made = gh(['pr', 'create', '--repo', slug, '--head', delivery.branch, '--base', target, '--title', readTitle(shipment.project, delivery), '--body-file', bodyOf(shipment)]);
  const address = /https:\/\/github\.com\/\S+\/pull\/\d+/.exec(made.out)?.[0] ?? findPull(gh, slug, delivery.branch)?.url;
  if (address === undefined) {
    throw new Refused(`a branch foi enviada a ${slug}, mas o PR não abriu: ${oneLine(made.err) || `o gh saiu com ${made.status}`}`, `para tentar de novo: ovenbird publish ${run.id} ${slug}${into === undefined ? '' : ` --into ${shellWord(into)}`}`);
  }
  return { event: { type: 'published', repository: slug, into: target, url: address }, opened: made.status === 0 };
}

/** O PR mais novo desta branch naquele repositório, aberto ou fechado. O de uma cópia de outra pessoa, com o mesmo nome, não conta. */
function findPull(gh: (args: string[]) => ReturnType<typeof personal>, slug: string, branch: string): { url: string; into: string } | undefined {
  const { status, out, err } = gh(['pr', 'list', '--repo', slug, '--head', branch, '--state', 'all', '--json', 'url,baseRefName,isCrossRepository']);
  if (status !== 0) throw new Refused(`não consegui ver os PRs de ${slug}: ${oneLine(err)}`);
  const pulls = JSON.parse(out) as { url: string; baseRefName: string; isCrossRepository: boolean }[];
  const own = pulls.find(({ isCrossRepository }) => !isCrossRepository);
  return own === undefined ? undefined : { url: own.url, into: own.baseRefName };
}

/** A branch de mesmo nome da de partida: `upstream/main` vira `main`. */
export function targetOf(repository: string, { from }: Delivery): string | undefined {
  if (from === undefined) return undefined;
  if (from.startsWith('refs/heads/')) return shortName(from);
  const name = shortName(from);
  const remote = git(['remote'], { cwd: repository }).split('\n').filter((item) => item !== '' && name.startsWith(`${item}/`)).sort((a, b) => b.length - a.length)[0];
  return remote === undefined ? name.replace(/^[^/]*\//, '') : name.slice(remote.length + 1);
}

/** Se a base da entrega não está lá, o PR levaria junto o trabalho que a pessoa ainda não enviou. */
function checkContains(repository: string, { name, slug }: Remote, target: string, tip: string, base: string): void {
  if (tipOf(repository, tip) === undefined) {
    if (tip === base) return;
    throw new Refused(`não dá para saber o que o PR levaria: a ${oneLine(target)} de ${slug} tem commits que não estão aqui; atualize antes com: git -C ${shellWord(repository)} fetch ${shellWord(name)}`);
  }
  if (contains(repository, tip, base)) return;
  const extra = Number(git(['rev-list', '--count', `${tip}..${base}`], { cwd: repository }));
  throw new Refused(`o PR levaria também ${extra} ${extra === 1 ? 'commit que não é' : 'commits que não são'} desta entrega: a ${oneLine(target)} de ${slug} não tem a base dela; envie a sua ${oneLine(target)} antes, ou escolha outra com --into`);
}

/** Um commit, uma branch, um endereço. Nunca força, e não leva etiqueta nem submódulo. O que o gancho da pessoa disser aparece na tela. */
function send(repository: string, url: string, slug: string, { branch, commit }: Delivery): void {
  const { status } = personal('git', ['push', '--no-follow-tags', '--no-recurse-submodules', url, `${commit}:refs/heads/${branch}`], repository, ['inherit', 2, 2]);
  if (status !== 0) throw new Refused(`o git não enviou a branch a ${slug}; o motivo está acima, e nenhum PR foi aberto`);
}
