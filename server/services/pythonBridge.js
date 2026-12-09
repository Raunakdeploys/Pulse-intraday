import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { computeQuantAnalyticsFallback, evaluatePortfolioRiskFallback } from './quantFallback.js';

export function runPythonScript(scriptRelativePath, inputPayload, timeoutMs = 10000) {
  const isEngine = scriptRelativePath.endsWith('analytics/engine.py');
  const isRisk = scriptRelativePath.endsWith('analytics/risk.py');

  function runFallback() {
    if (isEngine) return computeQuantAnalyticsFallback(inputPayload);
    if (isRisk) return evaluatePortfolioRiskFallback(inputPayload);
    return null;
  }

  return new Promise((resolve, reject) => {
    const scriptPath = path.resolve(process.cwd(), scriptRelativePath);
    if (!fs.existsSync(scriptPath)) {
      const fb = runFallback();
      if (fb) return resolve(fb);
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
        const fb = runFallback();
        if (fb) resolve(fb);
        else reject(new Error(`Python script ${scriptRelativePath} timed out after ${timeoutMs}ms`));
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
      if (!settled) {
        settled = true;
        const fb = runFallback();
        if (fb) resolve(fb);
        else reject(err);
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (code !== 0) {
        const fb = runFallback();
        if (fb) return resolve(fb);
        reject(new Error(`Python ${scriptRelativePath} exited ${code}: ${stderr || stdout}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (err) {
        const fb = runFallback();
        if (fb) resolve(fb);
        else reject(new Error(`Invalid JSON from ${scriptRelativePath}: ${err.message}`));
      }
    });

    child.stdin.write(JSON.stringify(inputPayload));
    child.stdin.end();
  });
}
