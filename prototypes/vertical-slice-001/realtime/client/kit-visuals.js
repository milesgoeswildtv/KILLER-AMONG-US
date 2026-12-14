import * as T from 'three';

const styles={
  sigil:[1,0xa86768],aura:[1,0x9a696a],blood:[1,0x9e433b],unholy:[1,0xa06887],
  rabbitTrap:[2,0xc9839e],fakeTrap:[2,0xd08677],doorTimer:[3,0xcb9a4d],timer:[3,0xe6b261],
  camera:[4,0x9b5e54],sensor:[4,0x78ad94],decoy:[4,0x9c798b],noise:[4,0xe0b381],
  smoke:[5,0x8d9e99],toxin:[5,0x78a451],inhibitor:[5,0x91aa6f],
  fire:[6,0xf49540],firework:[6,0xe5a569],bang:[6,0xd9ac5d],
  glow:[7,0x67baab],glowPool:[7,0x67baab],uv:[7,0xb389e2],afterglow:[7,0x8ed4a2],projectile:[8,0xdcc788],
};

const modeFor=(entry)=>{
  if(entry.apparition)return [9,0xbeb7bc];
  return styles[entry.kind]??(entry.kindFx==='light'?styles.glow:[0,0xb8a385]);
};

export function kitMarkers(parent,capacity=36){
  const geometry=new T.PlaneGeometry(2,2);
  geometry.rotateX(-Math.PI/2);
  const markerData=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(T.DynamicDrawUsage);
  geometry.setAttribute('markerData',markerData);
  const uniforms={tick:{value:0},detail:{value:0}};
  const material=new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:`
      attribute vec3 markerData;
      varying vec2 tile;
      varying vec3 ink;
      varying vec3 marker;
      void main(){
        tile = uv*2.-1.;
        marker = markerData;
        ink = instanceColor;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.);
      }
    `,
    fragmentShader:`
      uniform float tick;
      uniform float detail;
      varying vec2 tile;
      varying vec3 ink;
      varying vec3 marker;
      float band(float x,float center,float width){return 1.-smoothstep(width*.42,width,abs(x-center));}
      void main(){
        float radius=length(tile);
        if(radius>1.) discard;
        float mode=marker.x, wave=tick*(1.4+marker.y)+marker.y*5.;
        float core=1.-smoothstep(.13,.38,radius);
        float rim=band(radius,.83,.11);
        float alpha=max(core*.39,rim*.58);
        vec3 color=ink;
        if(mode==1. || mode==3. || mode==4. || mode==9.){
          if(detail>0.){
            float theta=atan(tile.y,tile.x);
            float spokes=pow(max(0.,cos(theta*(mode==3.?12.:6.)+wave*.21)),5.);
            float glyph=spokes*band(radius,.59,.15);
            float pulse=band(radius,.33+.42*fract(wave*.25),.084);
            alpha=max(alpha,glyph*.61+pulse*(.16+detail*.18));
            if(mode==9.) alpha*=.64+.36*sin(wave);
          }else{
            alpha=max(alpha,band(radius,mode==3.?.58:.39,.10)*.62);
          }
        }else if(mode==2.){
          float brackets=band(abs(tile.x)+abs(tile.y),.78,.10);
          alpha=max(core*.50,brackets*.64);
        }else if(mode==5.){
          float haze=1.-smoothstep(.24,.98,radius);
          alpha=max(rim*.27,haze*.29);
          if(detail>0.) alpha+=detail*haze*(.14+.08*sin(tile.x*9.+wave)*cos(tile.y*7.-wave*.4));
        }else if(mode==6.){
          float flicker=.80+.20*cos(wave*6.+tile.y*8.);
          alpha=max(rim*.38,core*flicker*.86)+detail*band(radius,.52,.29)*.36;
          color=mix(ink,vec3(1.,.61,.21),core*.62);
        }else if(mode==7.){
          alpha=max(alpha,(1.-smoothstep(.1,.94,radius))*(.24+detail*.18));
        }else if(mode==8.){
          alpha=max(core,.35*band(radius,.53,.30));
        }
        gl_FragColor = vec4(color,alpha*marker.z);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh=new T.InstancedMesh(geometry,material,capacity);
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  // Each instance is a small authorized effect and locations change with the server snapshot.
  mesh.frustumCulled=false;
  mesh.count=0;mesh.visible=false;parent.add(mesh);
  const matrix=new T.Matrix4(),color=new T.Color();
  let previous,previousFloor;
  function update(entries,floor,time,quality){
    uniforms.tick.value=time;
    uniforms.detail.value=quality==='high'?1:quality==='standard'?.55:0;
    if(entries===previous&&floor===previousFloor)return;
    previous=entries;previousFloor=floor;
    let count=0;
    for(const entry of entries??[]){
      if(entry.floor&&entry.floor!==floor||entry.kind==='barricade')continue;
      if(count>=capacity)break;
      const [mode,tint]=modeFor(entry);
      const area=['aura','unholy','timer','noise'].includes(entry.kind)||mode>=5&&mode<=7;
      const radius=area?Math.max(.19,entry.radius??.2):mode===1||mode===9?.32:.19;
      matrix.makeScale(radius,1,radius);
      matrix.setPosition(entry.x,mode===8?.85:.036,entry.z);
      mesh.setMatrixAt(count,matrix);
      mesh.setColorAt(count,color.setHex(entry.color??tint));
      markerData.setXYZ(count,mode,(entry.x*.37+entry.z*.19)%1,mode===5?.76:1);
      count++;
    }
    mesh.count=count;mesh.visible=count>0;
    if(count){
      mesh.instanceMatrix.needsUpdate=true;
      mesh.instanceColor.needsUpdate=true;
      markerData.needsUpdate=true;
    }
  }
  return {update,get count(){return mesh.count;}};
}

export function attackCue(parent,width,length){
  const uniforms={tint:{value:new T.Color()},charge:{value:0},detail:{value:0}};
  const geometry=new T.PlaneGeometry(width,length);
  const material=new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 tile;
      void main(){tile=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      uniform vec3 tint;
      uniform float charge;
      uniform float detail;
      varying vec2 tile;
      void main(){
        float edge=smoothstep(.39,.47,abs(tile.x-.5));
        float front=1.-smoothstep(.035,.071,abs(tile.y-(1.-charge)));
        float dashes=smoothstep(.52,.62,fract(tile.y*12.));
        float alpha=.18+edge*.29+front*.23;
        alpha+=detail*dashes*edge*.11;
        gl_FragColor=vec4(mix(tint,vec3(1.,.55,.31),front*.28),alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  const marker=new T.Mesh(geometry,material);
  marker.visible=false;parent.add(marker);
  return {
    update(actor,time,quality,archetypeTint){
      marker.visible=!!actor;
      if(!actor)return;
      const a=actor.attack,origin=a.delivery==='melee'?actor:a;
      const range=a.range??length,halfWidth=a.width??width*.5;
      marker.position.set(origin.x+Math.sin(a.yaw)*range/2,.030,origin.z+Math.cos(a.yaw)*range/2);
      marker.scale.set(halfWidth/(width*.5),range/length,1);
      marker.rotation.set(-Math.PI/2,0,-a.yaw);
      uniforms.tint.value.setHex(archetypeTint??(a.fx==='projectile'?0xd8a168:0xb43c30));
      uniforms.charge.value=Number.isFinite(a.at)&&Number.isFinite(a.hitAt)?
        T.MathUtils.clamp((time-a.at)/Math.max(.01,a.hitAt-a.at),0,1):.35;
      uniforms.detail.value=quality==='low'?0:1;
    },
  };
}
