import { compile, optimize } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, 'frontend');
const SRC_DIR = path.resolve(FRONTEND_DIR, 'src');
const DIST_DIR = path.resolve(FRONTEND_DIR, 'dist');
const ASSETS_DIR = path.resolve(DIST_DIR, 'assets');
const IS_PROD = process.env.NODE_ENV === 'production';

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) || {};
  } catch {
    return {};
  }
}

function readLocalFirebaseAppletConfig() {
  const publicCfg = readJsonIfExists(path.resolve(__dirname, 'server', 'config', 'publicFirebaseConfig.json'));
  const localCfg = readJsonIfExists(path.resolve(__dirname, 'firebase-applet-config.json'));
  return { ...publicCfg, ...localCfg };
}

export async function buildFrontend() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const localFirebase = readLocalFirebaseAppletConfig();

  // 1. Bundle React + Three.js + Plus Jakarta Sans Variable via esbuild
  await esbuild.build({
    entryPoints: [path.resolve(SRC_DIR, 'main.jsx')],
    bundle: true,
    format: 'esm',
    target: ['es2022'],
    jsx: 'automatic',
    outdir: ASSETS_DIR,
    entryNames: 'main',
    assetNames: '[name]-[hash]',
    splitting: false,
    sourcemap: IS_PROD ? false : 'inline',
    minify: IS_PROD,
    alias: {
      '@': SRC_DIR,
    },
    loader: {
      '.js': 'jsx',
      '.jsx': 'jsx',
      '.css': 'css',
      '.woff': 'file',
      '.woff2': 'file',
      '.ttf': 'file',
      '.svg': 'file',
    },
    external: ['./fonts/fragment-mono.woff2'],
    plugins: [
      {
        name: 'raw-query',
        setup(build) {
          build.onResolve({ filter: /\?raw$/ }, (args) => {
            const cleanPath = args.path.replace(/\?raw$/, '');
            return { path: path.resolve(args.resolveDir, cleanPath), namespace: 'raw-file' };
          });
          build.onLoad({ filter: /.*/, namespace: 'raw-file' }, (args) => ({
            contents: fs.readFileSync(args.path, 'utf8'),
            loader: 'text',
          }));
        },
      },
    ],
    define: {
      'process.env.NODE_ENV': JSON.stringify(IS_PROD ? 'production' : 'development'),
      'import.meta.env.MODE': JSON.stringify(IS_PROD ? 'production' : 'development'),
      'import.meta.env.PROD': JSON.stringify(IS_PROD),
      'import.meta.env.DEV': JSON.stringify(!IS_PROD),
      'import.meta.env.VITE_FIREBASE_API_KEY': JSON.stringify(process.env.VITE_FIREBASE_API_KEY || process.env.FIREBASE_API_KEY || localFirebase.apiKey || ''),
      'import.meta.env.VITE_FIREBASE_AUTH_DOMAIN': JSON.stringify(process.env.VITE_FIREBASE_AUTH_DOMAIN || process.env.FIREBASE_AUTH_DOMAIN || localFirebase.authDomain || ''),
      'import.meta.env.VITE_FIREBASE_PROJECT_ID': JSON.stringify(process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID || localFirebase.projectId || ''),
      'import.meta.env.VITE_FIREBASE_STORAGE_BUCKET': JSON.stringify(process.env.VITE_FIREBASE_STORAGE_BUCKET || process.env.FIREBASE_STORAGE_BUCKET || localFirebase.storageBucket || ''),
      'import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID': JSON.stringify(process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || process.env.FIREBASE_MESSAGING_SENDER_ID || localFirebase.messagingSenderId || ''),
      'import.meta.env.VITE_FIREBASE_APP_ID': JSON.stringify(process.env.VITE_FIREBASE_APP_ID || process.env.FIREBASE_APP_ID || localFirebase.appId || ''),
      'import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID': JSON.stringify(process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || process.env.FIREBASE_FIRESTORE_DATABASE_ID || localFirebase.firestoreDatabaseId || ''),
      'import.meta.env.VITE_FIREBASE_MEASUREMENT_ID': JSON.stringify(process.env.VITE_FIREBASE_MEASUREMENT_ID || process.env.FIREBASE_MEASUREMENT_ID || localFirebase.measurementId || ''),
      'import.meta.env.VITE_GOOGLE_CLIENT_ID': JSON.stringify(process.env.VITE_GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || localFirebase.oAuthClientId || ''),
    },
  });

  // Ensure main.css exists even if JS had no direct CSS imports
  const mainCssPath = path.resolve(ASSETS_DIR, 'main.css');
  if (!fs.existsSync(mainCssPath)) {
    fs.writeFileSync(mainCssPath, '/* pulse intraday bundle styles */\n');
  }

  // 2. Compile Tailwind CSS v4 via @tailwindcss/node + @tailwindcss/oxide
  const indexCssPath = path.resolve(SRC_DIR, 'index.css');
  const rawCss = fs.readFileSync(indexCssPath, 'utf8');

  const scanner = new Scanner({
    sources: [
      { base: SRC_DIR, pattern: '**/*.{js,jsx}', negated: false },
      { base: FRONTEND_DIR, pattern: 'index.html', negated: false },
    ],
  });
  const candidates = scanner.scan();

  const compiler = await compile(rawCss, {
    base: SRC_DIR,
    from: indexCssPath,
    onDependency: () => {},
  });

  const builtCss = compiler.build(candidates);
  const optimized = optimize(builtCss, {
    file: 'app.css',
    minify: IS_PROD,
  });

  fs.writeFileSync(path.resolve(ASSETS_DIR, 'app.css'), optimized.code);

  // 3. Copy frontend/index.html -> frontend/dist/index.html
  const htmlSrc = fs.readFileSync(path.resolve(FRONTEND_DIR, 'index.html'), 'utf8');
  fs.writeFileSync(path.resolve(DIST_DIR, 'index.html'), htmlSrc);

  // 4. Copy authentic company logo SVGs -> frontend/dist/logos
  const logosSrcDir = path.resolve(SRC_DIR, 'assets', 'logos');
  const logosDistDir = path.resolve(DIST_DIR, 'logos');
  if (fs.existsSync(logosSrcDir)) {
    fs.mkdirSync(logosDistDir, { recursive: true });
    fs.cpSync(logosSrcDir, logosDistDir, { recursive: true });
  }

  return {
    outDir: DIST_DIR,
    candidatesCount: candidates.length,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  buildFrontend()
    .then((res) => {
      console.log(`Built pulse intraday frontend -> ${res.outDir} (${res.candidatesCount} Tailwind candidates)`);
    })
    .catch((err) => {
      console.error('Frontend build failed:', err);
      process.exit(1);
    });
}
