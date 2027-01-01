import * as THREE from 'three';
import {EffectComposer} from 'three/examples/jsm/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/examples/jsm/postprocessing/RenderPass.js';
import {ShaderPass} from 'three/examples/jsm/postprocessing/ShaderPass.js';
import {UnrealBloomPass} from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/examples/jsm/postprocessing/OutputPass.js';
import {Reflector} from 'three/examples/jsm/objects/Reflector.js';
import {deriveNormalPixels,GRAPHICS_BUDGETS,type GraphicsSettings} from '../../../lib/troo-world/verse-graphics';

/** One bounded depth effect. Approximates nearby contact occlusion and directional air haze;
 * it is not a full GI or volumetric ray-marching implementation. */
class ContactAirPass extends ShaderPass {
 constructor(private camera:THREE.PerspectiveCamera){
  super({uniforms:{tDiffuse:{value:null},tDepth:{value:null},pixel:{value:new THREE.Vector2(1,1)},nearClip:{value:.12},farClip:{value:1000},contact:{value:0},haze:{value:0},airTint:{value:new THREE.Color('#87b5ef')}},
   vertexShader:'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
   fragmentShader:`uniform sampler2D tDiffuse,tDepth;uniform vec2 pixel;uniform float nearClip,farClip,contact,haze;uniform vec3 airTint;varying vec2 vUv;
    float meters(vec2 uv){float d=texture2D(tDepth,clamp(uv,vec2(0.001),vec2(.999))).x;return (nearClip*farClip)/(farClip-d*(farClip-nearClip));}
    void main(){vec4 color=texture2D(tDiffuse,vUv);float depth=meters(vUv);
      if(depth<farClip*.95){float occ=0.;float radius=clamp(30./max(depth,1.),2.,12.);
       if(contact>0.)for(int i=0;i<8;i++){float a=float(i)*.785398;vec2 p=vec2(cos(a),sin(a))*pixel*radius;
        float other=meters(vUv+p);float delta=depth-other;occ+=smoothstep(.07,.8,delta)*(1.-smoothstep(.8,2.4,delta));}
       float fade=1.-smoothstep(24.,65.,depth);color.rgb*=1.-occ*.125*contact*.55*fade;
       float mist=smoothstep(8.,145.,depth)*haze*.13; color.rgb=mix(color.rgb,airTint,mist);
      }gl_FragColor=color;}`
  });
 }
 override setSize(w:number,h:number){this.uniforms.pixel.value.set(1/w,1/h);}
 override render(renderer:THREE.WebGLRenderer,write:THREE.WebGLRenderTarget,read:THREE.WebGLRenderTarget,dt:number,mask:boolean){
  this.uniforms.tDepth.value=read.depthTexture;this.uniforms.nearClip.value=this.camera.near;this.uniforms.farClip.value=this.camera.far;
  super.render(renderer,write,read,dt,mask);
 }
}
const normalTiles=new Set(['asphalt','brick','limestone','paving','bark','bronze']);
const mirrorShader={
 uniforms:{color:{value:new THREE.Color()},tDiffuse:{value:null},textureMatrix:{value:new THREE.Matrix4()},strength:{value:0}},
 vertexShader:`uniform mat4 textureMatrix;varying vec4 vMirror;varying vec3 vWorld;
 void main(){vMirror=textureMatrix*vec4(position,1.);vWorld=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
 fragmentShader:`uniform sampler2D tDiffuse;uniform float strength;varying vec4 vMirror;varying vec3 vWorld;
 void main(){vec3 dir=normalize(cameraPosition-vWorld);float grazing=pow(1.-clamp(dir.y,0.,1.),2.);
 vec2 uv=vMirror.xy/vMirror.w;vec2 off=vec2(.0012,.0022);
 vec3 c=texture2D(tDiffuse,uv).rgb*.44;
 c+=(texture2D(tDiffuse,uv+off).rgb+texture2D(tDiffuse,uv-off).rgb+texture2D(tDiffuse,uv+vec2(off.x,-off.y)).rgb+texture2D(tDiffuse,uv+vec2(-off.x,off.y)).rgb)*.14;
 float grain=.72+.28*sin(vWorld.x*19.2+sin(vWorld.z*17.5));
 gl_FragColor=vec4(c,strength*(.24+.76*grazing)*grain*(1.-smoothstep(42.,94.,distance(cameraPosition,vWorld))));
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 }`
};
type MaterialBase={roughness:number;normal:THREE.Texture|null;normalScale:THREE.Vector2;env:number};
/** An isolated graphics controller, sharing the existing WebGL context and scene. */
export function createVerseGraphics(renderer:THREE.WebGLRenderer,scene:THREE.Scene,camera:THREE.PerspectiveCamera,notify:(message:string)=>void){
 let composer:EffectComposer|undefined,bloom:UnrealBloomPass|undefined,contact:ContactAirPass|undefined,output:OutputPass|undefined,renderPass:RenderPass|undefined;
 let mirror:Reflector|undefined,mirrorSize=0,settings:GraphicsSettings|undefined,w=1,h=1,disposed=false,unsupportedNotified=false,failedEffects=false;
 const materials=new Map<THREE.MeshStandardMaterial,MaterialBase>(),normalMaps=new Map<THREE.Texture,THREE.DataTexture|null>();
 const hdr=renderer.capabilities.isWebGL2&&renderer.extensions.has('EXT_color_buffer_float');
 const sun=scene.getObjectByName('TROO sun') as THREE.DirectionalLight|undefined;
 if(sun)scene.add(sun.target);
 function disposeComposer(){if(!composer)return;for(const p of [renderPass,contact,bloom,output])p?.dispose();composer.dispose();composer=bloom=contact=output=renderPass=undefined;}
 function disposeMirror(){if(!mirror)return;mirror.removeFromParent();mirror.geometry.dispose();mirror.dispose();mirror=undefined;mirrorSize=0;}
 function normalFor(map:THREE.Texture){
  if(normalMaps.has(map))return normalMaps.get(map)??null;
  let result:THREE.DataTexture|null=null;
  try{
   const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
   const ctx=canvas.getContext('2d',{willReadFrequently:true});if(!ctx)throw Error('No canvas');
   const image=map.image;
   const drawable=
    (typeof HTMLImageElement!=='undefined'&&image instanceof HTMLImageElement)||
    (typeof HTMLCanvasElement!=='undefined'&&image instanceof HTMLCanvasElement)||
    (typeof HTMLVideoElement!=='undefined'&&image instanceof HTMLVideoElement)||
    (typeof SVGImageElement!=='undefined'&&image instanceof SVGImageElement)||
    (typeof ImageBitmap!=='undefined'&&image instanceof ImageBitmap)||
    (typeof OffscreenCanvas!=='undefined'&&image instanceof OffscreenCanvas)||
    (typeof VideoFrame!=='undefined'&&image instanceof VideoFrame);
   if(!drawable)throw Error('Unsupported texture image source.');
   ctx.drawImage(image,0,0,256,256);
   const data=deriveNormalPixels(ctx.getImageData(0,0,256,256).data,256,256);
   result=new THREE.DataTexture(data,256,256);result.name='Derived surface normal · '+map.name;result.wrapS=map.wrapS;result.wrapT=map.wrapT;result.flipY=map.flipY;result.generateMipmaps=true;result.minFilter=THREE.LinearMipmapLinearFilter;result.magFilter=THREE.LinearFilter;result.needsUpdate=true;
  }catch{/* Source assets remain usable if a browser cannot derive a normal map. */}
  normalMaps.set(map,result);return result;
 }
 function updateMaterials(next:GraphicsSettings,day:number){
  scene.traverse(o=>{
   if(!(o instanceof THREE.Mesh)||o===mirror)return;
   const list=Array.isArray(o.material)?o.material:[o.material],solid=list.every(m=>!m.transparent&&m.opacity===1);
   const standard=list.some(m=>m instanceof THREE.MeshStandardMaterial);
   // Only opaque physical surfaces cast; avoid text, sky, glass, road overlays and GPS.
   o.castShadow=solid&&standard&&!/asphalt|paving|surface|ground|road paint|lane paint/i.test(o.name);
   o.receiveShadow=standard&&solid;
   for(const m of list){
    if(!(m instanceof THREE.MeshStandardMaterial))continue;
    if(!materials.has(m))materials.set(m,{roughness:m.roughness,normal:m.normalMap,normalScale:m.normalScale.clone(),env:m.envMapIntensity});
    const base=materials.get(m)!;
    m.roughness=THREE.MathUtils.clamp(base.roughness*next.roughness/100,.10,1);
    m.envMapIntensity=(m.envMap?base.env:.68+.22*day)*next.environment/100;
    const generated=next.normals>0&&m.map&&normalTiles.has(m.map.name)&&!base.normal?normalFor(m.map):null;
    const normal=base.normal??generated;
    if(m.normalMap!==normal){m.normalMap=normal;m.needsUpdate=true;}
    if(base.normal)m.normalScale.copy(base.normalScale);else m.normalScale.setScalar(next.normals/100*.8);
   }
  });
 }
 function setupComposer(next:GraphicsSettings){
  const enabled=hdr&&!failedEffects&&(next.bloom>0||next.contact>0||next.haze>0&&GRAPHICS_BUDGETS[next.profile].advanced);
  if(!enabled){disposeComposer();return;}
  if(!composer){
   const rt=new THREE.WebGLRenderTarget(w,h,{type:THREE.HalfFloatType,depthBuffer:true,depthTexture:new THREE.DepthTexture(w,h,THREE.UnsignedIntType)});
   composer=new EffectComposer(renderer,rt);renderPass=new RenderPass(scene,camera);contact=new ContactAirPass(camera);bloom=new UnrealBloomPass(new THREE.Vector2(w,h),.4,.30,1.10);output=new OutputPass();
   composer.addPass(renderPass);composer.addPass(contact);composer.addPass(bloom);composer.addPass(output);
  }
  contact!.enabled=next.contact>0||next.haze>0&&GRAPHICS_BUDGETS[next.profile].advanced;
  contact!.uniforms.contact.value=next.contact/100;contact!.uniforms.haze.value=next.haze/100;
  bloom!.enabled=next.bloom>0;bloom!.strength=next.bloom/100*.50;bloom!.radius=.24;bloom!.threshold=1.35;
 }
 function setupMirror(next:GraphicsSettings){
  const size=hdr&&!failedEffects&&next.reflections>0?GRAPHICS_BUDGETS[next.profile].mirrorSize:0;
  if(size!==mirrorSize)disposeMirror();
  if(!size)return;
  if(!mirror){
   const road=scene.getObjectByName('Unified Meridian asphalt');if(!(road instanceof THREE.Mesh))return;
   // Clone only the existing asphalt footprint. No water plane or new road covering the buildings.
   const g=road.geometry.clone();g.translate(0,-.005,0);g.rotateX(Math.PI/2);
   mirror=new Reflector(g,{textureWidth:size,textureHeight:size,multisample:0,clipBias:.003,shader:mirrorShader});
   mirror.name='TROO asphalt reflection layer';mirror.rotation.x=-Math.PI/2;mirror.position.y=.027;
   const mat=mirror.material as THREE.ShaderMaterial;mat.transparent=true;mat.depthWrite=false;mat.polygonOffset=true;mat.polygonOffsetFactor=-1;mat.polygonOffsetUnits=-1;mirror.renderOrder=1;mirror.raycast=()=>{};
   scene.add(mirror);mirrorSize=size;
  }
  (mirror.material as THREE.ShaderMaterial).uniforms.strength.value=next.reflections/100;
 }
 function configure(next:GraphicsSettings,day:number){
  if(disposed)return;settings=next;
  if(!hdr&&!unsupportedNotified&&next.profile!=='mobile'&&(next.bloom||next.contact||next.reflections)){unsupportedNotified=true;notify('This GPU does not support HDR post-processing; direct rendering is active.');}
  updateMaterials(next,day);
  try{setupComposer(next);setupMirror(next);}catch{
   failedEffects=true;disposeComposer();disposeMirror();notify('Advanced graphics could not initialize. Basic lighting remains active.');
  }
 }
 function resize(width:number,height:number){w=width;h=height;composer?.setSize(w,h);}
 function render(next:GraphicsSettings,day:number,anchor:{x:number;z:number},overview:boolean){
  if(disposed)return;
  if(settings!==next)configure(next,day);
  const b=GRAPHICS_BUDGETS[next.profile],shadow=Boolean(!failedEffects&&sun&&b.shadowSize&&next.shadows>0&&day>.18&&!overview);
  if(renderer.shadowMap.enabled!==shadow){renderer.shadowMap.enabled=shadow;renderer.shadowMap.needsUpdate=true;}
  if(sun){
   sun.castShadow=shadow;if(!shadow&&sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null;}const texel=72/Math.max(1,b.shadowSize);sun.target.position.set(shadow?Math.round(anchor.x/texel)*texel:0,0,shadow?Math.round(anchor.z/texel)*texel:0);
   sun.position.set(sun.target.position.x-35,Math.max(6,27*day),sun.target.position.z+19);
   if(shadow){
    const sc=sun.shadow.camera;sc.left=sc.bottom=-36;sc.right=sc.top=36;sc.near=.2;sc.far=115;sc.updateProjectionMatrix();
    if(sun.shadow.mapSize.x!==b.shadowSize){sun.shadow.map?.dispose();sun.shadow.map=null;sun.shadow.mapSize.setScalar(b.shadowSize);}
    sun.shadow.bias=-.00012;sun.shadow.normalBias=.035;sun.shadow.radius=.5+next.shadows/100*2.5;
   }
  }
  renderer.shadowMap.type=THREE.PCFShadowMap;
  if(mirror)mirror.visible=!overview&&camera.position.y<22;
  if(contact)contact.uniforms.airTint.value.set('#90b5ee').lerp(new THREE.Color('#d7c6a6'),day);
  try{if(composer)composer.render();else renderer.render(scene,camera);}
  catch(e){
   if(renderer.getContext().isContextLost()||failedEffects)throw e;
   // If an optional feature fails, keep the city running without extra render passes.
   failedEffects=true;disposeComposer();disposeMirror();if(sun)sun.castShadow=false;renderer.shadowMap.enabled=false;
   renderer.shadowMap.autoUpdate=true;renderer.setRenderTarget(null);notify('Advanced graphics could not render. Basic lighting remains active.');renderer.render(scene,camera);
  }
 }
 return {configure,resize,render,dispose(){if(disposed)return;disposed=true;disposeMirror();disposeComposer();if(sun){sun.shadow.map?.dispose();sun.shadow.map=null;sun.target.removeFromParent();}
  for(const [m,b] of materials){m.roughness=b.roughness;m.normalMap=b.normal;m.normalScale.copy(b.normalScale);m.envMapIntensity=b.env;}
  for(const t of normalMaps.values())t?.dispose();materials.clear();normalMaps.clear();
 }};
}
