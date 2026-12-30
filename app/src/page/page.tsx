import { createRoot } from 'react-dom/client';
import logo from '../../../docs/marca/logo.png';
import './page.css';
import { TitleBar } from './title-bar.tsx';

/** Só a barra, o fundo e o nome. As colunas entram dentro de `board`. */
function Window() {
  return (
    <>
      <TitleBar />
      <nav>
        <img src={logo} alt="" />
        <span className="name">ovenbird</span>
      </nav>
      <main>
        <div className="scroll">
          <div className="board" />
        </div>
      </main>
    </>
  );
}

createRoot(document.body).render(<Window />);
