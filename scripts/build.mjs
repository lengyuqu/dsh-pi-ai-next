import { build } from 'esbuild';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const pkg = JSON.parse(await readFile(new URL('../node_modules/pi-ai-sdk-next/package.json', import.meta.url)));
if (pkg.version !== '1.10.0') throw new Error(`Unexpected SDK version: ${pkg.version}`);
// This bundle's own version, reported by the update check.
const own = JSON.parse(await readFile(new URL('../package.json', import.meta.url)));
await mkdir(new URL('../lib/', import.meta.url), { recursive: true });
/** Redirect every pi-ai import to the isolated alias, keeping it external. */
const privateSdkAlias = { name: 'private-sdk-alias', setup(builder) {
  builder.onResolve({ filter: /^@earendil-works\/pi-ai(?:\/|$)/ }, args => ({
    path: args.path.replace('@earendil-works/pi-ai', 'pi-ai-sdk-next'), external: true,
  }));
} };
const shared = {
  bundle: true, packages: 'external', platform: 'node', format: 'esm',
  plugins: [privateSdkAlias], target: 'node22', sourcemap: true, sourcesContent: true,
  // The bundle's own version, so runtime code (the update tool) can report it without a file read.
  define: { __DSH_PI_AI_NEXT_VERSION__: JSON.stringify(own.version) },
};
await build({ ...shared, entryPoints: ['src/index.ts'], outfile: 'lib/adapter.js' });
// The provider-row entry is a separate plugin module the Host loads by its own specifier.
await build({ ...shared, entryPoints: ['src/provider-row.ts'], outfile: 'lib/provider-row.js' });
const hash = createHash('sha256').update(await readFile('lib/adapter.js')).digest('hex');
const rowHash = createHash('sha256').update(await readFile('lib/provider-row.js')).digest('hex');
await writeFile('lib/index.js', `// Generated local overlay entry. Host dependencies remain shared; pi-ai stays private.
import * as adapter from './adapter.js';
export * from './adapter.js';
export const sdkVersion = ${JSON.stringify(pkg.version)};
export const adapterSha256 = ${JSON.stringify(hash)};
export const pluginVersion = ${JSON.stringify(own.version)};
export const providerRowSha256 = ${JSON.stringify(rowHash)};
export function apply(ctx, config) {
  adapter.apply(ctx, config);
  ctx.logger.info('dsh-pi-ai-next active: pi-ai SDK ' + sdkVersion + '; bundle ' + pluginVersion + '; Anthropic message threads disabled');
}
`);
console.log(`Built DSH adapter with pi-ai ${pkg.version}; sha256=${hash}; provider-row sha256=${rowHash}`);