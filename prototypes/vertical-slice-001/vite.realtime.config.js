import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { copyFile,mkdir,readdir,readFile,rename,rm,writeFile } from 'node:fs/promises';
import { join,resolve,sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here=relative=>fileURLToPath(new URL(relative,import.meta.url));
const base=process.env.LOCKDOWN_APP_BASE||'/realtime/';
const out=process.env.LOCKDOWN_APP_DIST?resolve(process.env.LOCKDOWN_APP_DIST):here('./dist-realtime');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const basisFiles={
  'basis_transcoder.js':'application/javascript',
  'basis_transcoder.wasm':'application/wasm',
};
function gamePackage(){
  return {name:'lockdown-game-package',configureServer(server){
    server.middlewares.use(async(request,response,next)=>{
      if(request.url?.startsWith(base+'assets/rig-preview'))request.url=request.url.replace('/rig-preview','/samoxic');
      const basisPrefix=base+'assets/basis/';
      const file=request.url?.startsWith(basisPrefix)?request.url.slice(basisPrefix.length).split('?')[0]:null;
      if(file&&Object.hasOwn(basisFiles,file)){
        try{
          const bytes=await readFile(new URL(import.meta.resolve('three/addons/libs/basis/'+file)));
          response.writeHead(200,{'Content-Type':basisFiles[file],'Content-Length':bytes.length});
          response.end(bytes);
        }catch(error){next(error);}
        return;
      }
      next();
    });
  },async writeBundle(){
    const assetsDir=join(out,'assets');
    await rm(join(assetsDir,'roster'),{recursive:true,force:true});
    const archives=join(assetsDir,'after-dark');
    await Promise.all((await readdir(archives)).filter(name=>/^(portrait|detail|cast)-/.test(name))
      .map(name=>rm(join(archives,name))));
    for(const suffix of ['', '-lod1', '-lod2'])await rename(join(assetsDir,`samoxic${suffix}.glb`),join(assetsDir,`rig-preview${suffix}.glb`));
    const transcoder=join(out,'assets','basis');
    await mkdir(transcoder,{recursive:true});
    for(const file of Object.keys(basisFiles)){
      const source=fileURLToPath(import.meta.resolve('three/addons/libs/basis/'+file));
      await copyFile(source,join(transcoder,file));
    }
    const files=await readdir(join(out,'assets'),{recursive:true,withFileTypes:true});
    const paths=files.filter(f=>f.isFile()&&/\.(?:js|css|glb|ogg|m4a|webp|avif|png|mp4|webm|ktx2|wasm)$/.test(f.name))
      .map(f=>join(f.parentPath,f.name).slice(out.length+1).split(sep).join('/'))
      .filter(path=>!path.startsWith('assets/behind-the-degens/'));
    // Navigable HTML stays online; the service worker prepares game assets.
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
  build:{outDir:out,emptyOutDir:true,rollupOptions:{input:{
    game:here('./realtime/index.html'),benchmark:here('./realtime/benchmark.html'),
  }}},
});
