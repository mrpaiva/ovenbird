import fs from 'node:fs';

/** O que o log do passo guarda de todos os comandos. */
export const MAX_LOG_BYTES = 10 * 1024 * 1024;

/** O log para de crescer no limite, ou se o disco encheu: um comando pode imprimir sem parar, e isso não pode matar o condutor. */
export function openLog(file: string): ((data: string | Buffer) => void) & { close: () => void } {
  const fd = fs.openSync(file, 'a');
  let left = MAX_LOG_BYTES - fs.fstatSync(fd).size;
  const write = (data: string | Buffer): void => {
    const bytes = Buffer.from(data);
    try {
      if (left > 0) fs.writeSync(fd, bytes.subarray(0, left));
      left -= bytes.length;
    } catch {
      left = 0;
    }
  };
  return Object.assign(write, { close: () => fs.closeSync(fd) });
}
