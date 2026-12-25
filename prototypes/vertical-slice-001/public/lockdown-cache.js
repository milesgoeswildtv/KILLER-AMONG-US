const prefix='lockdown-static-';
const scope=new URL(self.registration.scope);
const packageManifest=new URL('lockdown-package.json',scope).href;
const activeBuilds=new Map();

function ownAsset(url){
  const path=url.pathname.slice(scope.pathname.length);
  return url.origin===scope.origin&&url.pathname.startsWith(scope.pathname)&&
    ((path.startsWith('assets/')&&!path.startsWith('assets/behind-the-degens/'))||path==='lockdown.webmanifest');
}
const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
async function prepare(port,clientId){
  const response=await fetch(packageManifest,{cache:'no-store'});
  if(!response.ok)throw Error('Game package is unavailable.');
  const manifest=await response.json();
  const name=prefix+manifest.version;
  const existing=await caches.has(name);
  const cache=await caches.open(name);
  const marker=new URL('lockdown-package-ready',scope).href;
  try{
    let done=0;
    if(!await cache.match(marker)){
      for(const asset of manifest.assets){
        const url=new URL(asset.path,scope);
        if(!ownAsset(url))throw Error('Unexpected game file in package.');
        const file=await fetch(url,{cache:'no-store'});
        if(!file.ok||await digest(await file.clone().arrayBuffer())!==asset.sha256)throw Error('Game file verification failed.');
        await cache.put(url,file);
        port.postMessage({done:++done,total:manifest.assets.length});
      }
      await cache.put(marker,new Response(JSON.stringify(manifest)));
    }
    // A live client continues using the package it prepared. Navigation and API traffic stay online.
    if(clientId)activeBuilds.set(clientId,name);
    port.postMessage({version:manifest.version});
  }catch(error){
    if(!existing)await caches.delete(name);
    throw error;
  }
}

let preparing;
self.addEventListener('message',event=>{
  const path=event.source?.url&&new URL(event.source.url);
  if(event.data?.type!=='prepare-lockdown'||!event.ports[0]||!path||
     path.origin!==scope.origin||!path.pathname.startsWith(scope.pathname))return;
  const port=event.ports[0];
  if(preparing){port.postMessage({error:'A game package is already being prepared.'});return;}
  preparing=prepare(port,event.source.id).catch(error=>{port.postMessage({error:error.message});}).finally(()=>{preparing=null;});
  event.waitUntil(preparing);
});
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||event.request.mode==='navigate'||!ownAsset(new URL(event.request.url)))return;
  const name=activeBuilds.get(event.clientId);
  event.respondWith((async()=>{
    if(name&&await caches.has(name)){
      const stored=await (await caches.open(name)).match(event.request);
      if(stored)return stored;
    }
    try{
      return await fetch(event.request);
    }catch(error){
      // Hashed Vite assets can be recovered after a worker restart without mismatching releases.
      if(/\/assets\/[\w-]+-[\w-]{8}\.(?:js|css)$/.test(new URL(event.request.url).pathname)){
        const cached=await caches.match(event.request);
        if(cached)return cached;
      }
      throw error;
    }
  })());
});
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
