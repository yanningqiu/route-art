/* Trail Planner. Coordinates at IO are [latitude, longitude]. Internally x=east, y=south in metres. */
'use strict';
const Trail=(()=>{
const {hypot,abs,min,max,sin,cos,sqrt,PI,floor,ceil,round}=Math,TAU=2*PI;
const sq=(a,b)=>(a[0]-b[0])**2+(a[1]-b[1])**2, dist=(a,b)=>sqrt(sq(a,b));
function mix(a,b,u){return [a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u]}
function foot(t){
 if(!t||t.area==='yes'||t.indoor==='yes'||t.motorroad==='yes'||t.ford||t['access:conditional']||t['foot:conditional']||t.conveying||t.construction)return false;
 if(t.foot&&!['yes','permissive','designated','official'].includes(t.foot))return false;
 if(t.access&&!['yes','designated','permissive','public'].includes(t.access)&&!t.foot)return false;
 if(t['oneway:foot']&&t['oneway:foot']!=='no'||t['foot:backward']==='no'||t['foot:forward']==='no')return false;
 const sidewalk=['yes','left','right','both'].includes(t.sidewalk);
 if(t.highway==='cycleway')return Boolean(t.foot)||sidewalk;
 if(t.highway==='service')return (Boolean(t.foot)||!t.service)&&t.service!=='driveway';
 if(['tertiary','secondary','primary'].includes(t.highway))return sidewalk||Boolean(t.foot)&&t.sidewalk!=='no';
 return ['living_street','residential','pedestrian','footway','path','steps','track','unclassified'].includes(t.highway);
}
function osm(data){
 if(Array.isArray(data))data={elements:[...data[0].map(([id,lat,lon,tags])=>({type:'node',id,lat,lon,tags})),...data[1].map(([id,nodes,tags])=>({type:'way',id,nodes,tags})),...data[2]]};
 if(!data||!Array.isArray(data.elements)||data.remark)throw Error('路网缺失或返回不完整，请缩小范围后重试。');
 const nodes=new Map(),edges=[],used=new Set(),avoid=new Set();
 for(const n of data.elements){
   if(n.type==='relation'&&n.tags?.['restriction:foot'])for(const m of n.members||[])if(m.type==='way')avoid.add(m.ref);
   if(n.type!=='node')continue;
   const t=n.tags||{};
   if(t.barrier&&!['entrance','bollard','cycle_barrier','kerb'].includes(t.barrier)&&!['yes','designated'].includes(t.foot))continue;
   if(['no','private','customers'].includes(t.foot||t.access)||t['foot:conditional']||t['access:conditional']||t.ford||t.highway==='ford')continue;
   if(Number.isSafeInteger(n.id)&&Number.isFinite(n.lat)&&abs(n.lat)<=85&&Number.isFinite(n.lon)&&abs(n.lon)<=180)nodes.set(n.id,[n.lat,n.lon]);
 }
 for(const w of data.elements){
   if(w.type!=='way'||!Array.isArray(w.nodes)||avoid.has(w.id)||!foot(w.tags))continue;
   for(let j=1;j<w.nodes.length;j++){
    const a=w.nodes[j-1],b=w.nodes[j];if(!nodes.has(a)||!nodes.has(b)||a===b)continue;
    const k=a<b?a+':'+b:b+':'+a;if(used.has(k))continue;used.add(k);
    edges.push([String(a),String(b),[nodes.get(a),nodes.get(b)],w.tags.highway,String(w.id)]);
   }
 }
 if(!edges.length)throw Error('该区域没有符合筛选规则的步行路段。');return edges;
}
function frame(ll){
 const a=ll[0]*PI/180,ky=111132.92-559.82*cos(2*a)+1.175*cos(4*a),kx=111412.84*cos(a)-93.5*cos(3*a)+.118*cos(5*a);
 return {xy:p=>[(p[1]-ll[1])*kx,(ll[0]-p[0])*ky],ll:p=>[ll[0]-p[1]/ky,ll[1]+p[0]/kx]};
}
function lengths(p){const a=[0];for(let i=1;i<p.length;i++)a.push(a[i-1]+dist(p[i],p[i-1]));return a}
function resample(p,n){
 const ls=lengths(p),L=ls.at(-1),q=[];let k=1;
 for(let j=0;j<=n;j++){const h=L*j/n;while(k<p.length-1&&ls[k]<h)k++;q.push(mix(p[k-1],p[k],(h-ls[k-1])/(ls[k]-ls[k-1]||1)))}
 return q;
}
function project(a,b,p){
 const u=max(0,min(1,((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1]))/(sq(a,b)||1)));
 return [mix(a,b,u),u];
}
function snap(edges,xy,point){
 let d=Infinity,z;for(let i=0;i<edges.length;i++){
  const p=edges[i][2];for(let j=1;j<p.length;j++){
   const [q,u]=project(xy(p[j-1]),xy(p[j]),point),v=sq(q,point);
   if(v<d){d=v;z={i,j,u,q,off:sqrt(d)}}
  }
 }return z;
}
function graph(edges,points,snapMax=35,keepBranches=false,unbound=false,chainLimit=0){
 let edgeID=0;
 const {xy,ll}=frame(points[0]),snaps=[],cut=new Map(),idx=new Map(),adj=[],pos=[];
 const node=(key,p)=>{if(!idx.has(key)){idx.set(key,pos.length);pos.push(p);adj.push([])}return idx.get(key)};
 for(let k=0;!unbound&&k<points.length;k++){
  const z=snap(edges,xy,xy(points[k]));if(!z||z.off>snapMax)throw Error(['起点','终点','必经点'][k]+'离可用路网'+(z?'约 '+round(z.off)+' 米':'过远')+'，请在路线上重新选点。');
  if(!cut.has(z.i))cut.set(z.i,[]);cut.get(z.i).push(z);snaps.push(z);
 }
 function link(a,b,p,ids){
  if(a===b||p.length<2)return;
  const L=lengths(p).at(-1);if(L<.01)return;
  const e={a,b,p,L,ids},r={a:b,b:a,p:p.slice().reverse(),L,ids:ids.slice().reverse()};
  // Each pair is a physical chain, including after cutting at a required point.
  // Distinct parallel paths may have the same endpoints or the same OSM way id.
  e.uid=r.uid=++edgeID;e.rev=r;r.rev=e;adj[a].push(e);adj[b].push(r)
 }
 edges.forEach(([a,b,geom,type,way],i)=>{
  const p=geom.map(xy);let A=node(a,p[0]);const B=node(b,p.at(-1));
  if(!cut.has(i)){link(A,B,p,[way]);return}
  let walk=[p[0]],prev=0;const cs=cut.get(i).sort((a,b)=>a.j-b.j||a.u-b.u);
  for(const z of cs){
   while(prev<z.j-1)walk.push(p[++prev]);
   if(dist(z.q,p[0])<.2)z.node=node(a,p[0]);
   else if(dist(z.q,p.at(-1))<.2)z.node=B;
   else if(dist(z.q,pos[A])<.2)z.node=A;
   else z.node=node('cut'+snaps.indexOf(z),z.q);
   if(z.node!==A){walk.push(pos[z.node]);link(A,z.node,walk,[way]);walk=[pos[z.node]];A=z.node}
  }
  link(A,B,walk.concat(p.slice(prev+1)),[way]);
 });
 const [S,T,W]=snaps.map(z=>z.node),fixed=new Set([S,T,W]);
 // Remove dead ends. A simple route can only enter one if it is an endpoint.
 const todo=keepBranches?[]:pos.map((_,i)=>i);
 for(let h=0;h<todo.length;h++){
  const u=todo[h];if(fixed.has(u)||adj[u].length!==1)continue;
  const e=adj[u].pop();adj[e.b].splice(adj[e.b].indexOf(e.rev),1);todo.push(e.b);
 }
 // Compress chains without flattening bends or adding connections at bridges.
 for(let u=0;u<pos.length;u++){
  if(adj[u].length!==2||fixed.has(u))continue;
  if((keepBranches||chainLimit)&&adj[u][0].L+adj[u][1].L>(chainLimit||keepBranches))continue;
  const [a,b]=adj[u];if(a.b===b.b)continue;
  adj[a.b].splice(adj[a.b].indexOf(a.rev),1);adj[b.b].splice(adj[b.b].indexOf(b.rev),1);adj[u]=[];
  link(a.b,b.b,a.rev.p.concat(b.p.slice(1)),a.rev.ids.concat(b.ids));
 }
 return {S,T,W,adj,pos,ll,xy,snapped:snaps.map((z,i)=>({ll:ll(pos[z.node]),offset:dist(xy(points[i]),pos[z.node])}))}
}
function lower(G,start){
 const a=G.adj,d=new Float64Array(a.length).fill(Infinity),q=[start],inq=new Uint8Array(a.length);
 d[start]=0;
 for(let i=0;i<q.length;i++){const u=q[i];inq[u]=0;for(const e of a[u])if(d[u]+e.L<d[e.b]){
  d[e.b]=d[u]+e.L;if(!inq[e.b]){q.push(e.b);inq[e.b]=1}
 }}
 return d;
}
function regular(n,r=1){return Array.from({length:n},(_,i)=>[cos(TAU*i/n-PI/2)*(i%2?r:1),sin(TAU*i/n-PI/2)*(i%2?r:1)])}
function rdp(p,t){
 if(p.length<=2)return p;
 let x=0,j=0;for(let k=1;k+1<p.length;k++){let d=dist(p[k],project(p[0],p.at(-1),p[k])[0]);if(d>x){x=d;j=k}}
 return x<=t?[p[0],p.at(-1)]:rdp(p.slice(0,j+1),t).slice(0,-1).concat(rdp(p.slice(j),t));
}
function simplify(p,k){
 const t=k*max(...p.flat());let j=1;for(let i=2;i<p.length;i++)if(sq(p[i],p[0])>sq(p[j],p[0]))j=i;
 return rdp(p.slice(0,j+1),t).slice(0,-1).concat(rdp(p.slice(j).concat([p[0]]),t).slice(0,-1));
}
function templates(shapes){
 const shapesById={};for(const s of shapes)shapesById[s.id]=[simplify(s.pts,.009),simplify(s.pts,.027)];
 const specials={
 101:regular(64),102:[[0,0],[1,0],[1,1],[0,1]],103:regular(3),62:regular(10,.46),
 61:Array.from({length:64},(_,i)=>{const a=i*TAU/64;return [16*sin(a)**3,5*cos(2*a)+2*cos(3*a)+cos(4*a)-13*cos(a)]}),
 28:[[0,7],[20,19],[38,7],[60,4],[79,8],[100,25],[79,42],[60,46],[38,43],[20,31],[0,43],[6,25]],
 23:[[0,1],[20,19],[50,15],[62,0],[64,14],[82,16],[103,24],[81,33],[68,33],[58,45],[55,33],[20,27],[0,43],[9,23]],
 21:[[0,46],[8,43],[17,25],[31,13],[37,10],[34,0],[44,2],[53,8],[70,8],[82,13],[89,22],[101,26],[88,30],[66,26],[53,36],[55,26],[36,26],[17,40],[14,54],[8,49]],
 25:[[0,35],[13,30],[5,18],[19,19],[27,23],[43,15],[60,16],[71,22],[87,3],[95,1],[91,14],[80,29],[90,30],[98,26],[107,31],[107,39],[98,44],[90,40],[80,41],[91,56],[95,69],[87,67],[71,48],[60,54],[43,55],[27,47],[19,51],[5,52],[13,40]],
 6:[[0,48],[13,36],[25,16],[54,18],[68,9],[69,0],[78,8],[88,8],[90,14],[103,16],[97,22],[86,23],[70,36],[74,55],[66,55],[59,36],[37,34],[26,44],[26,55],[17,55],[17,42],[9,49]],
 81:[[0,42],[50,0],[100,42],[89,42],[89,92],[60,92],[60,62],[40,62],[40,92],[11,92],[11,42]]
 };
 for(const [id,p] of Object.entries(specials)){if(shapesById[id])shapesById[id].unshift(p);else shapesById[id]=[p]}
 shapesById[62]=[specials[62]];
 shapesById[28].unshift([[0,0],[24,18],[42,6],[66,6],[81,11],[100,25],[81,39],[66,44],[42,44],[24,32],[0,50],[9,25]]);
 shapesById[21].unshift([[0,50],[13,47],[23,28],[41,14],[37,2],[50,5],[58,12],[74,13],[89,22],[94,31],[109,36],[107,41],[88,39],[76,34],[66,34],[53,44],[56,33],[43,34],[32,39],[21,52],[20,64],[11,57]]);
 shapesById[6].unshift([[0,44],[14,33],[27,18],[54,18],[65,11],[64,2],[73,6],[85,-1],[95,-4],[91,5],[83,12],[78,26],[69,35],[74,55],[64,55],[57,36],[35,35],[24,45],[25,55],[16,55],[16,39],[8,46]]);
 shapesById[61].unshift([[50,19],[68,1],[85,1],[100,16],[100,40],[50,90],[0,40],[0,16],[15,1],[32,1]]);
 // Additional block-friendly silhouettes for regular street grids.
 shapesById[28].push([[0,0],[22,15],[34,7],[44,3],[71,3],[87,9],[100,23],[87,37],[71,43],[44,43],[34,39],[22,31],[0,46],[4,23]]);
 shapesById[25].unshift([[0,28],[10,24],[4,10],[15,10],[26,18],[42,10],[59,10],[70,16],[85,0],[95,0],[92,13],[80,25],[91,25],[94,21],[106,21],[110,27],[110,34],[106,40],[94,40],[91,36],[80,36],[92,48],[95,61],[85,61],[70,45],[59,51],[42,51],[26,43],[15,51],[4,51],[10,37],[0,33]]);
 shapesById[61].push([[0,15],[15,0],[35,0],[50,15],[65,0],[85,0],[100,15],[100,40],[50,91],[0,40]]);
 return shapesById;
}
function norm(p){
 const m=p.length,x=p.reduce((s,v)=>s+v[0],0)/m,y=p.reduce((s,v)=>s+v[1],0)/m;
 let xx=0,yy=0,xy=0;for(const [a,b] of p){xx+=(a-x)**2;yy+=(b-y)**2;xy+=(a-x)*(b-y)}
 const a=.5*Math.atan2(2*xy,xx-yy),c=cos(a),s=sin(a),f=sqrt(m/(xx+yy||1));
 return p.map(([u,v])=>[((u-x)*c+(v-y)*s)*f,((v-y)*c-(u-x)*s)*f]);
}
function chamfer(a,b,mx=1,my=1){
 const rev=new Float64Array(b.length).fill(Infinity);let sum=0;
 for(let i=0;i<a.length;i++){
  let h=Infinity,x=a[i][0]*mx,y=a[i][1]*my;
  for(let j=0;j<b.length;j++){let d=(x-b[j][0])**2+(y-b[j][1])**2;if(d<h)h=d;if(d<rev[j])rev[j]=d}
  sum+=sqrt(h)
 }
 let s=0;for(let j=0;j<b.length;j++)s+=sqrt(rev[j]);return .5*(sum/a.length+s/b.length)
}
function shapeError(x,id,variants){
 let best=Infinity;
 for(const y of variants){
  let value=min(chamfer(x,y),chamfer(x,y,-1,1),chamfer(x,y,1,-1),chamfer(x,y,-1,-1));
  if([101,102,103,62,89,61].includes(id)){
   for(let j=1;j<12;j++){const a=j*PI/24,g=y.map(([u,v])=>[u*cos(a)-v*sin(a),v*cos(a)+u*sin(a)]);value=min(value,chamfer(x,g),chamfer(x,g,1,-1),chamfer(x,g,-1,1),chamfer(x,g,-1,-1))}
  }
  best=min(best,value)
 }
 return best;
}
// Only compare other templates once the displayed tracks have been selected.
function describeMatch(route,x,target,bank){
 const all=bank.map(([id,vs])=>({id,d:id===target?route.d:shapeError(x,id,vs)})).sort((a,b)=>a.d-b.d);
 const rank=all.findIndex(t=>t.id===target),other=all[rank===0?1:0];
 route.rank=rank+1;
 route.margin=other.d-route.d;
 route.other=other.id;
 route.top=all.slice(0,3);
}

function raster(G,L,sDist,endDist,hi){
 const [x,y]=G.pos[G.S],cell=L/410,n=510,off=255;
 const grid=new Float32Array(n*n).fill(60);
 function pix(p){return [round((p[0]-x)/cell)+off,round((p[1]-y)/cell)+off]}
 for(let u=0;u<G.adj.length;u++)for(const e of G.adj[u]){
  if(u>e.b||min(sDist[u]+endDist[e.b],sDist[e.b]+endDist[u])+e.L>hi)continue;
  for(let k=1;k<e.p.length;k++){
   const a=pix(e.p[k-1]),b=pix(e.p[k]),m=max(abs(a[0]-b[0]),abs(a[1]-b[1]),1);
   for(let j=0;j<=m;j++){const [i,h]=mix(a,b,j/m);if(i>=1&&h>=1&&i<n-1&&h<n-1)grid[round(h)*n+round(i)]=0}
  }
 }
 for(const step of [1,-1]){
  const dn=n*step;
  for(let i=step===1?n+1:n*n-n-2;i>n&&i<n*n-n-1;i+=step)
    grid[i]=min(grid[i],grid[i-step]+1,grid[i-dn]+1,grid[i-dn-step]+1.414,grid[i-dn+step]+1.414);
 }
 return (a,b)=>{const i=round((a-x)/cell)+off,j=round((b-y)/cell)+off;return i<=0||i>=n-1||j<=0||j>=n-1?80:grid[j*n+i]}
}
const N=120;
// Landmarks use the native vertices of variant zero. Other variants inherit
// their semantic positions through a bounding-box map, never a new road edge.
const profiles=typeof TrailProfiles!=='undefined'?TrailProfiles:require('./profiles.json');
const families=typeof TrailFamilies!=='undefined'?TrailFamilies:
 [...require('./broad-animals.json'),...require('./broad-objects.json')];
const familyByID=new Map(families.map(a=>[a.id,a]));
// Two independent hinge maps change breadth and how much space each half
// occupies. Monotonicity preserves the order of ears, feet, tail and muzzle.
// Both the reference and its labelled points use the same deformation.
function familyForms(id,primary,phase=0){
 const f=familyByID.get(id);
 if(!f)return [];
 const base={name:'原始轮廓',pts:primary,parts:profiles[id-1].parts};
 const warp=(form,j)=>{
  const {x0,y0,w,h}=boundsOf(form.pts);
  const t=(phase+j)%5;
  const [aspect,hx,hy]=[[1,0,0],[1.13,.035,-.028],[.89,-.035,.035],[1.06,-.045,.04],[.94,.035,-.045]][t];
  const move=(u,d)=>u+d*2*min(u,1-u);
  if(!t)return form;
  return {...form,pts:form.pts.map(([x,y])=>[x0+w*aspect*move((x-x0)/w,hx),y0+h*move((y-y0)/h,hy)])}
 };
 const forms=f.forms.map(form=>phase===0?form:warp(form,0));
 return [...forms,base]
}
function buildBank(sets,n,broad){
 return Object.entries(sets).map(([id,vs])=>{
  let outlines=vs;
  if(broad&&familyByID.has(+id)){
   outlines=vs.concat([0,1,2,3,4].flatMap(phase=>familyForms(+id,vs[0],phase).slice(0,-1).map(a=>a.pts)));
  }
  return [+id,outlines.map(p=>norm(resample([...p,p[0]],n).slice(0,n)))]
 })
}
// Check that the road outline preserves separation of distinct core points.
// A single street corner cannot stand in for both ear tips or both wings.
function separation(features){
 if(!features)return 0;
 const a=features.parts.filter(g=>g.level===3).flatMap(g=>g.anchors);
 let span=0;
 for(let i=0;i<a.length;i++)for(let j=0;j<i;j++)span=max(span,dist(a[i].at,a[j].at));
 if(!span)return 0;
 let worst=1;
 for(let i=0;i<a.length;i++)for(let j=0;j<i;j++){
  const d=dist(a[i].at,a[j].at);
  if(d<.13*span)continue;
  const [x,y]=a[i].at,[u,v]=a[j].at,[X,Y]=a[i].nearest,[U,V]=a[j].nearest;
  worst=min(worst,((x-u)*(X-U)+(y-v)*(Y-V))/(d*d));
 }
 return worst
}
// Signed distances in the local axes of the selected pose. A collapsed notch
// or a reversed snout has low or negative support, even with a small Chamfer
// distance. Only real segments provide evidence; never draw synthetic links.
const relations=typeof TrailRelations!=='undefined'?TrailRelations:require('./relations.json');
function assessRelations(path,m,form,id,basis){
 const found=new Map(),scale2=m.c*m.c+m.s*m.s,ls=lengths(path),len=ls.at(-1);
 const loop=sq(path[0],path.at(-1))<.000001;
 function near(i,allow=null){
  if(!allow&&found.has(i))return found.get(i);
  const target=toWorld(m,form.pts[i]);let best=Infinity,point,t;
  for(let j=1;j<path.length;j++){
   const [p,r]=project(path[j-1],path[j],target),d=sq(target,p),u=ls[j-1]+r*(ls[j]-ls[j-1]);
   if(d<best&&(!allow||allow(u))){point=p;best=d;t=u}
  }
  if(!point)return null;
  const u=point[0]-m.tx,v=point[1]-m.ty;
  const local=[(u*m.c+v*m.s)/scale2,(v*m.c-u*m.s)*m.flip/scale2,t];
  if(!allow)found.set(i,local);return local
 }
 const checks=relations[id][basis].map(([label,axis,i,j,k=j])=>{
  const a=axis==='x'?0:1,left=near(j),right=near(k);
  let center=near(i);
  // A point on the *outside* of an ear must not serve as its inner notch.
  // Restrict short detail arcs to the road between the flanking landmarks.
  if(j!==k){
   const lo=min(left[2],right[2]),hi=max(left[2],right[2]),wrap=loop&&hi-lo>len/2;
   if((wrap?len-hi+lo:hi-lo)<len*.38){
    const within=u=>wrap?(u<=lo+1e-6||u>=hi-1e-6):(u>=lo-1e-6&&u<=hi+1e-6);
    if(!within(center[2]))center=near(i,within);
   }
  }
  const expected=form.pts[i][a]-.5*(form.pts[j][a]+form.pts[k][a]);
  const observed=center?center[a]-.5*(left[a]+right[a]):0;
  return {label,ratio:observed/expected}
 });
 return checks.sort((a,b)=>a.ratio-b.ratio)
}

function familyFit(a){
 const f=a.features;
 if(!f||f.error>.056||f.parts.some(g=>g.level===3&&g.error>.087))return false;
 if(a.p95>=.057||a.miss>=.094||a.spur>=.55||a.pinch>1||a.crosses)return false;
 return separation(f)>.27
}

function boundsOf(p){
 const x=p.map(a=>a[0]),y=p.map(a=>a[1]),x0=min(...x),y0=min(...y);
 const w=max(...x)-x0,h=max(...y)-y0;
 return {x0,y0,w,h,size:max(w,h)};
}
function pointAt(path,ls,t,loop){
 const L=ls.at(-1);
 t=loop?((t%L)+L)%L:max(0,min(t,L));
 let lo=0,hi=path.length-1;
 while(hi-lo>1){let mid=(lo+hi)>>1;if(ls[mid]<=t)lo=mid;else hi=mid}
 return mix(path[lo],path[hi],(t-ls[lo])/(ls[hi]-ls[lo]||1))
}
function bend(a,b,c){return [b[0]-(a[0]+c[0])/2,b[1]-(a[1]+c[1])/2]}
function semanticModel(id,variants,profile=profiles[id-1]){
 const primary=variants[0],B=boundsOf(primary);
 if(!profile||profile.id!==id||B.size<1e-10)return null;
 return variants.map((v,vi)=>{
  const box=boundsOf(v),ref=primary.map(([x,y])=>[box.x0+(x-B.x0)*box.w/(B.w||1),box.y0+(y-B.y0)*box.h/(B.h||1)]);
  const full=ref.concat([ref[0]]),ls=lengths(full),len=ls.at(-1),grid=resample(v.concat([v[0]]),N).slice(0,N);
  const attention=new Float64Array(N),window=box.size*.075,peaks=new Set();
  const parts=profile.parts.map(({level,label,vertices})=>({level,label,anchors:vertices.map(i=>{
   const mid=ref[i],u=ls[i],left=pointAt(full,ls,u-window,true),right=pointAt(full,ls,u+window,true);
   const v1=bend(left,mid,right);
   let k=0,d=Infinity;for(let j=0;j<N;j++){const h=sq(grid[j],mid);if(h<d){d=h;k=j}}
   const strength=level===3?1:.40;
   if(sqrt(d)<box.size*.08){
    for(let j=-3;j<=3;j++){const l=(j+k+N)%N;attention[l]=max(attention[l],strength*(1-abs(j)/4))}
    if(level===3&&hypot(...v1)>.38*window&&sqrt(d)<box.size*.045)peaks.add(k);
   }
   return {i,mid,left,right,sharp:hypot(...v1)>.74*window};
  })}));
  return {parts,attention,peaks:[...peaks],size:box.size,window,variant:vi}
 });
}
function toWorld(m,p){return [p[0]*m.c-p[1]*m.s*m.flip+m.tx,p[0]*m.s+p[1]*m.c*m.flip+m.ty]}
// Position error and a local bend test. The bend vector is unchanged by
// reversing a walk, but flips when a notch becomes a bulge.
function assessParts(path,m,turnPoints=[]){
 const model=m.model,scale=hypot(m.s,m.c),size=scale*model.size,window=model.window*scale;
 const ls=lengths(path),loop=sq(path[0],path.at(-1))<.000001;
 const protectedTurns=new Set();let sum=0,weight=0,worst=0;
 const parts=model.parts.map(g=>{
  const anchors=g.anchors.map(a=>{
   const q=toWorld(m,a.mid);
   let ds=Infinity,t=0,px,py;
   for(let j=1;j<path.length;j++){
    const u=path[j-1],v=path[j],dx=v[0]-u[0],dy=v[1]-u[1];
    const f=min(1,max(0,((q[0]-u[0])*dx+(q[1]-u[1])*dy)/(dx*dx+dy*dy||1)));
    const x=u[0]+dx*f,y=u[1]+dy*f,d=(q[0]-x)**2+(q[1]-y)**2;
    if(d<ds){ds=d;t=ls[j-1]+f*(ls[j]-ls[j-1]);px=x;py=y}
   }
   const pos=sqrt(ds)/size,expected=bend(toWorld(m,a.left),q,toWorld(m,a.right));
   const observed=bend(pointAt(path,ls,t-window,loop),[px,py],pointAt(path,ls,t+window,loop));
   const curve=(!loop&&(t<window||t+window>ls.at(-1)))?0:min(.10,dist(expected,observed)/size);
   if(a.sharp&&g.level===3&&pos<.034&&curve<.045){
    let best=-1,h=(.026*size)**2;
    for(let k=0;k<turnPoints.length;k++){
     const d=sq(turnPoints[k],q);if(!protectedTurns.has(k)&&d<h){best=k;h=d}
    }
    if(best>=0)protectedTurns.add(best);
   }
   return {index:a.i,pos,curve,error:pos+.45*curve,at:q,nearest:[px,py]};
  });
  const errors=anchors.map(x=>x.error),error=.6*errors.reduce((a,b)=>a+b)/errors.length+.4*max(...errors);
  const w=g.level===3?3:1;
  sum+=w*error;weight+=w;if(g.level===3)worst=max(worst,error);
  return {label:g.label,level:g.level,error,anchors}
 });
 return {parts,error:.65*sum/weight+.35*worst,weakest:parts.filter(g=>g.level===3).sort((a,b)=>b.error-a.error)[0].label,
         expectedTurns:protectedTurns.size,variant:model.variant};
}
// Simplification is for the icon study only. Hard landmarks divide the
// polygon into independent RDP runs. Never simplify an exported route.
function studyShape(id,p,tol=.045,protect=true){
 const profile=profiles[id-1],B=boundsOf(p);
 const pivots=new Set();
 if(protect)for(const g of profile.parts)if(g.level===3)for(const i of g.vertices)pivots.add(i);
 for(const axis of [0,1])for(const sign of [-1,1]){
  let j=0;for(let i=1;i<p.length;i++)if(p[i][axis]*sign>p[j][axis]*sign)j=i;
  pivots.add(j)
 }
 const ks=[...pivots].sort((a,b)=>a-b),out=[],d=p.concat(p);
 for(let j=0;j<ks.length;j++){
  const stop=ks[j+1]??(ks[0]+p.length);
  const piece=d.slice(ks[j],stop+1);
  // A shortcut through a narrow loop could erase one side of the silhouette.
  out.push(...rdp(piece,max(0,tol)*B.size).slice(0,-1))
 }
 return out;
}

function placements(variants,G,Q,road){
 const {S,T,W,pos}=G,base=pos[S],end=pos[T],L=Q.km*1000,loop=S===T,dx=end[0]-base[0],dy=end[1]-base[1];
 let result=[];
 for(let v=0;v<variants.length;v++){
  const p=variants[v],full=p.concat([p[0]]),unit=resample(full,N).slice(0,-1),per=lengths(full).at(-1);
  const seeds=[],model=Q.models?.[v];
  function seed(start,count,rot,flip,scale){
   const f=L*scale/per*N/count,c=cos(rot)*f,s=sin(rot)*f,x=unit[start][0],y=unit[start][1];
   const tx=base[0]-c*x+s*y*flip,ty=base[1]-s*x-c*y*flip;
   let extra=0,totalFocus=0,d=0,wx=1e15,mx=0,my=0,bad=0;
   for(let i=0;i<count;i+=3){
    const t=unit[(start+i)%N],a=c*t[0]-s*t[1]*flip+tx,b=s*t[0]+c*t[1]*flip+ty;
    const r=road(a,b);d+=r+r*r*.12;bad=max(bad,r);
    if(model){const focus=model.attention[(start+i)%N];extra+=focus*(r+.12*r*r);totalFocus+=focus}
    mx+=a;my+=b;
    if(W!=null)wx=min(wx,(a-pos[W][0])**2+(b-pos[W][1])**2);
   }
   if(bad>47||W!=null&&wx>(.082*L)**2)return;
   const rotation=Math.atan2(s*flip,c*flip);
   const h=ceil(count/3),score=d/h+.08*bad+(W==null?0:sqrt(wx)*130/L)+abs(scale-(Q.id===102?.975:.82))*4;
   seeds.push({score,partScore:score+(model&&totalFocus?.62*(extra/totalFocus-d/h):0),model,c,s,flip,tx,ty,unit,count,start,scale,v,rotation,mx:mx/h,my:my/h});
  }
  for(const flip of [1,-1])for(let a=loop?0:(Q.round||0)%3;a<N;a+=loop?4:3){
   if(loop){
    for(let b=0;b<72;b++)for(const scale of [.68,.76,.84,.92,.995]){
     if(Q.id===101&&(a!==0||flip===-1))continue;seed(Q.id===101?a:(a+(Q.round||0))%N,N,(b+((Q.round||0)*.61803398875)%1)*TAU/72,flip,scale)
    }
   }else{
    // When the gap is smaller than one sample, fit a nearly complete contour.
    if(hypot(dx,dy)<.015*L){
     for(let b=0;b<36;b++)for(const scale of [.72,.82,.92])seed(a,N,(b+((Q.round||0)*.61803398875)%1)*TAU/36,flip,scale)
    }
    
    for(let count=N-1;count>=.58*N;count--){
     let h=unit[(a+count)%N],rx=h[0]-unit[a][0],ry=(h[1]-unit[a][1])*flip;
     let scale=hypot(dx,dy)/hypot(rx,ry)*per/L*count/N;
     if(scale<.57||scale>1.085)continue;
     seed(a,count,Math.atan2(dy,dx)-Math.atan2(ry,rx),flip,scale)
    }
   }
  }
  if(loop&&Q.id===102){
   // Try square sides aligned with the two dominant street axes.
   const hist=new Float64Array(90);
   for(const row of G.adj)for(const e of row)if(e.enable&&e.a<e.b){
    const t=(round(e.first*180/PI)+360)%90;
    hist[t]+=e.L;
   }
   for(let h=0;h<2;h++){
    const a=hist.indexOf(max(...hist));if(hist[a]===0)break;
    for(let i=-6;i<=6;i++)hist[(a+i+90)%90]=0;
    for(let j=0;j<N;j+=3)for(const scale of [.91,.955,.995]){
     let n=seeds.length;seed(j,N,a*PI/180,1,scale);
     if(seeds.length>n)seeds.at(-1).score-=.76;
    }
   }
  }
  seeds.sort((a,b)=>a.score-b.score);
  const counts=new Map(),best=[],unique=new Set();
  // Reserve one in four placements for good road coverage at landmarks.
  if(model&&Q.id<101){
   const local=seeds.slice().sort((a,b)=>a.partScore-b.partScore);
   const base=seeds.slice(),seen=new Set();let ia=0,ib=0;seeds.length=0;
   while(seeds.length<base.length){
    const focus=seeds.length%4===3;
    let r;do{r=focus?local[ib++]:base[ia++]}while(seen.has(r));
    seen.add(r);r.focus=focus;seeds.push(r)
   }
  }
  for(const r of seeds){
   let key=round(r.mx*35/L)+':'+round(r.my*35/L)+':'+round(r.scale*9);
   if((counts.get(key)||0)>=4)continue;
   if(model&&[102,103].includes(Q.id)&&loop){
    const key2=[0,7,23,41,57,79,103].map(k=>toWorld(r,r.unit[(r.start+k)%N]).map(x=>round(x*1000)).join(',')).join('/');
    if(unique.has(key2))continue;unique.add(key2);
   }
   counts.set(key,(counts.get(key)||0)+1);best.push(r);
   if(best.length>=Q.budget)break;
  }
  result.push(best)
 }
 const out=[];for(let i=0;i<Q.budget&&out.length<Q.budget;i++)for(let vs of result)if(vs.length>i)out.push(vs[i]);
 return out.slice(0,Q.budget);
}
function guide(m,G){
 const p=[];for(let k=0;k<=m.count;k++){
  const [x,y]=m.unit[(m.start+(m.reverse?N-k:k))%N];p.push([x*m.c-y*m.s*m.flip+m.tx,x*m.s+y*m.c*m.flip+m.ty]);
 }
 p[0]=G.pos[G.S];p[p.length-1]=G.pos[G.T];
 return p.length===N+1?p:resample(p,N);
}
function prepare(G,L,ds,dt,hi){
 for(let u=0;u<G.adj.length;u++)for(const e of G.adj[u]){
  e.enable=Number.isFinite(ds[u]+dt[e.b])&&ds[u]+e.L+dt[e.b]<=hi+.0001;
  if(!e.enable)continue;
  const n=ceil(e.L/(L/155));e.samp=resample(e.p,n);e.dl=e.L/n;
  let a=e.samp[0],b=e.samp.at(-1),v=e.samp[1],w=e.samp[n-1];
  e.first=Math.atan2(v[1]-a[1],v[0]-a[0]);e.last=Math.atan2(b[1]-w[1],b[0]-w[0])
 }
}
function angle(a,b){const x=abs(a-b)%TAU;return min(x,TAU-x)}
function unwind(z){const es=[];while(z.e){es.push(z.e);z=z.prev}return es.reverse()}
function coords(es){let p=[es[0].p[0]];for(let e of es)for(let k=1;k<e.p.length;k++)if(sq(p.at(-1),e.p[k])>.000001)p.push(e.p[k]);return p}
function search(G,Q,m,dt,dw){
 const {S,T,W,adj}=G,p=guide(m,G),L=Q.km*1000,lo=L*(1-Q.tol),hi=L*(1+Q.tol),ds=L/260;
 const width=Q.width||22,band=L*.016,inv=1/(band*band),limit=ceil(hi/ds)+2,front=Array.from({length:limit+2},()=>[]);
 const done=[];let best=Infinity;
 front[0].push({u:S,c:0,j:0,len:0,via:W==null||W===S,prev:null});
 // Partial paths in each distance bucket compete on their progress along the same ordered guide.
 for(let k=0;k<limit;k++){
  const row=front[k];if(!row.length)continue;
  if(row.length>1)row.sort((a,b)=>a.c-b.c);
  const visited=new Set();let active=0;
  for(let ii=0;ii<row.length&&active<width;ii++){
   const z=row[ii];if(z.c>best+.075)continue;
   const key=z.u*512+floor(z.j/5)*2+(z.via?1:0);
   if(visited.has(key))continue;visited.add(key);active++;
   for(const e of adj[z.u]){
    if(!e.enable||z.e===e.rev)continue;
    const v=e.b,l=z.len+e.L,via=z.via||v===W,last=v===T;
    if(l+(via?dt[v]:dw[v]+dt[W])>hi+1e-6||last&&(l<lo||!via))continue;
    let back=false;
    if(!last){for(let q=z.prev;q;q=q.prev)if(q.u===v){back=true;break}}
    if(back)continue;
    const turn=z.e?angle(z.e.last,e.first):0;if(turn>2.95)continue;
    let c=z.c+(turn>.78?.0011:0)+(turn>2.1?.004:0),j=z.j;
    const advance=e.dl/L*N*m.scale**-.5,al=e.dl/L;
    for(let h=1;h<e.samp.length;h++){
     const a=e.samp[h],target=j+advance;
     let minD=Infinity,t=j;
     const stop=min(N,ceil(j+advance*1.95+1.5));
     for(let q=min(N-1,floor(j));q<stop;q++){
      const x=p[q][0],y=p[q][1],vx=p[q+1][0]-x,vy=p[q+1][1]-y;
      const u=max(0,j-q,min(1,((a[0]-x)*vx+(a[1]-y)*vy+(.022/inv)*(target-q))/(vx*vx+vy*vy+.022/inv)));
      const delta=q+u-target,err=((x+u*vx-a[0])**2+(y+u*vy-a[1])**2)*inv+.022*delta*delta;
      if(err<minD){minD=err;t=q+u}
     }
     j=t;
     const gap=abs((z.len+h*e.dl)/L-j/N);
     c+=al*(minD+9*gap*gap);
     if(minD>18||gap>.19||c>3.5){c=Infinity;break}
    }
    if(!Number.isFinite(c)||c>best+.075)continue;
    if(last){
     if(j<N-10)continue;
     c+=abs(1-l/L)*.94+.012*(N-j);
     if(c<best+.04){best=min(c,best);done.push({c,es:unwind({e,prev:z}),p,len:l,variant:m.v})}
    }else if(l+dt[v]<=hi+1e-6){
     const idx=max(k,ceil(l/ds));
     if(idx<=limit)front[idx].push({u:v,e,c,j,len:l,via,prev:z});
    }
   }
  }
 }
 return done.sort((a,b)=>a.c-b.c).slice(0,2);
}

// Guided A* through ordered soft checkpoints. Every checkpoint may land on a
// nearby junction. Only user-selected anchors are non-negotiable.
function push(h,x){
 let i=h.length;h.push(x);while(i>0){const j=(i-1)>>1;if(h[j].f<=x.f)break;h[i]=h[j];i=j}h[i]=x;
}
function pop(h){
 const a=h[0],x=h.pop();if(!h.length)return a;let i=0;
 while(2*i+1<h.length){let k=2*i+1;if(k+1<h.length&&h[k+1].f<h[k].f)k++;if(h[k].f>=x.f)break;h[i]=h[k];i=k}h[i]=x;return a;
}
function gates(G,Q,m,dt,dw,smooth=false){
 const p=guide(m,G),L=Q.km*1000,{adj,pos,S,T,W}=G,via=W!==undefined&&W!==T&&W!==S;
 const coarse=rdp(p,L*(m.precise?.005:.0075)),controls=[];
 let start=0;
 for(let v of coarse.slice(1)){
  let j=p.indexOf(v,start+1);if(j<0)continue;
  const n=ceil((j-start)/(smooth?36:16));for(let z=1;z<=n;z++)controls.push(start+round((j-start)*z/n));
  start=j;
 }
 if(!controls.length)return null;
 const keyControls=new Set();
 if(m.focus&&m.model){
  for(const k of m.model.peaks){
   const t=(m.reverse?m.start-k+N:k-m.start+N)%N;if(t<=0||t>=m.count)continue;
   const j=round(t*N/m.count);
   const prev=controls.find(h=>abs(h-j)<=1);
   if(prev!=null)keyControls.add(prev);
   else{controls.push(j);keyControls.add(j)}
  }
  controls.sort((a,b)=>a-b)
 }
 let wAt=-1;if(via){
  for(let k=1;k<N;k++)if(wAt<0||sq(p[k],pos[W])<sq(p[wAt],pos[W]))wAt=k;
  if(!controls.includes(wAt)){controls.push(wAt);controls.sort((a,b)=>a-b)}
 }
 const es=[],used=new Set([S]),counts=new Map(),repeat=Q.allowRepeat;
 let since=Infinity,here=S,sum=0,passed=!via,done=0,repeatM=0;
 const repeatLimit=Q.autoLength?Infinity:L*(1+Q.tol)*MAX_REPEAT;
 for(let k of controls){
  const final=k===N,fix=final?T:k===wAt?W:null,tgt=fix===null?p[k]:pos[fix],origin=p[done],vector=[tgt[0]-origin[0],tgt[1]-origin[1]];
  if(fix===null&&dist(pos[here],tgt)<L*.006){done=k;continue}
  const seg2=max(1,sq(origin,tgt)),near2=(L*(m.precise?.009:.016))**2,reach=dist(pos[here],tgt);
  let stop=Infinity,best=null,heap=[],expanded=0,seen=new Map();
  push(heap,{u:here,e:null,g:0,f:0,len:0,prev:null,over:repeatM,since});
  const maxSteps=final||smooth?920:270;
  while(heap.length&&expanded<maxSteps){
   const z=pop(heap);if(z.f>stop)break;
   if(seen.has(z.u))continue;seen.set(z.u,z.g);expanded++;
   let h=dist(pos[z.u],tgt);
   if(fix!==null?z.u===fix:h<L*.033){
    const value=z.g+(m.precise?(keyControls.has(k)?2.4:1.65):(keyControls.has(k)?1.45:1))*((smooth?2.45:3.4)*h+h*h/(L*.014));
    if(value<stop){stop=value;best=z}
    if(fix!==null||h<L*.0022)break;
   }
   for(let e of adj[z.u]){
    const v=e.b,isEnd=final&&v===T;
    if(!e.enable||seen.has(v)||!repeat&&used.has(v)&&!isEnd||v===T&&!final||via&&!passed&&v===W&&k!==wAt)continue;
    const n=repeat?(counts.get(e.uid)||0):0;
    const over=z.over+(n?e.L:0);
    if(n>=2||over>repeatLimit)continue;
    const r=pos[v],len=z.len+e.L;if(len>reach*2.7+L*.08)continue;
    const h=dist(r,tgt);if(h>reach+.038*L)continue;
    const last=z.e||es.at(-1),turn=last?angle(last.last,e.first):0;const reversal=last===e.rev;
    if((turn>2.91||reversal)&&!(repeat&&reversal&&n===1))continue;
    let penalty=0;
    for(let i=1;i<e.samp.length;i++){
     const a=e.samp[i],u=max(0,min(1,((a[0]-origin[0])*vector[0]+(a[1]-origin[1])*vector[1])/seg2));
     const d2=(a[0]-origin[0]-u*vector[0])**2+(a[1]-origin[1]-u*vector[1])**2;
     penalty+=d2/near2*e.dl;
    }
    // Reuse is optional. Penalize the extra length as well as an actual U-turn.
    const extra=n?e.L*(smooth?.68:.16):0;
    const kink=m.precise&&turn>.7854?min(125,L*.011)*((z.since<35?1.8:0)+(turn>2.18&&!keyControls.has(k)?1.1:0)):0;
    const g=z.g+e.L+extra+kink+(smooth?.25:.48)*penalty+
     (turn>.82?(smooth?min(130,L*.012):min(42,L*.0036)):0)+
     (turn>2.15?L*(reversal?.003:.01):0),f=g+1.04*h;
    if(f<stop)push(heap,{u:v,e,prev:z,g,f,len,over,since:(turn>.7854?0:z.since)+e.L});
   }
  }
  if(!best){if(fix!==null||reach>L*(repeat?.27:.04))return null;continue}
  if(best.u===here&&fix===null)continue;
  here=best.u;repeatM=best.over;since=best.since;
  for(let e of unwind(best)){
   es.push(e);used.add(e.b);sum+=e.L;
   if(repeat)counts.set(e.uid,1+(counts.get(e.uid)||0));
  }
  if(k===wAt)passed=true;done=k;
  if(!Q.autoLength&&sum>L*1.35)return null;
 }
 if(!passed||here!==T||!es.length)return null;
 return {es,p,len:sum,c:0,variant:m.v,placement:m.model?m:null}
}
const TOPT={hw:6,lag:0.045,jump:2.5,cut:0.085,lab:1,band:0.02,steps:20000};
// Joint search over (junction, progress along outline). Route and outline are
// both charged for their mutual distance, so a tip cannot be skipped for free.
function trace(G,Q,m,dt,smooth){
 const p=guide(m,G),L=Q.km*1000,{adj,pos,S,T}=G,size=boundsOf(p).size,b=TOPT.band*size,ib=1/(b*b),cut=(TOPT.cut*size)**2,lagW=.022*(TOPT.lag*size)**2;
 const gl=lengths(p).at(-1)/N,tc=smooth?min(130,L*.012):min(45,L*.004),lam=.3,maxLen=Q.autoLength?Infinity:L*1.35;
 const heap=[],seen=new Map();let steps=0;
 push(heap,{u:S,e:null,g:0,f:lam*gl*N,j:0,len:0,since:Infinity,prev:null});
 while(heap.length&&steps++<TOPT.steps){
  const z=pop(heap);
  if(z.end)return {es:unwind(z),p,len:z.len,c:0,variant:m.v,placement:m.model?m:null};
  const key=z.u*64+floor(z.j/2.5),c=seen.get(key)||0;if(c>=TOPT.lab)continue;seen.set(key,c+1);
  for(const e of adj[z.u]){
   const v=e.b,last=v===T;
   if(!e.enable||z.e===e.rev||z.len+e.L>maxLen||last&&z.j<N*.6)continue;
   const turn=z.e?angle(z.e.last,e.first):0;if(turn>2.91)continue;
   let g=z.g+lam*e.L+(turn>.7854?tc+(z.since<35?1.2*tc+20:0):0)+(turn>2.18?L*.008:0),j=z.j,ok=true;
   const adv=e.dl/gl;
   for(let h=1;h<e.samp.length;h++){
    const X=e.samp[h][0],Y=e.samp[h][1],stop=min(N,ceil(j+adv*2+TOPT.jump));
    let skip=0,bestV=Infinity,bd=0,bs=0,t=j;
    for(let q=min(N-1,floor(j));q<stop;q++){
     const x=p[q][0],y=p[q][1],vx=p[q+1][0]-x,vy=p[q+1][1]-y;
     const r=max(0,j-q,min(1,((X-x)*vx+(Y-y)*vy)/(vx*vx+vy*vy||1)));
     const d=(x+r*vx-X)**2+(y+r*vy-Y)**2,lag=q+r-j-adv,val=d+lagW*lag*lag;
     if(val<bestV){bestV=val;bd=d;bs=skip;t=q+r}
     skip+=(p[q+1][0]-X)**2+(p[q+1][1]-Y)**2;
    }
    if(bd>cut){ok=false;break}
    g+=(bd*e.dl+bs*gl)*ib;j=t
   }
   if(!ok)continue;
   let loop=false;for(let q=z;q;q=q.prev)if(q.u===v&&!(last&&!q.prev)){loop=true;break}
   if(loop)continue;
   if(last){
    if(j<N-8)continue;
    for(let q=ceil(j);q<N;q++)g+=sq(p[q],pos[T])*gl*ib;
    push(heap,{u:v,e,g,f:g,j,len:z.len+e.L,since:0,prev:z,end:true})
   }else push(heap,{u:v,e,g,f:g+TOPT.hw*lam*gl*(N-j),j,len:z.len+e.L,since:(turn>.7854?0:z.since)+e.L,prev:z})
  }
 }
 return null
}
function connect(G,Q,m,dt,dw,smooth){
 if(!Q.freeMode||Q.allowRepeat||G.W!==undefined&&G.W!==G.S||G.S!==G.T||!Q.models)return gates(G,Q,m,dt,dw,smooth);
 return trace(G,Q,m,dt,smooth)
}

function tuned(m,G,ratio){
 const a=G.pos[G.S];return {...m,c:m.c*ratio,s:m.s*ratio,tx:a[0]+(m.tx-a[0])*ratio,ty:a[1]+(m.ty-a[1])*ratio,scale:m.scale*ratio}
}


// Inspect the actual trace, without using the target drawing for these widths.
// A fish should have a flared tail, a distinct waist and a deeper body.
function fishCue(path,rotation){
 const pts=resample(path,360).map(([x,y])=>[x*cos(rotation)+y*sin(rotation),y*cos(rotation)-x*sin(rotation)]);
 const X=pts.map(p=>p[0]),Y=pts.map(p=>p[1]),x0=min(...X),w=max(...X)-x0,h=max(...Y)-min(...Y);
 if(w<1||h<1)return 0;
 const bins=Array.from({length:20},()=>[]);
 for(const [x,y] of pts)bins[min(19,floor(20*(x-x0)/w))].push(y);
 const width=bins.map(b=>b.length?(max(...b)-min(...b))/h:0);
 function value(b){
  const tail=max(...b.slice(0,3)),waist=min(...b.slice(3,7).map((u,i)=>(u+b[i+4])/2)),body=max(...b.slice(8,15));
  return min(tail-waist,body-waist)+.35*tail-.4*b[19]
 }
 return max(0,value(width),value(width.reverse()));
}
const MAX_REPEAT=.25;
// Count a second traversal once in either direction. Subsegments of long OSM ways
// are independent. Distinguish an overlap from a visit to a shared junction.
function overlap(es,total){
 const seen=new Set(),twice=new Set(),runs=[],junctions=new Set(),nodes=new Set([es[0].a]);
 let meters=0,run=null,uturns=0,at=0;
 for(let i=0;i<es.length;i++){
  const e=es[i];
  if(twice.has(e.uid))return null;
  if(seen.has(e.uid)){
   twice.add(e.uid);meters+=e.L;
   if(meters>MAX_REPEAT*total+1e-6)return null;
   if(!run){run=[];runs.push(run)}
   run.push(e);
   if(es[i-1]===e.rev)uturns++;
  }else{seen.add(e.uid);run=null}
  if(nodes.has(e.b)&&!(i===es.length-1&&e.b===es[0].a))junctions.add(e.b);
  nodes.add(e.b);at+=e.L;
 }
 if(abs(at-total)>.001)return null;
 // On a shared prefix or suffix, revisited nodes are explained by the same road.
 const ranges=[];at=0;
 for(const e of es){
  if(twice.has(e.uid)){
   junctions.delete(e.a);junctions.delete(e.b);
   ranges.push([at,at+e.L]);
  }
  at+=e.L;
 }
 if(junctions.size>2||runs.length>5||uturns>4)return null;
 return {meters,ratio:meters/total,runs,ranges,uturns,contacts:junctions.size};
}
// Rotation is used to align the drawing, never to penalize a route.
function rankCandidate(a,Q){
 const L=Q.autoLength?a.len:Q.km*1000,path=coords(a.es),sample=resample(path,N),p=a.p,err=chamfer(sample,p)/L;
 const sharpAt=[];let turns=0,sharp=0,short=0,gap=Infinity;
 const simple=rdp(path,min(10,max(3,L*.0009)));
 for(let i=1;i<simple.length-1;i++){
   const a=simple[i-1],b=simple[i],d=simple[i+1];gap+=dist(a,b);
   const theta=angle(Math.atan2(b[1]-a[1],b[0]-a[0]),Math.atan2(d[1]-b[1],d[0]-b[0]));
   if(theta>.7854){turns++;if(gap<35)short++;gap=0}if(theta>2.18){sharp++;sharpAt.push(b)}
 }
 const scale=max(...p.map(a=>a[0]))-min(...p.map(a=>a[0])),height=max(...p.map(a=>a[1]))-min(...p.map(a=>a[1]));
 const ds=new Float64Array(p.length);
 for(let i=0;i<p.length;i++){
  let h=Infinity;for(let j=0;j<sample.length;j++)h=min(h,sq(p[i],sample[j]));
  ds[i]=sqrt(h)
 }
 ds.sort();
 const size=max(scale,height),p95=ds[floor(.95*N)]/size;
 const cue=rdp(p,.012*size);let miss=0,total=0;
 for(const v of cue){let nearest=Infinity;for(let j=1;j<path.length;j++)nearest=min(nearest,dist(v,project(path[j-1],path[j],v)[0]));miss=max(miss,nearest/size);total+=nearest/size}
 let crosses=0;
 const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 for(let j=1;j<path.length;j++)for(let k=1;k+1<j;k++){
   const a=path[j-1],b=path[j],c=path[k-1],d=path[k];
   if(max(a[0],b[0])<min(c[0],d[0])||min(a[0],b[0])>max(c[0],d[0])||max(a[1],b[1])<min(c[1],d[1])||min(a[1],b[1])>max(c[1],d[1]))continue;
   if(orient(a,b,c)*orient(a,b,d)<0&&orient(c,d,a)*orient(c,d,b)<0)crosses++;
 }
 // Geometric near-misses still count as spurs. Only forgive a verified overlap.
 const rep=a.rep,shared=rep?.meters>0;
 const onShared=shared?Array.from({length:N+1},(_,i)=>rep.ranges.some(([lo,hi])=>i*a.len/N>=lo-a.len/N*.6&&i*a.len/N<=hi+a.len/N*.6)):null;
 let pinch=0;
 for(let i=0;i<N;i++)for(let j=i+6;j<min(i+N-5,N);j++){
  if(sq(sample[i],sample[j])<(.0048*L)**2&&!(shared&&onShared[i]&&onShared[j]))pinch++;
 }
 // Measure the worst missing salient bend in both directions. Keep the actual road geometry.
 let peak=0;for(let i=0;i<N;i++){
  const a=p[(i+N-4)%N],b=p[i],c=p[(i+4)%N];
  if(sq(a,c)>sq(a,b)+sq(b,c)*1.55)continue;
  const u=project(a,c,b)[0],height=dist(b,u);
  if(height<L*.01)continue;
  let dd=Infinity;for(let k=1;k<path.length;k++)dd=min(dd,sq(b,project(path[k-1],path[k],b)[0]));
  peak=max(peak,sqrt(dd)/height)
 }
 // A narrow double-back on opposite sidewalks is still visually a spur.
 let spur=0;
 for(let k=0;k<N-3;k++)if(!shared||!(onShared[k+1]||onShared[k+2]))spur+=max(0,.52-dist(sample[k],sample[k+3])/(3*a.len/N));
 const turnCost=Q.id===102?.014:Q.id===101?.009:.007;
 let cost=.11*spur+pinch*.060+crosses*.3+min(2,peak)*.073+err*22+.10*a.c+abs(1-a.len/L)*.57+turns*turnCost+short*.011+sharp*.024+1.35*p95+.85*miss+total/cue.length;
 if(rep)cost+=.64*rep.ratio+.013*rep.runs.length+.022*rep.contacts;
 const features=a.placement?assessParts(path,a.placement,sharpAt):null;
 return {...a,path,err,spur,peak,pinch,miss,crosses,p95,turns,short,sharp,cost,features};
}
// Fit a reference for an off-target walk after the fact. Only the dashed guide
// changes here. The solid line always comes from a connected sequence of edges.
function referenceFor(es,variants){
 const path=coords(es),sample=resample(path,N).slice(0,N);
 function centered(pts){
  const x=pts.reduce((a,b)=>a+b[0],0)/N,y=pts.reduce((a,b)=>a+b[1],0)/N;
  return {x,y,p:pts.map(([u,v])=>[u-x,v-y])}
 }
 const target=centered(sample);
 let best;
 for(const [variant,vs] of variants.entries()){
  const ref=centered(resample(vs.concat([vs[0]]),N).slice(0,N)).p;
  const den=ref.reduce((a,[x,y])=>a+x*x+y*y,0)||1;
  for(const flip of [1,-1])for(const direction of [1,-1])for(let phase=0;phase<N;phase+=3){
   const at=k=>ref[(phase+direction*k+N)%N];
   let c=0,s=0;
   for(let j=0;j<N;j++){
    const [x,y]=at(j),[u,v]=target.p[j];
    c+=x*u+flip*y*v;s+=x*v-flip*y*u;
   }
   const fit=(c*c+s*s)/den;
   if(best&&fit<=best.fit)continue;
   c/=den;s/=den;
   const p=Array.from({length:N+1},(_,i)=>{
    const [x,y]=at(i);return [target.x+c*x-s*y*flip,target.y+s*x+c*y*flip];
   });
   best={p,fit,variant,rotation:Math.atan2(s*flip,c*flip),mirrored:flip===-1}
  }
 }
 return {...best,es,len:es.reduce((a,e)=>a+e.L,0),c:0,referenceOnly:true};
}

// Find a simple path through a fixed waypoint. Each arm of the walk starts
// at W. Split junctions have capacity one. A second augmenting path can undo
// the first choice, which avoids false dead ends on sparse street networks.
function twoArms(G){
 const {S,T,W,adj}=G,n=adj.length,sink=2*n,source=2*W+1;
 const graph=Array.from({length:sink+1},()=>[]);
 function add(a,b,e){
  const f={a,b,e,cap:1,forward:true},r={a:b,b:a,cap:0};
  f.rev=r;r.rev=f;graph[a].push(f);graph[b].push(r);
 }
 for(let i=0;i<n;i++){
  if(i===S||i===T||!adj[i].length)continue;
  if(i!==W)add(i*2,i*2+1);
  for(const e of adj[i])if(e.b!==W)add(2*i+1,e.b*2,e);
 }
 add(S*2,sink);add(T*2,sink);
 for(let k=0;k<2;k++){
  const prev=new Array(graph.length),queue=[source];prev[source]=true;
  for(let i=0;i<queue.length&&!prev[sink];i++)for(const a of graph[queue[i]])if(a.cap&&!prev[a.b]){
   prev[a.b]=a;queue.push(a.b);
  }
  if(!prev[sink])return null;
  for(let j=sink;j!==source;j=prev[j].a){
   const a=prev[j];a.cap=0;a.rev.cap=1;
  }
 }
 const arms=[];
 for(let k=0;k<2;k++){
  let u=source;const es=[];
  while(u!==sink){
   const a=graph[u].find(a=>a.forward&&!a.cap);
   if(!a)return null;
   a.cap=1;if(a.e)es.push(a.e);u=a.b;
  }
  arms.push(es)
 }
 if(arms[0].at(-1).b!==S)arms.reverse();
 return arms[0].reverse().map(e=>e.rev).concat(arms[1]);
}

// This final fallback is used only if the guided search found no complete walk.
// For a loop, join distinct branches of the shortest-path tree at a non-tree
// edge. A shared stem is allowed only if its actual length passes the cap.
function fallbackWalks(G,Q,ds,dt,dw){
 const {S,T,W,adj}=G,L=Q.km*1000,walks=[];
 const via=W!=null&&W!==S&&W!==T;
 function accept(es){
  if(!es?.length||es[0].a!==S||es.at(-1).b!==T||via&&!es.some(e=>e.b===W))return;
  const nodes=new Set([S]);
  for(let i=0;i<es.length;i++){
   const v=es[i].b;
   if(!Q.allowRepeat&&nodes.has(v)&&!(i===es.length-1&&v===S))return;
   nodes.add(v);
  }
  const len=es.reduce((a,e)=>a+e.L,0);
  if(!overlap(es,len))return;
  walks.push(es);
 }
 function towards(u,t,d){
  const es=[];
  while(u!==t){
   const e=adj[u].find(e=>d[e.b]<d[u]&&abs(d[e.b]+e.L-d[u])<1e-5);
   if(!e)return [];
   es.push(e);u=e.b
  }
  return es
 }
 if(via){
  accept(towards(S,W,dw).concat(towards(W,T,dt)));
  if(!walks.length||S===T)accept(twoArms(G));
 }else if(S!==T)accept(towards(S,T,dt));
 if(S!==T||via&&walks.length)return walks;
 const parent=new Array(adj.length),root=new Int32Array(adj.length).fill(-1);
 const order=Array.from(adj.keys()).filter(u=>Number.isFinite(ds[u])&&u!==S).sort((a,b)=>ds[a]-ds[b]);
 for(const u of order){
  const e=adj[u].find(e=>ds[e.b]<ds[u]&&abs(ds[e.b]+e.L-ds[u])<1e-5);
  if(e){parent[u]=e;root[u]=e.b===S?e.uid:root[e.b]}
 }
 const candidates=[];
 for(const u of order)for(const e of adj[u]){
  const v=e.b;
  if((u>v&&v!==S)||parent[u]===e||parent[v]===e.rev)continue;
  if(!Q.allowRepeat&&root[u]===root[v])continue;
  candidates.push({e,err:abs(ds[u]+e.L+ds[v]-L)});
 }
 candidates.sort((a,b)=>a.err-b.err);
 for(const {e} of candidates){
  const a=towards(e.a,S,ds).reverse().map(q=>q.rev);
  accept(a.concat([e],towards(e.b,S,ds)));
  if(walks.length>=8)break;
 }
 return walks
}

// Compare actual traces in north-up coordinates across both passes, including
// paths constructed on differently contracted graphs. Do not duplicate a loop
// merely by reversing its direction or relabelling a template.
function distinctPreviews(candidates,taken,Q){
 if(!candidates.length)return [];
 const F=frame(Q.freeMode?candidates[0].path[0]:Q.start),pick=[],left=candidates.slice();
 const cache=new Map();
 function points(r){
  if(!cache.has(r))cache.set(r,resample(r.path.map(F.xy),Q.freeMode||Q.autoLength?96:48).slice(0,-1));
  return cache.get(r);
 }
 const limit=3-taken.length;
 while(pick.length<limit&&left.length){
  let j=-1,best=Infinity;
  for(let i=0;i<left.length;i++){
   const r=left[i],prior=taken.concat(pick);
   let diff=1;
   for(const t of prior){
    const scale=1000*min(t.km,r.km);
    diff=min(diff,chamfer(points(r),points(t))/scale);
   }
   if(diff<.0085)continue;
   const sameForm=Q.broadMode&&r.form&&prior.some(t=>t.form===r.form);
   const cost=r.previewCost+max(0,.045-diff)*2.5+(sameForm?.13:0);
   if(cost<best){best=cost;j=i}
  }
  if(j<0)break;
  pick.push(left.splice(j,1)[0])
 }
 return pick;
}


// Do not allow optional detours to displace an accepted simple route.
function solve(edges,shapes,req,progress=()=>{}){
 if(req.broadMode){
  if(!familyByID.has(req.id))throw Error('此图形暂不支持泛类搜索。');
  req={...req,featureMode:true};
 }
 if(!req.allowRepeat)return solvePass(edges,shapes,{...req,allowRepeat:false},progress);
 let first;
 try{
  first=solvePass(edges,shapes,{...req,allowRepeat:false},progress);
  if(first.routes.length)return first;
 }catch(e){if(e.code!=='REQUIRES_RETRACE')throw e}
 progress(0,1,0,'repeat');
 const second=solvePass(edges,shapes,{...req,allowRepeat:true},(i,n,k)=>progress(i,n,k,'repeat'));
 second.repeatAttempted=true;
 second.previews=distinctPreviews([...second.previews,...(first?.previews||[])],second.routes,req);
 second.tried+=first?.tried||0;
 second.count+=first?.count||0;
 if(!second.routes.length&&second.previews.length)second.reason=second.previews[0].issues.join('。');
 return req.freeMode?setOrigin(second):second;
}
// Choose the pose of a silhouette over a network without a prescribed origin.
// All coordinates below live in one metric frame per search. A junction on a
// promising perimeter becomes the seam, not an input to the whole-area scan.
function networkBox(edges){
 let south=90,north=-90,west=180,east=-180;
 for(const e of edges)for(const p of e[2]){
  south=min(south,p[0]);north=max(north,p[0]);west=min(west,p[1]);east=max(east,p[1])
 }
 if(north<south)throw Error('请先加载步行路网。');
 const center=[(south+north)/2,(west+east)/2],f=frame(center),size=f.xy([south,east]);
 return {center,w:2*size[0],h:2*size[1]}
}
function freePoses(G,Q,variants,L){
 const {pos,adj}=G,n=pos.length,membership=new Int32Array(n).fill(-1),components=[];
 for(let i=0;i<n;i++){
  if(membership[i]>=0||adj[i].length<2)continue;
  const members=[i],id=components.length;membership[i]=id;
  let length=0,edges=0,x=Infinity,y=Infinity,X=-Infinity,Y=-Infinity;
  for(let k=0;k<members.length;k++){
   const u=members[k];
   x=min(x,pos[u][0]);y=min(y,pos[u][1]);X=max(X,pos[u][0]);Y=max(Y,pos[u][1]);
   for(const e of adj[u]){
    if(e.b>u){length+=e.L;edges++}
    if(membership[e.b]===-1){membership[e.b]=id;members.push(e.b)}
   }
  }
  components.push({id,x,y,X,Y,length,loop:edges>=members.length,members})
 }
 const eligible=components.filter(c=>c.loop).sort((a,b)=>b.length-a.length);
 if(!eligible.length)return [];
 G.backup=eligible[0].members.find(u=>adj[u].length>=2);
 let x=Infinity,y=Infinity,X=-Infinity,Y=-Infinity;
 for(const c of eligible){x=min(x,c.x);y=min(y,c.y);X=max(X,c.X);Y=max(Y,c.Y)}
 const cell=max(L/510,(X-x)/1550,(Y-y)/1550,.5),pad=64;
 const w=ceil((X-x)/cell)+2*pad+1,h=ceil((Y-y)/cell)+2*pad+1;
 const grid=new Float32Array(w*h).fill(60),lookup=new Map(),stride=max(1,L*.014),hist=new Float64Array(90);
 const ix=a=>round((a-x)/cell)+pad,iy=b=>round((b-y)/cell)+pad;
 for(const c of eligible)for(const u of c.members){
  if(adj[u].length<2)continue;
  const key=floor(pos[u][0]/stride)+','+floor(pos[u][1]/stride);
  if(!lookup.has(key))lookup.set(key,[]);
  lookup.get(key).push(u);
  for(const e of adj[u]){
   if(e.b<u)continue;
   if(e.enable)hist[(round(e.first*180/PI)+360)%90]+=e.L;
   for(let j=1;j<e.p.length;j++){
    const a=ix(e.p[j-1][0]),b=iy(e.p[j-1][1]),dx=ix(e.p[j][0])-a,dy=iy(e.p[j][1])-b;
    const steps=max(abs(dx),abs(dy),1);
    for(let k=0;k<=steps;k++){
     const px=round(a+dx*k/steps),py=round(b+dy*k/steps);
     if(px>=0&&px<w&&py>=0&&py<h)grid[py*w+px]=0
    }
   }
  }
 }
 for(const s of [1,-1]){
  const end=s===1?h-1:0;
  for(let j=s===1?1:h-2;j!==end;j+=s)for(let i=s===1?1:w-2;i!==(s===1?w-1:0);i+=s){
   const k=j*w+i,d=w*s;
   grid[k]=min(grid[k],grid[k-s]+1,grid[k-d]+1,grid[k-d-s]+1.414,grid[k-d+s]+1.414)
  }
 }
 const axes=[];for(let i=0;i<3;i++){const a=hist.indexOf(max(...hist));axes.push(a*PI/180);for(let t=-7;t<=7;t++)hist[(a+90+t)%90]=0}
 const road=(a,b)=>{const i=ix(a),j=iy(b);return i>0&&i<w-1&&j>0&&j<h-1?grid[j*w+i]:60};
 const pools=[],budget=Q.budget||240;
 let active=eligible.filter(c=>c.length>=(Q.allowRepeat?.75:1)*L*(1-Q.tol));
 if(!active.length)active=eligible.slice(0,20);
 const top=active.slice(0,min(160,budget)),weights=top.map(c=>sqrt(c.length)),sum=weights.reduce((a,b)=>a+b,0);
 const frac=x=>x-floor(x);
 for(let v=0;v<variants.length;v++){
  const p=variants[v],full=p.concat([p[0]]),unit=resample(full,N).slice(0,N),per=lengths(full).at(-1);
  const mid=unit.reduce((s,p)=>[s[0]+p[0]/N,s[1]+p[1]/N],[0,0]),model=Q.models?.[v],seeds=[];
  function seed(cx,cy,angle,scale,flip,id){
   const f=L*scale/per,c=cos(angle)*f,s=sin(angle)*f;
   const tx=cx-c*mid[0]+s*mid[1]*flip,ty=cy-s*mid[0]-c*mid[1]*flip;
   let d=0,total=0,bad=0;
   for(let i=0;i<N;i+=3){
    const t=unit[i],a=c*t[0]-s*t[1]*flip+tx,b=s*t[0]+c*t[1]*flip+ty,r=road(a,b);
    if(r>49)return;
    const wt=1+(model?.attention[i]||0);
    d+=wt*(r+r*r*.14);bad=max(bad,r);total+=wt;
   }
   const rotation=Math.atan2(s*flip,c*flip);
   const score=d/total+.082*bad+abs(scale-(Q.id===102?.975:.83))*2.4;
   seeds.push({score,c,s,flip,tx,ty,unit,count:N,scale,v,rotation,model,midX:cx,midY:cy,id,angle})
  }
  const tests=max(5400,min(45000,70*budget));
  for(let j=0;j<top.length;j++){
   const z=top[j],cx=(z.x+z.X)/2,cy=(z.y+z.Y)/2,times=max(16,ceil(tests*weights[j]/sum));
   for(const a of [0,...axes])for(const scale of [1,.84])seed(cx,cy,a,scale,1,z.id);
   for(let k=1;k<=times;k++){
    const f=k+v*1999+j*53+(Q.round||0)*3571;
    const angle=Q.id===101?0:Q.id===102&&k%3!==0?axes[k%5?0:1]:TAU*frac(f*.41421356237);
    const scale=Q.id===102?[.66,.70,.76,.80,.85,.90,.96,.995][k%8]:.65+.35*frac(f*.324717957);
    seed(z.x+(z.X-z.x)*frac(f*.61803398875),z.y+(z.Y-z.y)*frac(f*.7548776662),angle,scale,k%2===0?1:-1,z.id)
   }
  }
  // Place candidate boundaries on the streets themselves. A local street
  // direction supplies a tangent; the rest of the pose is still free.
  const street=[];
  for(const z of top){
   const times=ceil(min(18000,max(4000,budget*42))*sqrt(z.length)/sum);
   for(let seq=0;seq<times;seq++){
    const t=seq+2357*(Q.round||0);
    const u=z.members[floor(frac((t+1)*.61803398875)*z.members.length)],links=adj[u];if(links.length<2)continue;
    const link=links[floor(links.length*frac((t+3)*.41421356237))];
    if(!link.enable)continue;
    const k=Q.id===102?floor(frac((t+5)*.73205080757)*15)*2:floor(frac((t+5)*.73205080757)*60)*2;
    const flip=t%2?1:-1,d=unit[(k+2)%N],a=unit[k],angle=link.first-Math.atan2((d[1]-a[1])*flip,d[0]-a[0]);
    const sc=Q.id===102?[.68,.74,.82,.89,.95,.994][floor(frac((t+2)*.377964473)*6)]:.66+.335*frac((t+1)*.377964473);
    const f=L*sc/per,c=cos(angle)*f,s=sin(angle)*f;
    const tx=pos[u][0]-c*a[0]+s*a[1]*flip,ty=pos[u][1]-s*a[0]-c*a[1]*flip;
    const last=seeds.length;
    seed(tx+c*mid[0]-s*mid[1]*flip,ty+s*mid[0]+c*mid[1]*flip,angle,sc,flip,z.id);
    if(seeds.length>last){
     const m=seeds.pop();m.at=u;m.start=k;m.focus=!!model&&(t%3===0);
     street.push(m)
    }
   }
  }
  street.sort((a,b)=>a.score-b.score);
  seeds.sort((a,b)=>a.score-b.score);
  const refine=seeds.slice(0,min(90,budget));
  for(let j=0;j<refine.length;j++){
   const z=refine[j];for(let k=0;k<8;k++){
    const a=TAU*k/8,step=L*(j%2?.007:.012);
    seed(z.midX+cos(a)*step,z.midY+sin(a)*step,z.angle+(k%3-1)*.025,z.scale,z.flip,z.id);
   }
  }
  seeds.sort((a,b)=>a.score-b.score);
  const taken=new Map(),best=[],cap=ceil(budget/variants.length*1.6)+10;
  for(const r of seeds){
   const key=r.id+':'+round(35*r.midX/L)+':'+round(35*r.midY/L)+':'+round(r.scale*6);
   if((taken.get(key)||0)>=3)continue;
   let at=-1,start=0,delta=Infinity,dx=0,dy=0;
   for(let k=0;k<N;k+=2){
    const [a,b]=toWorld(r,unit[k]),gx=floor(a/stride),gy=floor(b/stride);
    for(let i=gx-1;i<=gx+1;i++)for(let j=gy-1;j<=gy+1;j++){
     const list=lookup.get(i+','+j);if(!list)continue;
     for(const u of list){
      if(membership[u]!==r.id)continue;
      const ex=pos[u][0]-a,ey=pos[u][1]-b,cost=(ex*ex+ey*ey)*(adj[u].length>=3?.78:1);
      if(cost<delta){at=u;start=k;dx=ex;dy=ey;delta=cost}
     }
    }
   }
   if(at===-1)continue;
   r.at=at;r.start=start;r.tx+=dx;r.ty+=dy;r.focus=!!model&&(best.length%3===2);
   taken.set(key,(taken.get(key)||0)+1);best.push(r);if(best.length>=cap)break;
  }
  const byCell=new Map(),alternate=[];
  for(const m of street){
   const key=m.id+':'+round(42*m.midX/L)+':'+round(42*m.midY/L)+':'+round(12*m.scale);
   if((byCell.get(key)||0)>=2)continue;
   byCell.set(key,(byCell.get(key)||0)+1);alternate.push(m);
   if(alternate.length>=cap)break
  }
  const combined=[];let ia=0,ib=0;
  while(ia<best.length||ib<alternate.length){
   if(ib>=alternate.length||(ia<best.length&&combined.length%3!==2))combined.push(best[ia++]);
   else combined.push(alternate[ib++])
  }
  // On sparse networks a greedy prefix can block the return arm. Reopen
  // a few of the best boundaries at a different point and in reverse.
  if(G.pos.length<16000){
   const reserve=combined.slice(0,min(110,ceil(budget/variants.length*.24)));
   for(const z of reserve){
    for(let shift of [30,60,90]){
     let bestD=Infinity,at=-1,k0,ex,ey;
     for(let i=-6;i<=6;i+=2){
      const k=(z.start+shift+i)%N,[a,b]=toWorld(z,unit[k]),gx=floor(a/stride),gy=floor(b/stride);
      for(let xx=gx-1;xx<=gx+1;xx++)for(let yy=gy-1;yy<=gy+1;yy++){
       const list=lookup.get(xx+','+yy);if(!list)continue;
       for(const u of list){
        if(membership[u]!==z.id)continue;
        const dx=pos[u][0]-a,dy=pos[u][1]-b,d=dx*dx+dy*dy;
        if(d<bestD){bestD=d;at=u;k0=k;ex=dx;ey=dy}
       }
      }
     }
     if(at>=0)combined.push({...z,start:k0,at,tx:z.tx+ex,ty:z.ty+ey,focus:!z.focus&&!!model,reverse:shift!==60})
    }
   }
  }
  // Probe seams uniformly on the strongest boundaries. Greedy traversal
  // is order-sensitive, particularly where a canal has few crossings.
  if(G.pos.length<16000&&!Q.autoLength){
   const keep=combined.slice(0,max(2,round(budget*.13/variants.length)));
   for(const z of keep){
    for(let k=0;k<N;k+=5){
     const [a,b]=toWorld(z,unit[k]),gx=floor(a/stride),gy=floor(b/stride);
     let bestD=Infinity,at=-1,k0=0,ex=0,ey=0;
     for(let i=gx-1;i<=gx+1;i++)for(let j=gy-1;j<=gy+1;j++){
      const list=lookup.get(i+','+j);if(!list)continue;
      for(const u of list){
       if(membership[u]!==z.id)continue;
       for(let dk=-2;dk<=2;dk++){
        const t=(k+dk+N)%N,[x,y]=toWorld(z,unit[t]),dx=pos[u][0]-x,dy=pos[u][1]-y,d=dx*dx+dy*dy;
        if(d<bestD){bestD=d;at=u;k0=t;ex=dx;ey=dy}
       }
      }
     }
     if(at>=0&&bestD<(.009*L)**2)combined.push({...z,start:k0,at,tx:z.tx+ex,ty:z.ty+ey,focus:false,reverse:k%10===0,local:true})
    }
   }
  }
  if(Q.cityBoundary){
   const keep=combined.filter(m=>insideCity(G.ll(pos[m.at]),Q.cityBoundary));
   if(keep.length)G.backup=keep[0].at;
   pools.push(keep)
  }else pools.push(combined);
 }
 const out=[];
 for(let i=0;i<budget&&out.length<budget;i++)for(const p of pools)if(p[i])out.push(p[i]);
 out.length=min(out.length,budget);
 if(G.pos.length<16000){
  let extra=0;
  const alt=pools.map(pool=>{
   const all=pool.filter(m=>m.reverse!=null).reverse();
   return [...all.filter(m=>!m.local).slice(0,ceil(budget*.44/pools.length)),...all.filter(m=>m.local)]
  });
  for(let i=0;i<max(...alt.map(a=>a.length));i++)for(let pool of alt){
   const m=pool[i];if(m&&extra<ceil(budget*(Q.autoLength?.44:3.2))){out.push(m);extra++}
  }
 }
 return out;
}

// Fit only the guide. A fixed start is also the pivot of the fit.
// With short stair-step detours the seam may be off by a block. Symmetric
// least squares lets the opposite edges of the silhouette share that error.
function alignGuide(a,Q){
 const m=a.placement;
 if(!m||m.count!==N||!a.path?.length)return null;
 const path=resample(a.path,180),p=a.p;
 const pairs=[];
 function match(u,line,reverse){
  let h=Infinity,q;
  for(let i=1;i<line.length;i++){
   const v=project(line[i-1],line[i],u)[0],d=sq(v,u);
   if(d<h){h=d;q=v}
  }
  if(h<(.10*m.model.size*hypot(m.s,m.c))**2)pairs.push(reverse?[q,u]:[u,q])
 }
 for(let i=0;i<N;i++)match(p[i],path,false);
 for(let i=0;i<180;i+=2)match(path[i],p,true);
 const n=pairs.length;if(n<120)return null;
 let x=0,y=0,X=0,Y=0;
 for(const [u,v] of pairs){x+=u[0]/n;y+=u[1]/n;X+=v[0]/n;Y+=v[1]/n}
 // Closed fixed routes rotate and scale about the snapped start.
 if(!Q.freeMode){x=X=p[0][0];y=Y=p[0][1]}
 let A=0,B=0,D=0;
 for(const [u,v] of pairs){
  const dx=u[0]-x,dy=u[1]-y,Dx=v[0]-X,Dy=v[1]-Y;
  A+=dx*Dx+dy*Dy;B+=dx*Dy-dy*Dx;D+=dx*dx+dy*dy
 }
 if(D<1e-6)return null;
 const c=max(.968,min(1.032,A/D)),s=max(-.032,min(.032,B/D));
 const fit=([a,b])=>[X+c*(a-x)-s*(b-y),Y+s*(a-x)+c*(b-y)];
 const [tx,ty]=fit([m.tx,m.ty]),rotation=m.rotation+Math.atan2(s,c);
 const moved={...m,tx,ty,c:c*m.c-s*m.s,s:s*m.c+c*m.s,rotation,scale:m.scale*hypot(c,s)};
 return rankCandidate({...a,p:p.map(fit),rotation,placement:moved},Q)
}
function edgeFit(a,Q){
 if(Q.broadMode)return familyFit(a);
 const extra=max(0,a.sharp-(a.rep?.uturns||0)-(a.features?.expectedTurns||0));
 const detailed=Q.id<=100&&![28,61,62,89].includes(Q.id);
 if(a.pinch>1||a.crosses||a.spur>=.55||a.miss>=.072||a.p95>=(Q.id<101?.039:.049))return false;
 if(detailed&&(a.peak>=.425||a.miss>=.038||a.short>2||extra>0))return false;
 if(Q.id===28&&(a.peak>=.48||a.miss>=.045))return false;
 if(Q.id===62&&(a.peak>=.43||a.short>2))return false;
 return !a.features?.parts.some(g=>g.level===3&&g.error>.085)
}
function refineFree(ranked,Q){
 const loss=a=>a.cost+4*a.features.error+max(0,a.p95-(Q.id<101?.039:.049))*4+max(0,a.miss-.038)*2;
 const extra=[];
 const focus=ranked.slice(0,Q.autoLength?10:22);
 const extras=ranked.filter(a=>a.p95<.065&&a.miss<.078).slice(0,Q.autoLength?12:42);
 for(const a of new Set(focus.concat(extras))){
  if(!a.features||a.crosses||a.spur>=.55||a.pinch>1)continue;
  let next=a,best=a;
  for(let i=0;i<4;i++){
   next=alignGuide(next,Q);if(!next)break;
   if((edgeFit(next,Q)&&!edgeFit(best,Q))||edgeFit(next,Q)===edgeFit(best,Q)&&loss(next)<loss(best))best=next
  }
  if(best!==a)extra.push(best);
 }
 ranked.push(...extra);ranked.sort((a,b)=>a.cost-b.cost)
}

function setOrigin(out){
 const r=out.routes[0]||out.previews[0];
 if(r?.origin)out.snapped=[{ll:r.origin,offset:0},{ll:r.origin,offset:0}];
 return out
}
function insideCity(latlon,border){
 if(!border?.length)return true;
 const [y,x]=latlon;
 let inside=false;
 for(let i=0,j=border.length-1;i<border.length;j=i++){
  const [a,b]=border[i],[c,d]=border[j];
  if((a>y)!==(c>y)&&x<(d-b)*(y-a)/(c-a)+b)inside=!inside;
 }
 return inside
}
// Screen the whole compact graph before materialising expensive route graphs.
// Rank separated neighbourhoods by smoothed junction count, not vertex count
// (curvy ways tend to have many geometry-only vertices).
function cityWindows(data,req){
 const {ll,pairs,box,border}=data,[s,w,n,e]=box;
 const F=frame([(s+n)/2,(w+e)/2]);
 function rectangle(x,y,rx,ry){return [...F.ll([x-rx,y+ry]),...F.ll([x+rx,y-ry])]}
 if(!req.freeMode){
  const anchors=[req.start,req.end||req.start,req.via].filter(Boolean);
  if(!req.start||!anchors.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)))throw Error('请先指定有效的起点。');
  const a=anchors.map(F.xy),x=(a[0][0]+a[1][0])/2,y=(a[0][1]+a[1][1])/2;
  const r=req.autoLength?((req.budget||240)>=1000?6000:3600):500*req.km*(1+(req.tol??.05))+150;
  return [rectangle(x,y,max(r,...a.map(p=>abs(p[0]-x)+800)),max(r,...a.map(p=>abs(p[1]-y)+800)))];
 }
 const deg=new Uint16Array(ll.length/2),bins=new Map(),cell=900;
 for(let i=0;i<pairs.length;i+=3){deg[pairs[i]]++;deg[pairs[i+1]]++}
 for(let i=0;i<deg.length;i++)if(deg[i]>=3){
  const [x,y]=F.xy([ll[2*i]/1e7,ll[2*i+1]/1e7]),u=round(x/cell),v=round(y/cell),k=u*10000+v;
  if(!bins.has(k))bins.set(k,{x:u*cell,y:v*cell,k,count:0,score:0});
  bins.get(k).count++
 }
 const zones=[];
 for(const a of bins.values())if(insideCity(F.ll([a.x,a.y]),border)){
  for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)a.score+=(bins.get(a.k+i*10000+j)?.count||0)/(1+i*i+j*j);
  zones.push(a)
 }
 zones.sort((a,b)=>b.score-a.score);
 const picked=[],budget=req.budget||240,limit=budget>=1000?3:budget>=250?2:1;
 const r=req.autoLength?3100:max(1900,req.km*300+350);
 for(const a of zones){
  if(picked.every(b=>hypot(a.x-b.x,a.y-b.y)>max(r*.9,2250)))picked.push(a);
  if(picked.length>=limit+(req.round?5:0))break
 }
 if(!picked.length)return [box];
 const offset=((req.round||0)*limit)%picked.length;
 return picked.slice(offset).concat(picked.slice(0,offset)).slice(0,limit).map(({x,y},i)=>{
  const t=req.autoLength&&i>0?(i===1?1.32:1.75):1;
  return rectangle(x,y,r*t,r*t)
 })
}
function solveCity(data,shapes,req,progress){
 const api=typeof CityRoads!=='undefined'?CityRoads:require('./local.js');
 const budget=req.budget||240;
 const extend=req.freeMode&&req.featureMode&&!req.broadMode&&!req.allowRepeat&&budget>=250;
 const round0=(req.round||0)*(extend?2:1);
 const windows=cityWindows(data,{...req,round:round0}),batches=[];
 const initial=windows.length;
 if(extend)windows.push(cityWindows(data,{...req,round:round0+1})[0]);
 for(let i=0;i<windows.length;i++){
  const reserve=i===initial;
  if(reserve&&batches.some(b=>b.routes.length))break;
  const roads=api.slice(data,windows[i]);
  if(!roads.length)continue;
  const opts={...req,cityBoundary:data.border,round:round0+(reserve?1:0)};
  if(i&&!reserve)opts.budget=max(150,round(budget*.5));
  const result=solvePass(roads,shapes,opts,(k,total,count,phase)=>progress(round((i+k/max(1,total))*budget),budget*windows.length,count,phase));
  batches.push(result);
  if(budget<1000&&result.routes.length&&(!extend||result.routes.length===3))break;
 }
 if(!batches.length)throw Error('选择的位置附近没有离线道路，请核对城市或导入更多路网。');
 const out={...batches[0],windows:batches.length};
 if(batches.length>1){
  out.routes=distinctPreviews(batches.flatMap(b=>b.routes),[],req);
  out.previews=distinctPreviews(batches.flatMap(b=>b.previews),out.routes,req);
  out.tried=batches.reduce((a,b)=>a+b.tried,0);out.count=batches.reduce((a,b)=>a+b.count,0);
  out.reason=out.routes.length?'':out.previews[0]?.issues.join('。')||out.reason;
  if(req.autoLength)out.scales=batches.flatMap(b=>b.scales);
 }
 return req.freeMode?setOrigin(out):out
}

function solvePass(edges,shapes,req,progress){
 if(edges?.pairs&&edges?.ll)return solveCity(edges,shapes,req,progress);
 if(!req.autoLength)return oneScale(edges,shapes,req,progress);
 const bbox=networkBox(edges),sets=templates(shapes),p=sets[req.id]?.[0];
 if(!p)throw Error('未找到指定形状。');
 const b=boundsOf(p),width=max(bbox.w,bbox.h),height=min(bbox.w,bbox.h);
 const len=lengths([...p,p[0]]).at(-1),ratio=min(b.w,b.h)/b.size;
 const span=min(width,max(height,height/max(.12,ratio)));
 // The reference lengths space out the search, not the acceptance test.
 // Finer scales are included even when there is no plausible exact mile target.
 const ref=max(10,span*len/b.size/(req.id===102?.96:.83));
 let anchorMin=0;
 if(!req.freeMode&&Array.isArray(req.start)){
  const C=frame(req.start),pts=[req.start,req.via,req.end||req.start].filter(Boolean);
  if(pts.every(p=>Array.isArray(p)&&p.every(Number.isFinite)))anchorMin=lengths(pts.map(C.xy)).at(-1);
 }
 const budget=min(4000,max(1,Math.floor(req.budget||240)));
 const scales=budget<250?[.29,.57,.87]:budget<1000?[.16,.30,.44,.60,.76,.93]:[.10,.17,.25,.34,.44,.54,.64,.74,.84,.96,1.08];
 const factor=req.round?.85+.30*((req.round*.61803398875)%1):1;
 const targets=[...new Set(scales.slice(0,budget).map(f=>round(max(10,ref*f*factor,anchorMin*(1.12+f*factor)))))];
 const batches=[];let tried=0,count=0;
 for(let i=0;i<targets.length;i++){
  const n=floor(budget/targets.length)+(i<budget%targets.length?1:0);
  const x=oneScale(edges,shapes,{...req,enough:batches.some(b=>b.routes.length),phase:[0,1,2,0,3,4][i%6],budget:n,km:targets[i]/1000,tol:.05},(k,total,pool,phase)=>progress(round((i+k/max(1,total))*budget/targets.length),budget,count+pool,phase));
  batches.push(x);tried+=x.tried;count+=x.count
 }
 // Compare different starting seams and scales geometrically in one frame.
 const passed=batches.flatMap(o=>o.routes),others=batches.flatMap(o=>o.previews);
 const best=distinctPreviews(passed,[],req),previews=distinctPreviews(others,best,req);
 const shown=best.concat(previews);
 if(shown.length){
  const n=req.featureMode?120:60;
  const bank=buildBank(sets,n,req.broadMode);
  for(const r of shown){describeMatch(r,r.contour,req.id,bank);delete r.contour}
 }
 const out={routes:best,previews,snapped:batches[0].snapped,count,tried,scales:targets.map(t=>t/1000),
   reason:best.length?'':previews[0]?.issues.join('。')||batches[0].reason};
 return req.freeMode?setOrigin(out):out
}

// Local road substitutions. Keep both ends of a short interval fixed, then
// search actual enabled edges, with the rest of the walk reserved. The old
// route stays in the pool and every replacement passes the regular tests.
function repairWalks(G,Q,ranked){
 if(Q.allowRepeat||!ranked.length)return [];
 const {adj,pos,W}=G,L=Q.km*1000,hi=Q.autoLength?Infinity:L*(1+Q.tol),lo=Q.autoLength?0:L*(1-Q.tol);
 const cap=Q.autoLength?min(10,4+floor(Q.budget/25)):min(22,5+floor(Q.budget/35));
 const made=[],known=new Set(),tested=new Set(),signature=a=>a.es.map(e=>e.uid).join('/');
 const value=a=>a.cost+5.4*(a.features?.error||0)+.025*a.short+
   .055*max(0,a.sharp-(a.features?.expectedTurns||0))+.36*a.spur+
   .13*min(a.pinch,3)+2.5*a.p95+1.25*a.miss;
 const focus=ranked.filter(a=>!a.referenceOnly&&a.es.length>=4&&a.path.length<=1400&&a.len>=lo-1e-6&&a.len<=hi+1e-6);
 const order=focus.slice().sort((a,b)=>value(a)-value(b));
 const candidates=[];
 for(let i=0;i<min(order.length,4*cap)&&candidates.length<cap;i++){
  for(const a of [order[i],focus[i]]){
   const key=signature(a);if(known.has(key))continue;
   known.add(key);candidates.push(a);if(candidates.length>=cap)break
  }
 }
 // Return intervals around turns less than 35 metres apart, extra hairpins
 // and missing landmarks. Locations are distances on the actual walk.
 function defects(a){
  const s=a.path,ls=lengths(s),simple=rdp(s,min(10,max(3,(Q.autoLength?a.len:L)*.0009)));
  const bad=[];let last=-Infinity,k=0;
  for(let i=1;i<simple.length-1;i++){
   const u=simple[i-1],v=simple[i],w=simple[i+1];
   const t=angle(Math.atan2(v[1]-u[1],v[0]-u[0]),Math.atan2(w[1]-v[1],w[0]-v[0]));
   if(t<=.7854)continue;
   k=s.indexOf(v,k+1);if(k<0)continue;
   const d=ls[k],gap=d-last;
   if(gap<35)bad.push({d:(d+last)*.5,priority:1.55-gap/70});
   if(t>2.18)bad.push({d,priority:1.1+t*.15});
   last=d
  }
  for(const g of a.features?.parts||[])if(g.level===3)for(const h of g.anchors){
   if(h.pos<.018)continue;
   let d=0,z=Infinity;
   for(let j=1;j<s.length;j++){
    const [p,r]=project(s[j-1],s[j],h.at),b=sq(p,h.at);
    if(b<z){z=b;d=ls[j-1]+r*(ls[j]-ls[j-1])}
   }
   bad.push({d,target:h.at,radius:.72*sqrt(z),priority:min(1.95,19*h.pos+5*h.curve)})
  }
  const picked=[];
  for(const b of bad.sort((x,y)=>y.priority-x.priority)){
   if(picked.every(q=>abs(q.d-b.d)>max(18,a.len*.014)))picked.push(b);
   if(picked.length>=4)break
  }
  return picked
 }
 function reconnect(a,b,wide){
  const {es,len}=a,n=es.length,prefix=[0],idx=new Map();
  for(let j=0;j<n;j++){prefix.push(prefix[j]+es[j].L);idx.set(es[j].a,j)}
  idx.set(es[n-1].b,n);
  const reach=max(52,len*(wide?.044:.021),b.radius?1.65*b.radius:0);
  let i=0,j=n;
  while(i<n-1&&prefix[i+1]<b.d-reach)i++;
  while(j>i+1&&prefix[j-1]>b.d+reach)j--;
  // Do not move or skip a mandatory stop.
  const via=idx.get(W);
  if(via>i&&via<j){if(b.d>=prefix[via])i=via;else j=via}
  const start=es[i].a,end=es[j-1].b;
  if(start===end||j<=i)return;
  const old=prefix[j]-prefix[i],rest=len-old,limit=min(hi-rest+1e-6,old+min(.06*len,old*.75+40));
  const tag=start+':'+end+':'+(b.target?b.target.map(round).join(','):'smooth')+':'+es.slice(i,j).map(e=>e.uid).join(',');
  if(tested.has(tag))return;tested.add(tag);
  const before=es[i-1],after=es[j],oldIds=new Set(es.slice(i,j).map(e=>e.uid));
  const queue=[],seen=new Set(),costTurn=max(10,min(95,len*.008)),band=max(8,len*.009);
  const guide=rdp(a.p,max(2,len*.0016)),cache=new Map();
  function penalty(e){
   if(cache.has(e.uid))return cache.get(e.uid);
   const p=e.samp;let s=0;
   for(let k=1;k<p.length;k++){
    const x=(p[k-1][0]+p[k][0])/2,y=(p[k-1][1]+p[k][1])/2;
    let d=Infinity;
    for(let j=1;j<guide.length;j++){
     const [a,b]=guide[j-1],dx=guide[j][0]-a,dy=guide[j][1]-b;
     const r=max(0,min(1,((x-a)*dx+(y-b)*dy)/(dx*dx+dy*dy||1)));
     d=min(d,(a+dx*r-x)**2+(b+dy*r-y)**2)
    }
    s+=min(7,d/(band*band))*e.dl
   }
   const v=s*(b.target?.77:.26)+(oldIds.has(e.uid)?.16*e.L:0);
   cache.set(e.uid,v);return v
  }
  push(queue,{u:start,met:!b.target,g:0,f:0,len:0,since:Infinity});
  let steps=0;
  while(queue.length&&steps++<230){
   const z=pop(queue);
   if(z.u===end){
    if(!z.met||rest+z.len<lo-1e-6)continue;
    const sub=unwind(z);
    if(sub.length===j-i&&sub.every((e,k)=>e===es[i+k]))continue;
    const walk=es.slice(0,i).concat(sub,es.slice(j));
    const nodes=new Set([walk[0].a]),edges=new Set();
    for(let k=0;k<walk.length;k++){
     const e=walk[k];
     if((k&&walk[k-1].b!==e.a)||edges.has(e.uid)||(nodes.has(e.b)&&!(k===walk.length-1&&e.b===walk[0].a)))return;
     nodes.add(e.b);edges.add(e.uid)
    }
    if(W!=null&&!nodes.has(W))return;
    const key=walk.map(e=>e.uid).join('/');if(known.has(key))return;
    known.add(key);
    return rankCandidate({...a,es:walk,len:rest+z.len},Q)
   }
   // The cost at a junction also depends on the incoming road and on
   // whether the target feature has already been reached.
   const state=(z.e?z.e.uid:0)*4+(z.e&&z.e.a>z.e.b?2:0)+(z.met?1:0);
   if(seen.has(state))continue;seen.add(state);
   for(const e of adj[z.u]){
    const v=e.b,k=idx.get(v);
    if(!e.enable||v===start||v!==end&&k!=null&&(k<=i||k>=j)||e===z.e?.rev)continue;
    const len=z.len+e.L,h=dist(pos[v],pos[end]);if(len+h>limit)continue;
    let loop=false;for(let q=z.prev;q;q=q.prev)if(q.u===v){loop=true;break}
    if(loop)continue;
    const prev=z.e||before,turn=prev?angle(prev.last,e.first):0,exit=v===end&&after?angle(e.last,after.first):0;
    if(turn>2.91||exit>2.91)continue;
    let met=z.met;
    if(!met)for(let l=1;l<e.p.length;l++){
     if(sq(project(e.p[l-1],e.p[l],b.target)[0],b.target)<=b.radius**2){met=true;break}
    }
    if(v===end&&!met)continue;
    const since=(turn>.7854?0:z.since)+e.L;
    const turns=(turn>.7854?1:0)+(exit>.7854?1:0)+
      (!b.target&&max(turn,exit)>2.18?3:0)+(turn>.7854&&z.since<35?3:0)+(exit>.7854&&since<35?3:0);
    const g=z.g+e.L+penalty(e)+costTurn*turns*(b.target?.3:1);
    const heuristic=met?h:max(h,dist(pos[v],b.target)+dist(b.target,pos[end])-2*b.radius);
    push(queue,{u:v,e,len,met,g,f:g+heuristic,since,prev:z})
   }
  }
 }
 for(const source of candidates){
  let a=source;
  for(let round=0;round<3;round++){
   const issues=defects(a);let best=a;
   for(const b of issues){
    const t=reconnect(a,b,false)||reconnect(a,b,true);
    if(!t||t.crosses>a.crosses||t.pinch>max(1,a.pinch))continue;
    if(value(t)<value(best)||(edgeFit(t,Q)&&!edgeFit(best,Q)))best=t;
   }
   if(a===best)break;
   made.push(best);a=best
  }
 }
 return made
}

// Search-only neighbourhood moves. The normal qualification checks still run
// on every returned route. Neither the guide nor user-selected points move.
function blockVariants(G,Q,pool,target){
 if(!pool.length||!target?.length)return [];
 const L=1000*Q.km,tol=Q.tol??.05,id=Q.id,broad=!!Q.broadMode;
 const art=id<=100,detail=art&&![28,61,62,89].includes(id);
 const limits=broad?[.057,.094,Infinity,.092]:
  [art?.039:.049,detail?.038:id===28?.045:.072,detail?.425:id===62?.43:id===28?.48:Infinity,
   detail?.058:!art?.09:id===61?.079:id===62?.069:.064];
 const legal=len=>Q.autoLength||abs(len/L-1)<=tol+1e-10;
 const penalty=x=>{const t=max(0,x-.99999);return t*(t+.2)};
 // Use an inexpensive lower bound before the full shape distance, especially
 // for the star, whose reference has many orientations.
 function coarse(a){
  const f=a.features;
  const sharp=max(0,a.sharp-(f?.expectedTurns||0)-(a.rep?.uturns||0));
  let loss=penalty(a.p95/limits[0])+penalty(a.miss/limits[1])+penalty(a.peak/limits[2])+
   penalty(a.spur/.55)+penalty(a.pinch/1.1)+penalty(a.crosses*2);
  if(!Q.autoLength)loss+=penalty(abs(a.len/L-1)/tol);
  if(broad)loss+=penalty(a.short/(max(4,min(10,ceil(a.turns*.23)))+.1))+penalty((f?.error||0)/.056);
  else{
   if(detail||id===62)loss+=penalty(a.short/2.1);
   if(detail)loss+=penalty(sharp*2)
  }
  if(f)for(const g of f.parts)if(g.level===3)loss+=penalty(g.error/(broad?.087:.085));
  return loss
 }
 function lossOf(a,lo){
  const x=norm(resample(a.path,Q.models?120:60).slice(0,-1));
  return lo+penalty(shapeError(x,id,target)/limits[3])
 }
 const seeds=[];
 for(const a of pool){
  if(!a.es?.length||a.referenceOnly||!a.path||!a.p||!legal(a.len)||a.rep?.meters||a.rep?.contacts)continue;
  if(!Q.freeMode&&(a.es[0].a!==G.S||a.es.at(-1).b!==G.T))continue;
  if(Q.freeMode&&Q.cityBoundary&&!insideCity(G.ll(G.pos[a.es[0].a]),Q.cityBoundary))continue;
  const lo=coarse(a);
  if(lo<(Q.autoLength?.36:.7))seeds.push({a,lo})
 }
 seeds.sort((a,b)=>a.lo-b.lo||a.a.cost-b.a.cost);
 let best=Infinity,base;
 for(const {a,lo} of seeds.slice(0,24)){
  if(lo>=best)break;
  const value=lossOf(a,lo);
  if(value<best){best=value;base=a}
 }
 if(!base||best===0||best>(Q.autoLength?.47:.85))return [];
 const budget=Q.budget||240,cap=Q.autoLength?min(280,max(92,budget*2)):budget<180?280:budget<500?540:budget<1000?960:1500;
 const seen=new Set(),out=[];
 let tested=0,expanded=0;
 for(let pass=0;pass<6&&tested<cap&&best>0;pass++){
  const a=base,walk=a.es,n=walk.length,used=new Set(walk.map(e=>e.a));
  used.add(walk[n-1].b);
  const old=best;
  // Replace 2–6 consecutive edges by a simple 2–4 edge path. The new
  // interior is disjoint from the entire original trace, including endpoints.
  scan:for(let i=0;i<n-1;i++){
   const dest=new Map();
   for(let j=i+1;j<min(i+6,n);j++){
    if(walk[j].a===G.W)break;
    dest.set(walk[j].b,j)
   }
   if(!dest.size)continue;
   for(const first of G.adj[walk[i].a]){
    if(!first.enable||used.has(first.b))continue;
    const queue=[[first]];
    for(let k=0;k<queue.length;k++){
     const branch=queue[k],last=branch.at(-1);
     if(++expanded>cap*65)break scan;
     for(const e of G.adj[last.b]){
      if(!e.enable||branch.some(g=>g.a===e.b))continue;
      if(!dest.has(e.b)){
       if(branch.length<3&&!used.has(e.b))queue.push([...branch,e]);
       continue
      }
      const j=dest.get(e.b),es=[...walk.slice(0,i),...branch,e,...walk.slice(j+1)];
      const len=es.reduce((z,g)=>z+g.L,0);
      if(!legal(len))continue;
      const key=es.map(g=>g.uid).join('/');
      if(seen.has(key))continue;
      seen.add(key);
      const b=rankCandidate({...a,es,len},Q),lo=coarse(b);
      if(lo<best){
       const value=lossOf(b,lo);
       if(value+1e-12<best){best=value;base=b}
      }
      if(++tested>=cap||best===0)break scan
     }
    }
   }
  }
  if(best>=old)break;
  out.unshift(base)
 }
 return out
}

// ICP minimizes the mean error, which can still leave one tip or a group of
// points displaced. Fit a single similarity transform to the worst residuals.
// Do not change the path, its sampling phase, or any of the acceptance tests.
function balanceGuide(a,Q){
 const m=a.placement,p=a.p,line=a.path,L=Q.autoLength?a.len:Q.km*1000;
 const w=Q.broadMode?.057:Q.id<=100?.039:.049;
 const corner=Q.broadMode?.094:Q.id===28?.045:Q.id<=100&&![61,62,89].includes(Q.id)?.038:.072;
 const bend=Q.broadMode||Q.id>100||[61,89].includes(Q.id)?Infinity:Q.id===28?.48:Q.id===62?.43:.425;
 const sample=resample(line,N),box=boundsOf(p),side=box.size;
 const cues=rdp(p,.012*side).map(v=>p.indexOf(v)),tips=[];
 for(let i=0;i<N&&bend<Infinity;i++){
  const l=p[(i+N-4)%N],v=p[i],r=p[(i+4)%N];
  if(sq(l,r)>sq(l,v)+sq(v,r)*1.55)continue;
  const h=dist(v,project(l,r,v)[0]);if(h>=L*.0095)tips.push([i,h])
 }
 const [ox,oy]=Q.freeMode?[p.reduce((s,z)=>s+z[0],0)/p.length,p.reduce((s,z)=>s+z[1],0)/p.length]:p[0];
 const ds=new Float64Array(p.length),points=p.map(()=>[0,0]);
 function nearest([x,y]){
  let best=Infinity;
  for(let i=1;i<line.length;i++){
   const u=line[i-1],v=line[i],dx=v[0]-u[0],dy=v[1]-u[1],X=x-u[0],Y=y-u[1];
   const r=max(0,min(1,(X*dx+Y*dy)/(dx*dx+dy*dy||1)));
   best=min(best,(X-r*dx)**2+(Y-r*dy)**2)
  }
  return sqrt(best)
 }
 function loss([c,s,tx,ty]){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity,mean=0;
  for(let i=0;i<p.length;i++){
   const u=p[i][0]-ox,v=p[i][1]-oy,x=ox+c*u-s*v+tx*side,y=oy+s*u+c*v+ty*side;
   points[i][0]=x;points[i][1]=y;
   left=min(left,x);right=max(right,x);top=min(top,y);bottom=max(bottom,y);
   let h=Infinity;
   for(let j=0;j<=N;j++)h=min(h,(sample[j][0]-x)**2+(sample[j][1]-y)**2);
   ds[i]=h;mean+=h
  }
  ds.sort();
  const size=max(right-left,bottom-top),ratio=hypot(c,s);
  const a=sqrt(ds[floor(.95*N)])/(size*w);
  let b=0,d=0;
  for(const k of cues)b=max(b,nearest(points[k])/(size*corner));
  for(const [k,h] of tips)if(h*ratio>=L*.01)d=max(d,nearest(points[k])/(ratio*h*bend));
  return max(a,b,d)+.12*(a+b+d)+.18*sqrt(mean/p.length)/(size*w)
 }
 let z=[1,0,0,0],best=loss(z);
 for(const step of [.022,.013,.008,.004,.002,.001]){
  for(let j=0;j<(Q.freeMode?4:2);j++){
   let at=z;
   for(const dir of [-1,1]){
    const q=z.slice();q[j]+=step*dir*(j>=2?.46:1);
    const val=loss(q);if(val<best){at=q;best=val}
   }
   z=at
  }
 }
 const [c,s,x,y]=z;
 const fit=([u,v])=>[ox+(u-ox)*c-(v-oy)*s+x*side,oy+(u-ox)*s+(v-oy)*c+y*side];
 const [tx,ty]=fit([m.tx,m.ty]),rotation=m.rotation+Math.atan2(s,c),scale=m.scale*hypot(c,s);
 const placement={...m,tx,ty,c:c*m.c-s*m.s,s:s*m.c+c*m.s,rotation,scale};
 return rankCandidate({...a,p:p.map(fit),rotation,placement,method:'balanced'},Q)
}

// Allocate the next generation to distinct walks close to clearing ALL checks.
// This score only decides where to search. Every child is evaluated normally.
function polish(G,Q,pool,dt,dw,evaluate,passed,eligible,target){
 const L=1000*Q.km,closed=G.S===G.T,art=Q.id<101,detail=art&&![28,61,62,89].includes(Q.id);
 const spatial=a=>a.es.map(e=>e.uid).join('/');
 const fit=a=>{
  const over=max(0,a.sharp-(a.rep?.uturns||0)-(a.features?.expectedTurns||0));
  const short=Q.broadMode?max(0,a.short-4):(detail||Q.id===62?max(0,a.short-2):0);
  return a.cost+4*a.features.error+max(0,a.p95-(Q.broadMode?.057:art?.039:.049))*12+
    max(0,a.miss-(Q.broadMode?.094:detail?.038:Q.id===28?.045:.072))*7+
    .33*max(0,a.spur-.5)+.1*max(0,a.pinch-1)+.10*short+.10*(detail&&!Q.broadMode?over:0)+
    (!Q.broadMode&&(detail||Q.id===62||Q.id===28)?.31*max(0,a.peak-.40):0)+
    (Q.autoLength?0:1.9*max(0,abs(a.len/L-1)-Q.tol))
 };
 const order=a=>a.sort((x,y)=>fit(x)-fit(y)),seen=new Set(pool.map(spatial)),startCount=seen.size;
 let trials=0;
 function improve(xs,how){
  if(!xs.length)return;
  if(closed)refineFree(xs,Q);
  for(const a of xs)a.method=how;
  order(xs);
  evaluate([...new Set([...xs.slice(0,Q.autoLength?8:22),...xs.filter(a=>edgeFit(a,Q))])]);
  pool.push(...xs)
 }
 if(!Q.freeMode&&closed){
  const copy=pool.slice(),old=new Set(copy);
  refineFree(copy,Q);
  const added=copy.filter(x=>!old.has(x));
  for(const a of added)a.method='anchor';
  evaluate(added);pool.push(...added)
 }
 function balance(){
  if(!closed||passed()||!eligible.size)return;
  const seeds=order([...eligible]).slice(0,Q.autoLength?5:12);
  eligible.clear();
  for(const a of seeds){
   if(a.placement.count!==N)continue;
   const b=balanceGuide(a,Q);
   if(edgeFit(b,Q)||fit(b)<fit(a))evaluate([b]);
   if(passed())break
  }
  eligible.clear()
 }
 balance();
 const limit=Q.autoLength?min(165,max(24,round(Q.budget*.78))):min(560,max(64,round(Q.budget*.52)));
 for(let gen=0;gen<2&&!passed()&&pool.length;gen++){
  const parents=[],used=new Set();
  for(const a of order(pool)){
   const key=spatial(a);
   if(used.has(key))continue;
   used.add(key);parents.push(a);
   if(parents.length>=min(16,ceil(limit/10)))break
  }
  const born=[],end=ceil(limit*(gen+1)*.5);
  for(let i=0;trials<end&&i<parents.length*18;i++){
   const a=parents[i%parents.length],base=a.placement,step=floor(i/parents.length);
   let start=base.start,at=a.es[0].a;
   if(Q.freeMode&&step>0){
    // Use a different road junction as the anchor, matching the nearest
    // point of the same guide. The old route is never spliced off the map.
    const u=a.es[floor(((step*.61803398875+gen*.353)%1)*a.es.length)].a;
    let err=(.013*L)**2;
    if(!Q.cityBoundary||insideCity(G.ll(G.pos[u]),Q.cityBoundary))for(let k=0;k<N;k++){
     const d=sq(toWorld(base,base.unit[k]),G.pos[u]);if(d<err){err=d;start=k;at=u}
    }
   }
   if(Q.freeMode)G.S=G.T=at;
   const f=(i+1+gen*137+(Q.round||0)*193);
   const phi=step===0?0:(((f*.41421356)%1)-.5)*(gen?.088:.16);
   let factor=step===0?1:1+(((f*.75487766)%1)-.5)*(gen?.07:.135);
   if(!Q.autoLength)factor*=max(.91,min(1.09,(L/a.len)**.74));
   const c=factor*(base.c*cos(phi)-base.s*sin(phi)),s=factor*(base.c*sin(phi)+base.s*cos(phi));
   const rotation=Math.atan2(s*base.flip,c*base.flip);
   const [x,y]=base.unit[start],[X,Y]=G.pos[at],reverse=closed&&base.count===N&&(step%3===0?!base.reverse:!!base.reverse);
   let m={...base,rotation,at,start,reverse,c,s,scale:base.scale*factor,
    tx:X-c*x+s*y*base.flip,ty:Y-s*x-c*y*base.flip,focus:step%3!==2,precise:(step+gen)%3!==2};
   for(let j=0;j<2&&trials<end;j++){
    trials++;
    const b=connect(G,Q,m,dt,dw,(step+gen)%2===0);
    if(!b)break;
    if(!Q.autoLength&&abs(b.len/L-1)>Q.tol){
     if(!closed||abs(b.len/L-1)>.25)break;
     m=tuned(m,G,max(.87,min(1.13,L/b.len)));continue
    }
    const key=spatial(b);if(seen.has(key))break;
    if(Q.allowRepeat){b.rep=overlap(b.es,b.len);if(!b.rep)break}
    seen.add(key);
    born.push(rankCandidate({...b,rotation,mirrored:m.flip<0},Q));break
   }
  }
  improve(born,'local');balance()
 }
 if(!passed()&&!Q.allowRepeat){
  const patched=repairWalks(G,Q,order(pool)).filter(a=>{const key=spatial(a);if(seen.has(key))return false;seen.add(key);return true});
  improve(patched,'repair');balance()
 }
 if(!passed()&&!Q.allowRepeat&&!Q.broadMode&&Q.budget>=75){
  const blocks=blockVariants(G,Q,pool,target);
  for(const a of blocks)seen.add(spatial(a));
  improve(blocks,'block');balance()
 }
 return {trials,count:seen.size-startCount}
}

function oneScale(edges,shapes,req,progress){
 const Q={budget:240,width:12,tol:.05,snapMax:35,...req};
 if(!Number.isFinite(Q.km)||!Q.autoLength&&(Q.km<.3||Q.km>60)||!(Q.tol>=.01&&Q.tol<=.15))throw Error('请检查公里数和容差。');
 if(Q.freeMode){
  if(Q.via||Q.end)throw Error('自由搜索仅支持不指定点位的环线。');
  const box=networkBox(edges);
  if(max(box.w,box.h)>110000)throw Error('自由搜索请使用跨度不超过 110 km 的局部路网，以控制投影误差。');
  Q.start=box.center;
 }
 const L=Q.km*1000,points=[Q.start,Q.end||Q.start];if(Q.via)points.push(Q.via);
 for(let a of points)if(!a||a.length!==2||!a.every(Number.isFinite)||abs(a[0])>85||abs(a[1])>180)throw Error('请输入正确的纬度和经度。');
 const G=graph(edges,points,Q.snapMax,Q.allowRepeat?L*.055:false,Q.freeMode,Q.freeMode?L*.049:0);
 let {S,T,W}=G;
 const ds=Q.freeMode?new Float64Array(G.pos.length):lower(G,S),dt=S===T?ds:lower(G,T),dw=W!=null?lower(G,W):null;
 const lowerBound=Q.freeMode?0:W==null?dt[S]:dt[W]+ds[W],hi=Q.autoLength?Infinity:L*(1+Q.tol);
 if(!Number.isFinite(lowerBound))throw Error('这些点在当前路网中不连通。请检查边界或改点。');
 const overBudget=lowerBound>hi;
 if(!Q.freeMode&&!Q.allowRepeat&&S===T&&G.adj[S].length<2){
  throw Object.assign(Error('该位置没有可以不原路返回的环线。'),{code:'REQUIRES_RETRACE'});
 }
 const sets=templates(shapes),standard=sets[Q.id];if(!standard)throw Error('未找到指定形状。');
 const forms=Q.broadMode?familyForms(Q.id,standard[0],Q.phase):null;
 if(forms&&!Q.autoLength&&Q.budget>=250)for(const j of [1,2])forms.push(...familyForms(Q.id,standard[0],j).slice(0,-1));
 const variants=forms?forms.map(a=>a.pts):standard;
 Q.models=forms?forms.map((a,i)=>({...semanticModel(Q.id,[a.pts],{id:Q.id,parts:a.parts})[0],variant:i})):Q.featureMode?semanticModel(Q.id,variants):null;
 const resolution=Q.models?120:60;
 if(!overBudget)prepare(G,L,ds,dt,hi);
 const seeds=overBudget?[]:Q.freeMode?freePoses(G,Q,variants,L):placements(variants,G,Q,raster(G,L,ds,dt,hi)),pool=new Map(),nearby=new Map();
 for(let i=0;i<seeds.length;i++){
  const candidates=[];
  if(Q.freeMode)G.S=G.T=S=T=seeds[i].at;
  let m;
  for(const smooth of [true,false]){
   // Dense networks fill the pool quickly; the second style then adds little.
   if(!smooth&&Q.freeMode&&Q.models&&!Q.allowRepeat&&pool.size>=120)break;
   m=seeds[i];
  for(let iter=0;iter<3;iter++){
   const a=connect(G,Q,m,dt,dw,smooth);if(!a)break;
   if(Q.autoLength||abs(a.len/L-1)<=Q.tol){candidates.push(a);break}
   // Save off-distance walks only as a last resort. Do not mix them into
   // the accepted search or let them displace a length-compliant candidate.
   if((!pool.size||Q.models&&abs(a.len/L-1)<.145&&nearby.size<150)&&a.len>.1*L){
    const key=a.es.map(e=>e.uid).join('/');
    if(!nearby.has(key)){
     const rep=Q.allowRepeat?overlap(a.es,a.len):null;
     if(!Q.allowRepeat||rep)nearby.set(key,{...a,rep,rotation:m.rotation,mirrored:m.flip<0});
    }
   }
   if(S!==T||a.len<L*.53||m.scale*L/a.len>1.17)break;
   m=tuned(m,G,max(.81,min(1.23,L/a.len)));
  }
  }
  if(!Q.autoLength&&!Q.allowRepeat&&i<min(12,Q.budget/5)&&!candidates.length)candidates.push(...search(G,Q,seeds[i],dt,dw));
  for(let a of candidates){
   if(!a.placement&&Q.models)a.placement=seeds[i];
   a.rotation=m.rotation;a.mirrored=m.flip<0;
   if(Q.allowRepeat){
    a.rep=overlap(a.es,a.len);
    if(!a.rep)continue;
   }
   const k=a.es.map(e=>Q.allowRepeat||Q.models||Q.freeMode?e.uid:e.b).join('/');
   if(!pool.has(k)||pool.get(k).c>a.c)pool.set(k,a)
  }
  if(i%12===0)progress(i,seeds.length,pool.size)
 }
 let raw=Array.from(pool.values());
 if(!raw.length){
  raw=Array.from(nearby.values()).sort((a,b)=>abs(a.len-L)-abs(b.len-L)).slice(0,100);
  if((!raw.length||abs(raw[0].len/L-1)>.25)&&(!Q.freeMode||G.backup!=null)){
   if(Q.freeMode)G.S=G.T=S=T=G.backup;
   const lowerS=Q.freeMode?lower(G,S):ds;
   for(const es of fallbackWalks(G,Q,lowerS,Q.freeMode?lowerS:dt,dw)){
    const a=referenceFor(es,variants);
    if(Q.allowRepeat)a.rep=overlap(es,a.len);
    raw.push(a)
   }
  }
 }
 const ranked=raw.map(a=>rankCandidate(a,Q)).sort((a,b)=>a.cost-b.cost);
 if(Q.freeMode&&Q.models)refineFree(ranked,Q);
 const bank=buildBank(sets,resolution,Q.broadMode);
 const target=bank.find(([id])=>id===Q.id)[1],contours=new Map();
 const rivals=Q.broadMode?bank.filter(([id])=>profiles[Q.id-1].confuse.includes(id)):null;

 const valid=[],tryout=[],eligible=new Set();
 const finalCost=a=>a.cost+4.0*(a.features?.error||0);
 const extra=Q.models?ranked.filter(a=>edgeFit(a,Q)).slice(0,36):[];
 const shortlist=Q.models?[...new Set([...ranked.slice(0,40),...ranked.slice().sort((a,b)=>finalCost(a)-finalCost(b)).slice(0,36),...extra])]:ranked.slice(0,40);
 function evaluate(list){for(const a of list){
  if(!Q.models&&valid.length>=6&&valid.length+tryout.length>=18)break;
  const contour=norm(resample(a.path,resolution).slice(0,-1));
  const d=shapeError(contour,Q.id,target);
  const art=Q.id<101;
  // Ambiguous species often keep the body but lose the head, snout or fins.
  const detailed=art&&![28,61,62,89].includes(Q.id);
  const sharpExtra=max(0,a.sharp-(a.rep?.uturns||0)-(a.features?.expectedTurns||0));
  const cuesOK=(!detailed||a.peak<.425&&a.miss<.038&&d<.058&&(!Q.models?a.short<=2&&sharpExtra===0:true))&&
    (Q.id!==28||a.peak<.48&&a.miss<.045)&&(Q.id!==62||a.peak<.43&&d<.069&&(Q.models||a.short<=2));
  const fish=Q.id===28?fishCue(a.path,a.rotation):1;
  const issues=[];
  const deviation=Q.autoLength?0:abs(a.len/L-1);
  if(deviation>Q.tol+1e-9)issues.push(overBudget?
   '指定点之间的最短距离至少为 '+(lowerBound/1000).toFixed(2)+' km，超过里程上限':
   '里程'+(a.len>L?'超出目标':'短于目标')+(100*deviation).toFixed(1)+'%，超过容差');
  if(a.referenceOnly)issues.push(Q.freeMode?'仅找到参考环线，未匹配目标轮廓':'仅找到连接指定点的参考路线，未匹配目标轮廓');
  const checks=forms&&a.placement?assessRelations(a.path,a.placement,forms[a.variant],Q.id,a.variant<4?a.variant:(a.variant-4)%3):null;
  if(forms){
   if(checks&&checks[0].ratio<.46)issues.push('特征不明显（'+checks[0].label+'）');
   if(a.short>max(4,min(10,ceil(a.turns*.23))))issues.push('短距离连续转弯过于密集');
   if(a.features&&separation(a.features)<=.27)issues.push('两个核心特征挤在一起或次序颠倒');
   if(!a.features||a.features.error>.056||a.features.parts.some(g=>g.level===3&&g.error>.087))issues.push('核心部位偏差较大'+(a.features?'（'+a.features.weakest+'）':''));
   if(a.p95>=.057||a.miss>=.094||fish<=.235)issues.push('关键轮廓特征不够清楚');
   if(d>.092)issues.push('整体轮廓与该类差别较大');
   if(!issues.length){
    const runner=rivals.map(([id,vs])=>({id,d:shapeError(contour,id,vs)})).sort((a,b)=>a.d-b.d)[0];
    if(runner&&runner.d+.006<d)issues.push('轮廓更接近「'+profiles[runner.id-1].zh+'」');
   }
  }else{
  if(!cuesOK||fish<=.235)issues.push('关键轮廓特征不够清楚');
  if(Q.models&&(detailed||Q.id===62)&&a.short>2)issues.push('短距离内连续转弯较多');
  if(Q.models&&detailed&&sharpExtra>0)issues.push('有 '+sharpExtra+' 处额外急转');
  if(a.features&&a.features.parts.some(g=>g.level===3&&g.error>.085))issues.push('核心部位偏差较大（'+a.features.weakest+'）');
  if(a.spur>=.55||a.pinch>1||a.crosses)issues.push('局部折返、交叉或线条挤得过近');
  if(d>=(art?(Q.id===61||Q.id===62?.079:.064):.09)||a.p95>=(art?.039:.049)||a.miss>=.072)issues.push('轨迹与模板的偏差较大');
  }
  if(forms&&(a.spur>=.55||a.pinch>1||a.crosses))issues.push('局部折返、交叉或线条挤得过近');
  const ok=issues.length===0;
  if(!ok&&a.placement&&!a.referenceOnly&&!a.crosses&&a.pinch<=1&&a.spur<.55&&deviation<=Q.tol+1e-9&&
    d<(forms?.092:detailed?.058:Q.id===62?.069:Q.id===61?.079:art?.064:.09)&&
    (forms||!detailed&&Q.id!==62||a.short<=2)&&a.p95<(forms?.086:art?.065:.078))eligible.add(a);
  const loss=checks?checks.reduce((s,t)=>s+min(1.3,abs(1-t.ratio))**2,0)/checks.length:0;
  const value=finalCost(a)+(forms ? .48*loss+.61*a.spur+.016*a.short+.12*max(0,.78-separation(a.features))+2.6*d+.32*max(0,.84-(checks?.[0].ratio??0)) : 0)+(Q.id===28?.14*(.7-fish):0)+1.85*d;
  if(Q.freeMode)S=T=a.es[0].a;
  if(Q.freeMode&&Q.cityBoundary&&!insideCity(G.ll(G.pos[S]),Q.cityBoundary))continue;
  if(a.es.at(-1).b!==T||a.es[0].a!==S||a.es.some((e,i)=>i&&e.a!==a.es[i-1].b)||W!=null&&W!==S&&!a.es.some(e=>e.b===W)||ok&&!Q.autoLength&&abs(a.len-L)>Q.tol*L+1e-5)throw Error('路径核验失败');
  const visit=new Set([S]);
  for(let i=0;i<a.es.length;i++){
   let node=a.es[i].b;
   if(!Q.allowRepeat&&visit.has(node)&&!(node===S&&i===a.es.length-1))throw Error('路线包含重复节点');
   visit.add(node);
  }
  const repeatPaths=a.rep?a.rep.runs.map(run=>coords(run).map(G.ll)):[];
  const previewCost=value+.9*max(0,deviation-Q.tol)+.04*issues.length;
  const obj={qualified:ok,issues,method:a.method||"initial",...(a.features?{features:a.features}:{}),previewCost,mirrored:!!a.mirrored,referenceOnly:!!a.referenceOnly,repeatM:a.rep?.meters||0,repeatRatio:a.rep?.ratio||0,repeatPaths,fishCue:Q.id===28?fish:undefined,keyError:a.miss,rotation:a.rotation,score:value,km:a.len/1000,turns:a.turns,short:a.short,sharp:a.sharp,d,p95:a.p95,spur:a.spur,peak:a.peak,pinch:a.pinch,variant:a.variant,path:a.path.map(G.ll),guide:a.p.map(G.ll),ways:a.es.flatMap(e=>e.ids),used:a.es.map(e=>Q.allowRepeat||Q.models||Q.freeMode?e.uid:[min(e.a,e.b),max(e.a,e.b)].join('_'))};
  if(forms){
   obj.checks=checks;obj.form=forms[a.variant].name;obj.separation=separation(a.features);
   if(a.short>3)obj.caution='有 '+a.short+' 次转弯与上次相距不足 35 米，跟随轨迹时请留意路口。'
  }
  if(Q.freeMode){
   obj.origin=obj.path[0];
   if(obj.features)obj.features={...obj.features,parts:obj.features.parts.map(g=>({...g,anchors:g.anchors.map(h=>({...h}))}))};
   if(obj.features){
    const R=frame(obj.origin);
    for(const g of obj.features.parts)for(const h of g.anchors){
     h.at=R.xy(G.ll(h.at));h.nearest=R.xy(G.ll(h.nearest))
    }
   }
  }
  contours.set(obj,contour);
  (ok?valid:tryout).push(obj)
 }
 }
 evaluate(shortlist);
 let improvement={count:0,trials:0};
 if(Q.models&&!valid.length&&!overBudget&&!Q.enough){
  const parents=ranked.filter(a=>a.placement&&a.features&&!a.referenceOnly);
  if(pool.size&&!Q.autoLength)for(const a of [...nearby.values()].sort((x,y)=>abs(x.len-L)-abs(y.len-L)).slice(0,26)){
   if(a.placement)parents.push(rankCandidate(a,Q))
  }
  if(parents.length)progress(seeds.length,max(1,seeds.length),pool.size,'polish');
  improvement=polish(G,Q,parents,dt,dw,evaluate,()=>valid.length>0,eligible,target)
 }
 valid.sort((a,b)=>a.score-b.score);tryout.sort((a,b)=>a.score-b.score);
 const routes=[];for(let r of valid){
  const u=new Set(r.used);
  if(routes.every(q=>q.used.filter(k=>u.has(k)).length<.78*min(q.used.length,u.size)))routes.push(r);
  if(routes.length===3)break;
 }
 const previews=distinctPreviews(tryout,routes,Q);
 const trial=Q.debug?tryout.slice(0,3):[];
 for(const r of new Set([...routes,...previews,...trial])){
  if(Q.autoLength)r.contour=contours.get(r);
  else describeMatch(r,contours.get(r),Q.id,bank);
 }
 const reason=routes.length?'':previews.length?previews[0].issues.join('。'):
  Q.freeMode?'这次搜索没有找到完整环线。':Q.allowRepeat?'在允许重走 25% 的范围内，没有找到连接指定点的完整路线。':'未找到不重走并连接指定点的完整路线。';
 const result={routes,previews,snapped:G.snapped,count:pool.size+improvement.count,tried:seeds.length+improvement.trials,reason,...(Q.debug?{trial}:{})};
 return Q.freeMode?setOrigin(result):result
}
function exportTrack(route,id,type){
 const name='Trail '+Number(id)+' - '+route.km.toFixed(2)+' km';
 const source='© OpenStreetMap contributors | https://www.openstreetmap.org/copyright | ODbL 1.0';
 if(type==='gpx'){
  return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Trail Planner" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>'+name+'</name><desc>'+source+'</desc></metadata>\n<trk><name>'+name+'</name><trkseg>\n'+route.path.map(([lat,lon])=>'<trkpt lat="'+lat.toFixed(8)+'" lon="'+lon.toFixed(8)+'"/>').join('\n')+'\n</trkseg></trk></gpx>';
 }
 if(type==='geojson')return JSON.stringify({type:'Feature',properties:{name,source,km:route.km,turns:route.turns},geometry:{type:'LineString',coordinates:route.path.map(([lat,lon])=>[lon,lat])}});
 throw Error('未知格式');
}

return {exportTrack,solve,distinctPreviews,graph,frame,osm,templates,lower,foot,profiles,studyShape,semanticModel,assessParts,insideCity,cityWindows,families,familyForms,separation,relations,assessRelations};
})();
if(typeof module!=='undefined')module.exports=Trail;

