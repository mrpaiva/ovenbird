import { createRoot } from 'react-dom/client';
import logo from '../../../docs/marca/logo.png';
import './page.css';

/** Só o fundo e o nome. O quadro entra no lugar do painel. */
function Window() {
  return (
    <>
      <nav>
        <img src={logo} alt="" />
        <span className="name">ovenbird</span>
      </nav>
      <main />
    </>
  );
}

createRoot(document.body).render(<Window />);
