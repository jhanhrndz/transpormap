import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const output = join(root, 'dist');
const templatePath = join(root, 'src/pwa/service-worker.template.js');
const template = await readFile(templatePath, 'utf8');

async function filesBelow(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(entry => entry.isDirectory()
    ? filesBelow(join(directory, entry.name))
    : [join(directory, entry.name)]));
  return nested.flat();
}

const index = await readFile(join(output, 'index.html'));
const assetFiles = (await filesBelow(output))
  .filter(path => path !== join(output, 'service-worker.js'))
  .map(path => `/${relative(output, path).replaceAll('\\', '/')}`)
  .sort();
const precache = [...new Set(['/', ...assetFiles])];
const hash = createHash('sha256').update(index).update(template);
for (const asset of assetFiles) hash.update(asset).update(await readFile(join(output, asset.slice(1))));
const version = hash.digest('hex').slice(0, 16);
const worker = template
  .replace('__CACHE_NAME__', JSON.stringify(`transpormap-shell-${version}`))
  .replace('__PRECACHE_URLS__', JSON.stringify(precache));

await writeFile(join(output, 'service-worker.js'), worker, 'utf8');
