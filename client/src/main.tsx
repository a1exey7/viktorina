import { createRoot } from 'react-dom/client';
import '@fontsource/nunito/cyrillic-700.css';
import '@fontsource/nunito/latin-700.css';
import '@fontsource/nunito/cyrillic-900.css';
import '@fontsource/nunito/latin-900.css';
import '@fontsource/lobster/cyrillic-400.css';
import '@fontsource/lobster/latin-400.css';
import './styles.css';
import { Home } from './Home';
import { Screen } from './Screen';
import { Player } from './Player';
import { Host } from './Host';
import { configured } from './common';

const Setup = () => <main className="center"><h1 className="title">Почти готово</h1><p>Сайт опубликован, но ещё не подключён к базе данных.</p></main>;
const pages: Record<string, () => React.ReactNode> = { tv: Screen, play: Player, host: Host };
const Page = !configured ? Setup : pages[document.documentElement.dataset.page ?? ''] ?? Home;
createRoot(document.getElementById('root')!).render(<Page />);
