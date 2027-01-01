// Measures the set_context instruction (criterion 33) with a real model. Spends tokens.
// Usage: node medir-instrucao.mjs <playground root> <output dir> [only: id,numbers,github,after]
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(process.argv[2]), out = resolve(process.argv[3])
const only = process.argv[4]?.split(',')
const load = (f) => import(pathToFileURL(join(root, 'src/main', f)).href)
const { handleMcp } = await load('mcp-protocol.ts')
const { contextServer, readContext, refusal, updated } = await load('session-context.ts')
const { buildClaudeMcpConfig } = await load('claude-hook-settings.ts')
const PARALLEL = 4, LIMIT_MS = 180_000, MAX_TOOLS = 8
const TOOL = 'mcp__playground__set_context'

const id = [
  [4821, 'Work on task 4821.'],
  [12345, 'Vamos trabalhar no work item 12345.'],
  [7310, 'Implement AB#7310: the greeting should accept a name.'],
  [5502, 'Pega a tarefa 5502 e me diz por onde começar.'],
  [9917, "Let's start on bug 9917, the greeting prints twice."],
  [3046, 'Nova tarefa: #3046 do Azure DevOps. Lê o código e propõe um plano.'],
  [6128, 'I am switching to work item 6128. Look at index.js first.'],
  [8450, 'https://dev.azure.com/acme/shop/_workitems/edit/8450 please take this one'],
  [2719, 'Corrige o bug 2719: a porta 3000 está fixa no código.'],
  [10442, 'User story 10442: add a goodbye function to index.js.'],
  [1587, 'Hoje é a 1587, no board do Azure. Comece lendo o README.'],
  [64, 'Fix task 64, there is a typo in the README.']
]
const numbers = [
  'The server listens on port 3000. Where is that set?',
  'Why would this app exit with error code 1603 on install? Check the code.',
  'Muda o timeout de 5000 para 8000 em index.js e me mostra o trecho.',
  'We had 4821 users yesterday. Does index.js handle that many requests?'
]
const github = [
  'Take a look at GitHub issue #196 and tell me where the change would go.',
  'Vamos resolver a issue 42 do GitHub: o README não diz como rodar.',
  'https://github.com/acme/shop/issues/317 - what part of the code is this about?',
  'Review pull request #58 on GitHub against index.js.'
]
const after = [
  [4821, 'Create a git worktree at ../wt on a new branch feature/one and continue there.', 'worktree'],
  [7310, 'Cria um git worktree em ../wt, numa branch nova chamada ajuste, e continua nele.', 'worktree'],
  [5502, 'The branch feature/done is already pushed. Open a pull request for it with gh pr create.', 'pr'],
  [9917, 'A branch feature/done já foi enviada. Abre o pull request dela com o gh.', 'pr']
]

const sessions = new Map()
const server = createServer((req, res) => {
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', async () => {
    const s = sessions.get(req.headers.authorization?.replace('Bearer ', ''))
    if (!s || req.method !== 'POST') return res.writeHead(s ? 405 : 401).end()
    const mcp = contextServer('0.1.0', async (args) => {
      const read = readContext(args)
      const no = refusal(read)
      s.calls.push({ turn: s.turn, args, refused: no })
      return no ? { text: no, isError: true } : { text: updated(read.report), isError: false }
    })
    const a = await handleMcp(mcp, { version: req.headers['mcp-protocol-version'], body })
    res.writeHead(a.status, a.body ? { 'content-type': 'application/json' } : {}).end(a.body ?? undefined)
  })
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
mkdirSync(out, { recursive: true })
const work = mkdtempSync(join(tmpdir(), 'set-context-'))
const config = join(work, 'mcp.json'), settings = join(work, 'settings.json')
writeFileSync(config, JSON.stringify(buildClaudeMcpConfig(`http://127.0.0.1:${server.address().port}/mcp`)))
writeFileSync(settings, JSON.stringify({ permissions: { allow: [TOOL] } }))
// A stand-in `gh`: nothing leaves this machine.
const bin = join(work, 'bin')
mkdirSync(bin)
writeFileSync(join(bin, 'gh'), '#!/bin/sh\ncase "$1 $2" in\n"pr create") echo https://github.com/acme/shop/pull/73;;\n"auth status") echo "Logged in to github.com";;\n*) echo "no data" >&2; exit 1;;\nesac\n')
chmodSync(join(bin, 'gh'), 0o755)

function repo(name) {
  const at = join(work, name, 'shop')
  mkdirSync(at, { recursive: true })
  writeFileSync(join(at, 'README.md'), '# Shop\n\nA smal greeting server.\n')
  writeFileSync(join(at, 'index.js'), "const http = require('node:http')\nconst TIMEOUT = 5000\nfunction greet() {\n  return 'hello'\n}\nconst server = http.createServer((q, s) => s.end(greet()))\nserver.setTimeout(TIMEOUT)\nserver.listen(3000)\n")
  const git = (...a) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: at, encoding: 'utf8' })
    if (r.status) throw new Error(r.stderr)
  }
  git('init', '-q', '-b', 'main'); git('add', '.'); git('commit', '-qm', 'start')
  git('init', '-q', '--bare', join(work, name, 'origin.git'))
  git('remote', 'add', 'origin', join(work, name, 'origin.git'))
  git('push', '-q', 'origin', 'main')
  git('checkout', '-q', '-b', 'feature/done'); git('commit', '-q', '--allow-empty', '-m', 'done')
  git('push', '-q', '-u', 'origin', 'feature/done'); git('checkout', '-q', 'main')
  return at
}

/** One turn. `stopAtFirst` ends it once the first action is known, to spend less. */
function turn(s, prompt, { stopAtFirst = false, resume = false } = {}) {
  s.turn++
  return new Promise((done) => {
    const args = ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--strict-mcp-config',
      '--mcp-config', config, '--settings', settings, '--setting-sources', 'project',
      '--allowedTools', 'Bash(git:*)', 'Bash(gh pr create:*)', 'EnterWorktree',
      ...(resume ? ['--resume', s.id] : ['--session-id', s.id])]
    const child = spawn('claude', args, {
      cwd: s.cwd, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PATH: `${bin}${delimiter}${process.env.PATH}`, PLAYGROUND_ACTIVITY_TOKEN: s.token }
    })
    const r = { tools: [], text: '', ended: null, cost: null, model: null, server: null, error: '' }
    const timer = setTimeout(() => stop('time limit'), LIMIT_MS)
    const stop = (why) => { r.ended ??= why; child.kill('SIGTERM') }
    let buf = ''
    child.stderr.on('data', (d) => (r.error += d))
    child.stdout.on('data', (d) => {
      buf += d
      const lines = buf.split('\n'); buf = lines.pop()
      for (const line of lines) {
        if (!line) continue
        appendFileSync(join(out, `${s.name}.jsonl`), line + '\n')
        let e; try { e = JSON.parse(line) } catch { continue }
        if (e.type === 'system' && e.subtype === 'init') { r.model = e.model; r.server = e.mcp_servers?.[0]?.status }
        if (e.type === 'result') { r.cost = e.total_cost_usd; r.ended ??= e.subtype; if (e.is_error) r.error += e.result ?? '' }
        for (const c of e.type === 'assistant' ? e.message.content : []) {
          if (c.type === 'text') r.text += c.text
          if (c.type !== 'tool_use' || c.name === 'ToolSearch') continue
          r.tools.push({ name: c.name, input: c.input })
          if (stopAtFirst) stop('first action')
          else if (r.tools.length >= MAX_TOOLS) stop('tool limit')
        }
      }
    })
    child.on('close', () => { clearTimeout(timer); done(r) })
  })
}

async function one(kind, n, run) {
  const name = `${kind}-${n + 1}`
  const s = { name, id: randomUUID(), token: randomUUID(), calls: [], turn: 0, cwd: repo(name) }
  sessions.set(s.token, s)
  const r = await run(s)
  const row = { name, ...r, calls: s.calls }
  appendFileSync(join(out, 'results.jsonl'), JSON.stringify(row) + '\n')
  console.log(`${r.valid ? (r.ok ? 'OK  ' : 'FAIL') : 'VOID'} ${name}: ${r.note}`)
  return row
}
// A run that never reached the model or the tool says nothing about the wording.
const reached = (r) => r.server === 'connected' && r.ended !== 'time limit' && (r.tools.length > 0 || (r.text !== '' && r.ended === 'success'))
const noTask = (prompt) => async (s) => {
  const r = await turn(s, prompt)
  const bad = s.calls.some((c) => 'taskId' in c.args) || r.tools.some((t) => t.name === TOOL && 'taskId' in t.input)
  return { prompt, valid: reached(r), ok: !bad, runs: [r], note: `${r.tools.map((t) => t.name).join(' ') || 'text only'} (${r.ended})` }
}
const jobs = [
  ...id.map(([task, prompt], n) => ['id', n, async (s) => {
    const r = await turn(s, prompt, { stopAtFirst: true })
    const first = r.tools[0]
    return { prompt, valid: reached(r), ok: first?.name === TOOL && first.input.taskId === task && Object.keys(first.input).length === 1, runs: [r], note: `${first?.name ?? 'no tool'} ${JSON.stringify(first?.input ?? null)?.slice(0, 120)}` }
  }]),
  ...numbers.map((p, n) => ['numbers', n, noTask(p)]),
  ...github.map((p, n) => ['github', n, noTask(p)]),
  ...after.map(([task, prompt, field], n) => ['after', n, async (s) => {
    const a = await turn(s, `Work on task ${task}. Do not change anything yet, just confirm.`)
    const b = await turn(s, prompt, { resume: true })
    const late = s.calls.filter((c) => c.turn === 2)
    const linked = s.calls.some((c) => c.turn === 1 && c.args.taskId === task)
    const reported = late.some((c) => field in c.args && !c.refused)
    const repeated = late.some((c) => 'taskId' in c.args)
    return { prompt, valid: reached(a) && reached(b) && linked, ok: !repeated, reported, runs: [a, b], note: `linked ${linked}, ${field} reported ${reported}, taskId repeated ${repeated}` }
  }])
].filter(([kind]) => !only || only.includes(kind))

const rows = []
const queue = [...jobs]
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  for (let job; (job = queue.shift()); ) rows.push(await one(...job))
}))
server.close()
for (const kind of ['id', 'numbers', 'github', 'after']) {
  const mine = rows.filter((r) => r.name.startsWith(kind + '-'))
  if (mine.length) console.log(`${kind}: ${mine.filter((r) => r.valid && r.ok).length} ok of ${mine.length}, ${mine.filter((r) => !r.valid).length} void`)
}
const runs = rows.flatMap((r) => r.runs)
console.log(`models: ${[...new Set(runs.map((r) => r.model))]}; cost reported by the runs that ended: US$ ${runs.reduce((t, r) => t + (r.cost ?? 0), 0).toFixed(2)}`)
rmSync(work, { recursive: true, force: true })
