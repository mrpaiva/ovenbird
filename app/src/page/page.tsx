import { createRoot } from 'react-dom/client';
import './page.css';
import { BoardPage } from './board-page.tsx';
import { TitleBar } from './title-bar.tsx';

/** A barra e o quadro. O quadro chega quando o leitor for ligado à janela, na segunda parte da #95. */
function Window() {
  return (
    <>
      <TitleBar />
      <BoardPage board={undefined} />
    </>
  );
}

createRoot(document.body).render(<Window />);
