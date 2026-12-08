// Renders the Objects page's card thumbnails: node tools/render_thumbs.mjs [port] [id ...]
// Needs a built dist/ served on the port (default 8766), Playwright with Chromium, and Python with PIL.
// Writes thumbs/<id>.webp; run `node build.mjs` afterwards to ship them.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');     // a global install (NODE_PATH) is fine

const [port = '8766', ...only] = process.argv.slice(2);
const tmp = mkdtempSync(join(tmpdir(), 'thumbs-'));
mkdirSync('thumbs', { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 800, height: 800 }, deviceScaleFactor: 1 });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.type(), m.text()); });
page.on('pageerror', (e) => console.log('[page error]', e.message));
await page.goto(`http://localhost:${port}/objects.html?thumbs`);
await page.waitForFunction(() => window.__ready, null, { timeout: 120000 });
const ids = only.length ? only : await page.evaluate(() => window.__ids);
for (const id of ids) {
  const t = Date.now();
  const url = await page.evaluate((id) => window.__thumb(id, 560), id);
  const png = join(tmp, `${id}.png`);
  writeFileSync(png, Buffer.from(url.split(',')[1], 'base64'));
  execFileSync('python3', ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2], quality=84, method=6)', png, `thumbs/${id}.webp`]);
  console.log(id, `${((Date.now() - t) / 1000).toFixed(1)} s`);
}
await browser.close();
