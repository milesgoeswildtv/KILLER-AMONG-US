import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, cp, mkdir, mkdtemp, readFile, rename, rm, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brandCard, castIds, standardDownloads } from './build-branded-art.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'public');
const destination = join(root, '.site-assets');
const cache = join(root, '.art-cache');
const recipe = await readFile(new URL('./build-branded-art.mjs', import.meta.url));
const art = new Map();
for (const id of castIds) {
  for (const type of ['cover', 'suspect', 'killer', 'profile']) {
    if (id === 'highsmokezz' && type === 'profile') continue;
    art.set(join('characters', id, type + '.webp'), [id, type]);
  }
}
for (const [name, card] of Object.entries(standardDownloads)) {
  art.set(join('suspects', 'standard-card', name), card);
}

await mkdir(cache, { recursive: true });
const work = await mkdtemp(join(cache, 'build-'));
try {
  // Assemble from the current public tree so removed and renamed files cannot linger in a release.
  const site = join(work, 'site');
  await cp(source, site, {
    recursive: true, mode: constants.COPYFILE_FICLONE,
    filter: path => !art.has(relative(source, path)),
  });
  for (const [path, [id, type]] of art) {
    const original = await readFile(join(source, path));
    const key = createHash('sha256').update(recipe).update(path.split(sep).join('/')).update(original).digest('hex');
    const cached = join(cache, key + (path.toLowerCase().endsWith('.png') ? '.png' : '.webp'));
    const exists = await stat(cached).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (!exists) {
      const temp = join(work, type + (path.toLowerCase().endsWith('.png') ? '.png' : '.webp'));
      await brandCard(original, temp, id, type);
      await rename(temp, cached);
    }
    await copyFile(cached, join(site, path), constants.COPYFILE_FICLONE);
  }
  await rm(destination, { recursive: true, force: true });
  await rename(site, destination);
  console.log(`Prepared public assets with ${art.size} branded cards and dossiers.`);
} finally {
  await rm(work, { recursive: true, force: true });
}
