import * as T from 'three';

// A single optional HDR resolve. Game information comes from the scene rendered
// into this target. The resolve never receives entities or visibility inputs.
export function cinematicGrade(renderer){
  const supported=renderer.isWebGLRenderer&&renderer.extensions.has('EXT_color_buffer_float');
  let target;
  const uniforms={image:{value:null},texel:{value:new T.Vector2(1,1)}};
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms,depthWrite:false,depthTest:false,
    vertexShader:`varying vec2 sampleUV;
      void main(){ sampleUV=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
    fragmentShader:`uniform sampler2D image; uniform vec2 texel; varying vec2 sampleUV;
      vec3 bright(vec2 coord){return max(texture2D(image,coord).rgb - 0.72,0.0);}
      void main(){
        vec3 source=texture2D(image,sampleUV).rgb;
        vec2 d=texel*1.6;
        vec3 bloom=bright(sampleUV+vec2(d.x,0.))+bright(sampleUV-vec2(d.x,0.))
          +bright(sampleUV+vec2(0.,d.y))+bright(sampleUV-vec2(0.,d.y));
        float edge=dot((sampleUV-.5)*vec2(1.,.88),(sampleUV-.5)*vec2(1.,.88));
        vec3 color=(source+bloom*.040)*mix(vec3(.94,1.035,1.042),vec3(1.052,1.003,.947),smoothstep(.11,.9,max(source.r,max(source.g,source.b))));
        gl_FragColor=vec4(color*(1.-.26*smoothstep(.11,.46,edge)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const scene=new T.Scene(),camera=new T.Camera(),size=new T.Vector2();
  quad.frustumCulled=false;scene.add(quad);
  function resize(enabled){
    if(!supported||!enabled){
      target?.dispose();target=null;uniforms.image.value=null;return;
    }
    renderer.getDrawingBufferSize(size);
    if(!target){
      target=new T.WebGLRenderTarget(size.x,size.y,{type:T.HalfFloatType,stencilBuffer:false});
      uniforms.image.value=target.texture;
    }else target.setSize(size.x,size.y);
    uniforms.texel.value.set(1/size.x,1/size.y);
  }
  function paint(world,view){
    if(!target){renderer.render(world,view);return 0;}
    renderer.info.autoReset=false;renderer.info.reset();
    renderer.setRenderTarget(target);
    renderer.render(world,view);
    renderer.setRenderTarget(null);
    renderer.render(scene,camera);
    renderer.info.autoReset=true;
    return 1;
  }
  return {resize,paint,get bytes(){return target?target.width*target.height*12:0;}};
}
