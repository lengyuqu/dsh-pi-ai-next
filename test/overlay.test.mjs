import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as overlay from '../lib/index.js';
import { LlmAdapter } from '@deepseek-ai/dsh-llm';
import { applyEntryPatches } from '@deepseek-ai/cordis-plugin-include';
import { EntryGroup } from '@deepseek-ai/cordis-plugin-loader';
import { createRequire } from 'node:module';
const { parse } = createRequire(resolve(process.env.DSH_INSTALL_DIR, 'package.json'))('yaml');

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('package.json', root)));

test('overlay pins private SDK 1.10.0 and shares DSH adapter identity', () => {
  assert.equal(overlay.sdkVersion, '1.10.0');
  assert.equal(manifest.dependencies['pi-ai-sdk-next'], 'npm:@earendil-works/pi-ai@1.10.0');
  assert.equal(manifest.dependencies['@earendil-works/pi-ai'], undefined);
  const sdk = JSON.parse(readFileSync(new URL('node_modules/pi-ai-sdk-next/package.json', root)));
  assert.equal(sdk.version, '1.10.0');
  assert(overlay.PiAiAdapter.prototype instanceof LlmAdapter);
  const hostSdk = JSON.parse(readFileSync(resolve(process.env.DSH_INSTALL_DIR, '../../@earendil-works/pi-ai/package.json')));
  assert.equal(hostSdk.version, '1.9.0', 'built-in SDK must remain untouched');
});

test('overlay keeps the original row id, namespace and plugin contract', () => {
  assert.equal(overlay.name, 'llm-pi-ai');
  assert.deepEqual(overlay.inject, ['llm']);
  assert.equal(typeof overlay.Config, 'function');
  assert.equal(typeof overlay.apply, 'function');
  const patch = readFileSync(new URL('cordis.patch.yml', root), 'utf8');
  assert.equal(parse(patch)[0].insert[0].id, 'llm-pi-ai');
  assert.equal(parse(patch)[0].insert[0].name, 'dsh-pi-ai-next');
  const built = readFileSync(new URL('lib/adapter.js', root), 'utf8');
  assert.match(built, /from ["']pi-ai-sdk-next\//);
  assert.doesNotMatch(built, /from ["']@earendil-works\/pi-ai/);
  assert(!/^\s*(config|disabled):/m.test(patch));
  assert.equal(manifest.engines.dsh, '^0.3.0-rc.1');
});

test('actual Host patch composition and Loader choose one overlay entry and roll back to base', async () => {
  const base = [{ id: 'llm-pi-ai', name: '@deepseek-ai/dsh-llm-pi-ai' }];
  const bundle = parse(readFileSync(new URL('cordis.patch.yml', root), 'utf8'));
  const config = { providers: { fixture: { models: [{ id: 'same-model' }] } } };
  const user = [{ id: 'llm-pi-ai', config }];
  const warn = (...args) => assert.fail('Unexpected patch warning: ' + args.join(' '));
  for (const enabled of [true, false]) {
    // 0.3 returns `{ data, index }` from applyEntryPatches and takes the entry list itself in update().
    const { data: bundled } = applyEntryPatches(base, enabled ? bundle : [], warn);
    const { data: composed } = applyEntryPatches(bundled, user, warn);
    const selected = [];
    await EntryGroup.prototype.update.call({
      data: [], create: async entry => { selected.push(entry); },
      ctx: { logger: { error: error => { throw error; } } },
    }, composed);
    assert.equal(selected.length, 1, 'duplicate declarations must mount only one adapter');
    assert.equal(selected[0].name, enabled ? 'dsh-pi-ai-next' : '@deepseek-ai/dsh-llm-pi-ai');
    assert.deepEqual(selected[0].config, config);
  }
});