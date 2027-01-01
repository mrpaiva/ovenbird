import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Reading } from '../controls.ts';
import './page.css';
import { BoardPage } from './board-page.tsx';
import { TitleBar } from './title-bar.tsx';

/** A barra, com o botão que recolhe o menu e o nome do que está aberto, e o quadro, que chega quando o leitor responde. */
function Window() {
  const [reading, setReading] = useState<Reading>();
  const [isMenuHidden, setMenuHidden] = useState(false);
  const [title = 'Ovenbird', setTitle] = useState<string>();
  useEffect(() => window.ovenbird.onReading(setReading), []);
  // O nome que o sistema mostra, na lista de janelas, é o mesmo da barra.
  useEffect(() => void (document.title = title), [title]);
  return (
    <>
      <TitleBar title={title} isMenuHidden={isMenuHidden} onToggleMenu={() => setMenuHidden((hidden) => !hidden)} />
      <BoardPage {...reading} isMenuHidden={isMenuHidden} onTitle={setTitle} />
    </>
  );
}

createRoot(document.body).render(<Window />);
