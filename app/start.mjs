// Em JavaScript, e não em TypeScript, porque um Node velho precisa conseguir ler este arquivo para dizer que é velho.
const version = process.versions.node;

if (Number(version.split('.')[0]) < 24) {
  console.error(`O Ovenbird precisa do Node 24 ou mais novo. Este é o ${version}.`);
  process.exitCode = 1;
} else {
  const { ELECTRON, open } = await import('./src/start.ts');
  // Nenhuma opção nem variável passa daqui para o Electron: uma delas poderia desligar o isolamento.
  process.exitCode = await open(ELECTRON, import.meta.dirname);
}
