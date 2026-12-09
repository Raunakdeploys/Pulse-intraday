import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFrontend } from './build.mjs';
import { getDb } from './server/db/database.js';
import { MarketDataAdapter } from './server/providers/marketData.js';
import { createApiRouter } from './server/routes/api.js';
import { createPulseRouter } from './server/routes/pulseApi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const DIST_DIR = path.resolve(__dirname, 'frontend', 'dist');

async function startServer() {
  // Always ensure fresh esbuild + Tailwind v4 assets exist on startup
  await buildFrontend();

  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '512kb' }));

  const db = getDb();
  const marketAdapter = new MarketDataAdapter();

  app.use('/api', createPulseRouter({ marketAdapter }));
  app.use('/api', createApiRouter({ db, marketAdapter }));

  app.use('/api', (err, req, res, _next) => {
    res.status(err.status || 500).json({
      error: err.message || 'Internal server error',
    });
  });

  // Serve built assets with Cache-Control: no-store
  app.use(
    '/assets',
    express.static(path.join(DIST_DIR, 'assets'), {
      setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-store');
      },
    })
  );

  app.use(
    express.static(DIST_DIR, {
      setHeaders: (res) => {
        res.setHeader('Cache-Control', 'no-store');
      },
    })
  );

  // SPA fallback
  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      res.status(404).send('Build output missing. Run npm run build.');
    }
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`pulse intraday listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start pulse intraday server:', err);
  process.exit(1);
});
