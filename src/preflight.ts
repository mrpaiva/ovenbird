import fs from 'node:fs';
import path from 'node:path';

/** O programa `claude` do PATH da pessoa, sem links: é esse arquivo que entra na caixa. */
export function findProgram(): string | undefined {
  for (const dir of (process.env.PATH ?? '').split(':').filter((dir) => dir !== '')) {
    const file = path.join(dir, 'claude');
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return fs.realpathSync(file);
    } catch {
      // Não está nesta pasta.
    }
  }
  return undefined;
}
