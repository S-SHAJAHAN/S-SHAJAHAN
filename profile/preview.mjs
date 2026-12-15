// Local preview of README.md in light and dark at GitHub's README width.
//   node profile/preview.mjs              serves http://localhost:4173
//   node profile/preview.mjs out.html     writes one self-contained page instead
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
async function page(inline) {
  const readme = await readFile(new URL('README.md', root), 'utf8');
  const column = async theme => {
    let html = readme.replace(/<picture><source[^>]*srcset="([^"]+)"><img src="([^"]+)"/g, (_, dark, light) => `<picture><img src="${theme === 'dark' ? dark : light}"`);
    if (inline) for (const [, src] of html.matchAll(/src="(profile\/cards\/[^"]+)"/g)) {
      html = html.replace(`"${src}"`, `"data:image/svg+xml;base64,${(await readFile(new URL(src, root))).toString('base64')}"`);
    }
    return `<section class="${theme}"><h2>${theme === 'dark' ? 'Dark' : 'Light'}</h2><article>${html}</article></section>`;
  };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Profile README preview</title>
<meta name="claude:search" content="Preview of a GitHub profile README built from animated SVG cards made of squares, shown in light and dark at GitHub's README width.">
<meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}body{margin:0;font:16px/1.5 -apple-system,"Segoe UI",Helvetica,Arial,sans-serif}
section{padding:24px 16px 40px}h2{max-width:846px;margin:0 auto 12px;font-size:16px}article{max-width:846px;margin:auto}
p{margin:0 0 16px}img{max-width:100%;vertical-align:middle}.light{background:#fff;color:#1f2328}.dark{background:#0d1117;color:#f0f6fc}
</style></head><body>${await column('light')}${await column('dark')}</body></html>`;
}

if (process.argv[2]) {
  await writeFile(process.argv[2], await page(true));
  console.log(`Wrote ${process.argv[2]}`);
} else {
  createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    try {
      if (path === '/') return res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(await page(false));
      if (!/^\/profile\/cards\/[\w-]+\.svg$/.test(path)) throw new Error('not found');
      const svg = await readFile(new URL(path.slice(1), root));
      res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(svg);
    } catch { res.writeHead(404).end('Not found'); }
  }).listen(4173, '127.0.0.1', () => console.log('Preview: http://localhost:4173'));
}
