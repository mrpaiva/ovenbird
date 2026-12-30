import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Reading } from '../controls.ts';
import './page.css';
import { BoardPage } from './board-page.tsx';
import { TitleBar } from './title-bar.tsx';

/** A barra, com o botão que recolhe o menu, e o quadro, que chega quando o leitor responde. */
function Window() {
  const [reading, setReading] = useState<Reading>();
  const [isMenuHidden, setMenuHidden] = useState(false);
  useEffect(() => window.ovenbird.onReading(setReading), []);
  return (
    <>
      <TitleBar isMenuHidden={isMenuHidden} onToggleMenu={() => setMenuHidden((hidden) => !hidden)} />
      <BoardPage {...reading} isMenuHidden={isMenuHidden} />
    </>
  );
}

createRoot(document.body).render(<Window />);
