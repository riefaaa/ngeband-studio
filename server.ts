import express from 'express';
import dotenv from 'dotenv';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import authRoutes from './server/routes/auth.ts';
import studiosRoutes from './server/routes/studios.ts';
import bookingsRoutes from './server/routes/bookings.ts';
import dashboardRoutes from './server/routes/dashboard.ts';

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT || 3000);

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'ngeband-pangkalpinang' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/studios', studiosRoutes);
  app.use('/api/bookings', bookingsRoutes);
  app.use('/api/dashboard', dashboardRoutes);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Ngeband Pangkalpinang server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Ngeband server:', err);
  process.exit(1);
});
