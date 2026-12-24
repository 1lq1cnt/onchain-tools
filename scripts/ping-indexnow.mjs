import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
const sitemapPath = path.join(ROOT, 'docs', 'sitemap.xml');

if (!fs.existsSync(sitemapPath)) {
  console.log('[indexnow] sitemap.xml not built yet, skipping.');
  process.exit(0);
}

const xml = fs.readFileSync(sitemapPath, 'utf8');
const urlList = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);
const keyLocation = `${config.siteUrl.replace(/\/$/, '')}/${config.indexNowKey}.txt`;
const host = new URL(config.siteUrl).host;

try {
  const keyCheck = await fetch(keyLocation, { signal: AbortSignal.timeout(6000) });
  if (!keyCheck.ok) {
    console.log(`[indexnow] Live key ${keyLocation} returned HTTP ${keyCheck.status} (GitHub Pages not live yet). Will ping on next run.`);
    process.exit(0);
  }
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host,
      key: config.indexNowKey,
      keyLocation,
      urlList
    }),
    signal: AbortSignal.timeout(10000)
  });
  console.log(`[indexnow] Submitted ${urlList.length} URLs -> HTTP ${res.status}`);
} catch (err) {
  console.warn(`[indexnow] Skipped (${err.message})`);
}
