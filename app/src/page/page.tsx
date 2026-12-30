import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Reading } from '../controls.ts';
import './page.css';
import { BoardPage } from './board-page.tsx';
import { TitleBar } from './title-bar.tsx';

/** A barra e o quadro, que chega quando o leitor responde. */
function Window() {
  const [reading, setReading] = useState<Reading>();
  useEffect(() => window.ovenbird.onReading(setReading), []);
  return (
    <>
      <TitleBar />
      <BoardPage {...reading} />
    </>
  );
}

createRoot(document.body).render(<Window />);
