import 'tailwindcss/preflight.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { followTheme } from './api';
import { App } from './App';

const show = () => createRoot(document.getElementById('root')!).render(<App />);
followTheme().then(show, show);
