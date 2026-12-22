import 'tailwindcss/preflight.css';
import './styles.css';
import { createRoot } from 'react-dom/client';
import { followTheme } from './api';
import { App } from './App';

// A file dropped next to the box would replace the whole app with its text.
for (const type of ['dragover', 'drop'] as const) addEventListener(type, (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });

const show = () => createRoot(document.getElementById('root')!).render(<App />);
followTheme().then(show, show);
