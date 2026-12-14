// Checks that THIRD_PARTY_NOTICES.txt credits every library in package-lock.json and src-tauri/Cargo.lock: node tools/check-notices.mjs
import { readFileSync } from 'node:fs';

const notices = readFileSync('THIRD_PARTY_NOTICES.txt', 'utf8').replace(/\r\n?/g, '\n');
const credited = new Set([...notices.matchAll(/^(\S+) — /gm)].map(m => m[1]));
const unbuilt = /^In Cargo\.lock but not built into the app: (.*)\.$/m.exec(notices)?.[1].split(', ') ?? [];

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const npm = Object.entries(lock.packages).filter(([dir, entry]) => dir && !entry.dev)
  .map(([dir]) => dir.split('node_modules/').pop()).filter(name => !name.startsWith('@types/'));
const cargo = readFileSync('src-tauri/Cargo.lock', 'utf8').split('[[package]]').slice(1)
  .filter(block => /^source = /m.test(block)).map(block => /^name = "(.+)"/m.exec(block)[1]);

const missing = [...new Set([...npm.filter(name => !credited.has(name)),
  ...cargo.filter(name => !credited.has(name) && !unbuilt.includes(name))])];
if (missing.length) {
  console.log('FAIL notices  THIRD_PARTY_NOTICES.txt has no entry for:');
  for (const name of missing) console.log(`    ${name}`);
  console.log('    Regenerate it with: node tools/notices.mjs');
  process.exit(1);
}
console.log(`ok   notices  THIRD_PARTY_NOTICES.txt credits every library (${new Set(npm).size} npm, ${new Set(cargo).size} Rust)`);
