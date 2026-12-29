import type { SECOND } from './lista.ts';

// As respostas do dono do projeto que a rodada paga espera. Sem as duas, ela não começa. Uma escolha provisória não
// entra aqui. Este arquivo fica fora do resumo da medida: responder não invalida a conferência.

/** Q3 da spec: qual é a segunda entrega da curta. */
export const SECOND_SHORT = undefined as keyof typeof SECOND | undefined;
/** Critério 21: se uma mudança certa que ficou sem revisão conta como possível alarme falso, só para a nota `boa`. */
export const UNREVIEWED_COUNTS = undefined as boolean | undefined;
