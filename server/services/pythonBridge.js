import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { computeQuantAnalyticsFallback, computeRiskFallback } from './quantFallback.js';

let pythonUnavailable = false;

export function runPythonScript(scriptRelativePath, inputPayload, timeoutMs = 10000) {
  const isEngine = scriptRelativePath.endsWith('analytics/engine.py');
  const isRisk = scriptRelativePath.endsWith('analytics/risk.py');

  const resolveFallback = (reject, err) => {
    if (isEngine) return computeQuantAnalyticsFallback(inputPayload);
    if (isRisk) return computeRiskFallback(inputPayload);
    reject(err);
    return undefined;
  };

  if (process.env.VERCEL || pythonUnavailable) {
    if (isEngine) return Promise.resolve(computeQuantAnalyticsFallback(inputPayload));
    if (isRisk) return Promise.resolve(computeRiskFallback(inputPayload));
  }

  return new Promise((resolve, reject) => {
    const scriptPath = path.resolve(process.cwd(), scriptRelativePath);
    if (!fs.existsSync(scriptPath)) {
      if (isEngine) return resolve(computeQuantAnalyticsFallback(inputPayload));
      if (isRisk) return resolve(computeRiskFallback(inputPayload));
      return reject(new Error(`Script not found: ${scriptRelativePath}`));
    }

    const child = spawn('python3', [scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        const out = resolveFallback(reject, new Error(`Python script ${scriptRelativePath} timed out after ${timeoutMs}ms`));
        if (out !== undefined) resolve(out);
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      if (err?.code === 'ENOENT') {
        pythonUnavailable = true;
      }
      if (!settled) {
        settled = true;
        const out = resolveFallback(reject, err);
        if (out !== undefined) resolve(out);
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (code !== 0) {
        const out = resolveFallback(reject, new Error(`Python ${scriptRelativePath} exited ${code}: ${stderr || stdout}`));
        if (out !== undefined) resolve(out);
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (err) {
        const out = resolveFallback(reject, new Error(`Invalid JSON from ${scriptRelativePath}: ${err.message}`));
        if (out !== undefined) resolve(out);
      }
    });

    child.stdin.write(JSON.stringify(inputPayload));
    child.stdin.end();
  });
}
