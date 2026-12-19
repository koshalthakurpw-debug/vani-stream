import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  createLiveScreenWebSocketServer,
  stopAllLiveRelays,
} from './server/liveScreenRelay.ts';
import {
  createDirectRoomWebSocketServer,
  getDirectRoomInfo,
} from './server/directRoomSignaling.ts';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/direct-room/:roomId', (req, res) => {
    res.json(getDirectRoomInfo(req.params.roomId));
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const liveScreenWss = createLiveScreenWebSocketServer();
  const directRoomWss = createDirectRoomWebSocketServer();

  server.on('upgrade', (request, socket, head) => {
    let pathname = '';
    try {
      const host = request.headers.host || 'localhost';
      pathname = new URL(request.url || '/', `http://${host}`).pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname === '/ws/live-screen') {
      liveScreenWss.handleUpgrade(request, socket, head, (ws) => {
        liveScreenWss.emit('connection', ws, request);
      });
    } else if (pathname === '/ws/direct-room') {
      directRoomWss.handleUpgrade(request, socket, head, (ws) => {
        directRoomWss.emit('connection', ws, request);
      });
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`VaniStream studio server listening on http://0.0.0.0:${PORT}`);
  });

  const cleanup = () => {
    stopAllLiveRelays();
    server.close();
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

startServer();
