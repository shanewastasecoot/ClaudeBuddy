/**
 * launch.mjs — starts Claude Buddy from a terminal (`npm start`).
 *
 * Why not `electron .`? Terminals spawned by VS Code export ELECTRON_RUN_AS_NODE=1,
 * which makes electron.exe behave like plain Node and the app crash. This launcher
 * removes that variable, starts the app detached, and returns straight away.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = resolve(root, 'node_modules', 'electron');
const pathFile = resolve(electronDir, 'path.txt');

if (!existsSync(pathFile)) {
  console.error('Electron is not installed yet. Run:  npm install');
  process.exit(1);
}
const exe = resolve(electronDir, 'dist', readFileSync(pathFile, 'utf8').trim());
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(exe, [root, ...process.argv.slice(2)], { env, detached: true, stdio: 'ignore' });
child.unref();
console.log('Claude Buddy is dropping in. Right-click him (or the tray icon) for options.');
