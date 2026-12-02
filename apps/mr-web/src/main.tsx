import { createRoot } from 'react-dom/client';
import { App } from './pages/app';
import type { RoomsApi } from './pages/rooms-api';
import { startScene } from './scene/start-scene';
import { serviceUrls } from './service-urls';
import { betterAuthApi } from './session/auth-api';
import { DeviceSession } from './session/device-session';
import { createRoom, fetchRooms, renameRoom } from './session/room-list';
import './styles.css';

const urls = serviceUrls(location, import.meta.env);
const session = new DeviceSession(betterAuthApi(urls.auth), localStorage);
session.start();

/** The room list is only shown signed in, so a missing token is a bug, not a state. */
function token(): string {
  const value = session.token();
  if (value === null) throw new Error('not signed in');
  return value;
}

// async, so a missing token rejects like any other failure instead of throwing.
const rooms: RoomsApi = {
  list: async () => fetchRooms(urls.api, token()),
  create: async () => createRoom(urls.api, token()),
  rename: async (id, title) => renameRoom(urls.api, token(), id, title),
};

// No StrictMode: it runs effects twice in development, and the IWSDK World must start once.
const root = document.getElementById('root');
if (!root) throw new Error('#root is missing from index.html');
createRoot(root).render(
  <App
    session={session}
    rooms={rooms}
    startScene={(container, room) => startScene(container, () => session.token(), room)}
    onLeave={() => location.reload()}
  />,
);
