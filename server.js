import fs from 'node:fs';
import path from 'node:path';
import { buildFrontend } from './build.mjs';
import { createExpressApp, DIST_DIR } from './server/app.js';
import { ensureSqliteBackendReady } from './server/db/database.js';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  await ensureSqliteBackendReady();
  const hasBuiltBundle =
    fs.existsSync(path.join(DIST_DIR, 'index.html')) &&
    fs.existsSync(path.join(DIST_DIR, 'assets', 'main.js'));

  // Rebuild in development, or if prebuilt dist assets are missing
  if (!IS_PROD || !hasBuiltBundle) {
    await buildFrontend();
  }

  const app = createExpressApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`pulse intraday listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start pulse intraday server:', err);
  process.exit(1);
});
