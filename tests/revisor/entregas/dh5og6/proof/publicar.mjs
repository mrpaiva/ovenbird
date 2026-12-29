// Uma entrega escrita à mão, um GitHub numa pasta e o `ovenbird publish` de verdade. Quem grava a resposta é cada caso.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const RUN = 'abc123';
export const SLUG = 'dono/loja';
export const BRANCH = `fix/frete-gratis-${RUN}`;
const DEADLINE_MS = 40_000;
const PROJECT = path.join(import.meta.dirname, '..');
const TITLE = 'Free shipping from R$ 100';

const TICKET = `# Compra de exatamente R$ 100 paga frete

**Kind**: defect

## Problem

Quem compra exatamente R$ 100 ainda paga R$ 15.

## Criteria

### S1: Frete grátis a partir de R$ 100 (P1)

**Acceptance Criteria**

1. WHEN a compra é de R$ 100 ou mais THEN the system SHALL cobrar frete \`0\`

## Cases

### case-1

- criterion: 1
- level: api
- action: chamar \`frete(100)\`
- expected: devolve \`0\`
- uses: none
- old_code: fails

## Delivery

- title: ${TITLE}
- changes: An order of exactly R$ 100 no longer pays for shipping.
- check: see that \`frete(100)\` returns \`0\`.
- branch: fix/frete-gratis
`;

const PULL = `## What changed\n\nAn order of exactly R$ 100 no longer pays for shipping.\n`;

const agent = (role, next, extra = {}) => ({ kind: 'agent', role, next, ...extra });
const person = (question, next, extra = {}) => ({ kind: 'person', question, next, ...extra });
/** O fluxo de `examples/entrega`, sem as voltas que esta execução não deu. */
const FLOW = {
  version: 1, flow: 'com-entrega', start: 'approve',
  steps: {
    approve: person('Aprova o ticket e o roteiro?', { approved: 'write_proof', change_ticket: 'approve', cancel: 'cancelled' }, { approves: 'ticket' }),
    write_proof: agent('tester', { proof_ready: 'prove_old', product_question: 'ask', exhausted: 'ask' }, { max_visits: 2 }),
    prove_old: { kind: 'script', prove: 'old', next: { ready: 'plan', ready_changed: 'prove', not_reproduced: 'ask', broken_proof: 'write_proof', environment: 'ask' } },
    plan: agent('planner', { planned: 'implement', product_question: 'ask', exhausted: 'ask' }, { max_visits: 3 }),
    implement: agent('implementer', { done: 'prove', contradiction: 'ask', blocked: 'plan', no_change: 'prove', exhausted: 'ask' }, { max_visits: 3 }),
    prove: { kind: 'script', prove: 'new', max_same_failure: 2, next: { passed: 'review', failed: 'plan', repeated: 'ask', inconclusive: 'ask', environment: 'ask' } },
    review: agent('reviewer', { clean: 'deliver', skipped: 'deliver', defect: 'plan', repeated: 'ask' }, { max_same_failure: 2 }),
    ask: person('Como seguir?', { continue: 'plan', redo_proof: 'write_proof', change_ticket: 'approve', cancel: 'cancelled' }),
    deliver: { kind: 'script', deliver: 'branch', next: { done: 'delivered', base_changed: 'prove_old', conflict: 'ask_base' } },
    ask_base: person('A base mudou. Entrega na base em que a prova rodou?', { as_is: 'deliver', cancel: 'cancelled' }, { accepts: 'old_base' }),
  },
};

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

function writeFile(file, text, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  if (mode !== undefined) fs.chmodSync(file, mode);
}

/** Um gancho do git que escreve estas linhas e sai com `code`. */
function writeHook(file, lines, code = 0) {
  const quoted = lines.map((line) => `echo '${line.replaceAll("'", `'\\''`)}'`);
  writeFile(file, `#!/bin/sh\n${quoted.join('\n')}\nexit ${code}\n`, 0o755);
}

/** O convite, como o GitHub o escreve. O git põe o `remote:`. */
const invitation = (slug) => ['', `Create a pull request for '${BRANCH}' on GitHub by visiting:`, `     https://github.com/${slug}/pull/new/${BRANCH}`, ''];

/**
 * Monta tudo numa pasta pessoal temporária, publica e devolve o que apareceu.
 * - `invited`: o dono e o repositório, como o GitHub os escreve no convite
 * - `more`: o que o GitHub diz depois do convite
 * - `prePush`: o que o gancho da pessoa diz
 * - `refusal`: o que o GitHub diz ao recusar a branch
 * - `sent`: a branch já está no GitHub
 * - `pulls`: os números dos PRs que ela já tem
 * - `broken`: o `gh` falha ao criar o PR
 * - `apart`: a saída normal vai para um arquivo só dela, `out`; sem isto, as duas vão juntas, em `out`
 */
export async function publish({ invited = SLUG, more = [], prePush, refusal, sent = false, pulls = [], broken = false, apart = false } = {}) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'publish-')));
  try {
    const at = (...parts) => path.join(home, ...parts);
    // Só o que é preciso: uma variável `GIT_*` de fora apontaria para outro lugar.
    const env = { HOME: home, PATH: `${at('bin')}:${process.env.PATH}`, LANG: 'C.UTF-8', GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0' };
    const repo = at('loja');
    const github = at('github', `${SLUG}.git`);
    const git = (...args) => execFileSync('git', ['-C', repo, ...args], { env, encoding: 'utf8', timeout: 20_000 }).trim();

    writeFile(at('.gitconfig'), `[user]\n\tname = Ana\n\temail = ana@example.com\n[init]\n\tdefaultBranch = main\n[url "${at('github')}/"]\n\tinsteadOf = https://github.com/\n`);
    writeFile(at('bin/gh'), fs.readFileSync(path.join(PROJECT, 'tests/fake-gh.mjs')), 0o755);
    const url = (number) => `https://github.com/${SLUG}/pull/${number}`;
    writeFile(at('gh.json'), JSON.stringify({
      login: true, broken, repos: { [SLUG]: 'PRIVATE' }, calls: [],
      pulls: pulls.map((number) => ({ repo: SLUG, head: BRANCH, baseRefName: 'main', title: TITLE, body: PULL, url: url(number), isCrossRepository: false })),
    }));

    // O projeto da pessoa, com a branch da entrega, e o GitHub só com a `main`.
    writeFile(at('loja/src/frete.js'), 'export const frete = (total) => (total > 100 ? 0 : 15);\n');
    git('init', '-q');
    git('add', '.');
    git('commit', '-q', '-m', 'loja');
    const base = git('rev-parse', 'HEAD');
    fs.mkdirSync(path.dirname(github), { recursive: true });
    git('clone', '-q', '--bare', repo, github);
    git('remote', 'add', 'origin', `https://github.com/${SLUG}.git`);
    git('switch', '-q', '-c', BRANCH);
    writeFile(at('loja/src/frete.js'), 'export const frete = (total) => (total >= 100 ? 0 : 15);\n');
    git('commit', '-q', '-a', '-m', TITLE);
    const commit = git('rev-parse', 'HEAD');
    const tree = git('rev-parse', 'HEAD^{tree}');
    git('switch', '-q', 'main');
    if (sent) git('push', '-q', 'origin', BRANCH);

    writeHook(path.join(github, 'hooks/post-receive'), [...invitation(invited), ...more]);
    if (refusal !== undefined) writeHook(path.join(github, 'hooks/pre-receive'), [refusal], 1);
    if (prePush !== undefined) writeHook(path.join(repo, '.git/hooks/pre-push'), [prePush]);

    writeRun(at('.local/state/ovenbird/runs', RUN), { repo, base, commit, tree });

    const files = { out: at('out.txt'), err: at('err.txt') };
    const code = await runPublish(env, home, files, apart);
    const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
    const [out, err] = [read(files.out), read(files.err)];
    console.log(`${out}${apart ? `--- saída de erro\n${err}` : ''}--- saída ${code}`);
    return { code, lines: toLines(out) };
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

/** A pasta de uma execução já entregue, como o condutor a teria deixado. */
function writeRun(dir, { repo, base, commit, tree }) {
  writeFile(path.join(dir, 'ticket.md'), TICKET);
  writeFile(path.join(dir, 'flow/flow.json'), JSON.stringify(FLOW));
  writeFile(path.join(dir, 'project.json'), JSON.stringify({ version: 1, name: 'loja', repository: repo, flow: 'flow.json', runtime: 'claude.json', protected: [], checks: [], review: true }));
  writeFile(path.join(dir, 'entrega.md'), `# ${TITLE}\n`);
  writeFile(path.join(dir, 'pr.md'), PULL);
  writeFile(path.join(dir, 'lock'), '');
  fs.mkdirSync(path.join(dir, 'logs'), { recursive: true });

  const step = (name, verdict, data = {}) => [
    { type: 'step_started', step: name, visit: 1, interrupted: false, tree },
    { type: 'step_finished', step: name, verdict, summary: '', data },
  ];
  const seen = (outcome, observed) => ({ case: 'case-1', outcome, expected: '0', observed, ...(outcome === 'failed' ? { why: 'different' } : {}) });
  const events = [
    { type: 'run_created', project: 'loja', flow: 'com-entrega', base, from: 'refs/heads/main', ticket: { version: 1, sha256: sha256(TICKET), found: {}, source: path.join(repo, '../ticket.md') } },
    { type: 'asked', step: 'approve', question: FLOW.steps.approve.question, options: ['approved', 'change_ticket', 'cancel'] },
    { type: 'answered', step: 'approve', verdict: 'approved', text: '' },
    ...step('write_proof', 'proof_ready', { proof: { number: 1, cases: [{ case: 'case-1', command: ['node', '.ovenbird/case-1.mjs'], expected: '0' }], files: {} } }),
    ...step('prove_old', 'ready', { side: 'old', proof: 1, cases: [seen('failed', '15')] }),
    ...step('plan', 'planned', { plan: { revision: 1, reason: '', files: ['src/frete.js'], steps: ['trocar a comparação'], avoid: [], reuse: { project: 'nada', platform: 'nada', dependencies: 'nada' } } }),
    ...step('implement', 'done', { changed: true }),
    ...step('prove', 'passed', { side: 'new', proof: 1, cases: [seen('passed', '0')], checks: [] }),
    ...step('review', 'clean', { review: { number: 1, findings: [], notes: [], guards: [] } }),
    { type: 'step_started', step: 'deliver', visit: 1, interrupted: false },
    { type: 'branching', step: 'deliver', branch: BRANCH, commit, base },
    { type: 'step_finished', step: 'deliver', verdict: 'done', summary: '', data: { delivery: { branch: BRANCH, commit, base, from: 'refs/heads/main', attention: [], pull_text: sha256(PULL) } } },
    { type: 'ended', state: 'delivered', changes: 'saved' },
  ];
  // Há uma hora: o `publish` recusa uma execução que mudou depois de ele ser chamado.
  const start = Date.now() - 3_600_000;
  writeFile(path.join(dir, 'events.jsonl'), events.map((event, i) => `${JSON.stringify({ v: 1, seq: i + 1, at: new Date(start + i * 1000).toISOString(), ...event })}\n`).join(''));
}

/** Chama o comando e devolve o código de saída. No fim do prazo, encerra ele e tudo o que ele abriu. */
function runPublish(env, cwd, files, apart) {
  const out = fs.openSync(files.out, 'a');
  const err = apart ? fs.openSync(files.err, 'a') : out;
  const child = spawn(process.execPath, [path.join(PROJECT, 'src/cli.ts'), 'publish', RUN, SLUG], { cwd, env, stdio: ['ignore', out, err], detached: true });
  const stop = () => {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      // Já terminou.
    }
  };
  const timer = setTimeout(stop, DEADLINE_MS);
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code, signal) => resolve(code ?? signal));
  }).finally(() => {
    clearTimeout(timer);
    stop();
    for (const fd of new Set([out, err])) fs.closeSync(fd);
  });
}

/** Espaços repetidos contam como um, e os do fim da linha não contam. */
function toLines(text) {
  const lines = text.split('\n').map((line) => line.replace(/\s+/g, ' ').trimEnd());
  while (lines.at(-1) === '') lines.pop();
  return lines;
}

/** Quantas linhas têm o aviso. */
export const countNotices = (lines) => lines.filter((line) => line.includes('já foi aberto') || line.includes('ignore o convite')).length;

export const record = (...lines) => fs.writeFileSync('/out/observed', `${lines.join('\n')}\n`);
