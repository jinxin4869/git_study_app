import test from 'node:test';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generate, check, refreshCatalog, pruneTexts } from './license-inventory.mjs';

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'git-study-licenses-'));
  mkdirSync(join(root, 'node_modules/alpha/dist/compiled/vendor'), { recursive: true });
  writeFileSync(join(root, 'node_modules/alpha/package.json'), JSON.stringify({ name: 'alpha', version: '1.0.0' }));
  writeFileSync(join(root, 'node_modules/alpha/LICENSE'), 'MIT\nCopyright Example\n');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { alpha: '1.0.0' } }));
  writeFileSync(join(root, 'node_modules/alpha/dist/compiled/vendor/NOTICE'), 'Vendor attribution\n');
  writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ packages: { '': {}, 'node_modules/alpha': { version: '1.0.0', license: 'MIT' }, 'node_modules/optional-platform': { version: '2.0.0', license: 'MPL-2.0', optional: true } } }));
  return root;
}
test('records all locked packages, nested notices and uninstalled platform scope', () => {
  const root = fixture();
  try {
    const data = generate(root, 'test-profile');
    assert.equal(data.packages.length, 2);
    assert.equal(data.packages[0].notices.length, 2);
    assert.equal(data.packages[1].evidence, 'not-installed');
    assert.equal(check(root), 1);
    const text = data.texts[data.packages[0].notices[0].sha256];
    assert.match(readFileSync(join(root, text.file), 'utf8'), /Copyright|attribution/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('detects changed license text and stale lockfile', () => {
  const root = fixture();
  try {
    const data = generate(root, 'test-profile');
    writeFileSync(join(root, Object.values(data.texts)[0].file), 'tampered');
    assert.throws(() => check(root), /Notice changed/);
    generate(root, 'test-profile');
    writeFileSync(join(root, 'package-lock.json'), '{}');
    assert.throws(() => check(root), /regenerated/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('does not follow license symlinks and rejects stale installed versions and unsafe profiles', () => {
  const root = fixture();
  try {
    const external = join(root, 'private.txt'); writeFileSync(external, 'outside package');
    symlinkSync(external, join(root, 'node_modules/alpha/COPYING'));
    assert.equal(generate(root, 'test-profile').packages[0].notices.length, 2);
    assert.throws(() => generate(root, '../escape'), /Invalid profile/);
    writeFileSync(join(root, 'node_modules/alpha/package.json'), JSON.stringify({ version: '9.0.0' }));
    assert.throws(() => generate(root, 'test-profile'), /differs from lockfile/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('does not export files from linked packages or lockfile path traversal', () => {
  const root = fixture();
  try {
    rmSync(join(root, 'node_modules/alpha'), { recursive: true });
    mkdirSync(join(root, 'external')); writeFileSync(join(root, 'external/package.json'), '{"version":"1.0.0"}');
    symlinkSync(join(root, 'external'), join(root, 'node_modules/alpha'));
    assert.throws(() => generate(root, 'test-profile'), /outside node_modules/);
    writeFileSync(join(root, 'package-lock.json'), JSON.stringify({ packages: { '../outside': { version: '1' } } }));
    assert.throws(() => generate(root, 'test-profile'), /Invalid locked package path/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('checks font hashes and original license catalog integrity', () => {
  const root = fixture();
  try {
    generate(root, 'test-profile');
    mkdirSync(join(root, 'public/fonts'), { recursive: true });
    writeFileSync(join(root, 'public/licenses/font-binaries.json'), JSON.stringify({ fonts: [{ file: 'public/fonts/invalid.woff2', sha256: 'invalid', sourceUrl: 'https://fonts.gstatic.com/font.woff2' }] }));
    assert.throws(() => check(root), /Pinned font/);
    rmSync(join(root, 'public/licenses/font-binaries.json'));
    writeFileSync(join(root, 'public/licenses/sources.json'), JSON.stringify({ packages: [{ name: 'alpha', version: '1.0.0', file: '../escape', sha256: 'invalid' }], fonts: { licenses: [] } }));
    assert.throws(() => check(root), /catalog changed/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('distinguishes publisher README statements from bundled license text', () => {
  const root = fixture();
  try {
    rmSync(join(root, 'node_modules/alpha/LICENSE'));
    rmSync(join(root, 'node_modules/alpha/dist'), { recursive: true });
    writeFileSync(join(root, 'node_modules/alpha/README.md'), '# Alpha\nUsage\n\n## License\nMIT, author Example\n');
    const data = generate(root, 'test-profile');
    assert.equal(data.packages[0].evidence, 'metadata-only');
    assert.equal(data.packages[0].notices.length, 0);
    assert.equal(data.packages[0].contexts[0].fromLine, 4);
    assert.equal(check(root), 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('refreshes the direct dependency catalog after a version update', () => {
  const root = fixture();
  try {
    mkdirSync(join(root, 'public/licenses/packages'), { recursive: true });
    writeFileSync(join(root, 'public/licenses/packages/alpha.txt'), 'MIT\nCopyright Example\n');
    const sha256 = '0'.repeat(64);
    writeFileSync(join(root, 'public/licenses/sources.json'), JSON.stringify({ packages: [{ name: 'alpha', version: '1.0.0', license: 'MIT', source: 'node_modules/alpha/LICENSE', file: 'public/licenses/packages/alpha.txt', sha256 }], fonts: { licenses: [] } }));
    writeFileSync(join(root, 'node_modules/alpha/package.json'), JSON.stringify({ name: 'alpha', version: '1.1.0' }));
    writeFileSync(join(root, 'node_modules/alpha/LICENSE'), 'MIT\nCopyright 2026 Example\n');
    const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'));
    lock.packages['node_modules/alpha'].version = '1.1.0';
    writeFileSync(join(root, 'package-lock.json'), JSON.stringify(lock));
    assert.deepEqual(refreshCatalog(root), ['alpha']);
    generate(root, 'test-profile');
    assert.equal(check(root), 1);
    assert.match(readFileSync(join(root, 'public/licenses/packages/alpha.txt'), 'utf8'), /2026/);
    assert.deepEqual(refreshCatalog(root), []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('removes texts no record references and reports them until removed', () => {
  const root = fixture();
  try {
    generate(root, 'test-profile');
    const leftover = 'public/licenses/dependency-texts/' + 'f'.repeat(64) + '.txt';
    writeFileSync(join(root, leftover), 'notice of a previous version');
    assert.throws(() => check(root), /Unreferenced license text.*fff/);
    assert.deepEqual(pruneTexts(root), [leftover]);
    assert.equal(check(root), 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('lists every stale upstream evidence entry in one message', () => {
  const root = fixture();
  try {
    generate(root, 'test-profile');
    writeFileSync(join(root, 'public/licenses/upstream-evidence.json'), JSON.stringify({ packages: [{ name: 'alpha', version: '0.9.0' }, { name: 'optional-platform', version: '1.0.0' }] }));
    assert.throws(() => check(root), /Upstream evidence is stale: alpha, optional-platform/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
test('keeps the served README table in step with the direct dependency catalog', () => {
  const root = fixture();
  try {
    mkdirSync(join(root, 'public/licenses/packages'), { recursive: true });
    writeFileSync(join(root, 'public/licenses/packages/alpha.txt'), 'MIT\nCopyright Example\n');
    const sha256 = createHash('sha256').update('MIT\nCopyright Example\n').digest('hex');
    writeFileSync(join(root, 'public/licenses/sources.json'), JSON.stringify({ packages: [{ name: 'alpha', version: '1.0.0', license: 'MIT', source: 'node_modules/alpha/LICENSE', file: 'public/licenses/packages/alpha.txt', sha256 }], fonts: { licenses: [] } }));
    writeFileSync(join(root, 'public/licenses/README.md'), '| Package | Version | License text |\n| --- | --- | --- |\n| alpha | 0.9.0 | [MIT](packages/alpha.txt) |\n');
    refreshCatalog(root);
    generate(root, 'test-profile');
    assert.match(readFileSync(join(root, 'public/licenses/README.md'), 'utf8'), /\| alpha \| 1\.0\.0 \|/);
    assert.equal(check(root), 1);
    writeFileSync(join(root, 'public/licenses/README.md'), '| alpha | 0.9.0 | [MIT](packages/alpha.txt) |\n');
    assert.throws(() => check(root), /README table is stale: alpha/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
