'use strict';
// Run with node tests/rotation.cjs after building. Test actual view handlers
// against the embedded route, without a network or browser dependency.
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const assert=require('node:assert/strict');
const read=f=>fs.readFileSync(path.join(__dirname,'..','docs',f),'utf8');
const page=read('index.html'),noop=()=>{},frames=[];
const ctx=new Proxy({},{get:(target,key)=>target[key]||noop});
function element(){
 return {
  value:'',children:[],dataset:{},classList:{add:noop,remove:noop,toggle:noop},
  append(...items){this.children.push(...items)},replaceChildren(...items){this.children=items},
  setAttribute(k,v){this[k]=v},getContext:()=>ctx,setPointerCapture:noop,
  getBoundingClientRect:()=>({width:850,height:500,left:0,top:0}),
  toBlob:noop,scrollIntoView:noop
 }
}
const el=Object.fromEntries([...page.matchAll(/ id="([^"]+)"/g)].map(m=>[m[1],element()]));
el.data.textContent=page.match(/<script[^>]+id="data"[^>]*>(.*?)<\/script>/s)[1];
for(const key of ['featureMode','freeMode','autoLength','keep'])el[key].checked=true;
for(const point of ['start','end','via'])el.pointMode.append({dataset:{point},classList:{toggle:noop}});
const context={atob,document:{getElementById:k=>el[k],createElement:element},
 Path2D:class{moveTo(){}lineTo(){}},ResizeObserver:class{observe(){}},
 requestAnimationFrame:f=>frames.push(f),setTimeout:noop,clearTimeout:noop};
context.window=context;
const hook=`
 globalThis.inspect=()=>({angle, center, scale, screen, cameraPoint, rotate, F, route,
   gpx:()=>Trail.exportTrack(route,selected,'gpx'),geo:()=>Trail.exportTrack(route,selected,'geojson')});
`;
vm.runInNewContext(read('engine.js')+'\n'+read('app.js').replace('resize();sample(true);',hook+'resize();sample(true);'),context);
function inspect(){while(frames.length)frames.shift()();return context.inspect()}
function close(a,b){assert(Math.abs(a-b)<1e-7,a+' differs from '+b)}
const first=inspect(),gpx=first.gpx(),geo=first.geo();
close(first.angle,-first.route.rotation);
assert.equal(el.upright['aria-pressed'],'true');
function turn(deg){el.turn.value=String(deg);el.turn.oninput();close(inspect().angle,deg*Math.PI/180)}
for(const deg of [-180,-89,-23,0,45,120,180]){
 turn(deg);
 const {screen,F,route,angle,cameraPoint,rotate}=inspect();
 for(const ll of route.path){
  const pos=F.xy(ll),[x,y]=screen(pos),back=rotate(cameraPoint(x,y),-angle);
  assert(x>0&&x<850&&y>0&&y<500);
  close(back[0],pos[0]);close(back[1],pos[1])
 }
}
el.north.onclick();close(inspect().angle,0);
el.upright.onclick();close(inspect().angle,-first.route.rotation);
el.zin.onclick();
const before=inspect(),pivot=before.rotate(before.center,-before.angle);
turn(117);
const moved=inspect(),pivot2=moved.rotate(moved.center,-moved.angle);
close(pivot[0],pivot2[0]);close(pivot[1],pivot2[1]);close(before.scale,moved.scale);
el.art.onclick();el.guide.onclick();el.compare.onclick();el.png.onclick();
close(inspect().angle,117*Math.PI/180);
assert.equal(inspect().gpx(),gpx);assert.equal(inspect().geo(),geo);
el.upright.onclick();el.choices.children[0].onclick();
close(inspect().angle,-inspect().route.rotation);
el.freeMode.checked=false;el.freeMode.onchange();turn(62);
const view=inspect(),x=445,y=207;
const expected=view.F.ll(view.rotate(view.cameraPoint(x,y),-view.angle));
const tap={button:0,pointerId:1,isPrimary:true,clientX:x,clientY:y};
el.map.onpointerdown(tap);el.map.onpointerup(tap);
const actual=el.start.value.split(',').map(Number);
close(actual[0],expected[0]);close(actual[1],expected[1]);
console.log('PASS automatic and manual bearings, fit, zoom, exports, picking and switching routes');
