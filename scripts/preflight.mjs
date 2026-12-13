// Read only the adapter config; never access credential stores or print headers/keys.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { resolveProfiles } from '../src/config.ts';
if (!process.env.DSH_INSTALL_DIR || !process.env.DSH_PROFILE_DIR) {
  throw new Error('Set DSH_INSTALL_DIR to the installed DSH package and DSH_PROFILE_DIR to your profile directory');
}
const hostRequire = createRequire(resolve(process.env.DSH_INSTALL_DIR, 'package.json'));
const { parse } = hostRequire('yaml');
const file = resolve(process.env.DSH_PROFILE_DIR, 'cordis.patch.yml');
const patches = parse(readFileSync(file, 'utf8'), {
  customTags: [{ tag: 'tag:yaml.org,2002:js', resolve: value => value }],
});
const candidates = patches.filter(row => row.id === 'llm-pi-ai');
if (candidates.length !== 1) throw new Error('Expected exactly one llm-pi-ai user patch; manual review required');
const profiles = resolveProfiles(candidates[0].config?.providers ?? {}, 'deferred');
let failures = 0;
for (const [provider, profile] of profiles) {
  const errors = [...profile.modelErrors].map(([model, error]) => ({ model, error }));
  failures += errors.length + (profile.catalogError ? 1 : 0);
  console.log(JSON.stringify({ provider, models: profile.piProvider?.getModels().length ?? 0,
    catalogError: profile.catalogError ?? null, modelErrors: errors }));
}
if (failures) throw new Error(`Preflight refused: ${failures} model/catalog errors`);
resolveProfiles(candidates[0].config?.providers ?? {});
const defaultConfig = patches.findLast(row => row.id === 'agent-default-model')?.config;
if (defaultConfig && profiles.has(defaultConfig.provider)) {
  const model = profiles.get(defaultConfig.provider).piProvider.getModels().find(m => m.id === defaultConfig.model);
  if (!model) throw new Error('Configured default model is missing from the new catalog');
  console.log(`Default model verified: ${defaultConfig.provider}/${defaultConfig.model}`);
}
console.log(`Preflight passed: ${profiles.size} existing provider routes are serviceable with SDK 1.10.0`);
