import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { emptyStream, readLine, type Stream } from '../src/claude.ts';
import { findProgram } from '../src/preflight.ts';
import { PROGRAM, programBox, writeBoxFiles } from '../src/sandbox.ts';

/** O Claude Code instalado aqui, ou o motivo de pular: a suíte passa sem ele, e nunca usa o login nem gasta. */
export const real: string | undefined = findProgram();
export const skip = real === undefined ? 'não há claude instalado nesta máquina' : false;

export type Turn = { content: object[]; model?: string } | { status: number; type: string; message: string; headers?: object };
export const tool = (name: string, input: object): Turn => ({ content: [{ type: 'tool_use', name, input }] });
export const say = (text: string): Turn => ({ content: [{ type: 'text', text }] });
export const structured = (value: object): Turn => tool('StructuredOutput', value);

/** Uma pasta de teste com projeto e login de mentira. */
export class Bench {
  readonly dir: string;
  readonly work: string;
  readonly login: string;
  readonly box: string;
  readonly sessions: string;
  #count = 0;

  constructor(t: TestContext) {
    this.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovenbird-real-'));
    [this.work, this.login, this.box, this.sessions] = ['work', 'login', 'box', 'sessions'].map((name) => path.join(this.dir, name)) as [string, string, string, string];
    for (const dir of [this.work, this.login, this.sessions]) fs.mkdirSync(dir);
    writeBoxFiles(this.box);
    fs.writeFileSync(path.join(this.work, '.git'), '');
    this.credentials({ accessToken: 'token-de-mentira', refreshToken: 'renovar-de-mentira', expiresAt: Date.now() + 86_400_000 });
    t.after(() => fs.rmSync(this.dir, { recursive: true, force: true }));
  }

  credentials(value: object): void {
    const login = { scopes: ['user:inference', 'user:profile', 'user:sessions:claude_code'], subscriptionType: 'max', ...value };
    fs.writeFileSync(path.join(this.login, '.credentials.json'), JSON.stringify({ claudeAiOauth: login }), { mode: 0o600 });
  }

  /** Prepara o serviço de login de mentira e devolve as opções que o põem numa caixa. */
  oauth(): string[] {
    const dir = path.join(this.dir, 'oauth');
    fs.mkdirSync(dir);
    const made = spawnSync('openssl', [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '2', '-subj', '/CN=mentira',
      '-addext', 'subjectAltName=DNS:platform.claude.com,DNS:claude.ai,DNS:api.anthropic.com,DNS:console.anthropic.com',
      '-keyout', path.join(dir, 'key.pem'), '-out', path.join(dir, 'cert.pem'),
    ], { encoding: 'utf8' });
    if (made.status !== 0) throw new Error(`não consegui criar o certificado de teste: ${made.error?.message ?? made.stderr}`);
    fs.writeFileSync(path.join(dir, 'hosts'), '127.0.0.1 localhost platform.claude.com claude.ai api.anthropic.com console.anthropic.com\n');
    return [
      '--cap-add', 'CAP_NET_BIND_SERVICE', '--bind', dir, '/test/oauth', '--ro-bind', path.join(dir, 'hosts'), '/etc/hosts',
      '--setenv', 'OAUTH', '/test/oauth', '--setenv', 'NODE_EXTRA_CA_CERTS', '/test/oauth/cert.pem',
    ];
  }

  /** Roda o programa na caixa do agente, mas sem rede: a API é a de mentira, dentro dela. */
  async claude(args: string[], turns: Turn[], options: { writable?: boolean; socket?: string; extra?: string[] } = {}): Promise<{ stream: Stream; out: string; err: string }> {
    const { extra = [], ...given } = options;
    const plan = path.join(this.dir, `plan-${++this.#count}.json`);
    fs.writeFileSync(plan, JSON.stringify(turns));
    const box = programBox({
      boxDir: this.box, program: real!, login: this.login, sessions: this.sessions, work: { dir: this.work, locked: [] }, ...given,
    }).filter((arg) => arg !== '--share-net');
    const child = spawn('bwrap', [
      ...box, '--ro-bind', path.join(import.meta.dirname, 'fake-api.mjs'), '/test/api.mjs', '--ro-bind', plan, '/test/plan.json',
      '--setenv', 'ANTHROPIC_BASE_URL', 'http://127.0.0.1:8099', ...extra, '--', 'node', '/test/api.mjs', '/test/plan.json', PROGRAM, ...args,
    ], { stdio: ['pipe', 'pipe', 'pipe'], timeout: 60_000, killSignal: 'SIGKILL' });
    child.stdin.end('Faça o que o roteiro manda.\n');
    let [out, err] = ['', ''];
    child.stdout.setEncoding('utf8').on('data', (chunk) => (out += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk) => (err += chunk));
    await new Promise((resolve) => child.on('close', resolve));
    const stream = emptyStream();
    for (const line of out.split('\n')) readLine(stream, line);
    return { stream, out, err };
  }
}

export function version(): string {
  return spawnSync(real!, ['--version'], { encoding: 'utf8' }).stdout.trim();
}
