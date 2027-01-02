import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { isUnsure, readAttention, speaksOfAccess } from '../src/repository/attention.ts';
import { pickRules } from '../src/repository/habits.ts';
import { DeliveryWorld } from './deliveries.ts';
import { assertState, done, proof, read } from './proofs.ts';

test('R23: os sinais de acesso, em qualquer lugar do texto', () => {
  for (const text of [
    'setCookie(', 'JWT', 'jws', 'Bearer ', 'passwordHash', '$passwd', 'a senha', 'credentials', 'credenciais', 'OAuth2', 'csrf_token', 'authenticate', 'Authorization', 'autenticado', 'autorização', 'SECRET_KEY',
  ]) assert.ok(speaksOfAccess(`linha\n${text}\n`), text);
});

test('R23: os que valem como palavras inteiras, lendo um nome em partes', () => {
  for (const text of [
    'auth', 'authOptions', 'useAuth()', 'signInWithGoogle', 'sign_in user', 'Sign out', 'logOut()', 'log-out', 'currentUser', 'current_user', 'belongsToUser', 'belongs_to :user', 'user?.id', 'userId', 'user_id', 'sessionKey',
    'accessToken', 'refresh_tokens', 'BOOTSTRAP_TOKEN', 'api-token', 'AdminToken', 'personal_access_tokens', 'PersonalAccessToken',
    'IAuthService', 'ISignInManager', 'HTTPAuth', 'MYUserId', 'APIToken',
  ]) assert.ok(speaksOfAccess(text), text);
  for (const text of ['author', 'authored', 'designing', 'logOutput', 'blog out', 'superuser id', 'userIdle', 'currentUsers', 'session keyboard', 'tokenize', 'nextToken', 'user - id de', 'assign index']) assert.ok(!speaksOfAccess(text), text);
});

test('R23, R24: só session e token pedem para olhar dentro, e nunca num documento nem ao lado de uma palavra que já basta', () => {
  for (const file of ['src/main/session-ring-buffer.ts', 'src/renderer/src/styles/tokens.css', 'app/Sessions.php', 'src/tokenList.ts']) {
    assert.ok(isUnsure(file), file);
    assert.deepEqual(readAttention([{ file, erases: false }]), [], file);
    assert.deepEqual(readAttention([{ file, erases: false, access: true }]), [{ file, why: 'login ou permissão' }], file);
  }
  for (const file of ['docs/session.md', 'tokens.TXT', 'session.rst', 'a/sessions.adoc', 'src/tokenizer.ts', 'src/a.ts']) {
    assert.ok(!isUnsure(file), file);
    assert.deepEqual(readAttention([{ file, erases: false }]), [], file);
  }
  for (const file of ['src/auth/session.ts', 'src/AuthToken.cs', 'src/login-item.ts', 'docs/senha.md', 'a/OAuthSession.ts', 'telas/Permissão.tsx']) {
    assert.ok(!isUnsure(file), file);
    assert.deepEqual(readAttention([{ file, erases: false }]).map(({ why }) => why), ['login ou permissão'], file);
  }
});

/** Uma mudança que também escreve estes arquivos, e o que a entrega marca. */
async function marks(t: TestContext, before: Record<string, string>, after: Record<string, string | null>): Promise<{ world: DeliveryWorld; id: string; marked: string[] }> {
  const body = Object.entries(after).map(([file, text]) => (text === null ? `fs.rmSync(${JSON.stringify(file)});` : `fs.mkdirSync(${JSON.stringify(file)}.replace(/[^/]*$/, '') || '.', { recursive: true }); fs.writeFileSync(${JSON.stringify(file)}, ${text});`)).join(' ');
  const world = new DeliveryWorld(t, { files: before, script: { tester: [proof()], implementer: [`${body} ${done()}`] } });
  const { id, status } = await world.through();
  assertState(status, 'delivered');
  return { world, id, marked: status.delivery.attention.map(({ file, why }: { file: string; why: string }) => `${file}: ${why}`) };
}

test('R23: vale o que o arquivo tem, antes ou depois da mudança; o que não dá para ler é marcado', async (t) => {
  const { marked } = await marks(t, {
    'src/session-ring.ts': 'const lines = 1;\n', 'src/session-old.ts': 'req.cookies.sid;\n', 'src/session-gone.ts': 'signIn(user);\n', 'src/a-session.ts': 'x\n',
  }, {
    'src/session-ring.ts': `'const lines = 2;\\n'`, 'src/session-old.ts': `'x\\n'`, 'src/session-gone.ts': null, 'src/a-session.ts': `'res.cookie(1);\\n'`,
    'src/session-new.ts': `'jwt.sign(1);\\n'`, 'docs/session.md': `'the cookie\\n'`, 'src/session-big.ts': `'x'.repeat(1_000_001)`, 'src/session-fits.ts': `'x'.repeat(1_000_000)`,
    'src/session.bin': 'Buffer.from([1, 0, 2])', 'src/jwt/token.ts': `'x\\n'`,
  });
  assert.deepEqual(marked, ['src/a-session.ts', 'src/jwt/token.ts', 'src/session-big.ts', 'src/session-gone.ts', 'src/session-new.ts', 'src/session-old.ts', 'src/session.bin'].map((file) => `${file}: login ou permissão`));
});

test('R25: mudar um arquivo de regra é marcado, também o que um link faz ser; o README não', async (t) => {
  const { world, id, marked } = await marks(t, { 'AGENTS.md': 'a\n', 'README.md': 'a\n', '.github/pull_request_template.md': '## Notas\n' }, {
    'AGENTS.md': null, 'README.md': `'b\\n'`, 'web/CLAUDE.md': `'x\\n'`, '.github/pull_request_template.md': `'b\\n'`,
  });
  assert.deepEqual(marked, [
    '.github/pull_request_template.md: roda sozinho no CI ou na máquina de quem baixa', '.github/pull_request_template.md: muda uma regra do repositório', 'AGENTS.md: muda uma regra do repositório', 'web/CLAUDE.md: muda uma regra do repositório',
  ]);
  assert.ok(world.lines(id).includes('atenção: AGENTS.md: muda uma regra do repositório'));
  assert.ok(read(world.runPath(id, 'entrega.md')).includes('- `AGENTS.md`: muda uma regra do repositório\n'));
  assert.ok(read(world.runPath(id, 'pr.md')).includes('- `AGENTS.md`: muda uma regra do repositório\n'));

  const tree = [{ file: 'docs/ia.md', id: '1' }, { file: 'CLAUDE.md', id: '2', link: 'docs/ia.md' }, { file: 'readme.md', id: '3' }];
  assert.deepEqual(pickRules(['docs/ia.md', 'CLAUDE.md', 'readme.md', 'docs/b.md'], tree, { readme: false }), ['docs/ia.md', 'CLAUDE.md']);
  assert.deepEqual(pickRules(['docs/ia.md', 'readme.md'], tree, { readme: true }), ['docs/ia.md', 'readme.md']);
  const folder = [{ file: 'tools/rules/a.mdc', id: '1' }, { file: '.cursor', id: '2', link: 'tools' }, { file: 'x', id: '3', link: 'tools' }];
  assert.deepEqual(pickRules(['.cursor', 'x', 'tools/rules/a.mdc'], folder, { readme: false }), ['.cursor', 'tools/rules/a.mdc'], 'trocar para onde o link aponta troca a regra');
  const twice = [{ file: 'regras/a.mdc', id: '1' }, { file: 'web/.cursor', id: '2', link: '../.agents' }, { file: '.agents/rules', id: '3', link: '../regras' }];
  assert.deepEqual(pickRules(['.agents/rules'], twice, { readme: false }), ['.agents/rules'], 'também o link que outro alcança');
  const chain = [{ file: 'AGENTS.md', id: '1' }, { file: 'CLAUDE.md', id: '2', link: 'docs/ai.md' }, { file: 'docs/ai.md', id: '3', link: '../AGENTS.md' }];
  assert.deepEqual(pickRules(['docs/ai.md'], chain, { readme: false }), ['docs/ai.md'], 'e o de um arquivo que a lista já traz por outro nome');
  assert.deepEqual(pickRules(['.cursor/rules', '.github/instructions'], [], { readme: false }), ['.cursor/rules', '.github/instructions'], 'um link novo também');
});
