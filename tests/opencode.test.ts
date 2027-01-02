import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type OpencodeOutcome, emptyTurn, readTurnLine, talkId, turnOutcome, turnUsage, type Turn } from '../src/agent/opencode.ts';

// As funções que decidem o que o opencode disse. Nenhum processo, nenhum arquivo, nenhum relógio: a hora é o número escrito aqui.

const AT = 1798663460000;
const MODEL = 'opencode/m';
const RUN = 'aaaaaa';

let calls = 0;
/** Um evento com a hora e a conversa do ticket. Um campo `undefined` em `extra` tira o campo da linha. */
const event = (body: Record<string, unknown>, extra: Record<string, unknown> = {}): string =>
  JSON.stringify({ timestamp: AT, sessionID: 'ses_a1', ...body, ...extra });
const fala = (extra: Record<string, unknown> = {}, cost: unknown = 0): string => event({
  type: 'step_finish', part: { type: 'step-finish', reason: 'stop', cost, tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } } },
}, extra);
/** Um uso de ferramenta, com um id novo. Com `error`, o estado traz o texto do erro. */
const uso = (tool: string, status: string, input: unknown = {}, extra: Record<string, unknown> = {}): string => {
  calls += 1;
  return event({ type: 'tool_use', part: { type: 'tool', id: `c${calls}`, tool, state: { status, input, ...(status === 'error' ? { error: 'não vale' } : {}) } } }, extra);
};
const recusa = (error: string): string => {
  calls += 1;
  return event({ type: 'tool_use', part: { type: 'tool', id: `c${calls}`, tool: 'ovenbird_answer', state: { status: 'error', input: {}, error } } });
};
const erro = (type: unknown, extra: Record<string, unknown> = {}, mais: Record<string, unknown> = {}): string =>
  event({ type: 'error', error: { type, message: 'boom', ...extra } }, mais);
const resposta = (verdict: unknown, summary: unknown = 'x'): string => uso('ovenbird_answer', 'completed', { answer: { verdict, summary } });
const feito = (): string => resposta('done', 'ok');
const inicio = (extra: Record<string, unknown> = {}): string => event({ type: 'step_start', part: {} }, extra);

function ler(linhas: string[]): Turn {
  const turn = emptyTurn();
  for (const linha of linhas) readTurnLine(turn, linha);
  return turn;
}

type Mais = { listed?: boolean; stop?: 'cancelled' | 'time_limit' };
function desfecho(linhas: string[], { listed = true, stop }: Mais = {}): OpencodeOutcome {
  return turnOutcome({ turn: ler(linhas), listed, stop, model: MODEL, run: RUN, problem: 'morreu' });
}

/** O que o teste confere: o tipo, o motivo ou veredito, e o detalhe ou resumo, quando há. */
function visto(outcome: OpencodeOutcome): string[] {
  const parts: Record<string, unknown> = { ...outcome };
  return [parts.kind, parts.reason ?? parts.verdict, parts.detail ?? parts.summary].filter((part): part is string => typeof part === 'string');
}

const resets = (outcome: OpencodeOutcome): string | null => ('resets_at' in outcome ? outcome.resets_at ?? null : null);

// Critério 1: a resposta aceita.

test('issue 171, parte A, critério 1: a resposta aceita é a última que terminou bem, pela regra de readAnswer', () => {
  assert.deepEqual(visto(desfecho([fala(), resposta('done', 'segunda')])), ['verdict', 'done', 'segunda']);
  assert.deepEqual(visto(desfecho([resposta('done', 'boa'), recusa('x')])), ['verdict', 'done', 'boa']);
  assert.deepEqual(visto(desfecho([feito(), resposta('done', 'segunda')])), ['verdict', 'done', 'segunda']);
});

test('issue 171, parte A, critério 1: uma resposta com status error não conta, antes nem depois da boa', () => {
  assert.deepEqual(visto(desfecho([fala(), recusa('não vale')])), ['failed', 'invalid_verdict', 'não vale']);
  assert.deepEqual(visto(desfecho([feito(), recusa('não vale')])), ['verdict', 'done', 'ok']);
  assert.deepEqual(visto(desfecho([resposta('done', 'boa'), uso('ovenbird_answer', 'error', { answer: { verdict: 'xyz' } })])), ['verdict', 'done', 'boa']);
});

test('issue 171, parte A, critério 1: a resposta vale depois de um erro ou de uma parada por tempo', () => {
  assert.deepEqual(visto(desfecho([feito(), erro('provider.auth')])), ['verdict', 'done', 'ok']);
  assert.deepEqual(visto(desfecho([feito()], { stop: 'time_limit' })), ['verdict', 'done', 'ok']);
});

test('issue 171, parte A, critério 1: um veredito que não passa em readAnswer dá invalid_verdict com o detalhe dela', () => {
  assert.deepEqual(visto(desfecho([resposta('no_change', 'x')])), ['failed', 'invalid_verdict', 'veredito "no_change"; o papel implementer responde done, contradiction, blocked']);
  assert.deepEqual(visto(desfecho([uso('ovenbird_answer', 'completed', {})])), ['failed', 'invalid_verdict', 'a resposta não traz um veredito: vazia']);
  assert.deepEqual(visto(desfecho([uso('ovenbird_answer', 'completed', 'texto')])), ['failed', 'invalid_verdict', 'a resposta não traz um veredito: vazia']);
});

test('issue 171, parte A, critério 1: a última resposta inválida vence uma boa anterior', () => {
  assert.deepEqual(visto(desfecho([resposta('done', 'boa'), resposta('no_change', 'x')])), ['failed', 'invalid_verdict', 'veredito "no_change"; o papel implementer responde done, contradiction, blocked']);
});

// Critério 2: o programa abriu e trabalhou com o que foi pedido.

test('issue 171, parte A, critério 2: com fala e sem a lista de ferramentas, o programa abriu errado; sem fala, não', () => {
  assert.deepEqual(visto(desfecho([fala(), feito()], { listed: false })), ['failed', 'agent_broken', 'o opencode abriu sem as ferramentas do Ovenbird']);
  assert.deepEqual(visto(desfecho([feito()], { listed: false })), ['verdict', 'done', 'ok']);
});

test('issue 171, parte A, critério 2: cada uma das sete ferramentas permitidas passa', () => {
  for (const tool of ['edit', 'glob', 'grep', 'read', 'write', 'ovenbird_run', 'ovenbird_answer']) {
    assert.deepEqual(visto(desfecho([uso(tool, 'completed', {}), feito()])), ['verdict', 'done', 'ok'], tool);
  }
});

test('issue 171, parte A, critério 2: uma ferramenta fora da lista, com completed, falha; com error, segue', () => {
  assert.deepEqual(visto(desfecho([fala(), uso('bash', 'completed', {}), feito()])), ['failed', 'agent_broken', 'o opencode usou uma ferramenta que não devia ter: bash']);
  assert.deepEqual(visto(desfecho([uso('opencode_worktree_remove', 'completed', {}), feito()])), ['failed', 'agent_broken', 'o opencode usou uma ferramenta que não devia ter: opencode_worktree_remove']);
  assert.deepEqual(visto(desfecho([uso('bash', 'error', {}), feito()])), ['verdict', 'done', 'ok']);
});

test('issue 171, parte A, critério 2: outro sessionID num evento conhecido ou num desconhecido falha a conversa', () => {
  assert.deepEqual(visto(desfecho([feito(), fala({ sessionID: 'ses_b2' })])), ['failed', 'agent_broken', 'o opencode trocou de conversa no meio do trabalho']);
  assert.deepEqual(visto(desfecho([feito(), event({ type: 'novidade' }, { sessionID: 'ses_b2' })])), ['failed', 'agent_broken', 'o opencode trocou de conversa no meio do trabalho']);
});

test('issue 171, parte A, critério 2: sessionID vazio ou ausente não conta como outro, nem no primeiro evento', () => {
  assert.deepEqual(visto(desfecho([inicio({ sessionID: '' }), fala(), feito()])), ['verdict', 'done', 'ok']);
  assert.deepEqual(visto(desfecho([feito(), fala({ sessionID: '' }), fala({ sessionID: undefined })])), ['verdict', 'done', 'ok']);
});

test('issue 171, parte A, critério 2: a falha vence a resposta aceita e a parada por tempo', () => {
  assert.deepEqual(visto(desfecho([fala(), uso('bash', 'completed', {}), feito()], { stop: 'time_limit' })), ['failed', 'agent_broken', 'o opencode usou uma ferramenta que não devia ter: bash']);
  assert.deepEqual(visto(desfecho([feito(), fala({ sessionID: 'ses_b2' })], { stop: 'time_limit' })), ['failed', 'agent_broken', 'o opencode trocou de conversa no meio do trabalho']);
});

// Critério 3: a cota gratuita.

test('issue 171, parte A, critério 3: a cota gratuita dá paused com a hora em que volta', () => {
  const outcome = desfecho([erro('provider.free-limit', { retryAfterMs: 4383000 })]);
  assert.deepEqual(visto(outcome), ['paused', 'free_limit', 'a cota gratuita do opencode acabou']);
  assert.equal(resets(outcome), '2026-12-30T21:57:23.000Z');
});

test('issue 171, parte A, critério 3: sem retryAfterMs válido, a parada sai sem resets_at', () => {
  const cases: Record<string, unknown>[] = [{}, { retryAfterMs: '4383000' }, { retryAfterMs: 0 }, { retryAfterMs: -5 }, { retryAfterMs: 1e300 }];
  for (const extra of cases) {
    const outcome = desfecho([erro('provider.free-limit', extra)]);
    assert.deepEqual(visto(outcome), ['paused', 'free_limit', 'a cota gratuita do opencode acabou'], JSON.stringify(extra));
    assert.equal('resets_at' in outcome, false, JSON.stringify(extra));
  }
});

test('issue 171, parte A, critério 3: sem hora de evento que dê uma data, a parada sai sem resets_at', () => {
  assert.equal('resets_at' in desfecho([erro('provider.free-limit', { retryAfterMs: 4383000 }, { timestamp: undefined })]), false);
  assert.equal('resets_at' in desfecho([erro('provider.free-limit', { retryAfterMs: 4383000 }, { timestamp: 'ontem' })]), false);
});

// Critério 4: os outros erros.

test('issue 171, parte A, critério 4: provider.no-route pede o modelo novo, e diz que esta execução segue', () => {
  assert.deepEqual(visto(desfecho([erro('provider.no-route')])), ['failed', 'agent_unavailable', 'o opencode não oferece mais opencode/m; troque o model do implementer em claude.json e rode o ticket de novo: esta execução segue com o modelo que tinha']);
});

test('issue 171, parte A, critério 4: outro provider. recusa o pedido, e manda repetir com ovenbird resume', () => {
  assert.deepEqual(visto(desfecho([fala(), erro('provider.auth')])), ['failed', 'agent_unavailable', 'o opencode.ai recusou o pedido (provider.auth: boom); tente ovenbird resume aaaaaa. Se repetir, o modelo pode ter saído do ar: troque o model do implementer em claude.json e rode o ticket de novo']);
});

test('issue 171, parte A, critério 4: um tipo sem provider. dá agent_broken com tipo e mensagem', () => {
  assert.deepEqual(visto(desfecho([erro('session.broken', { message: 'a\nb' })])), ['failed', 'agent_broken', 'session.broken: a b']);
});

test('issue 171, parte A, critério 4: quebra de linha no tipo e na mensagem vira espaço', () => {
  assert.deepEqual(visto(desfecho([erro('x\ny', { message: 'a\nb' })])), ['failed', 'agent_broken', 'x y: a b']);
  assert.deepEqual(visto(desfecho([erro('provider.a\nb', { message: 'c\rd' })])), ['failed', 'agent_unavailable', 'o opencode.ai recusou o pedido (provider.a b: c d); tente ovenbird resume aaaaaa. Se repetir, o modelo pode ter saído do ar: troque o model do implementer em claude.json e rode o ticket de novo']);
});

test('issue 171, parte A, critério 4: a mensagem de 1000 caracteres vai inteira, e a de 1001 é cortada em 1000', () => {
  assert.deepEqual(visto(desfecho([erro('session.x', { message: 'a'.repeat(1000) })])), ['failed', 'agent_broken', `session.x: ${'a'.repeat(1000)}`]);
  assert.deepEqual(visto(desfecho([erro('session.x', { message: 'a'.repeat(1001) })])), ['failed', 'agent_broken', `session.x: ${'a'.repeat(1000)}`]);
});

test('issue 171, parte A, critério 4: tipo e mensagem que não são texto viram sem tipo e sem mensagem', () => {
  assert.deepEqual(visto(desfecho([erro(5, { message: null })])), ['failed', 'agent_broken', 'sem tipo: sem mensagem']);
  assert.deepEqual(visto(desfecho([event({ type: 'error' })])), ['failed', 'agent_broken', 'sem tipo: sem mensagem']);
});

test('issue 171, parte A, critério 4: vale o último erro, e um evento retry não é erro final', () => {
  assert.deepEqual(visto(desfecho([erro('session.a'), erro('session.b')])), ['failed', 'agent_broken', 'session.b: boom']);
  assert.deepEqual(visto(desfecho([erro('session.broken'), event({ type: 'retry', error: { type: 'provider.internal', message: 'boom' } })])), ['failed', 'agent_broken', 'session.broken: boom']);
});

test('issue 171, parte A, critério 4: um erro seguido de fala não é o final', () => {
  assert.deepEqual(visto(desfecho([erro('session.broken'), fala()])), ['failed', 'invalid_verdict', 'o modelo terminou sem chamar ovenbird_answer']);
});

test('issue 171, parte A, critério 4: só provider. com o ponto é do provedor', () => {
  assert.deepEqual(visto(desfecho([erro('providers.x')])), ['failed', 'agent_broken', 'providers.x: boom']);
});

test('issue 171, parte A, critério 4: uma ferramenta depois do erro não o apaga', () => {
  assert.deepEqual(visto(desfecho([erro('session.broken'), uso('read', 'completed')])), ['failed', 'agent_broken', 'session.broken: boom']);
});

// Critério 5: a saída que acaba sem resposta nem erro.

test('issue 171, parte A, critério 5: sem nenhuma linha, o programa terminou sem resultado', () => {
  assert.deepEqual(visto(desfecho([])), ['failed', 'agent_broken', 'o programa do agente terminou sem resultado: morreu']);
});

test('issue 171, parte A, critério 5: com eventos e sem resposta, o modelo terminou sem chamar ovenbird_answer', () => {
  assert.deepEqual(visto(desfecho([fala()])), ['failed', 'invalid_verdict', 'o modelo terminou sem chamar ovenbird_answer']);
  assert.deepEqual(visto(desfecho([event({ type: 'retry', error: { type: 'provider.internal', message: 'boom' } })])), ['failed', 'invalid_verdict', 'o modelo terminou sem chamar ovenbird_answer']);
});

test('issue 171, parte A, critério 5: o último erro de ovenbird_answer é o detalhe, e vale o último de dois', () => {
  assert.deepEqual(visto(desfecho([recusa('primeiro'), recusa('não vale')])), ['failed', 'invalid_verdict', 'não vale']);
  assert.deepEqual(visto(desfecho([recusa('não vale'), fala()])), ['failed', 'invalid_verdict', 'não vale']);
});

test('issue 171, parte A, critério 5: a cancelada vem antes de tudo que faltou, e o tempo antes dos erros', () => {
  assert.deepEqual(visto(desfecho([fala()], { stop: 'cancelled' })), ['cancelled']);
  assert.deepEqual(visto(desfecho([fala(), uso('bash', 'completed', {})], { stop: 'cancelled' })), ['cancelled']);
  assert.deepEqual(visto(desfecho([feito()], { stop: 'cancelled' })), ['cancelled']);
  assert.deepEqual(visto(desfecho([], { stop: 'cancelled' })), ['cancelled']);
  assert.deepEqual(visto(desfecho([fala()], { stop: 'time_limit' })), ['paused', 'time_limit', 'o tempo dos agentes chegou ao limite no meio do passo']);
  assert.deepEqual(visto(desfecho([erro('provider.free-limit', { retryAfterMs: 4383000 })], { stop: 'time_limit' })), ['paused', 'time_limit', 'o tempo dos agentes chegou ao limite no meio do passo']);
  assert.deepEqual(visto(desfecho([erro('provider.auth')], { stop: 'time_limit' })), ['paused', 'time_limit', 'o tempo dos agentes chegou ao limite no meio do passo']);
});

// Critério 6: o gasto e os ciclos.

test('issue 171, parte A, critério 6: o gasto soma os custos, conta o modelo e os ciclos, e ignora o que não é número', () => {
  const gasto = turnUsage(ler([
    fala({}, 0.25), uso('ovenbird_run', 'completed', {}), uso('edit', 'completed', {}), uso('write', 'completed', {}), uso('ovenbird_run', 'error', {}),
    uso('ovenbird_run', 'completed', {}), uso('ovenbird_run', 'completed', {}), uso('edit', 'error', {}), uso('ovenbird_run', 'completed', {}), fala({}, 0.5),
  ]), MODEL);
  assert.deepEqual(gasto, { usd: 0.75, models: ['opencode/m'], cycles: 1 });
  assert.deepEqual(turnUsage(ler([fala({}, '1'), fala({}, 'texto'), fala({}, -1)]), MODEL), { usd: 0, models: ['opencode/m'], cycles: 0 });
  assert.deepEqual(turnUsage(ler([]), MODEL), { usd: 0, models: [], cycles: 0 });
});

test('issue 171, parte A, critério 6: edição e comando contam um ciclo, e um comando sem edição antes não conta', () => {
  assert.equal(turnUsage(ler([uso('edit', 'completed', {}), uso('ovenbird_run', 'completed', {})]), MODEL).cycles, 1);
  assert.equal(turnUsage(ler([uso('write', 'completed', {}), uso('ovenbird_run', 'completed', {})]), MODEL).cycles, 1);
  assert.equal(turnUsage(ler([uso('ovenbird_run', 'completed', {})]), MODEL).cycles, 0);
});

test('issue 171, parte A, critério 6: um comando com erro entre a edição e o comando bom não gasta a edição', () => {
  assert.equal(turnUsage(ler([uso('edit', 'completed', {}), uso('ovenbird_run', 'error', {}), uso('ovenbird_run', 'completed', {})]), MODEL).cycles, 1);
});

test('issue 171, parte A, critério 6: duas edições com dois comandos contam 2, e um cost ausente conta 0', () => {
  assert.equal(turnUsage(ler([uso('edit', 'completed', {}), uso('ovenbird_run', 'completed', {}), uso('edit', 'completed', {}), uso('ovenbird_run', 'completed', {})]), MODEL).cycles, 2);
  assert.deepEqual(turnUsage(ler([event({ type: 'step_finish', part: { type: 'step-finish' } })]), MODEL), { usd: 0, models: ['opencode/m'], cycles: 0 });
});

// Critério 7: o id da conversa.

test('issue 171, parte A, critério 7: o id vem do trecho mais novo que tem um, se algum trecho terminou uma fala', () => {
  const id = (trechos: string[][]): string | null => talkId(trechos.map(ler)) ?? null;
  assert.equal(id([[inicio(), fala()]]), 'ses_a1');
  assert.equal(id([[fala()], []]), 'ses_a1');
  assert.equal(id([[fala()], [inicio({ sessionID: 'ses_b2' })]]), 'ses_b2');
  assert.equal(id([[inicio()]]), null);
  assert.equal(id([[erro('provider.free-limit')]]), null);
  assert.equal(id([[fala({ sessionID: '' })]]), null);
  assert.equal(id([[fala({ sessionID: 'ses_a-1' })]]), null);
  assert.equal(id([]), null);
});

test('issue 171, parte A, critério 7: um trecho mais novo com id inválido cai no anterior, e ses_ sozinho não vale', () => {
  assert.equal(talkId([ler([fala()]), ler([fala({ sessionID: 'ses_a-1' })])]), 'ses_a1');
  assert.equal(talkId([ler([fala({ sessionID: 'ses_' })])]), undefined);
});

test('issue 171, parte A, critério 7: num trecho, o primeiro sessionID vazio é pulado, e o do primeiro evento que traz um vale', () => {
  assert.equal(talkId([ler([inicio({ sessionID: '' }), fala({ sessionID: 'ses_a1' })])]), 'ses_a1');
});

test('issue 171, parte A, critério 7: com dois ids no mesmo trecho, vale o do primeiro evento que traz um', () => {
  assert.equal(talkId([ler([fala(), fala({ sessionID: 'ses_b2' })])]), 'ses_a1');
  assert.equal(talkId([ler([fala({ sessionID: 'ses_a-1' }), fala()])]), undefined);
});

// Critério 8: linhas que não são eventos, a que veio pela metade e o evento desconhecido.

test('issue 171, parte A, critério 8: linhas estranhas são ignoradas, e a resposta depois delas vale', () => {
  const linhas = ['null', '[]', '7', '{"type":"tool_use"}', '{"type":"novidade","sessionID":"ses_a1"}', feito(), feito().slice(0, 40)];
  assert.deepEqual(visto(desfecho(linhas)), ['verdict', 'done', 'ok']);
});

test('issue 171, parte A, critério 8: o que não é evento deixa o resumo como estava', () => {
  for (const linha of ['null', '[]', '7', '"texto"', '{"sem":"type"}', '{"type":7}', '', 'não é json', feito().slice(0, 40)]) {
    const turn = emptyTurn();
    readTurnLine(turn, linha);
    assert.deepEqual(turn, emptyTurn(), linha);
  }
});

test('issue 171, parte A, critério 8: part, state ou error nulos não lançam erro', () => {
  assert.doesNotThrow(() => desfecho([event({ type: 'tool_use', part: null }), event({ type: 'tool_use', part: { tool: 'read', state: null } }), event({ type: 'error', error: null })]));
  assert.deepEqual(visto(desfecho([event({ type: 'error', error: null })])), ['failed', 'agent_broken', 'sem tipo: sem mensagem']);
  assert.equal(turnUsage(ler([event({ type: 'step_finish', part: null })]), MODEL).models.length, 1);
});
