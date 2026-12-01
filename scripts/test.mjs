import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

// The launcher runs the installed Desktop app as Node (ELECTRON_RUN_AS_NODE=1).
// Resolution order: explicit DSH_ELECTRON, then the running Harness runtime, then
// the per-platform default install location.
function candidates() {
  const found = [];
  if (process.env.DSH_ELECTRON) found.push(process.env.DSH_ELECTRON);
  if (process.env.DSH_NODE_EXECUTABLE) found.push(process.env.DSH_NODE_EXECUTABLE);
  if (process.platform === 'darwin') {
    found.push('/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness');
  } else if (process.platform === 'win32') {
    // DSH_INSTALL_DIR = <root>/resources/app.asar/dsh/node_modules/@deepseek-ai/dsh
    const anchor = process.env.DSH_INSTALL_DIR;
    if (anchor) found.push(join(resolve(anchor, '../../../../../..'), 'DeepSeek Harness.exe'));
    for (const base of [process.env.LOCALAPPDATA, process.env.PROGRAMFILES]) {
      if (base) found.push(join(base, 'Programs', 'DeepSeek Harness', 'DeepSeek Harness.exe'));
      if (base) found.push(join(base, 'DeepSeek Harness', 'DeepSeek Harness.exe'));
    }
  } else {
    found.push('/usr/bin/deepseek-harness', '/opt/DeepSeek Harness/deepseek-harness');
  }
  return found.filter(Boolean);
}

const electron = candidates().find(path => existsSync(path));
if (!electron) {
  throw new Error(
    'Cannot locate the DeepSeek Harness Electron executable. '
    + 'Set DSH_ELECTRON to its full path, or run inside DSH where DSH_NODE_EXECUTABLE is provided.\n'
    + 'Tried:\n  ' + candidates().join('\n  '),
  );
}

const files = readdirSync('test').filter(x => x.endsWith('.test.mjs')).map(x => 'test/' + x);
const result = spawnSync(electron, ['--expose-internals', '--import', './test/host-resolution.mjs', '--test', ...files], {
  stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
