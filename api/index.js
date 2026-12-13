let cachedApp = null;
let initError = null;
let bootPromise = null;

async function getApp() {
  if (cachedApp) return cachedApp;
  if (!bootPromise) {
    bootPromise = (async () => {
      try {
        const { ensureSqliteBackendReady } = await import('../server/db/database.js');
        await ensureSqliteBackendReady();
        const { createExpressApp } = await import('../server/app.js');
        cachedApp = createExpressApp();
        initError = null;
        return cachedApp;
      } catch (err) {
        initError = err;
        bootPromise = null;
        console.error('Vercel serverless initialization error:', err);
        return null;
      }
    })();
  }
  return bootPromise;
}

export default async function handler(req, res) {
  const app = await getApp();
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
