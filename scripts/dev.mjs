import { spawn } from 'node:child_process';

const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

const services = [
  { name: 'SERVER', color: '\x1b[36m', args: ['--prefix', 'server', 'run', 'dev'] },
  { name: 'CLIENT', color: '\x1b[35m', args: ['--prefix', 'client', 'run', 'dev'] },
];

const reset = '\x1b[0m';
const dim = '\x1b[90m';
const children = [];
let shuttingDown = false;

console.log(`${dim}Starting Aeterna One CRM (SERVER + CLIENT)...${reset}`);

function prefixStream(stream, label, color, isError = false) {
  let buffer = '';
  const writeLine = (rawLine) => {
    const line = rawLine.replace(/\r/g, '');
    if (!line.trim()) return;
    const out = `${color}[${label}]${reset} ${line}`;
    if (isError) {
      console.error(out);
    } else {
      console.log(out);
    }
  };

  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      writeLine(line);
    }
  });
  stream.on('end', () => {
    if (buffer) {
      writeLine(buffer);
    }
  });
}

for (const svc of services) {
  const child = spawn(npmCmd, svc.args, {
    cwd: process.cwd(),
    shell: isWin,
    env: { ...process.env, FORCE_COLOR: '1' },
    stdio: ['inherit', 'pipe', 'pipe'],
  });

  prefixStream(child.stdout, svc.name, svc.color, false);
  prefixStream(child.stderr, svc.name, svc.color, true);

  child.on('exit', (code) => {
    if (!shuttingDown && code !== null && code !== 0) {
      console.error(`${svc.color}[${svc.name}]${reset} exited with code ${code}`);
    }
  });

  children.push(child);
}

function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${dim}Shutting down SERVER & CLIENT...${reset}`);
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
