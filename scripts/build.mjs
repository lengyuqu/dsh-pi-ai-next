import { build } from 'esbuild';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const pkg = JSON.parse(await readFile(new URL('../node_modules/pi-ai-sdk-next/package.json', import.meta.url)));
if (pkg.version !== '1.9.1') throw new Error(`Unexpected SDK version: ${pkg.version}`);
await mkdir(new URL('../lib/', import.meta.url), { recursive: true });
await build({
  entryPoints: ['src/index.ts'], outfile: 'lib/adapter.js',
  bundle: true, packages: 'external', platform: 'node', format: 'esm',
  plugins: [{ name: 'private-sdk-alias', setup(builder) {
    builder.onResolve({ filter: /^@earendil-works\/pi-ai(?:\/|$)/ }, args => ({
      path: args.path.replace('@earendil-works/pi-ai', 'pi-ai-sdk-next'), external: true,
    }));
  } }],
  target: 'node22', sourcemap: true, sourcesContent: true,
});
const hash = createHash('sha256').update(await readFile('lib/adapter.js')).digest('hex');
await writeFile('lib/index.js', `// Generated local overlay entry. Host dependencies remain shared; pi-ai stays private.\nimport * as adapter from './adapter.js';\nexport * from './adapter.js';\nexport const sdkVersion = ${JSON.stringify(pkg.version)};\nexport const adapterSha256 = ${JSON.stringify(hash)};\nexport function apply(ctx, config) {\n  adapter.apply(ctx, config);\n  ctx.logger.info('dsh-pi-ai-next active: pi-ai SDK ' + sdkVersion + '; Anthropic message threads disabled');\n}\n`);
console.log(`Built DSH adapter with pi-ai ${pkg.version}; sha256=${hash}`);
