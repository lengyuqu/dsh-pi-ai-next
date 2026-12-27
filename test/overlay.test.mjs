import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as overlay from '../lib/index.js';
import { LlmAdapter } from '@deepseek-ai/dsh-llm';
import { applyEntryPatches } from '@deepseek-ai/cordis-plugin-include';
import { EntryGroup } from '@deepseek-ai/cordis-plugin-loader';
import { createRequire } from 'node:module';
const hostRequire = createRequire(resolve(process.env.DSH_INSTALL_DIR, 'package.json'));
const { parse } = hostRequire('yaml');
// The Host's own range evaluator, so this test asserts the semantics DSH applies.
const semver = hostRequire('semver');

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('package.json', root)));

test('overlay pins private SDK 1.12.0 and shares DSH adapter identity', () => {
  assert.equal(overlay.sdkVersion, '1.12.0');
  assert.equal(manifest.dependencies['pi-ai-sdk-next'], 'npm:@earendil-works/pi-ai@1.12.0');
  assert.equal(manifest.dependencies['@earendil-works/pi-ai'], undefined);
  assert.equal(manifest.devDependencies['@earendil-works/pi-ai'], '1.12.0');
  const sdk = JSON.parse(readFileSync(new URL('node_modules/pi-ai-sdk-next/package.json', root)));
  assert.equal(sdk.version, '1.12.0');
  assert.equal(manifest.version, '0.5.0');
  assert.equal(overlay.pluginVersion, manifest.version);
  assert(overlay.PiAiAdapter.prototype instanceof LlmAdapter);
  const hostSdk = JSON.parse(readFileSync(resolve(process.env.DSH_INSTALL_DIR, '../../@earendil-works/pi-ai/package.json')));
  assert.equal(hostSdk.version, '1.11.0', 'built-in SDK must remain untouched');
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
  // The range starts at the host release this overlay was rebased onto and
  // stops before the next minor. The 0.3 host adapter API cannot be covered.
  assert.equal(manifest.engines.dsh, '>=0.4.0-rc.1 <0.5.0-0');
});

test('the DSH support range covers every 0.4.x release and stops before 0.5.0', () => {
  // A range rather than a caret, so the 0.5.0 boundary is stated rather than
  // implied. Evaluated with the Host's own semver, which is what DSH applies.
  const range = manifest.engines.dsh;
  const accepts = version => semver.satisfies(version, range, { includePrerelease: true });

  for (const version of ['0.4.0-rc.1', '0.4.0-rc.2', '0.4.0', '0.4.7']) {
    assert.ok(accepts(version), `expected ${version} to be supported`);
  }
  // 0.5.0 is outside the declared support boundary, including its prereleases.
  for (const version of ['0.5.0', '0.5.0-rc.1', '0.5.0-alpha.1', '0.6.0']) {
    assert.ok(!accepts(version), `expected ${version} to be refused`);
  }
  // Older host adapter APIs cannot be covered by this rebased source.
  for (const version of ['0.3.0-rc.1', '0.3.0-rc.4', '0.3.7', '0.4.0-alpha.3']) {
    assert.ok(!accepts(version), `expected ${version} to be refused`);
  }
});

test('the Anthropic protocol is built through the settings-capable factory', () => {
  // pi-ai 1.10 added `claudeCodeToolNames`, which `streamSimple` does not accept;
  // `anthropicMessagesStreams()` is the entry point that applies it to every
  // request, so the protocol table must go through it rather than the plain api.
  const built = readFileSync(new URL('lib/adapter.js', root), 'utf8');
  // The factory is imported and called with an empty settings object; esbuild
  // mangles the local name, so assert on the import and the call shape.
  assert.match(built, /anthropic-messages\.js|anthropicMessagesStreams|anthropic-messages["']/);
  assert.match(built, /"anthropic-messages":\s*\(\)\s*=>\s*\w+\(\{\}\)|'anthropic-messages':\s*\(\)\s*=>\s*\w+\(\{\}\)/);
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
