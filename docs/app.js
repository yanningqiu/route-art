/* Overpass acquisition only. The solver is responsible for filtering foot access.
   Coordinates use [lat, lon]. Boxes use [south, west, north, east]. */
'use strict';
const TrailNetwork=(()=>{
 const ENDPOINT='https://overpass-api.de/api/interpreter';
 const SNAP=35, PAD=75, TILE_M=8000, MAX_TILES=4;
 const PAUSE_MS=1000, TIMEOUT_MS=50000, MAX_ELEMENTS=420000;
 const TYPES='living_street|residential|pedestrian|footway|path|steps|track|unclassified|cycleway|service|tertiary|secondary|primary';
 const LOCAL='请改用覆盖完整规划范围的本地 Overpass JSON。';
 const tooLarge=()=>new Error('所需路网超过单次在线查询上限（最多 4 块，每块边长不超过 8 km）。'+LOCAL);
 const incomplete=()=>new Error('Overpass 路网不完整，已放弃本次结果。请稍后重试，或导入本地完整 Overpass JSON。');
 const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
 const validPoint=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=85&&Math.abs(p[1])<=180;
 function validBox(b){
  return Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&
    validPoint([b[0],b[1]])&&validPoint([b[2],b[3]])&&b[0]<b[2]&&b[1]<b[3];
 }

 // Bounding box of all P with |AP| + |PB| <= budget, in metres east/north.
 // The projected half-width depends only on the northward focal displacement.
 function ellipse(a,b,budget){
  const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2;
  const rx=Math.sqrt(Math.max(0,budget*budget-(a[1]-b[1])**2))/2;
  const ry=Math.sqrt(Math.max(0,budget*budget-(a[0]-b[0])**2))/2;
  return [x-rx,y-ry,x+rx,y+ry];
 }
 function plan({start,end,via,km,tol=.05}={}){
  if(end==null)end=start;
  if(!validPoint(start)||!validPoint(end)||(via!=null&&!validPoint(via)))
   throw Error('请填写正确的起点、终点和必经点坐标。');
  if(!Number.isFinite(km)||km<.3||km>60||!Number.isFinite(tol)||tol<.01||tol>.15)
   throw Error('请检查公里数和里程容差。');
  if([end,via].some(p=>p&&Math.abs(p[1]-start[1])>180))
   throw Error('当前不支持跨越日界线的路线。');

  // Match engine.js frame() exactly, reversing only the sign of the y-axis.
  const a=start[0]*Math.PI/180,cos=Math.cos;
  const ky=111132.92-559.82*cos(2*a)+1.175*cos(4*a);
  const kx=111412.84*cos(a)-93.5*cos(3*a)+.118*cos(5*a);
  const xy=p=>[(p[1]-start[1])*kx,(p[0]-start[0])*ky];
  const S=[0,0],T=xy(end),V=via==null?null:xy(via),L=km*1000*(1+tol);
  // A raw endpoint can move by SNAP. The via point contributes twice.
  const lower=V?distance(S,V)+distance(V,T)-4*SNAP:distance(S,T)-2*SNAP;
  if(lower>L+1e-6)throw Error('即使考虑点位吸附，所选点之间的直线距离下限仍超过里程上限。请增加距离或调整点位。');
  const box=ellipse(S,T,L+2*SNAP);
  if(V){
   // Every feasible point lies either before or after V, and must also lie
   // inside the S-to-T ellipse. The union is taken BEFORE the intersection.
   const first=ellipse(S,V,L+4*SNAP-distance(V,T));
   const last=ellipse(V,T,L+4*SNAP-distance(S,V));
   for(let j=0;j<2;j++){
    box[j]=Math.max(box[j],Math.min(first[j],last[j]));
    box[j+2]=Math.min(box[j+2],Math.max(first[j+2],last[j+2]));
   }
  }
  const down=x=>Math.floor(x*1e7)/1e7,up=x=>Math.ceil(x*1e7)/1e7;
  const bbox=[down(start[0]+(box[1]-PAD)/ky),down(start[1]+(box[0]-PAD)/kx),
              up(start[0]+(box[3]+PAD)/ky),up(start[1]+(box[2]+PAD)/kx)];
  if(!validBox(bbox))throw Error('所需范围越过经纬度支持边界，无法完整在线加载。'+LOCAL);
  const [south,west,north,east]=bbox;
  const widthKm=(east-west)*kx/1000,heightKm=(north-south)*ky/1000;
  const nx=Math.ceil(widthKm*1000/TILE_M),ny=Math.ceil(heightKm*1000/TILE_M);
  if(nx*ny>MAX_TILES)throw tooLarge();
  const tiles=[];
  const split=(a,b,i,n)=>Math.round((a+(b-a)*i/n)*1e7)/1e7;
  for(let i=0;i<ny;i++)for(let j=0;j<nx;j++)
   tiles.push([split(south,north,i,ny),split(west,east,j,nx),split(south,north,i+1,ny),split(west,east,j+1,nx)]);
  return {bbox,tiles,widthKm,heightKm,areaKm2:widthKm*heightKm,limitKm:L/1000};
 }

 function query(box){
  return '[out:json][timeout:35];\nway["highway"~"^('+TYPES+')$"]('+box.map(n=>n.toFixed(7)).join(',')+')->.roads;\n'+
    '(.roads;node(w.roads);rel(bw.roads)["restriction:foot"];);\nout body;';
 }
 function cancelled(){
  const error=new Error('已取消路网查询。');
  error.name='AbortError';
  return error;
 }
 function check(signal){if(signal?.aborted)throw cancelled()}
 function pause(signal){
  check(signal);
  return new Promise((resolve,reject)=>{
   const done=()=>signal?.removeEventListener('abort',cancel);
   const timer=setTimeout(()=>{done();resolve()},PAUSE_MS);
   function cancel(){clearTimeout(timer);done();reject(cancelled())}
   signal?.addEventListener('abort',cancel,{once:true});
  });
 }
 async function request(box,signal,fetchImpl){
  check(signal);
  const ac=new AbortController(),cancel=()=>ac.abort();
  signal?.addEventListener('abort',cancel,{once:true});
  const timer=setTimeout(cancel,TIMEOUT_MS);
  try{
   const response=await fetchImpl(ENDPOINT,{
    method:'POST',credentials:'omit',referrerPolicy:'no-referrer',
    body:new URLSearchParams({data:query(box)}),signal:ac.signal
   });
   check(signal);
   if(!response?.ok){
    if(response?.status===429)throw Error('Overpass 请求过于频繁，请稍后再试，或导入本地完整 Overpass JSON。');
    if(response?.status===504||response?.status===503)throw Error('Overpass 服务繁忙或超时，请稍后重试，或导入本地完整 Overpass JSON。');
    throw Error('Overpass 查询失败（HTTP '+(response?.status||'未知')+'）。请检查网络连接，或导入本地完整 Overpass JSON。');
   }
   try{return await response.json()}catch{throw incomplete()}
  }catch(e){
   check(signal);
   if(ac.signal.aborted)throw Error('Overpass 查询超时，请稍后重试，或导入本地完整 Overpass JSON。');
   if(e?.message?.startsWith('Overpass '))throw e;
   throw Error('无法连接 Overpass，请检查网络和浏览器访问权限，或导入本地完整 Overpass JSON。');
  }finally{
   clearTimeout(timer);
   signal?.removeEventListener('abort',cancel);
  }
 }

 // A way is returned intact even if it runs outside the tile. Nodes, ways
 // and relations have independent ID spaces. Never merge partial way lists.
 function merge(store,data){
  if(!data||data.remark||!Array.isArray(data.elements))throw incomplete();
  for(const item of data.elements){
   const type=item?.type,id=item?.id;
   if(!Number.isSafeInteger(id)||!['node','way','relation'].includes(type))throw incomplete();
   if(type==='node'&&!validPoint([item.lat,item.lon]))throw incomplete();
   if(type==='way'&&(!item.tags?.highway||!Array.isArray(item.nodes)||item.nodes.length<2||!item.nodes.every(Number.isSafeInteger)))
    throw incomplete();
   if(type==='relation'&&(!item.tags?.['restriction:foot']||!Array.isArray(item.members)||
      !item.members.length||!item.members.every(m=>m&&Number.isSafeInteger(m.ref)&&['way','node','relation'].includes(m.type))))throw incomplete();
   const set=store[type],old=set.get(id);
   if(old){
    if(type==='node'&&(old.lat!==item.lat||old.lon!==item.lon)||
       type==='way'&&(old.nodes.length!==item.nodes.length||old.nodes.some((n,i)=>n!==item.nodes[i]))||
       type==='relation'&&JSON.stringify(old.members)!==JSON.stringify(item.members)||
       !sameTags(old.tags,item.tags))throw Error('分块返回的 OSM 数据不一致，已停止合并。请稍后重试，或导入本地完整 Overpass JSON。');
   }else{
    set.set(id,item);
    if(store.node.size+store.way.size+store.relation.size>MAX_ELEMENTS)
     throw Error('在线路网过于密集，超过 42 万个 OSM 要素。'+LOCAL);
   }
  }
  for(const item of data.elements)
   if(item.type==='way'&&item.nodes.some(n=>!store.node.has(n)))throw incomplete();
 }
 function sameTags(a={},b={}){
  if(a===b)return true;
  if(!a||!b)return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>a[k]===b[k]);
 }
 async function load(p,{signal,onProgress,fetchImpl=globalThis.fetch}={}){
  check(signal);
  if(!Array.isArray(p?.tiles)||!p.tiles.length||!p.tiles.every(validBox))throw Error('路网查询范围无效，请重新计算。');
  if(p.tiles.length>MAX_TILES)throw tooLarge();
  if(typeof fetchImpl!=='function')throw Error('当前环境无法联网查询。'+LOCAL);
  const store={node:new Map(),way:new Map(),relation:new Map()};
  const tiles=p.tiles.map(b=>b.slice());
  for(let i=0;i<tiles.length;i++){
   if(i)await pause(signal);
   check(signal);
   onProgress?.(i+1,tiles.length);
   const data=await request(tiles[i],signal,fetchImpl);
   check(signal);
   merge(store,data);
  }
  if(!store.way.size)throw Error('该区域未查询到候选步行道路。请检查坐标或改用本地完整 Overpass JSON。');
  return {elements:[...store.node.values(),...store.way.values(),...store.relation.values()]};
 }
 return {plan,load};
})();
if(typeof module!=='undefined')module.exports=TrailNetwork;

/* Web builds fetch city networks on demand. Offline builds embed all four. */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const db=JSON.parse($('data').textContent),shapes=db.shapes,bank=Trail.templates(shapes);
const library=[{id:101,zh:'圆形',name:'circle'},{id:102,zh:'正方形',name:'square'},{id:103,zh:'三角形',name:'triangle'},...shapes];
const byID=Object.fromEntries(library.map(x=>[x.id,x]));
const cityPresets=db.nlpresets||[];
const home=cityPresets.find(x=>x.source==='Delft');
const presets=[home,...cityPresets.filter(x=>x!==home),...db.presets],canvas=$('map'),c=canvas.getContext('2d');
const origins={...Object.fromEntries(cityPresets.map(s=>[s.source,s.start])),sf:db.presets.find(x=>x.source==='sf').start,custom:home.start};
const labels={Delft:'Delft · 代尔夫特',Rotterdam:'Rotterdam · 鹿特丹',Den_Haag:'Den Haag · 海牙',sf:'旧金山 · 全市及周边',custom:'自行载入的路网'};
let tiles=null,border=[];
let source=home.source,edges=[],roads=[],F,selected=home.id,point='start',pos=-1,traceOnly=false,overlay=false,comparing=false;
let route=null,result=null,req=null,busy=false,worker=null,task=0,controller=null,loadID=0;
const fmt=p=>p.map(x=>String(x)).join(', ');
const isFree=()=>!!$('freeMode').checked;
const noLength=()=>!!$('autoLength').checked;
const canQuery=()=>!isFree()&&!noLength();
const originOf=r=>r?.origin||r?.path?.[0];
function searchOptions(){
 const free=isFree(),auto=noLength();
 $('locationFields').hidden=free;$('distanceFields').hidden=auto;
 $('freeHint').hidden=!free;
 $('onlineBox').hidden=free||auto;$('onlineHint').hidden=!(free||auto);
 $('fetch').disabled=free||auto;
 canvas.setAttribute('aria-label',(free?'道路与生成路线。可拖动、缩放。':'道路与生成路线。可拖动、缩放或点选位置。')+'下方滑杆可旋转地图。');
 canvas.setAttribute('style','cursor:'+(free?'grab':'crosshair'));
}
function read(key){
 const s=$(key).value.trim().split(/[,，\s]+/);
 const p=s.map(Number);
 return s.length===2&&s.every(Boolean)&&p.every(Number.isFinite)&&Math.abs(p[0])<=85&&Math.abs(p[1])<=180?p:null;
}
function rotate([x,y],a){return [x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)]}
function bounds(pts){
 let x=Infinity,y=Infinity,X=-Infinity,Y=-Infinity;
 for(const [a,b] of pts){x=Math.min(x,a);y=Math.min(y,b);X=Math.max(X,a);Y=Math.max(Y,b)}
 return {w:X-x,h:Y-y,center:[(X+x)/2,(Y+y)/2]};
}
function glyph(pts,closed=true,ink='#006956',extent=pts){
 const {w,h,center}=bounds(extent),s=Math.min(92/(w||1),70/(h||1));
 const coords=pts.map(([x,y])=>[(50+s*(x-center[0])).toFixed(2),(39+s*(y-center[1])).toFixed(2)]);
 const points=coords.map(p=>p.join(',')).join(' ');
 const pin=closed?'':'<circle cx="'+coords[0][0]+'" cy="'+coords[0][1]+'" r="3" fill="#006956" stroke="white" stroke-width="1"/>';
 return '<svg class="sh" viewBox="0 0 100 78" aria-hidden="true"><'+(closed?'polygon':'polyline')+' fill="none" stroke="'+ink+'" stroke-width="2.7" stroke-linejoin="round" stroke-linecap="round" points="'+points+'"/>'+pin+'</svg>';
}
const familyMap=new Map(Trail.families.map(x=>[x.id,x]));
const inFamily=()=>!!$('broadMode').checked&&familyMap.has(selected);
function syncFamily(){
 const f=familyMap.get(selected),on=inFamily();
 $('broadPanel').hidden=!on;
 $('featureMode').disabled=on;
 if(on)$('featureMode').checked=true;
 $('modelHint').hidden=on;$('popular').hidden=on;
 $('familyHint').textContent=on?f.keep+' '+f.vary:f?'可探索不同姿态和比例，保留关键部位。':'支持狗、猫、兔子等 10 类，勾选后先切换到狗。';
 $('broadList').replaceChildren();$('formExamples').replaceChildren();
 if(!on)return;
 for(const x of Trail.families){
  const b=document.createElement('button');b.textContent=byID[x.id].zh;b.dataset.id=x.id;
  b.classList.toggle('on',x.id===selected);b.setAttribute('aria-pressed',String(x.id===selected));
  b.onclick=()=>{showShape(x.id);reset()};$('broadList').append(b)
 }
 for(const a of f.forms){
  const el=document.createElement('span');el.innerHTML=glyph(a.pts)+'<small>'+a.name+'</small>';$('formExamples').append(el);
 }
 $('avoidHint').textContent=f.avoid;
}
$('broadMode').onchange=()=>{
 if($('broadMode').checked&&!familyMap.has(selected))showShape(11);
 else showShape(selected);
 reset()
};
function showShape(id){
 selected=id;
 if(!familyMap.has(id))$('broadMode').checked=false;
 syncFamily();
 $('icon').innerHTML=glyph(inFamily()?familyMap.get(id).forms[0].pts:bank[id][0]);
 $('chosen').textContent=byID[id].zh+' · '+(inFamily()?'泛类':String(id).padStart(3,'0'));
 for(let b of $('popular').children)b.classList.toggle('on',+b.dataset.id===id);
}
for(const id of [101,102,103,61,62,28,21,25,6,11]){
 let b=document.createElement('button');b.textContent=byID[id].zh;b.dataset.id=id;b.onclick=()=>{showShape(id);reset()};$('popular').append(b);
}
function pick(){
 const q=$('filter').value.trim().toLowerCase();$('library').replaceChildren();
 for(const x of library){
  const n=String(x.id).padStart(3,'0');
  if(q&&!(n+' '+x.zh+' '+x.name+(x.id===25?' 海龟 乌龟':x.id===62?' 五角星':x.id===102?' 方形':'')).toLowerCase().includes(q))continue;
  const b=document.createElement('button');
  b.innerHTML=glyph(bank[x.id][0])+x.zh+'<small>'+n+' · '+x.name+'</small>';b.className=x.id===selected?'pale':'';
  b.onclick=()=>{$('picker').close();showShape(x.id);reset()};$('library').append(b);
 }
 if(!$('library').childElementCount)$('library').textContent='没有匹配项';
}
$('choose').onclick=()=>{$('filter').value='';pick();$('picker').showModal();$('picker').scrollTop=0;$('filter').focus()};
$('filter').oninput=pick;$('close').onclick=()=>$('picker').close();
$('info').onclick=()=>{$('manual').open=true;$('manual').scrollIntoView({block:'start',behavior:'smooth'})};
let w=0,h=0,scale=1,center=[0,0],angle=0,pending=0;
function resize(){
 const box=canvas.getBoundingClientRect(),d=Math.min(globalThis.devicePixelRatio||1,2.5);
 w=box.width;h=box.height;canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);c.setTransform(d,0,0,d,0,0);
}
function schedule(){if(!pending)pending=requestAnimationFrame(()=>{pending=0;paint()})}
// A single camera rotates every geographic layer. Coordinates used for
// matching, GPX and GeoJSON always remain in the original geographic frame.
let bearingMode='shape',manualAngle=0,overviewAngle=0,moved=false;
const radians=Math.PI/180;
function upright(r){return -(Number.isFinite(r?.rotation)?r.rotation:0)}
function currentAngle(){
 if(!route||viewBox)return overviewAngle;
 return bearingMode==='shape'?upright(route):bearingMode==='north'?0:manualAngle
}
function degreeValue(a){
 const d=Math.round(a/radians);
 return Math.abs(d)<=180?d:((d+180)%360+360)%360-180
}
function bearingLabel(){
 const d=degreeValue(angle);
 return d===0?'北向上':(d>0?'顺时针':'逆时针')+Math.abs(d)+'°'
}
function pressed(id,active){
 $(id).classList.toggle('on',active);$(id).setAttribute('aria-pressed',String(active))
}
function syncCamera(){
 const onRoute=!!route&&!viewBox;
 pressed('upright',onRoute&&bearingMode==='shape');
 pressed('north',onRoute?bearingMode==='north':angle===0);
 pressed('art',traceOnly);pressed('guide',overlay);
 $('upright').disabled=!route;$('turn').disabled=!edges.length;
 const d=degreeValue(angle);
 $('turn').value=String(d);$('turn').setAttribute('aria-valuetext',bearingLabel());
 $('bearing').textContent=(d>0?'+':'')+d+'°'
}
function focus(){
 angle=currentAngle();moved=false;syncCamera();
 const aligned=pts=>bounds(pts.map(p=>rotate(p,angle)));
 function fit(b,marginX,marginY){
  center=b.center;scale=Math.max(.001,Math.min(14,(w-marginX)/(b.w||1),(h-marginY)/(b.h||1)));
 }
 if(viewBox==='city'&&border.length){
  fit(aligned(border),102,125)
 }else if(viewBox&&loadedBox){
  fit(aligned(corners(loadedBox).concat(requestedBox?corners(requestedBox):[])),106,126)
 }else if(route){
  const pts=comparing?result.options.flatMap(r=>r.path.map(F.xy)):route.path.concat(overlay?route.guide:[]).map(F.xy);
  fit(aligned(pts),traceOnly?66:132,traceOnly?120:144);
 }else if(tiles||roads.length){
  const b=footprint,cs=Math.abs(Math.cos(angle)),sn=Math.abs(Math.sin(angle));
  fit({center:rotate(b.center,angle),w:cs*b.w+sn*b.h,h:sn*b.w+cs*b.h},95,108)
 }else{center=[0,0];scale=.25}
 schedule();
}
function turn(){
 const next=Number($('turn').value)*radians;
 if(route&&!viewBox){bearingMode='manual';manualAngle=next}
 else overviewAngle=next;
 if(!moved){focus();return}
 // After zooming or panning, keep the same map point under the centre.
 center=rotate(center,next-angle);angle=next;syncCamera();schedule()
}
$('turn').oninput=turn;
function screen(p){
 const [x,y]=angle?rotate(p,angle):p;
 return [w/2+(x-center[0])*scale,h/2+6+(y-center[1])*scale]
}
function cameraPoint(x,y){return [center[0]+(x-w/2)/scale,center[1]+(y-h/2-6)/scale]}
function line(pts){
 for(let i=0;i<pts.length;i++){let p=screen(pts[i]);if(i)c.lineTo(...p);else c.moveTo(...p)}
}
function drawStroke(pts,color,width){
 c.beginPath();line(pts);c.strokeStyle=color;c.lineWidth=width;c.stroke();
}
const optionColors=['#3664a3','#873984','#137682'];
function pin(ll,color,tag){
 if(!ll)return;
 const [x,y]=screen(F.xy(ll));c.beginPath();c.arc(x,y,10,0,2*Math.PI);c.fillStyle=color;c.fill();c.strokeStyle='white';c.lineWidth=2;c.stroke();
 c.fillStyle='white';c.textAlign='center';c.font='bold 11px sans-serif';c.fillText(tag,x,y+4);
}
function compass(){
 c.save();c.translate(36,h-41);
 c.beginPath();c.arc(0,0,24,0,Math.PI*2);c.fillStyle='#ffffffed';c.fill();
 c.strokeStyle='#cbd8d1';c.lineWidth=1;c.stroke();
 c.save();c.rotate(angle);
 c.beginPath();c.moveTo(0,-12);c.lineTo(5,2);c.lineTo(0,0);c.lineTo(-5,2);c.closePath();
 c.fillStyle='#c83e25';c.fill();
 c.beginPath();c.moveTo(0,12);c.lineTo(5,2);c.lineTo(0,0);c.lineTo(-5,2);c.closePath();
 c.fillStyle='#44635f';c.fill();c.restore();
 c.font='bold 10px sans-serif';c.textAlign='center';c.fillStyle='#9e2c17';
 c.fillText('N',17*Math.sin(angle),-17*Math.cos(angle)+3.5);c.restore();
}
function paint(){
 if(!F)return;
 c.fillStyle=traceOnly?'#fafaf5':'#e9eee7';c.fillRect(0,0,w,h);c.lineJoin='round';c.lineCap='round';
 if(!traceOnly){
  if(tiles)CityRoads.draw(tiles,c,w,h,scale,center,angle);
  else{
   if(roadLines){c.save();c.translate(w/2-scale*center[0],h/2+6-scale*center[1]);c.rotate(angle);c.scale(scale,scale)}
  else{c.beginPath();for(let road of roads)line(road)}
  const t=Math.max(1.05,Math.min(11,scale*6));
  const ax=roadLines?scale:1;
  c.strokeStyle='#cdd7cf';c.lineWidth=(t+1.35)/ax;if(roadLines)c.stroke(roadLines);else c.stroke();
  c.strokeStyle='#ffffff';c.lineWidth=t/ax;if(roadLines){c.stroke(roadLines);c.restore()}else c.stroke();
  }
  if(border.length){
   if(viewBox==='city'){c.beginPath();line(border);c.closePath();c.fillStyle='#00769513';c.fill()}
   drawStroke(border,'#ffffff',3.9);drawStroke(border,'#16689b',2.1);
  }
  if(viewBox===true&&loadedBox){
   drawStroke(corners(loadedBox),'#1c6157',2);
   if(requestedBox){c.setLineDash([9,5]);drawStroke(corners(requestedBox),'#6646a2',2.4);c.setLineDash([])}
  }
 }
 if(route){
  if(comparing){
   c.setLineDash([6,5]);
   result.options.forEach((r,j)=>{if(r!==route)drawStroke(r.path.map(F.xy),optionColors[j],2.7)});
   c.setLineDash([]);
  }
  const p=route.path.map(F.xy);
  drawStroke(p,'#fff',8);drawStroke(p,'#ed4d24',4.7);
  if(!traceOnly)for(const path of route.repeatPaths||[])drawStroke(path.map(F.xy),'#972344',5.5);
  if(overlay){c.setLineDash([6,5]);drawStroke(route.guide.map(F.xy),'#074f53',2.2);c.setLineDash([])}
  if(!traceOnly){
   let gap=65;
   for(let j=1;j<p.length;j++){
    const [x,y]=screen(p[j-1]),[X,Y]=screen(p[j]),dx=X-x,dy=Y-y,D=Math.hypot(dx,dy);
    while(gap<D){
     c.save();c.translate(x+dx*gap/D,y+dy*gap/D);c.rotate(Math.atan2(dy,dx));c.beginPath();c.moveTo(-2,-3);c.lineTo(1,0);c.lineTo(-2,3);c.strokeStyle='#fff';c.lineWidth=1.6;c.stroke();c.restore();gap+=143;
    }gap-=D;
   }
  }
 }
 if(!traceOnly){
  if(isFree()){
   if(route)pin(originOf(route),'#006956','起');
  }else{
   const pp=result?.snapped;
   if(!$('loop').checked)pin(pp?.[1]?.ll||read('end'),'#214f92','终');
   if($('include').checked)pin(pp?.[2]?.ll||read('via'),'#744898','经');
   pin(pp?.[0]?.ll||read('start'),'#006956','起');
  }
  const len=10**Math.floor(Math.log10(95/scale)),unit=[5,2,1].map(q=>q*len).find(q=>q*scale<=96)||len;
  compass();c.save();c.translate(55,39);
  c.fillStyle='#ffffffec';c.fillRect(15,h-97,unit*scale+21,31);
  c.beginPath();c.moveTo(24,h-76);c.lineTo(24+unit*scale,h-76);c.strokeStyle='#253937';c.lineWidth=2;c.stroke();
  c.font='11px sans-serif';c.textAlign='left';c.fillStyle='#263835';c.fillText(unit>=1000?unit/1000+' km':unit+' m',24,h-81);c.restore();
 }
 c.textAlign='right';c.font='11px sans-serif';c.fillStyle='#28443d';c.fillText('© OpenStreetMap contributors · ODbL',w-8,h-6);
 $('maptitle').textContent=(route&&!route.qualified?'未达标 · ':'')+(traceOnly?'实际轨迹':labels[source]);
 $('maptitle').classList.toggle('preview',!!route&&!route.qualified);
 const facing=route&&bearingMode==='shape'?'图形朝上':bearingLabel();
 const detail=overlay?'虚线为参考模板':traceOnly?'保留实际转弯':edges.length.toLocaleString()+' 个路段';
 $('mapnote').textContent=edges.length?facing+' · '+detail:'请载入含节点和道路的路网';
 if(!traceOnly&&route?.repeatM>0)$('mapnote').textContent=facing+' · 深红为重走路段'+(overlay?' · 虚线为模板':'');
 if(viewBox==='city')$('mapnote').textContent=source==='sf'?edges.length.toLocaleString()+' 个路段 · 蓝线为图内市界':'蓝线为市界 · 周边路段也可用于规划';
 else if(viewBox)$('mapnote').textContent='绿框为当前数据范围'+(requestedBox?' · 紫色虚框为建议范围':'');
 if(comparing&&route)$('mapnote').textContent='实线为方案 '+(result.options.indexOf(route)+1)+' · 虚线为其他方案'+(route.repeatM>0?' · 深红为重走路段':'');
}
function zoom(f,x=w/2,y=h/2+6){
 moved=true;const a=cameraPoint(x,y);scale=Math.max(.0005,Math.min(14,scale*f));const b=cameraPoint(x,y);
 center=[center[0]+a[0]-b[0],center[1]+a[1]-b[1]];schedule()
}
$('zin').onclick=()=>zoom(1.45);$('zout').onclick=()=>zoom(1/1.45);$('fit').onclick=()=>{viewBox=false;mode()};
function cityButton(){
 const active=viewBox==='city';
 $('localInfo').hidden=!tiles;
 if(tiles){
  const date=db.cities[source].asOf?.slice(0,10)||'2026-12-28';
  $('roadDate').textContent='离线路网 · '+date;
  $('boundsLegend').textContent=source==='sf'?'蓝线标出数据范围内的市界。部分岛屿与市区没有步行连接。':'蓝线为市界，路线可以跨界。';
 }
 $('whole').textContent=active?(route?'回到路线':'查看周边'):'查看全市';
 $('whole').classList.toggle('on',active);$('whole').setAttribute('aria-pressed',String(active))
}
function mode(){
 cityButton();
 $('extent').classList.toggle('on',viewBox===true);$('extent').setAttribute('aria-pressed',String(viewBox===true));
 $('compare').disabled=!route||result.options.length<2;
 $('compare').classList.toggle('on',comparing);$('compare').setAttribute('aria-pressed',String(comparing));
 $('guide').disabled=$('art').disabled=!route;focus();
}
$('north').onclick=()=>{
 if(route&&!viewBox){bearingMode='north';traceOnly=false}
 else overviewAngle=0;
 mode()
};
$('upright').onclick=()=>{viewBox=traceOnly=false;bearingMode='shape';mode()};
$('art').onclick=()=>{viewBox=false;traceOnly=!traceOnly;comparing=false;mode()};
$('guide').onclick=()=>{viewBox=false;overlay=!overlay;comparing=false;mode()};
$('compare').onclick=()=>{viewBox=false;comparing=!comparing;traceOnly=overlay=false;mode()};
canvas.onwheel=e=>{e.preventDefault();zoom(Math.exp(-Math.max(-1,Math.min(1,e.deltaY*.0025))),e.offsetX,e.offsetY)};
let drag=null;
canvas.onpointerdown=e=>{
 if(!e.isPrimary||e.button!==0)return;
 canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY,a:center,id:e.pointerId,pan:false}
};
canvas.onpointermove=e=>{
 if(!drag||e.pointerId!==drag.id)return;
 let dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.pan||=Math.hypot(dx,dy)>4;
 if(drag.pan){moved=true;center=[drag.a[0]-dx/scale,drag.a[1]-dy/scale];schedule()}
};
canvas.onpointercancel=()=>drag=null;
canvas.onpointerup=e=>{
 if(!drag||drag.id!==e.pointerId)return;
 const click=!drag.pan;drag=null;
 if(click&&!traceOnly&&!isFree()&&edges.length){
  const box=canvas.getBoundingClientRect();
  const ll=F.ll(rotate(cameraPoint(e.clientX-box.left,e.clientY-box.top),-angle));
  $(point).value=fmt(ll.map(x=>+x.toFixed(7)));reset();
 }
};
if(typeof ResizeObserver==='function')new ResizeObserver(()=>{resize();focus()}).observe(canvas);
else window.addEventListener('resize',()=>{resize();focus()});

function show(title,note='',err=false,tag=''){
 $('retrySearch').hidden=$('retryFamily').hidden=$('retryRepeat').hidden=$('grade').hidden=true;
 $('heading').textContent=title;$('status').textContent=note;$('status').classList.toggle('err',err);$('runstate').textContent=tag;
}
function stop(){
 task++;
 if(worker){worker.terminate();worker=null}
 busy=false;$('go').textContent='生成路线';$('bar').hidden=true;
}
function reset(){
 const wasRoute=!!route;
 if(wasRoute&&!viewBox)overviewAngle=angle;
 stop();route=result=req=null;$('output').hidden=true;
 $('originBox').hidden=$('inspectMatch').hidden=true;
 const hadRotation=traceOnly||viewBox||comparing||isFree();traceOnly=overlay=comparing=viewBox=false;cityButton();coverage();$('extent').classList.remove('on');$('extent').setAttribute('aria-pressed','false');
 $('compare').disabled=true;$('compare').classList.remove('on');$('compare').setAttribute('aria-pressed','false');
 $('guide').disabled=$('art').disabled=true;syncCamera();
 show('等待生成',edges.length?(isFree()?'将从已加载路网中寻找环线，点击「生成路线」开始。':noLength()?'指定点位后，点击「生成路线」尝试多种长度。':'调整好形状、里程和点位后，点击「生成路线」。'):canQuery()?'请先获取或导入该区域的路网。':'请先选择已有路网或导入本地路网文件。');
 if(hadRotation)focus();else schedule();
}
function points(){
 $('endrow').hidden=$('loop').checked;
 $('viarow').hidden=!$('include').checked;
 if(point==='end'&&$('loop').checked||point==='via'&&!$('include').checked)point='start';
 for(let b of $('pointMode').children)b.classList.toggle('on',b.dataset.point===point)
}
for(let b of $('pointMode').children)b.onclick=()=>{
 point=b.dataset.point;const changed=point==='via'&&!$('include').checked||point==='end'&&$('loop').checked;
 if(point==='via')$('include').checked=true;if(point==='end')$('loop').checked=false;
 points();if(changed)reset();
 if(traceOnly){traceOnly=false;mode()}
};
$('loop').onchange=()=>{point=$('loop').checked?'start':'end';points();reset()};
$('include').onchange=()=>{point=$('include').checked?'via':'start';points();reset()};
$('allowRepeat').onchange=reset;
$('featureMode').onchange=reset;
$('freeMode').onchange=$('autoLength').onchange=()=>{
 if(controller&&!canQuery()){cancelLoad();$('warn').textContent='已取消查询，路网未改变。'}
 searchOptions();reset();focus()
};
$('lockOrigin').onclick=()=>{
 if(!req?.freeMode||!originOf(route))return;
 $('start').value=fmt(originOf(route));$('freeMode').checked=false;
 $('loop').checked=true;$('include').checked=false;point='start';
 searchOptions();points();reset();
 show('已锁定起点','已切换为指定起点的环线。点击「生成路线」重新搜索。');
};
$('copyOrigin').onclick=async()=>{
 if(!req?.freeMode||!route)return;
 const snapshot=route,node=$('originText');
 try{
  await navigator.clipboard.writeText(node.textContent);
  if(snapshot===route)$('copyOrigin').textContent='已复制'
 }catch{
  if(snapshot!==route)return;
  if(typeof window!=='undefined'&&window.getSelection){
   const selection=window.getSelection(),range=document.createRange();range.selectNodeContents(node);selection.removeAllRanges();selection.addRange(range)
  }
  $('copyOrigin').textContent='请手动复制'
 }
};
for(const id of ['start','end','via','km','tol','budget'])$(id).oninput=reset;
let loadedBox=null,requestedBox=null,viewBox=false,boxOrigin='',footprint=null,roadLines=null;
function corners(box){
 const [a,b,d,e]=box;
 return [[a,b],[d,b],[d,e],[a,e],[a,b]].map(F.xy)
}
function geoExtent(){
 let a=90,b=180,d=-90,e=-180;
 for(const road of edges)for(const [x,y] of road[2]){
  a=Math.min(a,x);b=Math.min(b,y);d=Math.max(d,x);e=Math.max(e,y)
 }
 return [a,b,d,e]
}
function criteria(){
 const start=read('start'),end=$('loop').checked?null:read('end'),via=$('include').checked?read('via'):null;
 if(!start||!$('loop').checked&&!end||$('include').checked&&!via)throw Error('请先填好所选点位的纬度和经度。');
 return {start,end,via,km:+$('km').value,tol:+$('tol').value}
}
function coverage(){
 if(!F)return;
 let plan,err='';
 if(canQuery())try{plan=TrailNetwork.plan(criteria())}catch(e){err=e.message}
 requestedBox=plan?.bbox||null;
 const fmtSize=(x,y)=>x.toFixed(1)+' × '+y.toFixed(1)+' km';
 const outside=!!(loadedBox&&requestedBox&&requestedBox.some((v,i)=>i<2?v<loadedBox[i]-1e-7:v>loadedBox[i]+1e-7));
 let message='';
 if(loadedBox){
  const b=bounds(corners(loadedBox));
  message=boxOrigin+' '+fmtSize(b.w/1000,b.h/1000)+'。';
  if(outside)message+='当前数据未覆盖全部搜索范围，可能漏掉路线。';
  else if(tiles)message+=plan?'建议搜索框位于已加载范围内，框内仍可能缺路。':'市界外的路段也可用于规划。';
  else if(source!=='custom'||boxOrigin==='文件路段外框')message+='数据可能缺路。';
  else message+='已查询规划范围，通行信息仍需核实。';
 }
 if(plan){
  message+=(message?' ':'')+'建议范围 '+fmtSize(plan.widthKm,plan.heightKm)+'。';
 }else if(!canQuery()){
  message+=loadedBox?(isFree()?'仅在当前路网内寻找环线。':'在当前路网内尝试多种长度。'):'尚未载入路网。';
 }else if(err)message+=err;
 $('coverage').textContent=message;
 $('coverage').classList.toggle('outside',outside||!!err);
 $('extent').disabled=!edges.length;
 $('fetch').textContent=controller?'取消查询':(source==='custom'?'获取 OSM 步行路网':'用当前点位查询 OSM')+(plan?.tiles.length>1?' · '+plan.tiles.length+' 块':'');
}
function network(a,box=null,origin='文件路段外框'){
 tiles=null;border=[];edges=a;
 const at=edges.length?edges[0][2][0]:read('start')||origins[source];F=Trail.frame(at);roads=edges.map(e=>e[2].map(F.xy));
 loadedBox=edges.length?box||geoExtent():null;boxOrigin=origin;viewBox=false;
 footprint=roads.length?bounds(roads.flat()):null;
 roadLines=null;
 // Reuse a single world-coordinate road path during pan/zoom on dense extracts.
 if(typeof Path2D!=='undefined'&&roads.length){
  roadLines=new Path2D();
  for(const path of roads){
   roadLines.moveTo(...path[0]);
   for(let j=1;j<path.length;j++)roadLines.lineTo(...path[j]);
  }
 }
 reset();overviewAngle=0;focus();
}
function cancelLoad(){
 loadID++;if(controller)controller.abort();controller=null;
 $('fetch').disabled=!canQuery();$('file').value='';$('go').disabled=false;
}
let switching=0,waiting=false;
function selectArea(name,next){
 const ticket=++switching;
 const unlock=()=>{waiting=false;$('go').disabled=!!controller;$('samples').disabled=false};
 unlock();
 const extra=db.files?.[name];
 if(!extra||db.cities[name]){next();return}
 function accept(v){
  if(ticket!==switching)return;
  if(v?.bin&&v.border?.length)db.cities[name]=v;
  else throw Error('数据缺失');
  unlock();next()
 }
 function fail(e){
  if(ticket!==switching)return;
  unlock();$('source').value=source;
  $('warn').textContent='无法加载'+labels[name]+'。请再次选择该地区重试。'+(e?.message||'');
  show('仍在使用原路网',$('warn').textContent,true)
 }
 if(!db.online){
  try{accept(JSON.parse($('region_'+name).textContent))}catch(e){fail(e)}
  return
 }
 cancelLoad();stop();waiting=true;$('go').disabled=true;$('samples').disabled=true;
 show('正在载入'+labels[name],'首次选择时加载这座城市的路网…');
 const cancel=new AbortController(),timer=setTimeout(()=>cancel.abort(),35000);
 fetch(extra,{signal:cancel.signal}).then(r=>{
  if(!r.ok)throw Error('HTTP '+r.status);return r.json()
 }).then(accept).catch(fail).finally(()=>clearTimeout(timer))
}

function area(name,defaults=true){
 const item=db.cities?.[name];
 let city=null;
 if(item){
  try{
   const xy=Trail.frame(origins[name]),data=CityRoads.decode(item);
   city={data,xy,draw:CityRoads.drawIndex(data,xy),border:item.border.map(xy.xy)}
  }catch(e){
   $('source').value=source;$('warn').textContent='离线城市路网读取失败。'+e.message;return false
  }
 }
 cancelLoad();source=name;$('source').value=source;
 const custom=source==='custom';
 $('live').hidden=false;
 $('warn').textContent='';
 if(defaults&&!custom){
  $('loop').checked=true;$('include').checked=false;point='start';points();$('via').value=$('end').value='';
  $('start').value=fmt(origins[source]);$('km').value=10;
 }
 if(city){
  F=city.xy;roads=[];roadLines=null;edges=city.data;tiles=city.draw;
  border=city.border;loadedBox=item.box;boxOrigin='全市及周边';footprint=bounds(corners(loadedBox));
  reset();overviewAngle=0;viewBox='city';mode();return true
 }
 labels.custom='自行载入的路网';
 network([]);
}
$('whole').onclick=()=>{
 if(!tiles)return;
 overviewAngle=0;viewBox=viewBox==='city'?false:'city';traceOnly=overlay=comparing=false;mode()
};
$('source').onchange=()=>{const name=$('source').value;selectArea(name,()=>area(name))};
$('extent').onclick=()=>{
 if(!loadedBox)return;
 overviewAngle=0;viewBox=viewBox!==true;
 if(viewBox){traceOnly=overlay=comparing=false}
 mode()
};
async function load(file){
 if(!file&&!canQuery())return;
 if(controller&&!file){cancelLoad();$('warn').textContent='已取消查询，路网未改变。';coverage();return}
 let plan;
 try{if(!file)plan=TrailNetwork.plan(criteria())}catch(e){$('warn').textContent=e.message;return}
 cancelLoad();const t=loadID;if(busy)reset();$('go').disabled=true;
 $('warn').textContent=file?'正在读取本地文件…':'正在查询公开服务，请稍候…';
 try{
  let data;
  if(file){
   if(file.size>90000000)throw Error('文件超过 90 MB，请缩小范围后重试。');
   data=JSON.parse(await file.text());
  }else{
   controller=new AbortController();coverage();
   data=await TrailNetwork.load(plan,{signal:controller.signal,onProgress:(i,n)=>{
    if(t===loadID)$('warn').textContent='正在读取 OSM 第 '+i+' / '+n+' 块，全部完成后才会替换当前路网。';
   }});
  }
  if(t!==loadID)return;
  if(!Array.isArray(data?.elements))throw Error('请输入含 elements 的 Overpass JSON。');
  if(data.elements.length>700000)throw Error('文件超过 70 万个要素，请分区导入。');
  const a=Trail.osm(data);
  if(a.length>240000)throw Error('超过本页可处理的 24 万个步行路段。请减小规划范围。');
  source='custom';$('source').value=source;
  labels.custom=file?'本地 OSM 路网':'在线 OSM 路网';
  network(a,plan?.bbox,file?'文件路段外框':'已查询区域');
  $('warn').textContent='已加载 '+a.length.toLocaleString()+' 个路段。点击「生成路线」开始搜索。';
 }catch(e){if(t===loadID){
  $('warn').textContent=(file?'文件读取失败。':'在线查询失败。')+e.message+(edges.length?' 仍保留原路网。':'');
  if(!edges.length)show('没有可用路网',$('warn').textContent,true)
 }}
 finally{if(t===loadID){controller=null;$('go').disabled=false;coverage()}}
}
$('fetch').onclick=()=>load(null);
$('file').onchange=e=>{const f=e.target.files[0];if(f)load(f)};

function repeatShare(r){
 if(!(r.repeatM>0))return '0%';
 const pct=100*(r.repeatRatio??r.repeatM/(r.km*1000));
 return pct<.05?'不足 0.1%':pct.toFixed(1)+'%';
}
function repeatDistance(r){
 const m=r.repeatM||0;
 return m>=1000?(m/1000).toFixed(2)+' km':m>0&&m<1?'不足 1 m':Math.round(m)+' m';
}
function orientation(r){
 const degrees=(Math.round(r.rotation*180/Math.PI)%360+360)%360;
 return (r.mirrored?'镜像 · ':'')+'↻ '+degrees+'°';
}
function canExport(){return !!route?.qualified}
function showMatch(r){
 const target=byID[req.id].zh;
 $('matchTitle').textContent=target+'在 '+library.length+' 类中排第 '+r.rank+' 名';
 const gaps=[];
 for(const [index,t] of r.top.slice(0,2).entries()){
  if(t.id===req.id)continue;
  const label='第 '+(index+1)+' 名「'+byID[t.id].zh+'」';
  const delta=r.d-t.d,gap=Math.abs(delta);
  if(gap===0)gaps.push('与'+label+'相同');
  else if(gap<.0001)gaps.push('与'+label+'相差不到 0.0001');
  else gaps.push('比'+label+(delta>0?'高 ':'低 ')+gap.toFixed(4));
 }
 $('matchGaps').textContent='目标轮廓误差为 '+r.d.toFixed(4)+'，'+gaps.join('，')+'。';
}
function display(i){
 viewBox=false;
 const options=result.options;
 route=options[i];
 const err=req.autoLength?null:(route.km/req.km-1)*100;
 const closed=req.freeMode||!req.end||result.snapped[0].ll.every((x,j)=>Math.abs(x-result.snapped[1].ll[j])<1e-8);
 const failed=!route.qualified,closest=failed&&!result.routes.length&&!i;
 const detail=route.issues?.filter(Boolean).map(s=>s.replace(/[。！]+$/,'')).join('，');
 let note=route.repeatM>0?'地图中，深红色为重走路段。总里程已包含重走距离。':req.allowRepeat?'找到了不需要重走的路线。':'橙色实线为实际路段。';
 const tooShort=detail?.includes('最短距离'),canRetry=failed&&!req.allowRepeat&&!result.routes.length&&!tooShort;
 if(failed){
  note=(detail?detail+'。':'未通过路线筛选。')+(result.routes.length?'':tooShort?'请增加里程或调整点位。':'继续搜索会换一批放置方案，保留目前最接近的路线。');
  if(!result.routes.length&&!tooShort&&!req.broadMode&&familyMap.has(req.id))note+=' 也可以换姿态搜，起点和里程设置不变。'
 }
 if(route.form)note='泛类 · '+route.form+'。'+note;
 if(route.caution)note+=' '+route.caution;
 if(route.form&&!failed)note+=' 可以用「只看轨迹」检查轮廓。';
 const how={anchor:'起点对齐',balanced:'轮廓对齐',repair:'局部换路',local:'邻近位置复搜',block:'街区换路'}[route.method];
 show(byID[req.id].zh+' · '+(closed?'环线':'点到点')+' · 方案 '+(i+1),note,failed,(req.round?'第 '+(req.round+1)+' 轮 · ':'')+(how?how+' · ':'')+result.tried+' 次搜索尝试');
 $('grade').hidden=false;$('grade').classList.toggle('preview',failed);
 $('grade').textContent=closest?'未达标 · 最接近':failed?'未达标 · 仅供对比':'达标';
 $('retryRepeat').hidden=!canRetry;
 if(failed&&!result.routes.length&&!tooShort)retryChoices();
 $('output').hidden=false;
 const facts=[[route.km.toFixed(2)+' km','实际里程']];
 if(err!==null)facts.push([(err>0?'+':'')+err.toFixed(1)+'%','与目标之差']);
 if(req.allowRepeat||route.repeatM>0)facts.push([repeatDistance(route),'重走占比 '+repeatShare(route)]);
 facts.push([route.turns+' 次','估计转弯'],[route.short+' 次','相隔不足 35 m 的转弯']);
 $('facts').innerHTML=facts.map(([n,s])=>'<div><b>'+n+'</b><small>'+s+'</small></div>').join('');
 showMatch(route);
 $('originBox').hidden=!req.freeMode;
 $('copyOrigin').textContent='复制坐标';
 $('originText').textContent=req.freeMode?originOf(route).map(v=>v.toFixed(7)).join(', '):'';
 $('inspectMatch').hidden=!route.features;
 $('focusText').textContent=route.features?'部位误差 '+route.features.error.toFixed(4)+' · 偏差最大的核心部位「'+route.features.weakest+'」':'';
 $('choices').replaceChildren();
 $('choiceNote').textContent=options.length>1?'点选方案切换轨迹。缩略图各自转正，绿点为起点。可用「对比位置」叠加查看。':'缩略图已转正，绿点为起点。本轮只找到一种放置方案。';
 const paths=options.map(r=>r.path.map(p=>rotate(F.xy(p),upright(r))));
 for(const [j,r] of options.entries()){
  const b=document.createElement('button');b.className='routeCard'+(i===j?' sel':'')+(r.qualified?'':' preview');
  const repeated=r.repeatM>0?'<small class="repeatText">重走 '+repeatShare(r)+'</small>':req.allowRepeat?'<small>不重走</small>':'';
  const badge='<span class="badge">方案 '+(j+1)+' · '+(r.qualified?'达标':'未达标')+'</span>';
  b.innerHTML=glyph(paths[j],false,i===j?'#d94c27':optionColors[j])+'<span>'+badge+'<b>'+r.km.toFixed(2)+' km</b>'+(r.form?'<small>'+r.form+'</small>':'')+'<small>'+orientation(r)+'</small><small>约 '+r.turns+' 次转弯</small><small>目标排第 '+r.rank+' 名</small>'+repeated+'</span>';
  b.onclick=()=>display(j);b.setAttribute('aria-pressed',String(i===j));$('choices').append(b);
 }
 $('gpx').disabled=$('geo').disabled=!canExport();
 $('advice').textContent=failed?'未达标，仅可保存预览图，请勿按图导航。':'GPX 保留完整轨迹。出发前请复核现场通行条件。';
 const anchors=req.freeMode?'建议起点　'+$('originText').textContent:'点位偏移　'+result.snapped.map((s,k)=>k===1&&!req.end?'':['起点','终点','必经点'][k]+' '+s.offset.toFixed(1)+' m').filter(Boolean).join(' · ');
 $('meta').textContent=anchors+'　｜　北向地图上的模板方向 '+orientation(route)+'　｜　'+(req.broadMode?'泛类 · '+route.form:req.featureMode?'特征优先 · 120 点':'原版 · 60 点')+(result.windows?'　｜　已搜 '+result.windows+' 个片区':'');
 mode();refreshAtlas();
}
const workerCode=db.online?'':$('engine').textContent+'\nself.onmessage=function({data}){try{const result=Trail.solve(data.edges,data.shapes,data.req,(i,total,n,phase)=>self.postMessage({i,total,n,phase}));self.postMessage({result})}catch(e){self.postMessage({error:e.message})}}';
function retryChoices(){
 $('retrySearch').hidden=false;
 $('retryFamily').hidden=req.broadMode||!familyMap.has(req.id);
 $('retryFamily').textContent='换姿态搜「'+byID[req.id].zh+'」· 泛类';
 $('go').textContent='继续搜索';
}
function run(more=false){
 if(controller||waiting)return;
 if(busy){reset();show('已停止搜索');return}
 const prior=more===true&&result&&!result.routes.length?{result,req}:null;
 reset();
 const freeMode=isFree(),autoLength=noLength(),featureMode=!!$('featureMode').checked;
 const start=freeMode?null:read('start'),end=freeMode||$('loop').checked?null:read('end'),via=!freeMode&&$('include').checked?read('via'):null;
 if(!freeMode&&(!start||!$('loop').checked&&!end||$('include').checked&&!via)){show('请检查点位','请填写纬度、经度，例如 '+fmt(origins[source]||home.start)+'。',true);return}
 if(!edges.length){show('当前没有路网',canQuery()?'请先获取或导入所选区域的路网。':'请先选择已有路网或导入本地路网文件。',true);return}
 req={freeMode,autoLength,featureMode,broadMode:inFamily(),id:selected,budget:+$('budget').value,allowRepeat:!!$('allowRepeat').checked};
 if(!freeMode)Object.assign(req,{start,end,via});
 if(!autoLength)Object.assign(req,{km:+$('km').value,tol:+$('tol').value});
 const again=prior&&JSON.stringify({...prior.req,round:0})===JSON.stringify({...req,round:0});
 if(again)req.round=(prior.req.round||0)+1;
 const t=task;
 busy=true;$('go').textContent='停止搜索';$('bar').hidden=false;$('bar').value=0;
 show('正在搜索「'+byID[selected].zh+'」',freeMode?(autoLength?'在当前路网内尝试不同的起点和长度…':'在当前路网内寻找符合里程的环线…'):autoLength?'检查固定点位并尝试多种长度…':'检查路网连通性和可行距离…');
 function finish(r,err){
  if(t!==task)return;
  stop();
  if(err){
   if(again&&prior.result.options.length){
    result=prior.result;req=prior.req;display(0);$('status').textContent='新一轮搜索出错，保留上一轮预览。'+err;return
   }
   show('无法生成',err,true);
   if(!req.allowRepeat&&/原路返回|重走|尽头|死胡同/.test(err))$('retryRepeat').hidden=false;
   return;
  }
  if(again){
   r.tried+=prior.result.tried;
   if(!r.routes.length){
    r.previews=Trail.distinctPreviews([...(prior.result.previews||[]),...(r.previews||[])],[],req);
    if(req.freeMode&&r.previews.length)r.snapped=[0,1].map(()=>({ll:r.previews[0].origin,offset:0}));
   }
  }
  const options=[...r.routes.map(x=>({...x,qualified:x.qualified!==false})),...(r.previews||[]).map(x=>({...x,qualified:false}))].slice(0,3);
  result={...r,options};
  if(!options.length){
   const tip='可继续搜索其他放置方案。';
   show('没有找到可展示的路线',(r.reason||(req.freeMode?'本轮搜索未找到完整环线。':'本轮搜索未找到连接指定点位的轨迹。'))+' '+tip,true,r.tried+' 种放置方案');
   $('retryRepeat').hidden=req.allowRepeat;retryChoices();
   schedule();return;
  }
  display(0);
 }
 function local(){
  if(worker){worker.terminate();worker=null}
  if(tiles||edges.length>100000){
   finish(null,'此路网较大，需要浏览器支持后台计算。请在支持 Web Worker 的浏览器中打开完整页面，或改用较小的路网。');return
  }
  setTimeout(()=>{if(task!==t)return;let r;try{r=Trail.solve(edges,shapes,req)}catch(e){finish(null,e.message);return}finish(r)},20);
 }
 try{
  if(db.online)worker=new Worker('engine.js?v=rotate1');
  else{
   const url=URL.createObjectURL(new Blob([workerCode],{type:'text/javascript'}));
   try{worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
  }
  worker.onerror=e=>{if(task===t){e.preventDefault();local()}};
  worker.onmessage=({data:d})=>{
   if(t!==task)return;
   if(d.result||d.error){finish(d.result,d.error);return}
   if(d.phase==='polish'){$('status').textContent='正在调整位置、核对关键部位，并沿相邻街道重新连接偏差较大的路段…';return}
   $('bar').value=d.i/d.total;$('status').textContent=(d.phase==='repeat'?'正在尝试少量重走。':'')+'已试 '+d.i+' / '+d.total+' 种放置方案，得到 '+d.n+' 条待筛选路线。';
  };
  worker.postMessage({edges,shapes,req});
 }catch{local()}
}
$('go').onclick=()=>run(!$('retrySearch').hidden);
$('retrySearch').onclick=()=>run(true);
$('retryFamily').onclick=()=>{if(!familyMap.has(selected))return;$('broadMode').checked=true;showShape(selected);run()};
$('retryRepeat').onclick=()=>{$('allowRepeat').checked=true;run()};
function sample(initial=false){
 if(!initial){$('broadMode').checked=false;$('freeMode').checked=false;$('autoLength').checked=false}
 searchOptions();
 const s=presets[pos=(pos+1)%presets.length];
 selectArea(s.source,()=>{
 if(area(s.source)===false)return;showShape(s.id);$('km').value=s.km;$('start').value=fmt(s.start);
 $('loop').checked=!s.end;$('end').value=s.end?fmt(s.end):'';$('include').checked=!!s.via;$('via').value=s.via?fmt(s.via):'';
 $('budget').value=s.budget||660;$('tol').value='.05';$('allowRepeat').checked=false;points();
 if(initial&&db.startup?.source===s.source&&db.startup.id===s.id&&isFree()&&noLength()&&$('featureMode').checked&&!inFamily()){
  req={freeMode:true,autoLength:true,featureMode:true,broadMode:false,id:s.id,budget:660,allowRepeat:false};
  result={...db.startup,options:db.startup.routes};
  // Show the clearest landmarks in the opening illustration. Keep the
  // solver's compromise between fidelity and turns for real searches.
  const error=r=>r.features?.error??Infinity;
  const featured=result.options.reduce((best,r,i)=>error(r)<error(result.options[best])?i:best,0);
  display(featured);$('runstate').textContent='预先生成的示例 · 点击生成可重新计算';
 }else run();
 });
}
$('samples').onclick=()=>sample(false);
// Share only the public landing page. Never include a route or coordinates.
$('shareLink').onclick=async()=>{
 const url='https://yanningqiu.github.io/route-art/';
 try{
  if(navigator.share){await navigator.share({title:'沿路画',url});return}
  await navigator.clipboard.writeText(url);
  $('shareLink').textContent='链接已复制';
  setTimeout(()=>{$('shareLink').textContent='分享网页'},2000)
 }catch(e){if(e.name!=='AbortError')window.prompt('复制网页链接（不包含你的路线）',url)}
};
function save(blob,ext){
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='Trail_'+selected+'_'+route.km.toFixed(2)+'km.'+ext;
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}
$('gpx').onclick=()=>{if(canExport())save(new Blob([Trail.exportTrack(route,selected,'gpx')],{type:'application/gpx+xml'}),'gpx')};
$('geo').onclick=()=>{if(canExport())save(new Blob([Trail.exportTrack(route,selected,'geojson')],{type:'application/geo+json'}),'geojson')};
$('png').onclick=()=>{
 if(!route)return;
 const snapshot=route,old=[center,scale,overlay,comparing,viewBox,angle,moved];overlay=comparing=viewBox=false;focus();paint();
 const img=document.createElement('canvas'),s=canvas.width/w;img.width=canvas.width;img.height=canvas.height+Math.round(60*s);
 const ctx=img.getContext('2d');ctx.drawImage(canvas,0,0);ctx.scale(s,s);ctx.fillStyle='#fff';ctx.fillRect(0,h,w,61);ctx.fillStyle='#163a37';
 ctx.font='bold 16px sans-serif';if(!route.qualified)ctx.fillStyle='#933708';
 ctx.fillText((route.qualified?'':'未达标 · 仅供预览    ')+byID[selected].zh+'    '+route.km.toFixed(2)+' km  ·  约 '+route.turns+' 次转弯',16,h+24,w-32);
 const repeated=route.repeatM>0?(traceOnly?' · 重走 ':' · 深红重走 ')+repeatDistance(route)+' ('+repeatShare(route)+')':'';
 ctx.font='12px sans-serif';ctx.fillText(labels[source]+' · '+bearingLabel()+repeated+' · 仅供参考',16,h+45,w-32);
 [center,scale,overlay,comparing,viewBox,angle,moved]=old;syncCamera();schedule();img.toBlob(blob=>{if(blob&&route===snapshot)save(blob,'png')},'image/png');
};
// The atlas browses its own selection. Only committing a new shape affects a search.
const refreshAtlas=(()=>{
 const atlas=$('atlas'),query=$('atlasQuery'),pick=$('atlasPick');
 const list=Trail.profiles, tabs=['specBase','specReduce','specRoad'];
 const core='#c84517',aux='#245da0',sea='#006956',muted='#526a65';
 const number=id=>String(id).padStart(3,'0');
 const token=s=>s.trim().toLowerCase().replace(/[\s_-]+/g,'');
 const aliases={25:'海龟乌龟',62:'五角星',102:'方形'};
 let id=selected,tab=0,part=-1,matches=[],rows=[];
 const profile=()=>{
  const p=list[id-1],f=familyMap.get(id);
  return tab===2&&hasRoute()&&route.form&&f?{...p,parts:route.features.parts,relax:f.keep+' '+f.vary,note:f.avoid}:p;
 };
 const hasRoute=()=>req?.id===id&&!!route?.features?.parts?.length;
 function element(name,label){
  const node=document.createElement(name);
  if(label!=null)node.textContent=label;
  return node
 }
 function vector(tag,attrs){
  const node=document.createElementNS?document.createElementNS('http://www.w3.org/2000/svg',tag):document.createElement(tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,String(value));
  return node
 }
 function project(pts,w,h,pad){
  const b=bounds(pts),s=Math.min((w-2*pad)/(b.w||1),(h-2*pad)/(b.h||1));
  return ([x,y])=>[+(w/2+s*(x-b.center[0])).toFixed(3),+(h/2+s*(y-b.center[1])).toFixed(3)]
 }
 function outline(pts,xy,closed,ink,width,dash=''){
  const node=vector(closed?'polygon':'polyline',{points:pts.map(p=>xy(p).join(',')).join(' '),
   stroke:ink,'stroke-width':width,'stroke-linecap':'round','stroke-linejoin':'round',fill:'none'});
  if(dash)node.setAttribute('stroke-dasharray',dash);
  return node
 }
 function miniature(other){
  const svg=vector('svg',{viewBox:'0 0 48 40','aria-hidden':'true'}),pts=bank[other][0];
  svg.append(outline(pts,project(pts,48,40,2),true,sea,1.7));
  return svg
 }
 function key(label,color){
  const item=element('span',label);
  item.setAttribute('style','color:'+color);
  $('specLegend').append(item)
 }
 function selectPart(i){part=i===part?-1:i;draw()}
 function draw(){
  const p=profile(),base=bank[id][0];
  if(tab===2&&!hasRoute())tab=0;
  const road=tab===2,reduce=tab===1;
  $('specRoad').disabled=!hasRoute();
  $('specRoad').title=hasRoute()?'查看路线与参考点的距离':'生成此图形的特征优先路线后可查看';
  for(let i=0;i<tabs.length;i++){
   const b=$(tabs[i]);b.classList.toggle('on',i===tab);b.setAttribute('aria-pressed',String(i===tab))
  }
  $('specControl').hidden=!reduce;
  $('allParts').disabled=part<0;
  const tol=Number($('relief').value),lock=$('keep').checked;
  $('tolText').textContent=tol+'%';
  let actual=base,guide=base,groups,caption;
  if(road){
   // Anchor coordinates are already in metres in the request's local frame.
   const xy=Trail.frame(route.origin||req.start).xy;
   const align=p=>rotate(p,upright(route));
   actual=route.path.map(xy).map(align);guide=route.guide.map(xy).map(align);
   groups=route.features.parts.map(g=>({...g,anchors:g.anchors.map(a=>({...a,at:align(a.at),nearest:align(a.nearest)}))}));
   caption='图形朝上 · 部位误差 '+route.features.error.toFixed(4)+'。';
   if(part<0)caption+='偏差最大的核心部位是「'+route.features.weakest+'」。';
   else{
    const g=groups[part],far=Math.max(...g.anchors.map(a=>Math.hypot(a.at[0]-a.nearest[0],a.at[1]-a.nearest[1])));
    caption+='「'+g.label+'」中离路线最远的参考点相距 '+far.toFixed(1)+' 米。'
   }
   caption+='连线表示偏移距离，误差还计入局部转折。';
   if(route.form){
    caption+='泛类 · '+route.form+'。';
    if(route.checks?.length)caption+='相对参考轮廓的部位间距（100% 为原比例）　'+route.checks.map(t=>t.label+' '+Math.round(t.ratio*100)+'%').join('，')+'。'
   }else if(route.features.variant>0)caption+='此方案使用变体，标记可能偏离虚线。';
   caption+=' © OpenStreetMap contributors · ODbL'
  }else{
   if(reduce)actual=Trail.studyShape(id,base,tol/100,lock);
   const kept=new Set(actual);
   groups=p.parts.map(g=>({...g,anchors:g.vertices.map(i=>({at:base[i],kept:kept.has(base[i])}))}));
   if(reduce){
    const anchors=groups.filter(g=>g.level===3).flatMap(g=>g.anchors);
    caption='顶点 '+base.length+' → '+actual.length+'，保留 '+anchors.filter(a=>a.kept).length+' / '+anchors.length+' 个核心点。简化幅度按图形长边计算，四个方向的最远点始终保留。'
   }else caption=part<0?'点击部位名称或图中标记，单独查看相应的参考点。':'正在突出「'+groups[part].label+'」。再次点击或选择「显示全部」可恢复。'
  }
  const extent=actual.concat(guide,groups.flatMap(g=>g.anchors.map(a=>a.at)));
  const xy=project(extent,480,338,28);
  const svg=vector('svg',{viewBox:'0 0 480 338',role:'img','aria-label':p.zh+' · '+$(tabs[tab]).textContent});
  if(reduce||road)svg.append(outline(guide,xy,!road,muted,2.3,'6 5'));
  svg.append(outline(actual,xy,!road,road?'#ed4d24':sea,road?3.5:3.1));
  // Draw a selected group last. Never connect non-adjacent template landmarks.
  const order=groups.map((_,i)=>i).sort((a,b)=>Number(a===part)-Number(b===part));
  for(const i of order){
   const g=groups[i],isCore=g.level===3,ink=isCore?core:aux,active=i===part;
   const {row,stat}=rows[i];
   row.classList.toggle('active',active);row.setAttribute('aria-pressed',String(active));
   stat.textContent=road?'误差 '+g.error.toFixed(4):reduce?g.anchors.filter(a=>a.kept).length+' / '+g.anchors.length+' 点':g.anchors.length+' 点';
   const layer=vector('g',{opacity:part<0||active?1:.14,cursor:'pointer'});
   const title=vector('title',{});title.textContent=g.label;layer.append(title);
   layer.onclick=()=>selectPart(i);
   for(const a of g.anchors){
    const [x,y]=xy(a.at),r=active?6.6:4.7;
    if(road){
     const [u,v]=xy(a.nearest);
     layer.append(vector('line',{x1:x,y1:y,x2:u,y2:v,stroke:'#38434c','stroke-width':active?2.3:1.6}),
      vector('circle',{cx:u,cy:v,r:3.4,fill:'#fff',stroke:'#38434c','stroke-width':1.7}))
    }
    const attrs={fill:reduce&&!a.kept?'white':ink,stroke:reduce&&!a.kept?ink:'white','stroke-width':2};
    layer.append(isCore?vector('circle',{cx:x,cy:y,r,...attrs}):
     vector('rect',{x:x-r,y:y-r,width:2*r,height:2*r,rx:1.2,...attrs}))
   }
   svg.append(layer)
  }
  $('specImg').replaceChildren(svg);$('specHint').textContent=caption;
  $('specLegend').replaceChildren();
  key('● 核心',core);if(groups.some(g=>g.level!==3))key('■ 辅助',aux);
  if(reduce||road){
   key(road?'实线 · 轨迹':'实线 · 简化后',road?'#b33b15':sea);
   key(road?'虚线 · 参考轮廓':'虚线 · 原图',muted);
   key(road?'○ 轨迹最近点':'空心 · 已省略',muted)
  }
 }
 function browse(next){
  if(!byID[next])return;
  id=next;part=-1;pick.value=String(id);if(tab===2&&!hasRoute())tab=0;
  const p=profile();
  $('specName').textContent=p.zh+' · '+number(id);
  $('simplifyNote').textContent=p.relax;$('diffNote').textContent=p.note;
  rows=p.parts.map((g,i)=>{
   const row=element('button'),badge=element('i',g.level===3?'核心':'辅助'),stat=element('small');
   badge.className=g.level===3?'core':'aux';row.type='button';
   row.append(badge,element('span',g.label),stat);
   row.onclick=()=>selectPart(i);
   return {row,stat}
  });
  $('specParts').replaceChildren(...rows.map(r=>r.row));
  $('relatives').replaceChildren(...p.confuse.map(other=>{
   const b=element('button');b.type='button';
   b.append(miniature(other),element('span',byID[other].zh));
   b.onclick=()=>{query.value='';filter(other);atlas.scrollTop=0;pick.focus({preventScroll:true})};
   return b
  }));
  draw()
 }
 function filter(prefer){
  const q=token(query.value);
  matches=list.filter(p=>!q||[number(p.id),p.zh,p.name,aliases[p.id]||''].some(s=>token(s).includes(q))).map(p=>p.id);
  if(/^\d+$/.test(q)&&matches.includes(+q))prefer=+q;
  pick.replaceChildren(...matches.map(k=>{
   const o=element('option',number(k)+' · '+byID[k].zh+' · '+byID[k].name.replaceAll('_',' '));
   o.value=String(k);return o
  }));
  $('backSpec').disabled=$('nextSpec').disabled=matches.length<2;
  pick.disabled=$('applySpec').disabled=!matches.length;
  if(!matches.length){pick.append(element('option','未找到匹配图形'));return}
  browse(matches.includes(prefer)?prefer:matches[0])
 }
 function step(delta){
  if(matches.length>1)browse(matches[(matches.indexOf(id)+delta+matches.length)%matches.length])
 }
 function open(road){
  query.value='';tab=road?2:0;filter(road&&req?req.id:selected);
  if(!atlas.open)atlas.showModal();
  atlas.scrollTop=0
 }
 query.oninput=()=>filter(id);
 query.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();step(e.key==='ArrowDown'?1:-1)}
 };
 pick.onchange=()=>browse(Number(pick.value));
 $('openAtlas').onclick=()=>open(false);$('inspectRoad').onclick=()=>open(true);
 $('leaveAtlas').onclick=()=>atlas.close();
 $('backSpec').onclick=()=>step(-1);$('nextSpec').onclick=()=>step(1);
 $('allParts').onclick=()=>selectPart(-1);
 $('relief').oninput=draw;$('keep').onchange=draw;
 tabs.forEach((key,i)=>$(key).onclick=()=>{tab=i;browse(id)});
 $('applySpec').onclick=()=>{
  if(!matches.includes(id))return;
  atlas.close();if(selected!==id){showShape(id);reset()}
 };
 return ()=>{if(atlas.open&&rows.length)browse(id)}
})();

// Both columns are generated road traces. No points are added to the walks.
function renderTrials(){
 const areaID=$('trialCity').value||home.source,records=db.comparison[areaID],reveal=!!$('trialLabels').checked;
 const left=records.filter(x=>x.standard.ok).length,right=records.filter(x=>x.broad.ok).length;
 $('trialStats').textContent='10 类各取首选，特征优先有 '+left+' 类达标，泛类有 '+right+' 类达标。达标按各自的几何条件判断。';
 const grid=$('trialGrid');grid.replaceChildren();
 for(const [j,row] of records.entries()){
  const div=document.createElement('div');div.className='pair';
  const hd=document.createElement('strong');hd.textContent=String(j+1).padStart(2,'0')+(reveal?'　'+byID[row.id].zh:'');div.append(hd);
  for(const key of ['standard','broad']){
   const a=row[key],isBroad=key==='broad',b=document.createElement('button');
   const name=isBroad?'泛类':'特征优先';
   b.innerHTML='<small>'+name+(reveal&&a.form?' · '+a.form:'')+'</small>'+glyph(a.xy,true,a.ok?'#006956':'#a65a25')+
    '<span>'+a.km.toFixed(2)+' km · '+(a.ok?'达标':'仅预览')+'</span>';
   b.title='按这组条件重新搜索';
   b.onclick=()=>{
    $('trials').close();
    selectArea(areaID,()=>{
    $('freeMode').checked=$('autoLength').checked=$('featureMode').checked=true;
    $('allowRepeat').checked=false;$('broadMode').checked=isBroad;
    $('budget').value='660';searchOptions();showShape(row.id);
    if(area(areaID)===false)return;
    run()
    })
   };
   div.append(b)
  }
  grid.append(div)
 }
}
$('openTrials').onclick=()=>{
 $('trialCity').value=source==='sf'?'sf':home.source;$('trialLabels').checked=true;
 renderTrials();$('trials').showModal();$('trials').scrollTop=0
};
$('trialCity').onchange=$('trialLabels').onchange=renderTrials;
$('closeTrials').onclick=()=>$('trials').close();

for(const id of ['picker','atlas','trials']){
 const node=$(id);
 if(typeof node.showModal!=='function'){
  node.showModal=()=>{node.setAttribute('open','');node.style.display='block';node.style.position='fixed';node.style.top='3vh';node.style.zIndex='1000'};
  node.close=()=>{node.removeAttribute('open');node.style.display='none'}
 }
}
resize();sample(true);$('startup').hidden=true;
})();
