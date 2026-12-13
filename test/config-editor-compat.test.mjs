import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { registerHooks } from 'node:module';
import { parse, stringify } from 'yaml';
const shim = new URL('./config-editor-host-ops.mjs', import.meta.url).href;
// Redirect every `@deepseek-ai/dsh-app-boot` import except the shim's own, so the
// test and the Host's ConfigEditor share one fixture-aware reconcile.
registerHooks({ resolve(specifier, context, next) {
  const from = context.parentURL ?? '';
  if (specifier === '@deepseek-ai/dsh-app-boot' && !from.endsWith('/config-editor-host-ops.mjs')) {
    return { url: shim, shortCircuit: true };
  }
  return next(specifier, context);
} });
const { ConfigEditor } = await import('@deepseek-ai/dsh-config-editor');
const { composeEntries, loadProfileDirectory, readProfilePatches, setFixtureRoot } = await import('@deepseek-ai/dsh-app-boot');
const { installConfigEditorBridge } = await import('../src/config-editor-compat.ts');
// Cordis 4.2 exposes the root context under a symbol, not a `root` property; a plain
// `ctx.root` here would hide the bug the bridge must not reintroduce.
const { Context } = await import('@deepseek-ai/cordis');
const slot = 'llm-pi-ai';
const base = '@deepseek-ai/dsh-llm-pi-ai';
const replacement = 'dsh-pi-ai-next';

async function fixture(t, user = [{ id: slot, config: { providers: { fixture: { models: [{ id: 'before' }] } } } }]) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-config-save-test-'));
  const absolute = await realpath(dir);
  // Compare against the realpath of tmpdir too: Windows expands 8.3 short names
  // (ADMINI~1 -> Administrator) during realpath, so the raw tmpdir prefix differs.
  const tmpRoot = await realpath(tmpdir());
  t.after(async () => {
    assert.equal(await realpath(dir), absolute);
    assert(absolute.startsWith(tmpRoot + sep) || absolute.startsWith('/private' + tmpRoot + sep));
    await rm(absolute, { recursive: true });
  });
  const home = join(dir, 'home'); await mkdir(home);
  const bundles = ['fixture-base', 'fixture-next'];
  async function putBundle(name, patches) {
    const folder = join(dir, 'node_modules', name); await mkdir(folder, { recursive: true });
    await writeFile(join(folder, 'package.json'), JSON.stringify({ name, version: '1.0.0', dsh: { bundle: { patch: './patch.yml' } } }));
    await writeFile(join(folder, 'patch.yml'), stringify(patches));
  }
  await putBundle(bundles[0], [{ insert: [{ id: slot, name: base, config: { baseMarker: 'ignored-original' } }] }]);
  await putBundle(bundles[1], [{ insert: [{ id: slot, name: replacement, config: {} }] }]);
  const manifest = { name: 'fixture-profile', private: true, dsh: { profile: { bundles } } };
  await writeFile(join(dir, 'package.json'), JSON.stringify(manifest));
  const patchPath = join(dir, 'cordis.patch.yml'); await writeFile(patchPath, stringify(user));
  // 0.3.0 reads overlays from `overlayPaths`; `overlays` was the 0.2 name.
  const profileContext = { name: 'fixture', dir, home, cwd: dir, patchPath,
    installAnchor: join(process.env.DSH_INSTALL_DIR, 'package.json'), startedBundles: bundles,
    overlayPaths: [], overlays: [], telemetryDisabledEnv: undefined };
  let reconciles = 0, validations = 0, failures = 0, exclusive = 0;
  const entry = { options: {}, fiber: { state: 2, resolveConfig(value) { validations++; if (value.invalid) throw new Error('fixture schema rejection'); } } };
  const ctx = { profileContext, get(name) { return name === 'hmr' ? { async runExclusive(fn) { exclusive++; return fn(); } } : undefined; } };
  // A real Cordis context is a Proxy that throws on a service property it was not
  // given; mirror that so a stray `ctx.root` read fails here instead of in production.
  const rootFixture = { async fixtureReconcile(patches, refresh) {
    reconciles++;
    if (refresh && failures > 0) { failures--; throw new Error('fixture activation failure'); }
    const selected = composeEntries([patches]).filter(row => row.id === slot).at(-1);
    entry.options = structuredClone(selected);
  } };
  Object.defineProperty(ctx, 'root', {
    get() { throw new Error('cannot get property "root" without inject'); },
    configurable: true,
  });
  ctx[Context.root] = rootFixture;
  const editor = Object.create(ConfigEditor.prototype);
  editor.ownerContext = ctx;
  editor.entries = () => [entry];
  // 0.3.0's ConfigEditor reconciles through its own import; point that at this fixture.
  setFixtureRoot(ctx[Context.root]);
  await ctx[Context.root].fixtureReconcile(readProfilePatches('dsh', profileContext));
  const before = await readFile(patchPath, 'utf8');
  return { dir, home, ctx, editor, entry, patchPath, manifest, before,
    counts: () => ({ reconciles, validations, exclusive }), failActivation() { failures = 1; },
    async user() { return parse(await readFile(patchPath, 'utf8')); },
    async disable() { manifest.dsh.profile.bundles = bundles.slice(0, 1); await writeFile(join(dir, 'package.json'), JSON.stringify(manifest)); },
  };
}
const nextConfig = { providers: { fixture: { models: [{ id: 'after' }] } } };

test('reproduces original Host error, then persists through scoped bridge', async t => {
  const f = await fixture(t);
  await assert.rejects(f.editor.edit(f.entry, () => nextConfig), /overridden by a home patch/);
  assert.equal(await readFile(f.patchPath, 'utf8'), f.before);
  const dispose = installConfigEditorBridge(f.editor, f.ctx); t.after(dispose);
  await f.editor.edit(f.entry, () => nextConfig);
  assert.deepEqual((await f.user())[0], { id: slot, config: nextConfig });
  assert.deepEqual(f.entry.options.config, nextConfig);
  assert.deepEqual(f.editor.configuration()[0].inherited, {});
  assert(f.counts().validations >= 2 && f.counts().exclusive >= 2);
});

test('new patch is id-only and saved values survive bundle disable', async t => {
  const f = await fixture(t, []);
  const dispose = installConfigEditorBridge(f.editor, f.ctx); t.after(dispose);
  await f.editor.edit(f.entry, () => nextConfig);
  assert.deepEqual(await f.user(), [{ id: slot, config: nextConfig }]);
  dispose(); await f.disable();
  const effective = composeEntries([readProfilePatches('dsh', f.ctx.profileContext)]).find(row => row.id === slot);
  assert.equal(effective.name, base); assert.deepEqual(effective.config, nextConfig);
});

test('reset uses replacement inherited config and removes only target config', async t => {
  const f = await fixture(t);
  const dispose = installConfigEditorBridge(f.editor, f.ctx); t.after(dispose);
  await f.editor.edit(f.entry, (_current, inherited) => { assert.deepEqual(inherited, {}); return inherited; });
  assert.deepEqual(await f.user(), []);
});

test('real home and command-line overrides still refuse writes', async t => {
  for (const kind of ['home', 'cli']) await t.test(kind, async t => {
    const f = await fixture(t);
    const override = { id: slot, config: { providers: { overridden: {} } } };
    if (kind === 'home') await writeFile(join(f.home, 'cordis.patch.yml'), stringify([override]));
    // 0.3.0 loads command-line overlays from file paths (`overlayPaths`), not inline objects.
    else {
      const overlayPath = join(f.dir, 'cli-overlay.yml');
      await writeFile(overlayPath, stringify([override]));
      f.ctx.profileContext.overlayPaths.push(overlayPath);
    }
    const dispose = installConfigEditorBridge(f.editor, f.ctx); t.after(dispose);
    await assert.rejects(f.editor.edit(f.entry, () => nextConfig), /overridden by a home patch/);
    assert.equal(await readFile(f.patchPath, 'utf8'), f.before);
  });
});

test('schema rejection and failed activation leave disk intact', async t => {
  const f = await fixture(t);
  const dispose = installConfigEditorBridge(f.editor, f.ctx); t.after(dispose);
  await assert.rejects(f.editor.edit(f.entry, () => ({ invalid: true })), /schema rejection/);
  assert.equal(await readFile(f.patchPath, 'utf8'), f.before);
  f.failActivation();
  await assert.rejects(f.editor.edit(f.entry, () => nextConfig), /activation failure/);
  assert.equal(await readFile(f.patchPath, 'utf8'), f.before);
});

test('unrelated edit delegates and cleanup restores instance descriptors', async t => {
  const f = await fixture(t);
  let delegated = 0;
  const nativeEdit = f.editor.edit;
  Object.defineProperty(f.editor, 'edit', { value: async () => { delegated++; }, configurable: true });
  const previous = Object.getOwnPropertyDescriptor(f.editor, 'edit');
  const dispose = installConfigEditorBridge(f.editor, f.ctx);
  await f.editor.edit({ options: { id: 'unrelated', name: 'other' } }, () => ({}));
  assert.equal(delegated, 1);
  dispose(); assert.deepEqual(Object.getOwnPropertyDescriptor(f.editor, 'edit'), previous);
  Reflect.deleteProperty(f.editor, 'edit'); assert.equal(f.editor.edit, nativeEdit);
});

test('unexpected duplicate topology fails closed without writing', async t => {
  const f = await fixture(t);
  const dispose = installConfigEditorBridge(f.editor, f.ctx); t.after(dispose);
  const path = join(f.dir, 'node_modules/fixture-next/patch.yml');
  const patches = parse(await readFile(path, 'utf8'));
  patches[0].insert.push({ id: slot, name: 'unexpected' });
  await writeFile(path, stringify(patches));
  await assert.rejects(f.editor.edit(f.entry, () => nextConfig), /requires exactly/);
  assert.equal(await readFile(f.patchPath, 'utf8'), f.before);
});

test('cleanup does not overwrite a later wrapper or resurrect the disposed bridge', async t => {
  const f = await fixture(t);
  const dispose = installConfigEditorBridge(f.editor, f.ctx);
  const bridge = f.editor.edit;
  const later = async (...args) => bridge(...args);
  Object.defineProperty(f.editor, 'edit', { value: later, configurable: true });
  dispose(); assert.equal(f.editor.edit, later);
  await assert.rejects(f.editor.edit(f.entry, () => nextConfig), /overridden by a home patch/);
});

test('implementation-specific config selectors become rollback-safe id-only patches', async t => {
  const f = await fixture(t, [{ id: slot, name: replacement, disabled: false, config: { old: true } }]);
  const dispose = installConfigEditorBridge(f.editor, f.ctx); t.after(dispose);
  await f.editor.edit(f.entry, () => nextConfig);
  assert.deepEqual(await f.user(), [{ id: slot, name: replacement, disabled: false }, { id: slot, config: nextConfig }]);
});