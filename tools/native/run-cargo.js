const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const cargoHomeBin = path.join(os.homedir(), '.cargo', 'bin');
const env = { ...process.env };

if (fs.existsSync(cargoHomeBin)) {
  const currentPath = env.PATH || env.Path || '';
  const parts = currentPath.split(path.delimiter).filter(Boolean);
  if (!parts.some((p) => p.toLowerCase() === cargoHomeBin.toLowerCase())) {
    const nextPath = [cargoHomeBin, currentPath]
      .filter(Boolean)
      .join(path.delimiter);
    env.PATH = nextPath;
    if (process.platform === 'win32') {
      env.Path = nextPath;
    }
  }
}

const cargoExe =
  process.platform === 'win32' &&
  fs.existsSync(path.join(cargoHomeBin, 'cargo.exe'))
    ? path.join(cargoHomeBin, 'cargo.exe')
    : 'cargo';

const nativeDir = path.resolve(__dirname, '../../apps/native');
const args = process.argv.slice(2);

const child = spawn(cargoExe, args, {
  cwd: nativeDir,
  env,
  stdio: 'inherit',
});

child.on('error', (err) => {
  if (err.code === 'ENOENT') {
    console.error(
      'Cargo was not found on PATH or in ~/.cargo/bin. Install Rust via https://rustup.rs and retry.',
    );
    process.exit(1);
  }
  console.error(err);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
