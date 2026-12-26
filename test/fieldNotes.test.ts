import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../styles/preset-style-9/captions.mjs', import.meta.url));

test('Field Notes captions take their times from the words heard, and leave out what stands behind the speaker', async () => {
  const root = await mkdtemp(join(tmpdir(), 'field-'));
  try {
    await mkdir(join(root, 'production'));
    await writeFile(join(root, 'index.html'), '<div id="main" data-duration="3.00"></div>');
    await writeFile(join(root, 'production/words.json'), JSON.stringify([['what', 0.5], ['it', 0.8], ['costs', 1.2], ['your', 2], ['time.', 2.3]].map(([text, start]) => ({ text, start, end: Number(start) + 0.2 }))));
    await writeFile(join(root, 'production/captions.txt'), 'what | it |\n- costs\nyour thyme {colour=#ff5a24 keep=true}\n');
    const said = String(execFileSync(process.execPath, [script, root]));
    const made = await readFile(join(root, 'compositions/captions.html'), 'utf8');
    assert.match(made, /id="cap-001"[^>]*data-start="0.46" data-duration="0.70"[^>]*data-words="0.04 0.34"/);
    assert.match(made, /id="cap-002"[^>]*data-start="1.96" data-duration="1.04"[^>]*data-colour="#ff5a24"/);
    assert.doesNotMatch(made, /costs/);
    assert.match(said, /"your thyme" was heard as "your time\."/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
