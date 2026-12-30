import { useEffect, useState } from 'react';

/** Desenhos de 10 × 10, com traço de 1 pixel, como nas telas aprovadas. */
const DRAWINGS = {
  minimize: 'M0 5.5h10',
  maximize: 'M.5.5h9v9h-9z',
  restore: 'M.5 2.5h7v7h-7zM2.5 2.5v-2h7v7h-2',
  close: 'M0 0l10 10M10 0L0 10',
};

function Button({ name, drawing, onClick }: { name: string; drawing: keyof typeof DRAWINGS; onClick: () => void }) {
  return (
    <button type="button" aria-label={name} title={name} className={drawing} onClick={onClick}>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true">
        <path d={DRAWINGS[drawing]} />
      </svg>
    </button>
  );
}

/** A barra no lugar da do sistema. Arrastá-la move a janela: quem faz isso é o Chromium, pela regra `app-region` do CSS. */
export function TitleBar() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => window.ovenbird.onMaximized(setMaximized), []);
  return (
    <header>
      <Button name="Minimizar" drawing="minimize" onClick={window.ovenbird.minimize} />
      <Button name={maximized ? 'Restaurar' : 'Maximizar'} drawing={maximized ? 'restore' : 'maximize'} onClick={window.ovenbird.toggleMaximize} />
      <Button name="Fechar" drawing="close" onClick={window.ovenbird.close} />
    </header>
  );
}
