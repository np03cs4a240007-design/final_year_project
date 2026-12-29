// Development tool: finds one photo per sample catalogue item on Wikimedia Commons and saves it
// to server/src/db/seeds/catalogue-images/<key>.jpg, with credits.json recording the source,
// author and licence of each file. Only public-domain and CC0 files are accepted, so no
// attribution is legally required; it is still kept. Files whose titles suggest people are
// skipped. Candidates are listed in candidates.json so a photo can be swapped after review:
//   node scripts/fetch-catalogue-images.mjs                 fetch missing photos
//   node scripts/fetch-catalogue-images.mjs --only=key1,key2 --review   search and list candidates only
//   node scripts/fetch-catalogue-images.mjs --only=key --pick=2 --use-saved   use the 3rd listed candidate
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { CATALOGUE } from '../server/src/db/seeds/demo-catalogue.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(root, 'server/src/db/seeds/catalogue-images');
const USER_AGENT = 'EquipShare/0.1 (academic project; development seed data)';
const API = 'https://commons.wikimedia.org/w/api.php';
const PEOPLE = /\b(man|men|woman|women|boy|girl|people|person|child|children|kid|worker|workers|portrait|selfie|wedding|crowd|soldier|student|students|family|couple|team|player|musician|band|dj|singer|lady|guy)\b/i;

// --flag (no value) means true.
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const only = args.only ? new Set(args.only.split(',')) : null;
const pick = Number(args.pick ?? 0);

// Wikimedia asks clients to back off when rate limited; wait as long as it says (or 30 s).
async function politeFetch(url) {
  for (let attempt = 1; ; attempt += 1) {
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
    if (res.status !== 429 || attempt >= 4) return res;
    const wait = Number(res.headers.get('retry-after')) || 30;
    console.log(`   rate limited; waiting ${wait} s`);
    await sleep(wait * 1000);
  }
}

const stripHtml = (value) => String(value ?? '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const isFree = (meta) => /^(pd|cc0)/i.test(meta?.License?.value ?? '') || /public domain|^cc0|^pd/i.test(meta?.LicenseShortName?.value ?? '');

async function search(term) {
  const params = new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrsearch: `${term} filetype:bitmap`, gsrlimit: '50',
    prop: 'imageinfo', iiprop: 'url|extmetadata|size|mime', iiurlwidth: '1000', iiextmetadatafilter: 'License|LicenseShortName|Artist',
  });
  const res = await politeFetch(`${API}?${params}`);
  if (!res.ok) throw new Error(`search "${term}": HTTP ${res.status}`);
  const data = await res.json();
  return Object.values(data.query?.pages ?? {})
    .sort((a, b) => a.index - b.index)
    .map((page) => ({ title: page.title, info: page.imageinfo?.[0] }))
    .filter(({ title, info }) => info && /image\/(jpeg|png)/.test(info.mime) && isFree(info.extmetadata)
      && !PEOPLE.test(title) && info.width >= 640 && info.width / info.height >= 1.0 && info.width / info.height <= 2.2);
}

await mkdir(OUT, { recursive: true });
const creditsPath = path.join(OUT, 'credits.json');
const candidatesPath = path.join(OUT, 'candidates.json');
const credits = existsSync(creditsPath) ? JSON.parse(await readFile(creditsPath, 'utf8')) : {};
const candidates = existsSync(candidatesPath) ? JSON.parse(await readFile(candidatesPath, 'utf8')) : {};
const missing = [];

for (const [, items] of Object.entries(CATALOGUE)) {
  for (const item of items) {
    const [key, , , , , , , , , , , terms] = item;
    if (only && !only.has(key)) continue;
    const file = path.join(OUT, `${key}.jpg`);
    // A photo without a credits entry is fetched again, so every saved photo has its source recorded.
    if (!only && existsSync(file) && credits[key]) continue;
    try {
      let found = candidates[key];
      if (!found || (only && !args['use-saved'])) {
        found = [];
        for (const term of terms) {
          found.push(...(await search(term)).map(({ title, info }) => ({
            title, page: info.descriptionurl, url: info.thumburl ?? info.url, width: info.thumbwidth ?? info.width,
            license: stripHtml(info.extmetadata?.LicenseShortName?.value), author: stripHtml(info.extmetadata?.Artist?.value).slice(0, 120),
          })));
          await sleep(1500);
        }
        candidates[key] = found.slice(0, 8);
      }
      // --review: only search and save the candidates, for a person to look at before choosing.
      if (args.review) {
        await writeFile(candidatesPath, `${JSON.stringify(candidates, null, 2)}
`);
        console.log(`review ${key}: ${candidates[key].length} candidates`);
        continue;
      }
      const chosen = candidates[key][pick];
      if (!chosen) { missing.push(key); console.log(`-- ${key}: no public-domain/CC0 photo found`); continue; }
      const image = await politeFetch(chosen.url);
      if (!image.ok) throw new Error(`download HTTP ${image.status}`);
      await writeFile(file, Buffer.from(await image.arrayBuffer()));
      credits[key] = { title: chosen.title, source: chosen.page, author: chosen.author || 'unknown', license: chosen.license };
      console.log(`ok ${key}: ${chosen.title} (${chosen.license})`);
      // Saved after every photo, so an interrupted run never leaves photos without credits.
      await writeFile(creditsPath, `${JSON.stringify(credits, null, 2)}
`);
      await writeFile(candidatesPath, `${JSON.stringify(candidates, null, 2)}
`);
      await sleep(1500);
    } catch (error) {
      missing.push(key);
      console.log(`!! ${key}: ${error.message}`);
    }
  }
}
await writeFile(creditsPath, `${JSON.stringify(credits, null, 2)}\n`);
await writeFile(candidatesPath, `${JSON.stringify(candidates, null, 2)}\n`);
console.log(`\n${Object.keys(credits).length} photos recorded; missing: ${missing.join(', ') || 'none'}`);
