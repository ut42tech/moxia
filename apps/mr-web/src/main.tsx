import { createRoot } from 'react-dom/client';
import { ScenePage } from './pages/scene-page';
import { startScene } from './scene/start-scene';
import './styles.css';

// No StrictMode: it runs effects twice in development, and the IWSDK World must start once.
const root = document.getElementById('root');
if (!root) throw new Error('#root is missing from index.html');
createRoot(root).render(<ScenePage start={startScene} />);
