import { createExpressApp } from '../server/app.js';

let cachedApp = null;
let initError = null;

function getApp() {
  if (cachedApp) return cachedApp;
  try {
    cachedApp = createExpressApp();
    initError = null;
    return cachedApp;
  } catch (err) {
    initError = err;
    console.error('Vercel serverless initialization error:', err);
    return null;
  }
}

export default function handler(req, res) {
  const app = getApp();
  if (!app) {
    const message = initError?.message || 'Server initialization failed.';
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: `Server startup error: ${message}`,
        code: 'SERVER_BOOT_ERROR',
      })
    );
    return;
  }
  return app(req, res);
}
