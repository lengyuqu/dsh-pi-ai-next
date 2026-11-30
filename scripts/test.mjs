import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
const electron = process.env.DSH_ELECTRON || '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness';
const files = readdirSync('test').filter(x => x.endsWith('.test.mjs')).map(x => 'test/' + x);
const result = spawnSync(electron, ['--expose-internals', '--import', './test/host-resolution.mjs', '--test', ...files], {
  stdio: 'inherit', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
