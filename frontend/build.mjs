import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';

const value = process.env.SPOTKICK_API_ORIGIN;
const api = new URL(value ?? '');
if (api.protocol !== 'https:' || api.origin !== value) {
  throw new Error('SPOTKICK_API_ORIGIN must be an HTTPS origin without a path or trailing slash.');
}

const output = new URL('./dist/', import.meta.url);
await mkdir(output, { recursive: true });
await cp(new URL('./public/', import.meta.url), output, { recursive: true });
await mkdir(new URL('vendor/', output), { recursive: true });
for (const file of ['babylon.js', 'license.md', 'NOTICE.md']) {
  await cp(new URL('./node_modules/babylonjs/' + file, import.meta.url), new URL('vendor/' + file, output));
}
await cp(new URL('./node_modules/babylonjs-loaders/babylonjs.loaders.min.js', import.meta.url), new URL('vendor/babylon-loaders.js', output));
for (const file of ['index.html', 'withdrawal-review.html']) {
  const page = new URL(file, output);
  const html = await readFile(page, 'utf8');
  await writeFile(page, html.replace('<title>', '<meta name="spotkick-api-origin" content="' + api.origin + '"><title>'));
}
