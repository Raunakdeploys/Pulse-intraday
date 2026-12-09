import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';

const root = process.cwd();

function collectFiles(dir, exts, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'data') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

// 1. Verify zero .ts/.tsx files in workspace
const tsFiles = [
  ...collectFiles(path.join(root, 'frontend'), ['.ts', '.tsx']),
  ...collectFiles(path.join(root, 'server'), ['.ts', '.tsx']),
];
if (tsFiles.length > 0) {
  console.error('TypeScript files found (strict JS-only violation):', tsFiles);
  process.exit(1);
}

// 2. Syntax check Node server JS files
const serverJs = [
  path.join(root, 'server.js'),
  path.join(root, 'build.mjs'),
  ...collectFiles(path.join(root, 'api'), ['.js']),
  ...collectFiles(path.join(root, 'server'), ['.js']),
];
for (const file of serverJs) {
  execFileSync('node', ['--check', file], { stdio: 'inherit' });
}

// 3. Parse-check all frontend JSX/JS modules via esbuild transform
const frontendFiles = collectFiles(path.join(root, 'frontend/src'), ['.js', '.jsx']);
for (const file of frontendFiles) {
  const code = fs.readFileSync(file, 'utf8');
  await esbuild.transform(code, { loader: 'jsx', jsx: 'automatic', sourcefile: file });
}

console.log(`Lint passed: ${serverJs.length} server JS + ${frontendFiles.length} frontend JS/JSX files verified.`);
