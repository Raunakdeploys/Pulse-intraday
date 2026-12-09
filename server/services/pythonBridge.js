import { spawn } from 'node:child_process';
import path from 'node:path';

export function runPythonScript(scriptRelativePath, inputPayload, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.resolve(process.cwd(), scriptRelativePath);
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
        reject(new Error(`Python script ${scriptRelativePath} timed out after ${timeoutMs}ms`));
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
        reject(err);
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (code !== 0) {
        reject(new Error(`Python ${scriptRelativePath} exited ${code}: ${stderr || stdout}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch (err) {
        reject(new Error(`Invalid JSON from ${scriptRelativePath}: ${err.message}`));
      }
    });

    child.stdin.write(JSON.stringify(inputPayload));
    child.stdin.end();
  });
}
