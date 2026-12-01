import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const services = [
  { name: 'SERVER', color: '\x1b[36m', args: ['--prefix', 'server', 'run', 'dev'] },
  { name: 'CLIENT', color: '\x1b[35m', args: ['--prefix', 'client', 'run', 'dev'] },
];

const reset = '\x1b[0m';
const children = [];

function prefixStream(stream, label, color) {
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      console.log(`${color}[${label}]${reset} ${line}`);
    }
  });
  stream.on('end', () => {
    if (buffer) {
      console.log(`${color}[${label}]${reset} ${buffer}`);
    }
  });
}

for (const svc of services) {
  const child = spawn(npmCmd, svc.args, {
    cwd: process.cwd(),
    shell: isWin,
    stdio: ['inherit', 'pipe', 'pipe'],
  });

  prefixStream(child.stdout, svc.name, svc.color);
  prefixStream(child.stderr, svc.name, svc.color);

  child.on('exit', (code) => {
    if (code !== null && code !== 0) {
      console.error(`${svc.color}[${svc.name}]${reset} exited with code ${code}`);
    }
  });

  children.push(child);
}

function shutdown() {
  for (const child of children) {
    if (child.pid) {
      if (isWin) {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } else {
        child.kill('SIGTERM');
      }
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
