import {rowDistance,rowLanes,flightMs,blastMs} from './item-race.js'

// Pooled road-space meshes share the race camera, depth buffer and post effects.
const vertexShader=`
varying vec2 tex;
varying float light;
void main(){
  tex=uv;
  light=.82+.18*abs((normalMatrix*normal).z);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const cubeShader=`
varying vec2 tex;
varying float light;
void main(){
  vec2 p=tex-.5;
  vec2 b=abs(p)-.38;
  float edge=length(max(b,0.))+min(max(b.x,b.y),0.)-.08;
  vec3 aqua=vec3(.02,1.05,1.55);
  vec3 ice=vec3(1.5,2.,2.1);
  vec3 paint=mix(vec3(.035,.07,.43),vec3(.06,.45,.78),tex.y);
  paint+=vec3(.075,.09,.15)*step(.47,fract((tex.x+tex.y*.5)*6.));
  paint=mix(paint,aqua,1.-smoothstep(.012,.035,abs(edge)));
  paint=mix(paint,ice,1.-smoothstep(0.,.012,abs(edge)));
  vec2 q=p-vec2(0.,.13);
  float hook=max(abs(length(q)-.135)-.052,min(-q.y,-q.x));
  float stem=length(p-vec2(0.,clamp(p.y,-.085,.012)))-.055;
  float dotMark=length(p-vec2(0.,-.235))-.058;
  float glyph=min(min(hook,stem),dotMark);
  paint=mix(paint,vec3(.015,.036,.15),1.-smoothstep(.01,.04,glyph));
  paint=mix(paint,vec3(2.,1.63,.54),1.-smoothstep(-.006,.009,glyph));
  gl_FragColor=vec4(paint*light,1.);
}`
const ringShader=`
varying vec2 tex;
uniform vec3 tint;
void main(){
  vec2 p=tex*2.-1.;
  float r=length(p);
  if(r>1.)discard;
  float arc=step(.25,fract(atan(p.y,p.x)*1.91));
  float line=1.-smoothstep(.015,.047,abs(r-.83));
  float ticks=(1.-smoothstep(.01,.04,abs(r-.96)))*arc;
  gl_FragColor=vec4(tint*(.65+.8*line+.55*ticks),.2*(1.-r)+.93*line+.78*ticks);
}`
const trapShader=`
varying vec2 tex;
void main(){
  float stripe=step(.5,fract((tex.x+tex.y*.46)*4.));
  gl_FragColor=vec4(mix(vec3(.23,.012,.022),vec3(2.,.22,.055),stripe),1.);
}`

// Wrap a subdivided strip around the flight axis. The first rows form the
// exhaust plume, followed by four fins, the casing and the nose.
function rocketBody(Plane) {
  const profile=[ [2.1,.003],[1.02,.14],[.89,.1],[.84,.21],[.72,.22],[.28,.22],[-.52,.22],[-.78,.18],[-1.22,.003] ]
  const mesh=new Plane(1,1,24,profile.length-1)
  const {position,uv}=mesh.attributes
  for(let i=0;i<position.count;i++){
    const row=Math.round(uv.getY(i)*(profile.length-1))
    const angle=uv.getX(i)*2*Math.PI
    const [z,r]=profile[row]
    const radius=r+(row===4?.28:0)*Math.pow(Math.cos(2*angle),16)
    position.setXYZ(i,radius*Math.sin(angle),radius*Math.cos(angle),z)
  }
  mesh.computeVertexNormals()
  return mesh
}
const rocketShader=`
varying vec2 tex;
varying float light;
void main(){
  float y=tex.y;
  vec3 red=vec3(2.5,.035,.016);
  vec3 paint=y>.78 || (y>.43 && y<.58) ? red : vec3(.91,1.,1.1);
  if(y<.40)paint=vec3(.065,.085,.14);
  if(y<.25)paint=mix(vec3(2.,.08,.01),vec3(4.,2.6,.58),y*4.);
  gl_FragColor=vec4(paint*light,1.);
}`
const blastShader=`
varying vec2 tex;
uniform float age;
void main(){
  vec2 p=tex*2.-1.;
  float a=atan(p.y,p.x);
  float r=length(p)+.06*sin(7.*a+age*5.)+.09*sin(11.*a-age*9.);
  float burst=1.-smoothstep(.35,.85,r);
  float rays=pow(abs(cos(13.*a)),32.)*(1.-smoothstep(.4,1.,length(p)));
  vec3 fire=mix(vec3(2.3,.08,.01),vec3(4.,2.6,.82),burst);
  gl_FragColor=vec4(fire,(burst+rays)*(1.-age));
}`

export class ItemScene {
  constructor(scene,engine) {
    const {Group,Mesh,Box,Plane,Shader}=engine
    this.engine=engine
    this.root=new Group()
    this.root.name='Đạo cụ'
    scene.add(this.root)
    const cube=new Box(1,1,1), plane=new Plane(1,1)
    const material=fragmentShader=>new Shader({vertexShader,fragmentShader})
    const ring=tint=>new Shader({vertexShader,fragmentShader:ringShader,transparent:true,depthWrite:false,
      uniforms:{tint:{value:tint}}})
    this.pool={}
    const pool=(name,geometry,mat)=>{
      this.pool[name]={list:[],used:0,make:()=>{
        const mesh=new Mesh(geometry,typeof mat==='function'?mat():mat)
        this.root.add(mesh)
        return mesh
      }}
    }
    pool('box',cube,material(cubeShader))
    pool('trap',cube,material(trapShader))
    pool('pad',plane,ring([.02,1.2,1.7]))
    pool('red',plane,ring([2.,.13,.03]))
    pool('shield',plane,ring([.03,1.5,.7]))
    pool('wave',plane,ring([1.3,.24,1.7]))
    pool('spark',plane,ring([1.8,1.42,.15]))
    pool('rocket',rocketBody(Plane),material(rocketShader))
    pool('blast',plane,()=>new Shader({vertexShader,fragmentShader:blastShader,transparent:true,
      depthWrite:false,uniforms:{age:{value:0}}}))
  }

  hide(){this.root.visible=false}

  put(kind,d,l,y,size,angle=0) {
    const pool=this.pool[kind]
    const obj=pool.list[pool.used]??=pool.make()
    pool.used++
    obj.visible=true
    this.engine.at(d,l,y,obj.position)
    obj.scale.setScalar(size)
    obj.rotation.set(kind==='box'||kind==='trap'?0:-Math.PI/2,-this.engine.heading(d)+angle,0,'YXZ')
    return obj
  }

  update(state,view,now,seat) {
    this.root.visible=true
    for(const group of Object.values(this.pool))group.used=0
    const t=now/1000
    const d=rowDistance(state.entry,view.next)
    if(d<state.finishAt-70&&d>state.d-2&&d-state.d<195){
      for(const lane of rowLanes(view.next)){
        const bob=Math.sin(t*3+lane*.33)
        const cube=this.put('box',d,lane,1.52+.13*bob,1.6,t*.88+lane*.14)
        cube.rotation.z=.12*bob
        this.put('pad',d,lane,.12,2.9+.13*bob,t)
      }
    }
    for(const trap of view.traps){
      if(trap.expires<now||Math.abs(trap.d-state.d)>160)continue
      this.put('red',trap.d,trap.l,.16,4.85,t*2)
      const block=this.put('trap',trap.d,trap.l,.43,1.5,t*1.45)
      block.scale.y=.62
    }
    for(const [i,fx] of view.effects.entries()){
      const [, ,shield,wave,incoming,source,rocket,blast]=fx
      const x=seat===i?state.d:fx[0], l=seat===i?state.l:fx[1]
      if(rocket&&incoming>now){
        const u=Math.max(0,1-(incoming-now)/flightMs)
        const pos=rocket.d+(x-rocket.d)*u
        if(Math.abs(pos-state.d)<180){
          const lane=rocket.l+(l-rocket.l)*u
          const yaw=Math.atan2(l-rocket.l,x-rocket.d)
          const missile=this.put('rocket',pos,lane,2.1-1.2*u,1,-yaw)
          missile.rotation.x=0
          missile.rotation.z=t*5
        }
      }
      if(Math.abs(x-state.d)>190)continue
      if(blast>now){
        const age=Math.max(0,1-(blast-now)/blastMs)
        const fire=this.put('blast',Math.max(0,x-1.75),l,1.1+age,2+4*Math.sqrt(age))
        fire.rotation.x=0
        fire.material.uniforms.age.value=age
        this.put('red',x,l,.18,3+6*age,t*5)
      }
      if(shield>now){
        this.put('shield',x,l,.28,5.5,t*1.4)
        this.put('shield',x,l,1.08+.36*Math.sin(t*5),4.7,-t*2)
      }
      if(wave>now)this.put('wave',x,l,.54,4+(1-(wave-now)/750)*10,t)
      if(incoming>now)this.put('red',x,l,.35,5.4,t*3)
      if(!rocket&&incoming>now&&view.effects[source]){
        const src=view.effects[source], u=Math.max(0,1-(incoming-now)/flightMs)
        const pos=src[0]+(x-src[0])*u
        if(Math.abs(pos-state.d)<180){
          const spark=this.put('spark',pos,src[1]+(l-src[1])*u,1.4+2*Math.sin(u*Math.PI),2.25)
          spark.rotation.x=0
        }
      }
    }
    for(const group of Object.values(this.pool)){
      for(let i=group.used;i<group.list.length;i++)group.list[i].visible=false
    }
    this.root.updateMatrixWorld(true)
  }
}
