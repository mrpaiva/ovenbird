import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Changed } from '../src/repository/attention.ts';
import { checkFlow } from '../src/run/flow.ts';
import { checkWorker } from '../src/agent/programs.ts';
import { checkRuntime } from '../src/run/runtime.ts';
import { type Asked, isDependency, isDocs, isTest, judgeChange, risksIn, suggestionLine, suggestPath } from '../src/ticket/short-path.ts';
import { readTicket } from '../src/ticket/ticket.ts';
import { shortSteps, SHORT_RUNTIME, small } from './shorts.ts';
import { approval, approvedFlow } from './tickets.ts';
import { flow } from './world.ts';

const files = (n: number): string[] => Array.from({ length: n }, (_, i) => `src/a${i}.ts`);
const changed = (names: string[], extra: Partial<Changed> = {}): Changed[] => names.map((file) => ({ file, erases: false, ...extra }));
const asked = (names: string[], extra: Partial<Asked> = {}): Asked => ({ scope: { files: names, risk: [] }, cases: 5, title: 'A tela some', criteria: ['a tela aparece'], changes: 'A tela aparece.', ...extra });
const line = (names: string[], extra: Partial<Asked> = {}, marks: Partial<Changed> = {}): string => suggestionLine(suggestPath(asked(names, extra), changed(names, marks)));

test('C4: até 3 arquivos previstos e 5 casos, sem risco, o curto é sugerido, com o que o ticket tem', () => {
  assert.equal(line(files(2)), 'caminho sugerido: curto (2 arquivos previstos, 5 casos, nenhum risco)');
  assert.equal(line(files(3)), 'caminho sugerido: curto (3 arquivos previstos, 5 casos, nenhum risco)');
  assert.equal(line(files(1), { cases: 1 }), 'caminho sugerido: curto (1 arquivo previsto, 1 caso, nenhum risco)');
});

test('C4: um a mais leva ao completo, e a pessoa ainda pode escolher o curto; os testes não contam', () => {
  assert.equal(line(files(4)), 'caminho sugerido: completo, porque são 4 arquivos previstos, fora testes e documentação, e o curto é para até 3');
  assert.equal(line(files(3), { cases: 6 }), 'caminho sugerido: completo, porque são 6 casos, e o curto é para até 5');
  assert.equal(suggestPath(asked(files(4)), changed(files(4))).locked, false);
  assert.match(line([...files(3), 'tests/a.test.ts', 'src/b.spec.ts', 'src/__tests__/c.ts']), /curto \(3 arquivos/);
});

test('C4: o que é documentação, e o que só parece', () => {
  for (const file of ['README', 'README.md', 'pacotes/a/readme.rst', 'CHANGELOG.adoc', 'docs/uso.md', 'doc/a/b.rst', 'pacotes/a/docs/uso.adoc', '.specs/features/x/plan.md', 'Docs/USO.MD']) assert.equal(isDocs(file), true, file);
  for (const file of ['README.ts', 'readme-gen.md', 'prompts/revisor.md', 'roles/writer.md', 'NOTAS.md', 'docs/conf.py', 'docs/pagina.mdx', 'docs/CMakeLists.txt', 'src/docs.md', 'docs', 'mydocs/a.md']) assert.equal(isDocs(file), false, file);
});

test('C4: a documentação não conta, mas um .md de outro lugar, uma regra e um risco contam', () => {
  const docs = ['README.md', 'docs/uso.md', '.specs/features/x/plan.md', 'CHANGELOG'];
  assert.equal(line([...files(3), ...docs]), 'caminho sugerido: curto (3 arquivos previstos, 5 casos, nenhum risco)');
  assert.equal(line([...files(4), 'README.md']), 'caminho sugerido: completo, porque são 4 arquivos previstos, fora testes e documentação, e o curto é para até 3');
  assert.equal(line([...files(3), 'prompts/revisor.md']), 'caminho sugerido: completo, porque são 4 arquivos previstos, fora testes e documentação, e o curto é para até 3');
  assert.match(line(['docs/pagamento.md']), /docs\/pagamento\.md fala de dinheiro \(pagamento\); o curto não vale/);
  assert.match(line(['docs/estilo.md'], {}, { rule: true }), /muda uma regra do repositório; o curto não vale/);
});

test('C4: sem nenhum arquivo que conte no tamanho, o curto diz se são só testes, só documentação ou os dois', () => {
  const short = (names: string[]): string => line(names, { cases: 2 });
  const shortLine = (what: string): string => `caminho sugerido: curto (${what}, 2 casos, nenhum risco)`;
  assert.equal(short(['README.md', 'CHANGELOG.md', 'docs/uso.md', 'docs/guia.md']), shortLine('só documentação'));
  assert.equal(short(['tests/README.md']), shortLine('só documentação'));
  assert.equal(short(['tests/a.test.ts', 'src/b.spec.ts']), shortLine('só testes'));
  for (const names of [['README.md', 'tests/a.test.ts'], ['tests/a.test.ts', 'README.md'], ['tests/a.test.ts', 'tests/README.md']]) assert.equal(short(names), shortLine('só testes e documentação'), names.join(', '));
  assert.equal(line(['README.md', 'tests/a.test.ts', 'src/a.ts'], { cases: 2 }), 'caminho sugerido: curto (1 arquivo previsto, 2 casos, nenhum risco)');
});

test('C5: sem ## Scope ou com um risco declarado, o curto não vale', () => {
  assert.equal(line([], { scope: undefined }), 'caminho sugerido: completo, porque o ticket não tem a seção ## Scope, com os arquivos previstos; o curto não vale para este ticket');
  for (const [risk, name] of [['login', 'login'], ['permission', 'permissão'], ['money', 'dinheiro'], ['data', 'dados'], ['dependency', 'dependência nova']] as const) {
    assert.equal(line(files(1), { scope: { files: files(1), risk: [risk] } }), `caminho sugerido: completo, porque o ticket declara risco de ${name}; o curto não vale para este ticket`);
  }
});

test('C5: dinheiro, permissão, login e dados no caminho de um arquivo travam o curto, mesmo com risk: none', () => {
  const locked = ['src/checkout/preco.ts', 'src/payment/charge.ts', 'src/billing/invoice.ts', 'src/pix.ts', 'src/users/roles.ts', 'src/policies/admin.ts', 'src/acl.ts', 'src/db/schema.ts', 'prisma/schema.prisma',
    'src/login.ts', 'src/AuthService.cs', 'src/CalculaPreco.cs', 'src/cobrança.ts', 'db/migrations/1.sql', 'package.json', 'api/Loja.csproj', 'requirements-dev.txt', 'go.sum', '.github/workflows/ci.yml'];
  for (const file of locked) assert.equal(suggestPath(asked([file]), changed([file])).locked, true, file);
  assert.equal(line(['src/checkout/preco.ts']), 'caminho sugerido: completo, porque src/checkout/preco.ts fala de dinheiro (checkout); o curto não vale para este ticket');
  for (const file of ['src/cli.ts', 'src/process.ts', 'src/repositories/cliente.ts', 'src/precondition.ts', 'src/dbl.ts', 'src/package.ts', 'src/session.ts']) assert.equal(suggestPath(asked([file]), changed([file])).path, 'short', file);
});

test('C5: o que há no arquivo previsto também conta', () => {
  assert.match(line(['src/session.ts'], {}, { access: true }), /src\/session\.ts mexe em: login ou permissão; o curto não vale/);
  assert.match(line(['AGENTS.md'], {}, { rule: true }), /AGENTS\.md mexe em: muda uma regra do repositório/);
});

test('C5: o título, os critérios e changes também são lidos, com a palavra no motivo', () => {
  assert.match(line(files(1), { title: 'O preço sai errado' }), /porque o ticket fala de dinheiro \(preco\); o curto não vale/);
  assert.match(line(files(1), { criteria: ['cobrar `R$ 10`'] }), /fala de dinheiro \(R\$\)/);
  assert.match(line(files(1), { changes: 'O admin vê a lista.' }), /fala de permissão \(admin\)/);
  assert.deepEqual(risksIn('A tela aparece no tema escuro, com o papel de parede e a sessão'), []);
});

test('C10: um arquivo fora dos previstos e a linha 201 passam ao completo; um teste a mais e 200 linhas, não', () => {
  const scope = { files: ['src/a.ts'], risk: [] };
  const judge = (...changes: [string, number][]) => judgeChange(scope, changes.map(([file, lines]) => ({ file, erases: false, lines })));
  assert.deepEqual(judge(['src/a.ts', 200], ['tests/a.test.ts', 900]), { widened: [], risks: [] });
  assert.deepEqual(judge(['src/a.ts', 201]), { widened: ['são 201 linhas mudadas fora dos testes e da documentação, e o curto é para até 200'], risks: [] });
  assert.deepEqual(judge(['src/a.ts', 1], ['src/b.ts', 1]), { widened: ['src/b.ts, fora dos arquivos previstos'], risks: [] });
  assert.deepEqual(judge(['src/a.ts', 200], ['README.md', 900], ['docs/uso.md', 900]), { widened: [], risks: [] });
  assert.deepEqual(judge(['src/a.ts', 1], ['prompts/revisor.md', 200]), { widened: ['prompts/revisor.md, fora dos arquivos previstos', 'são 201 linhas mudadas fora dos testes e da documentação, e o curto é para até 200'], risks: [] });
  // Uma spec fora dos previstos conta mesmo com nome de teste, mas as linhas dela, não.
  for (const spec of ['.specs/features/x/plan.md', '.specs/features/x/auth.spec.md', '.specs/README.md', '.Specs/features/x/plan.md']) assert.deepEqual(judge(['src/a.ts', 200], [spec, 900]).widened.at(-1), `${spec}, fora dos arquivos previstos`, spec);
  assert.deepEqual(judgeChange({ files: ['.specs/features/x/plan.md'], risk: [] }, [{ file: '.specs/features/x/plan.md', erases: false, lines: 900 }]), { widened: [], risks: [] });
});

test('C5: o plural de cada palavra também conta, em português e em inglês', () => {
  for (const word of ['tax', 'taxes', 'currency', 'currencies', 'salary', 'salaries', 'policy', 'policies', 'prices', 'precos', 'permissoes', 'autenticacoes', 'migracoes', 'administradores', 'schemas']) {
    assert.equal(risksIn(`src/${word}.ts`).length, 1, word);
  }
});

test('C11: um risco que só a mudança mostra refaz a prova', () => {
  const scope = { files: ['src/a.ts'], risk: [] };
  assert.equal(judgeChange(scope, [{ file: 'src/a.ts', erases: true, lines: 1 }]).risks.length, 1);
  assert.deepEqual(judgeChange(scope, [{ file: 'src/acl.ts', erases: false, lines: 1 }]), { widened: ['src/acl.ts fala de permissão (acl)', 'src/acl.ts, fora dos arquivos previstos'], risks: ['src/acl.ts fala de permissão (acl)'] });
  assert.equal(judgeChange(scope, [{ file: 'package.json', erases: false, lines: 1 }]).risks.length, 1);
});

test('C4: o que é teste e o que é arquivo de dependência', () => {
  for (const file of ['tests/a.ts', 'test/x/y.py', 'src/a.test.tsx', 'a_test.go', 'src/a-spec.js', 'Loja.Tests/Preco.cs', 'src/PrecoTests.cs', 'pkg/test_a.py']) assert.equal(isTest(file), true, file);
  for (const file of ['src/contest.ts', 'src/latest.ts', 'src/testing.ts', 'src/a.ts']) assert.equal(isTest(file), false, file);
  for (const file of ['a/package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', 'Cargo.toml', 'X.csproj', 'Directory.Packages.props', 'pom.xml', 'Gemfile.lock']) assert.equal(isDependency(file), true, file);
  for (const file of ['src/lock.ts', 'tsconfig.json', 'go.model']) assert.equal(isDependency(file), false, file);
});

test('C5: uma linha de ## Scope que não foi entendida é um erro, e nunca é ignorada', () => {
  const errors = (body: string): string => readTicket(small(`\n## Scope\n\n${body}\n`)).scopeErrors.join('\n');
  assert.equal(errors('- files: src/a.ts, `src/b.ts`\n- risk: login, money'), '');
  assert.deepEqual(readTicket(small('\n## Scope\n\n- files: src/a.ts,\n  `src/b.ts`\n- risk: login, money\n')).scope, { files: ['src/a.ts', 'src/b.ts'], risk: ['login', 'money'] });
  for (const [body, why] of [
    ['- files: src/a.ts', /falta o campo risk/], ['- risk: none', /falta o campo files/], ['- files:\n- risk: none', /o campo files está vazio/],
    ['- files: src/a.ts\n- risk: dinheiro', /risk precisa ser none, ou uma lista com login, permission, money, data, dependency, e tem "dinheiro"/],
    ['- files: src/a.ts\n- risk: none, money', /não os dois/], ['- files: ../x.ts\n- risk: none', /não é o caminho de um arquivo/], ['- files: /etc/x\n- risk: none', /não é o caminho/],
    ['- files: src/*.ts\n- risk: none', /não é o caminho/], ['- files: src/a.ts\n- risk: none\n- size: 1', /campo desconhecido size/], ['- files: a.ts\nrisk: money\n- risk: none', /não é "- <campo>: <valor>"/],
  ] as const) assert.match(errors(body), why, body);
  assert.match(readTicket(small('\n## Scope\n\n- files: a.ts\n- risk: none\n\n## Scope\n\n- files: a.ts\n- risk: money\n')).scopeErrors.join('\n'), /aparece duas vezes/);
});

test('C7: approved_short só vale num fluxo com prova, e leva ao mesmo passo que approved', () => {
  assert.deepEqual(checkFlow(flow('approve', shortSteps())), []);
  assert.match(checkFlow(flow('approve', shortSteps({ approve: approval({ approved: 'write_proof', approved_short: 'plan' }) }))).join('\n'), /next\.approved_short precisa levar ao mesmo passo que approved/);
  assert.match(checkFlow(approvedFlow({ approve: approval({ approved_short: 'build' }) })).join('\n'), /approved_short só vale num fluxo com prova/);
});

test('C8: um modelo errado em short é recusado como em roles', () => {
  assert.deepEqual(checkRuntime(SHORT_RUNTIME, ['planner'], checkWorker), []);
  assert.deepEqual(checkRuntime({ ...SHORT_RUNTIME, short: { dono: {}, tester: { program: 'claude-code', model: '-x', effort: 'high' } } }, ['planner'], checkWorker), ['short: papel desconhecido: dono', 'short.tester: model não parece o nome de um modelo']);
});
