import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const api = join(root, 'projbackend');
const require = createRequire(join(api, 'package.json'));
const address = 'http://127.0.0.1:5555';

async function portAvailable() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', (error) => error.code === 'EADDRINUSE' ? resolve(false) : reject(error));
    probe.listen(5555, '127.0.0.1', () => probe.close(() => resolve(true)));
  });
}

try {
  if (!await portAvailable()) {
    console.log(`Port 5555 is already in use. Open ${address} if Studio is already running.`);
    console.log('Stop the existing viewer with Ctrl+C before starting another copy.');
  } else {
    const cli = join(dirname(require.resolve('prisma/package.json')), 'build', 'index.js');
    console.log(`Starting the MySQL database viewer at ${address}`);
    console.log('Keep this terminal open. Press Ctrl+C to stop the viewer.');
    const child = spawn(process.execPath, [cli, 'studio', '--port', '5555', '--browser', 'none'], {
      cwd: api,
      stdio: 'inherit',
      windowsHide: true,
      env: { ...process.env, CHECKPOINT_DISABLE: '1', PRISMA_HIDE_UPDATE_MESSAGE: '1' },
    });
    child.once('error', (error) => {
      console.error(`Cannot start the database viewer: ${error.message}`);
      process.exitCode = 1;
    });
    child.once('exit', (code, signal) => {
      process.exitCode = signal === 'SIGINT' || signal === 'SIGTERM' ? 0 : code ?? 1;
    });
    const stop = () => { if (child.exitCode === null) child.kill('SIGTERM'); };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
  }
} catch (error) {
  console.error(`Cannot start the database viewer: ${error.message}`);
  console.error('Run npm install from the project folder if Prisma is missing.');
  process.exitCode = 1;
}
