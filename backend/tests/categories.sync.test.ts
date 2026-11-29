import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { CATEGORIES } from '../src/constants/categories';

// `npm test` runs from backend/, so the repo root is one level up; fall back to the file location.
const root = [path.resolve(process.cwd(), '..'), path.resolve(__dirname, '../..')]
  .find((c) => fs.existsSync(path.join(c, 'database/schema.sql'))) ?? path.resolve(__dirname, '../..');
const list = (src: string) => [...src.matchAll(/'([a-z]+)'/g)].map((m) => m[1]);

test('backend CATEGORIES, schema.sql ENUM and frontend constants stay identical', () => {
  const schema = fs.readFileSync(path.join(root, 'database/schema.sql'), 'utf8');
  const enumSrc = /category\s+ENUM\(([^)]*)\)/.exec(schema)?.[1] ?? '';
  assert.deepEqual(list(enumSrc), [...CATEGORIES], 'schema.sql products.category ENUM differs from backend/src/constants/categories.ts');

  const front = fs.readFileSync(path.join(root, 'frontend/src/constants/categories.ts'), 'utf8');
  const ids = [...front.matchAll(/id:\s*'([a-z]+)'/g)].map((m) => m[1]);
  assert.deepEqual(ids, [...CATEGORIES], 'frontend/src/constants/categories.ts differs from backend/src/constants/categories.ts');
});
