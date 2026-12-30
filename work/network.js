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
