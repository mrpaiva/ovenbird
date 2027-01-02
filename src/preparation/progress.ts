import { duration } from '../run/index.ts';

/**
 * O andamento do `ovenbird ticket`: a etapa aberta e o tempo dela, numa linha que se reescreve. Só num terminal; fora dele, nada é
 * escrito. Quem chama decide quando a etapa começa e quando termina.
 */
export function startProgress(out: { isTTY?: boolean; write: (text: string) => unknown }, now: () => number) {
  let open: { name: string; since: number } | undefined;

  const show = (end = ''): void => {
    if (open === undefined) return;
    out.write(`\r\x1b[K${open.name}: ${duration((now() - open.since) / 1000)}${end}`);
  };
  const end = (): void => {
    show('\n');
    open = undefined;
  };

  return {
    /** Encerra a etapa aberta, se há uma, e abre esta. */
    stage(name: string): void {
      if (out.isTTY !== true) return;
      end();
      open = { name, since: now() };
      show();
    },
    /** Reescreve a linha com o tempo de agora. */
    tick(): void {
      show();
    },
    /** Encerra a etapa aberta, deixando a linha com o tempo final. */
    end,
  };
}

export type Progress = ReturnType<typeof startProgress>;
