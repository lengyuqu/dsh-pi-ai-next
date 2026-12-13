// Deliberately inspect only Git's allowlisted index, never untracked backups.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
if (!files.length) throw new Error('No tracked files to audit');
const forbiddenPaths = /^(?:backups|artifacts|node_modules|upstream\/(?:lib|locale))\/|(?:^|\/)\.env(?:\.|$)|\.log$/;
const approvedRoot = new Set(['.gitignore', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'cordis.patch.yml',
  'README.md', 'VALIDATION.md', 'THIRD_PARTY_NOTICES.md', 'UPSTREAM.md', 'LICENSE', 'CHANGELOG.md', 'icon.svg']);
const allowedPath = file => approvedRoot.has(file)
  || /^(?:\.github\/workflows\/ci\.yml|(?:src|upstream\/src)\/[^/]+\.ts|(?:scripts|test)\/[^/]+\.mjs|locale\/[^/]+\.json|lib\/[^/]+\.js(?:\.map)?|upstream\/(?:package\.json|SHA256SUMS))$/.test(file);
const checks = [
  ['personal home path', /\/(?:Users|home)\/[A-Za-z0-9_.-]+\//],
  ['Windows user path', /[A-Z]:\\Users\\[^\\]+\\/i],
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,}/],
  ['API key', /sk-(?:proj-)?[A-Za-z0-9_-]{24,}/],
  ['AWS access key', /(?:AKIA|ASIA)[A-Z0-9]{16}/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
];
const errors = [];
for (const file of files) {
  if (forbiddenPaths.test(file) || !allowedPath(file)) {
    errors.push(`${file}: forbidden or unapproved path`);
    continue; // Do not read accidentally staged local backups or unknown files.
  }
  const bytes = execFileSync('git', ['show', `:${file}`]);
  const text = bytes.toString('utf8');
  for (const [label, pattern] of checks) if (pattern.test(text)) errors.push(`${file}: ${label}`);
}
if (errors.length) throw new Error('Publication audit failed (contents omitted):\n' + errors.join('\n'));
for (const [bundle, entry] of [['lib/adapter.js', 'src/index.ts'], ['lib/provider-row.js', 'src/provider-row.ts']]) {
  const map = JSON.parse(readFileSync(bundle + '.map', 'utf8'));
  assert(!map.sourceRoot);
  for (let i = 0; i < map.sources.length; i++) {
    assert(/^\.\.\/src\/[^/]+\.ts$/.test(map.sources[i]), 'Unexpected source map path');
    assert.equal(map.sourcesContent[i], readFileSync('lib/' + map.sources[i], 'utf8'));
  }
  // Each bundle's recorded hash must match its own bytes.
  const hash = createHash('sha256').update(readFileSync(bundle)).digest('hex');
  assert(readFileSync('lib/index.js', 'utf8').includes(hash), `Recorded hash for ${bundle} is stale`);
}
console.log(`Public index audited: ${files.length} files; source maps and bundle hashes match`);
