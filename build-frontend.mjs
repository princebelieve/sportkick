import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const value = process.env.SPOTKICK_API_ORIGIN;
const api = new URL(value ?? '');
if (api.protocol !== 'https:' || api.origin !== value) {
  throw new Error('SPOTKICK_API_ORIGIN must be an HTTPS origin without a path or trailing slash.');
}

const output = new URL('./dist/', import.meta.url);
await mkdir(output, { recursive: true });
await cp(new URL('./public/', import.meta.url), output, { recursive: true });
for (const file of ['index.html', 'withdrawal-review.html']) {
  const page = new URL(file, output);
  const html = await readFile(page, 'utf8');
  await writeFile(page, html.replace('<title>', '<meta name="spotkick-api-origin" content="' + api.origin + '"><title>'));
}
