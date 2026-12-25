// Report 19429499: "unable to find the extension". The app links to one release file; the build makes it and the
// release script attaches it. This holds the three places to the same name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const file = (p: string): string => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');
const NAME = 'jobleft-chrome-extension.zip';

test('Settings links to the extension zip that each release carries', () => {
  assert.ok(file('apps/ui/src/screens/Settings.tsx').includes(`releases/latest/download/${NAME}`), 'Settings does not link to the zip');
  assert.ok(file('.github/workflows/publik-build.yml').includes(`path: ${NAME}`), 'the build does not keep the zip');
  assert.ok(file('scripts/publik-release.sh').includes(`EXT="${NAME}"`), 'the release script does not attach the zip');
});
