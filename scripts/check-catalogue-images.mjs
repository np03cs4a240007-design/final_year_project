// Development tool: checks the sample catalogue photos before seeding. Every photo must pass the
// same inspection as an owner's upload and have a credits entry; credits and candidates for
// items no longer in the catalogue are removed.
//   node scripts/check-catalogue-images.mjs
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CATALOGUE } from '../server/src/db/seeds/demo-catalogue.js';
import { inspectImage } from '../server/src/utils/imageInspect.js';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../server/src/db/seeds/catalogue-images');
const keys = Object.values(CATALOGUE).flat().map(([key]) => key);
const credits = JSON.parse(await readFile(path.join(DIR, 'credits.json'), 'utf8'));
const candidatesPath = path.join(DIR, 'candidates.json');
const candidates = existsSync(candidatesPath) ? JSON.parse(await readFile(candidatesPath, 'utf8')) : {};

const problems = [];
const withPhoto = [];
for (const key of keys) {
  const file = path.join(DIR, `${key}.jpg`);
  if (!existsSync(file)) continue;
  const result = inspectImage(await readFile(file));
  if (result.error) problems.push(`${key}: ${result.error}`);
  else if (!credits[key]) problems.push(`${key}: no credits entry`);
  else withPhoto.push(key);
}
const stale = Object.keys(credits).filter((key) => !keys.includes(key));
for (const key of stale) delete credits[key];
for (const key of Object.keys(candidates)) if (!keys.includes(key)) delete candidates[key];
await writeFile(path.join(DIR, 'credits.json'), `${JSON.stringify(credits, null, 2)}\n`);
await writeFile(candidatesPath, `${JSON.stringify(candidates, null, 2)}\n`);

const licences = {};
for (const key of withPhoto) licences[credits[key].license] = (licences[credits[key].license] ?? 0) + 1;
console.log(`${withPhoto.length} of ${keys.length} items have a checked, credited photo (${Object.entries(licences).map(([l, n]) => `${n} ${l}`).join(', ')}).`);
if (stale.length) console.log(`Removed credits for items no longer in the catalogue: ${stale.join(', ')}`);
console.log(`Without a photo: ${keys.filter((key) => !existsSync(path.join(DIR, `${key}.jpg`))).join(', ') || 'none'}`);
if (problems.length) {
  console.log(`Problems:\n  ${problems.join('\n  ')}`);
  process.exitCode = 1;
}
