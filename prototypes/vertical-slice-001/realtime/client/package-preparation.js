export function enablePackagePreparation(button,base,matchActive,notify,warmup){
  if(!import.meta.env.PROD||!isSecureContext||!navigator.serviceWorker)return;
  button.hidden=false;
  button.onclick=async()=>{
    if(matchActive())return;
    button.disabled=true;
    const channel=new MessageChannel();
    let timeout;
    try{
      const registration=await navigator.serviceWorker.register(base+'lockdown-cache.js',{scope:base});
      const active=registration.active??(await navigator.serviceWorker.ready).active;
      if(!active)throw Error('Package preparation could not start.');
      const version=await new Promise((resolve,reject)=>{
        timeout=setTimeout(()=>reject(Error('Package download timed out. Try again when connected.')),90000);
        channel.port1.onmessage=({data})=>{
          if(data.error)reject(Error(data.error));
          else if(data.version)resolve(data.version);
          else if(data.total)notify(`Verifying game files · ${data.done}/${data.total}`);
        };
        active.postMessage({type:'prepare-lockdown'},[channel.port2]);
      });
      if(!matchActive())void warmup()?.catch(()=>{});
      notify(`Game files verified · ${version.slice(0,10)}`);
    }catch(error){notify(error.message);}
    finally{clearTimeout(timeout);channel.port1.close();button.disabled=false;}
  };
}
