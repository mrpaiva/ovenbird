import { count, record, workerText } from './textos.mjs';

const PHRASE = 'Se uma regra do repositório pede a suíte inteira ou outro teste que não está nessa lista nem foi escrito por você, não rode: escreva em decisions o comando que falta rodar fora da caixa.';
record(count(workerText('implementer', [{ name: 'testes', command: ['node', '--test'] }]), PHRASE));
