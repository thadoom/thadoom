import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as icons from 'simple-icons';
import { STACK, keysOf } from './stack.mjs';

test('package.json gives node plus every dependency', () => {
  assert.deepEqual(keysOf('package.json', '{"dependencies":{"next":"1"},"devDependencies":{"vitest":"1"}}'), ['file:package.json', 'next', 'vitest']);
  assert.deepEqual(keysOf('package.json', 'not json'), []);
});

test('Cargo.toml reads only dependency sections', () => {
  const toml = '[package]\nname = "x"\n[dependencies]\ntauri = "2"\nserde = { version = "1" }\n[dev-dependencies]\nrusqlite = "1"\n[target.x.dependencies.redis]\nversion = "1"\n';
  assert.deepEqual(keysOf('Cargo.toml', toml), ['crate:tauri', 'crate:serde', 'crate:rusqlite', 'crate:redis']);
});

test('python, docker and wrangler', () => {
  assert.deepEqual(keysOf('requirements.txt', 'FastAPI==0.1\n# c\nredis>=4\n'), ['py:fastapi', 'py:redis']);
  assert.deepEqual(keysOf('compose.yaml', 'services:\n  db:\n    image: postgres:16\n'), ['file:docker', 'image:postgres']);
  assert.deepEqual(keysOf('wrangler.toml', '[[d1_databases]]\n'), ['file:wrangler', 'file:d1']);
});

test('every dictionary slug exists in simple-icons and labels fit the column', () => {
  const missing = [...new Set([...STACK.values()].map((e) => e.slug))].filter((s) => !icons['si' + s[0].toUpperCase() + s.slice(1)]);
  assert.deepEqual(missing, []);
  for (const e of STACK.values()) assert.ok(e.label.length <= 14, e.label);
});
