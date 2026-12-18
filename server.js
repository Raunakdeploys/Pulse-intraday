import fs from 'node:fs';
import path from 'node:path';
import { buildFrontend } from './build.mjs';
import { createExpressApp, DIST_DIR } from './server/app.js';
import { ensureSqliteBackendReady } from './server/db/database.js';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function getLatestMtimeMs(targetPath) {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  if (!stat.isDirectory()) return stat.mtimeMs;
  let maxMtime = stat.mtimeMs;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const full = path.join(targetPath, entry.name);
    const mtime = entry.isDirectory() ? getLatestMtimeMs(full) : fs.statSync(full).mtimeMs;
    if (mtime > maxMtime) maxMtime = mtime;
  }
  return maxMtime;
}

function isFrontendBundleStale() {
  const mainJsPath = path.join(DIST_DIR, 'assets', 'main.js');
  const distIndexPath = path.join(DIST_DIR, 'index.html');
  if (!fs.existsSync(mainJsPath) || !fs.existsSync(distIndexPath)) return true;
  const distMtime = Math.min(fs.statSync(mainJsPath).mtimeMs, fs.statSync(distIndexPath).mtimeMs);
  const srcMtime = Math.max(
    getLatestMtimeMs(path.resolve(path.dirname(DIST_DIR), 'src')),
    getLatestMtimeMs(path.resolve(path.dirname(DIST_DIR), 'index.html'))
  );
  return srcMtime > distMtime + 500;
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection (server kept alive):', reason);
});

async function startServer() {
  await ensureSqliteBackendReady();
  const hasBuiltBundle =
    fs.existsSync(path.join(DIST_DIR, 'index.html')) &&
    fs.existsSync(path.join(DIST_DIR, 'assets', 'main.js'));

  // Only block startup if no built bundle exists at all; otherwise start listening right away
  // so the proxy never rejects browser requests with 502 / "Failed to fetch" during rebuilds.
  if (!hasBuiltBundle) {
    await buildFrontend();
  }

  const app = createExpressApp();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`pulse intraday listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
    if (!IS_PROD && hasBuiltBundle && process.env.SKIP_STARTUP_BUILD !== '1' && isFrontendBundleStale()) {
      buildFrontend().catch((err) => {
        console.error('Background dev frontend rebuild failed:', err);
      });
    }
  });
}

startServer().catch((err) => {
  console.error('Failed to start pulse intraday server:', err);
  process.exit(1);
});
