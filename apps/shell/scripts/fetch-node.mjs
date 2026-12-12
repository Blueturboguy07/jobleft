// Fetches the official Node 24 runtime the bundle ships as its sidecar, verifies it against nodejs.org's SHASUMS256.txt,
// and puts it at src-tauri/binaries/node-<target triple>[.exe]. Safe to run again (skips when present).
// Usage: node apps/shell/scripts/fetch-node.mjs [--target darwin-arm64|darwin-x64|darwin-universal|win-x64]
//   (default: this machine)
// darwin-universal: the darwin-arm64 AND the darwin-x64 archive, each verified, joined with `lipo -create` into
//   node-universal-apple-darwin (the name the Tauri bundler wants for `tauri build --target universal-apple-darwin`).
//   The two one-architecture files stay too: the per-architecture cargo builds of a universal build copy them.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, copyFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const VERSION = 'v24.18.0';
const ROOT = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const argTarget = process.argv.indexOf('--target') >= 0 ? process.argv[process.argv.indexOf('--target') + 1] : null;
const target = argTarget ?? (process.platform === 'win32' ? 'win-x64' : 'darwin-arm64');
const SPECS = {
  'darwin-arm64': { archive: `node-${VERSION}-darwin-arm64.tar.gz`, inner: `node-${VERSION}-darwin-arm64/bin/node`, out: 'node-aarch64-apple-darwin', archs: 'arm64' },
  'darwin-x64': { archive: `node-${VERSION}-darwin-x64.tar.gz`, inner: `node-${VERSION}-darwin-x64/bin/node`, out: 'node-x86_64-apple-darwin', archs: 'x86_64' },
  'win-x64': { archive: `node-${VERSION}-win-x64.zip`, inner: `node-${VERSION}-win-x64/node.exe`, out: 'node-x86_64-pc-windows-msvc.exe' },
};
if (!SPECS[target] && target !== 'darwin-universal') throw new Error(`unknown target ${target}`);
const outDir = join(ROOT, 'apps/shell/src-tauri/binaries');
mkdirSync(outDir, { recursive: true });
const base = `https://nodejs.org/dist/${VERSION}/`;
let sums = null;

/** The sorted architectures of a Mach-O file, e.g. "arm64 x86_64". */
const archsOf = (file) => execFileSync('lipo', ['-archs', file], { encoding: 'utf8' }).trim().split(/\s+/).sort().join(' ');

async function fetchOne(spec) {
  const out = join(outDir, spec.out);
  if (existsSync(out)) { console.log(`present: ${out}`); return out; }
  sums ??= await (await fetch(base + 'SHASUMS256.txt')).text();
  const want = sums.split('\n').find((l) => l.trim().endsWith(' ' + spec.archive) || l.trim().endsWith('  ' + spec.archive))?.split(/\s+/)[0];
  if (!want) throw new Error(`no checksum for ${spec.archive}`);
  const buf = Buffer.from(await (await fetch(base + spec.archive)).arrayBuffer());
  const got = createHash('sha256').update(buf).digest('hex');
  if (got !== want) throw new Error(`checksum mismatch for ${spec.archive}: ${got} != ${want}`);
  const work = join(tmpdir(), `jobleft-node-${Date.now()}`); mkdirSync(work, { recursive: true });
  const archive = join(work, spec.archive); writeFileSync(archive, buf);
  if (spec.archive.endsWith('.zip')) execFileSync(process.platform === 'win32' ? 'tar' : 'unzip', process.platform === 'win32' ? ['-xf', archive, '-C', work] : ['-q', archive, '-d', work]);
  else execFileSync('tar', ['-xzf', archive, '-C', work]);
  copyFileSync(join(work, spec.inner), out); // a copy, not a rename: the temp folder may sit on another drive (Windows runners: C: vs D:)
  rmSync(work, { recursive: true, force: true });
  if (spec.archs && archsOf(out) !== spec.archs) throw new Error(`${out} is ${archsOf(out)}, not ${spec.archs}`);
  console.log(`fetched ${spec.archive} (sha256 ok) -> ${out}`);
  return out;
}

if (target === 'darwin-universal') {
  const arm = await fetchOne(SPECS['darwin-arm64']);
  const x64 = await fetchOne(SPECS['darwin-x64']);
  const out = join(outDir, 'node-universal-apple-darwin');
  if (existsSync(out) && archsOf(out) === 'arm64 x86_64') console.log(`present: ${out}`);
  else {
    rmSync(out, { force: true });
    execFileSync('lipo', ['-create', '-output', out, arm, x64]);
    if (archsOf(out) !== 'arm64 x86_64') throw new Error(`${out} is ${archsOf(out)}, not arm64 x86_64`);
    console.log(`lipo -create (arm64 + x86_64) -> ${out}`);
  }
} else {
  await fetchOne(SPECS[target]);
}
