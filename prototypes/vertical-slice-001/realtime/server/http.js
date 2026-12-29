import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomInt } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { createRealtime, prepareHq, addSeat, seat, input, command, tick, ROSTER } from './match.js';
import { defaultProfile, matchmakingLoadouts } from '../shared/loadouts.js';
import { editLoadout, profileView } from '../../../../server/degen-loadouts.js';
import { view } from './view.js';
import { BLACKOUT_RULES, V6_RULES, RULES } from '../shared/config.js';

export const FAST={...RULES,repair:4,extraction:6,intelligence:2.8,lootSearch:2.5,identify:1.2,
  fieldRevive:3,firstDown:16,secondDown:10,recoveryLock:7,recoveryWindow:33,secondaryRevive:6,
  natural:390,absolute:540,grace:100,allowance:{survivor:220,killer:150},
  trapArm:2,trapCooldown:5,sabotage:2,sabotageCooldown:10};
export const FAST_BLACKOUT={...BLACKOUT_RULES,repair:14,extraction:8,lootSearch:2.5,fieldRevive:3,firstDown:16,
  secondDown:10,recoveryLock:7,recoveryWindow:33,secondaryRevive:6,absolute:540,skillCheckMinInterval:5,skillCheckMaxInterval:9};
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const now=()=>performance.timeOrigin/1000+performance.now()/1000;
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../dist-realtime');
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json',
  '.webmanifest':'application/manifest+json','.ktx2':'image/ktx2','.wasm':'application/wasm','.avif':'image/avif','.webm':'video/webm','.webp':'image/webp','.png':'image/png','.glb':'model/gltf-binary','.ogg':'audio/ogg','.m4a':'audio/mp4','.mp4':'video/mp4'};
function json(res,status,data){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Authorization','X-Content-Type-Options':'nosniff'});
  res.end(JSON.stringify(data));
}
function rejection(message,status=400){return Object.assign(new Error(message),{status});}
async function body(req){
  if(!req.headers['content-type']?.includes('application/json'))throw rejection('Expected JSON.',415);
  const chunks=[];let total=0;
  for await(const chunk of req){
    total+=chunk.length;
    if(total>8192)throw rejection('Request too large.',413);
    chunks.push(chunk);
  }
  try{
    const data=JSON.parse(Buffer.concat(chunks));
    if(data&&typeof data==='object'&&!Array.isArray(data))return data;
  }catch{}
  throw rejection('Invalid JSON.');
}
async function serve(res,req,base,pathname){
  let name;
  try{name=decodeURIComponent(pathname);}catch{res.writeHead(400).end();return;}
  const path=resolve(base,'.'+(name.endsWith('/')?name+'index.html':name));
  if(!path.startsWith(base+sep)){res.writeHead(404).end();return;}
  try{
    const info=await stat(path);
    if(!info.isFile())throw new Error();
    res.writeHead(200,{'Content-Type':types[extname(path)]??'application/octet-stream','Content-Length':info.size,
      'Cache-Control':extname(path)==='.html'?'no-cache':'public, max-age=60','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin'});
    if(req.method==='HEAD'){res.end();return;}
    createReadStream(path).pipe(res);
  }catch{res.writeHead(404).end('Page unavailable');}
}
export function makeServer({rules=V6_RULES,fast=false,desktopRoot=root,legacyRoot=null,basePath='/realtime'}={}){
  const apiPath=basePath+'/api/';
  if(fast&&(rules===BLACKOUT_RULES||rules===V6_RULES))rules={...rules,...FAST_BLACKOUT};
  else if(fast&&rules===RULES)rules=FAST;
  const rooms=new Map(),sessions=new Map(),bursts=new Map(),profiles=new Map();
  const loadoutMode=rules.kitVersion===6;
  function localProfile(req,res) {
    let subject=req.headers.cookie?.match(/(?:^|; )dkc_preview=([A-Za-z0-9_-]{27})(?:;|$)/)?.[1];
    if(!subject||!profiles.has(subject)){
      subject=randomBytes(20).toString('base64url');
      profiles.set(subject,defaultProfile(subject));
      res.setHeader('Set-Cookie',`dkc_preview=${subject}; Path=${basePath}/; HttpOnly; SameSite=Strict; Max-Age=86400`);
    }
    return {subject,profile:profiles.get(subject)};
  }
  let stepTime=now();
  const timer=setInterval(()=>{
    const clock=now();
    if(clock-stepTime>.24)stepTime=clock-.24;
    while(clock-stepTime>=rules.step){
      stepTime+=rules.step;
      for(const room of rooms.values())tick(room,stepTime,rules.step);
    }
    if(bursts.size>1500)for(const [k,v] of bursts)if(clock-v.start>8)bursts.delete(k);
    for(const [code,s] of rooms){
      if(s.phase==='lobby'){
        const expired=s.players.filter(p=>!p.bot&&clock-(p.seenAt??s.createdAt)>s.rules.reconnect);
        if(expired.length){
          s.players=s.players.filter(p=>!expired.includes(p));
          for(const [token,entry] of sessions)if(entry.code===code&&expired.some(p=>p.subject===entry.subject))sessions.delete(token);
          if(!s.players.some(p=>p.subject===s.host))s.host=s.players.find(p=>!p.bot)?.subject;
          if(!s.host){rooms.delete(code);continue;}
        }
      }
      if(clock-(s.endedAt&&s.phase==='finished'?s.endedAt:s.startedAt&&s.phase!=='lobby'?s.startedAt:s.createdAt)>3600){
        rooms.delete(code);
        for(const [token,session] of sessions)if(session.code===code)sessions.delete(token);
      }
    }
  },Math.round(rules.step*1000));
  timer.unref();
  function rateLimit(key,max,interval=1){
    const clock=now();
    let use=bursts.get(key);
    if(!use||clock-use.start>=interval){use={start:clock,n:0};bursts.set(key,use);}
    if(++use.n>max)throw rejection('Too many requests. Try again shortly.',429);
  }
  const server=createServer(async(req,res)=>{
    try{
      const path=new URL(req.url,'http://local.invalid').pathname;
      if(path===basePath){res.writeHead(308,{Location:basePath+'/'}).end();return;}
      if(!path.startsWith(apiPath)){
        if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405).end();return;}
        if(path.startsWith(basePath+'/'))return serve(res,req,desktopRoot,path.slice(basePath.length));
        if(legacyRoot)return serve(res,req,legacyRoot,path);
        if(path==='/'){res.writeHead(302,{Location:basePath+'/'}).end();return;}
        res.writeHead(404).end();return;
      }
      const method=path.slice(apiPath.length);
      if(method==='roster'&&req.method==='GET')return json(res,200,{roster:ROSTER.map(({id,name,title,tint})=>({id,name,title,tint})),preview:fast,localPreview:true});
      if(loadoutMode&&method==='loadouts'&&req.method==='GET')return json(res,200,profileView(localProfile(req,res).profile));
      if(req.method!=='POST')return json(res,405,{error:'Use POST.'});
      if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host)
        throw rejection('Cross-origin gameplay request refused.',403);
      if(loadoutMode&&method==='loadouts'){
        const data=await body(req);
        const {profile}=localProfile(req,res);
        return json(res,200,profileView(editLoadout(profile,data)));
      }
      if(method==='create'||method==='join'){
        rateLimit('join:'+req.socket.remoteAddress,36,10);
        const data=await body(req);
        const account=loadoutMode?localProfile(req,res):null;
        const subject=account?.subject??randomBytes(20).toString('base64url');
        const identity={subject,name:'Local player '+subject.slice(0,4).toUpperCase()};
        if(account){
          identity.selection=matchmakingLoadouts(account.profile);
          if(!identity.selection)throw rejection('Equip valid loadouts in the Degen List.',409);
        }
        const token=randomBytes(32).toString('base64url');
        let code=typeof data.code==='string'?data.code.toUpperCase().trim():'';
        let state=rooms.get(code);
        if(method==='create'){
          if(rooms.size>=160)throw rejection('Preview at capacity.',503);
          do{code=Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('');}while(rooms.has(code));
          state=createRealtime(code,identity,now(),rules);
          if(rules.kitVersion===6)prepareHq(state);
          rooms.set(code,state);
        }else{
          if(!state)throw rejection('Lobby code unavailable.',404);
          addSeat(state,identity);
        }
        const p=seat(state,subject);p.seenAt=now();
        sessions.set(token,{code,subject});
        return json(res,201,{token,state:view(state,p,{fast})});
      }
      if(!['sync','leave'].includes(method))return json(res,404,{error:'Unknown API route.'});
      const auth=req.headers.authorization;
      const token=typeof auth==='string'&&auth.startsWith('Bearer ')?auth.slice(7):'';
      const session=sessions.get(token);
      if(!session)throw rejection('This match session is unavailable.',401);
      rateLimit('sync:'+token,35);
      const data=await body(req);
      const s=rooms.get(session.code),p=s&&seat(s,session.subject);
      if(!p)throw rejection('This match no longer exists.',404);
      if(method==='leave'){
        if(!['lobby','finished'].includes(s.phase))throw rejection('Your seat stays assigned until the match ends.',409);
        s.players=s.players.filter(other=>other!==p);
        sessions.delete(token);
        if(s.host===p.subject)s.host=s.players.find(other=>!other.bot)?.subject;
        if(!s.host)rooms.delete(s.code);
        return json(res,200,{left:true});
      }
      p.seenAt=now();
      if(data.input&&data.matchId===s.matchId)input(s,p,data.input);
      let notice;
      if(data.command&&data.matchId===s.matchId){
        try{command(s,p,data.command);}
        catch(error){if(!error.status)throw error;notice=error.message;}
      }
      return json(res,200,{state:view(s,p,{fast}),notice});
    }catch(error){
      if(error.status)return json(res,error.status,{error:error.message});
      console.error(error);return json(res,500,{error:'The match service could not process that request.'});
    }
  });
  server.on('close',()=>clearInterval(timer));
  return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const fast=process.env.LOCKDOWN_FAST==='1';
  const legacyRoot=process.env.LOCKDOWN_LEGACY_ROOT?resolve(process.env.LOCKDOWN_LEGACY_ROOT):null;
  const port=Number(process.env.PORT??3000);
  const desktopRoot=process.env.LOCKDOWN_APP_DIST?resolve(process.env.LOCKDOWN_APP_DIST):root;
  const basePath=(process.env.LOCKDOWN_APP_BASE??'/realtime').replace(/\/$/,'');
  if(!/^\/[a-z][a-z0-9-]*$/.test(basePath))throw Error('Use a single non-root application path.');
  makeServer({fast,legacyRoot,desktopRoot,basePath}).listen(port,'0.0.0.0',()=>console.log(`LØCKDØWN six-seat preview on port ${port} ${basePath}/ (${fast?'accelerated tests':'standard timing'})`));
}
