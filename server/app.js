import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDb } from './db/database.js';
import { MarketDataAdapter } from './providers/marketData.js';
import { createApiRouter } from './routes/api.js';
import { createPulseRouter } from './routes/pulseApi.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DIST_DIR = path.resolve(ROOT_DIR, 'frontend', 'dist');

let cachedApp = null;

export function createExpressApp() {
  if (cachedApp) return cachedApp;

  const app = express();
  app.set('trust proxy', true);
  app.use((req, res, next) => {
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(
    express.json({
      limit: '512kb',
      verify: (req, _res, buf) => {
        req.rawBody = buf;
      },
    })
  );

  const db = getDb();
  const marketAdapter = new MarketDataAdapter();

  app.use('/api', createPulseRouter({ marketAdapter }));
  app.use('/api', createApiRouter({ db, marketAdapter }));

  app.use('/api', (err, req, res, _next) => {
    res.status(err.status || 500).json({
      error: err.message || 'Internal server error',
    });
  });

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

  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) {
      res.sendFile(indexHtml);
    } else {
      res.status(404).send('Build output missing. Run npm run build.');
    }
  });

  cachedApp = app;
  return app;
}
