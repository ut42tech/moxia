import { createRoot } from 'react-dom/client';
import { App } from './pages/app';
import { startScene } from './scene/start-scene';
import { serviceUrls } from './service-urls';
import { betterAuthApi } from './session/auth-api';
import { DeviceSession } from './session/device-session';
import './styles.css';

const session = new DeviceSession(
  betterAuthApi(serviceUrls(location, import.meta.env).auth),
  localStorage,
);
session.start();

// No StrictMode: it runs effects twice in development, and the IWSDK World must start once.
const root = document.getElementById('root');
if (!root) throw new Error('#root is missing from index.html');
createRoot(root).render(
  <App
    session={session}
    startScene={(container) => startScene(container, () => session.token())}
  />,
);
