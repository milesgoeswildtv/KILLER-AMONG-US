import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readdir,readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here=relative=>fileURLToPath(new URL(relative,import.meta.url));
const base=process.env.LOCKDOWN_APP_BASE||'/realtime/';
const out=process.env.LOCKDOWN_APP_DIST||here('./dist-realtime');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function gamePackage(){
  return {name:'lockdown-game-package',apply:'build',async writeBundle(){
    const files=await readdir(join(out,'assets'),{recursive:true,withFileTypes:true});
    const paths=files.filter(f=>f.isFile()&&/\.(?:js|css|glb|ogg|m4a|webp|png)$/.test(f.name))
      .map(f=>join(f.parentPath,f.name).slice(out.length+1));
    paths.push('lockdown.webmanifest');
    paths.sort();
    const assets=await Promise.all(paths.map(async path=>{
      const bytes=await readFile(join(out,path));
      return {path,bytes:bytes.byteLength,sha256:hash(bytes)};
    }));
    const version=hash(JSON.stringify(assets));
    await writeFile(join(out,'lockdown-package.json'),JSON.stringify({version,assets}));
  }};
}
export default defineConfig({
  root:here('./realtime'),
  base,
  publicDir:here('./public'),
  plugins:[gamePackage()],
  build:{outDir:out,emptyOutDir:true},
});
