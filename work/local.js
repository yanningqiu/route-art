/* Each endpoint is a local index for one OSM node. The first occurrence
   carries E7 latitude and longitude. Distinct co-located nodes stay distinct. */
const CityRoads=(()=>{
 function decode(item){
  const raw=atob(item.bin),ll=new Int32Array(item.nodes*2),pairs=new Uint32Array(item.n*3);
  let p=0,used=0,prev=0,y=0,x=0,way=0;
  function get(){
   let n=0,f=1,c;
   do{c=raw.charCodeAt(p++);n+=f*(c&127);f*=128}while(c>=128);
   return n%2?-(n+1)/2:n/2;
  }
  for(let i=0;i<item.n;i++){
   for(let j=0;j<2;j++){
    const a=prev+=get();
    if(a===used){used++;ll[2*a]=y+=get();ll[2*a+1]=x+=get()}
    pairs[3*i+j]=a;
   }
   pairs[3*i+2]=way+=get();
  }
  if(p!==raw.length||used!==item.nodes)throw Error('离线路网不完整');
  return {ll,pairs,length:item.n,box:item.box,border:item.border};
 }
 function slice({ll,pairs},box){
  const [s,w,n,e]=box.map((a,i)=>Math.round(a*1e7)+(i<2?-10000:10000));
  const result=[],pts=new Map();
  function at(i){
   let p=pts.get(i);
   if(!p){p=[ll[2*i]/1e7,ll[2*i+1]/1e7];pts.set(i,p)}
   return p;
  }
  for(let i=0;i<pairs.length;i+=3){
   const a=pairs[i],b=pairs[i+1],x=2*a,y=2*b;
   if(ll[x]<s&&ll[y]<s||ll[x]>n&&ll[y]>n||ll[x+1]<w&&ll[y+1]<w||ll[x+1]>e&&ll[y+1]>e)continue;
   result.push([a,b,[at(a),at(b)],null,pairs[i+2]]);
  }
  return result;
 }
 function drawIndex({ll,pairs},F){
  const tiles=new Map(),xy=new Float64Array(ll.length);
  for(let i=0;i<ll.length;i+=2){
   const p=F.xy([ll[i]/1e7,ll[i+1]/1e7]);xy[i]=p[0];xy[i+1]=p[1];
  }
  for(let i=0;i<pairs.length;i+=3){
   const a=2*pairs[i],b=2*pairs[i+1],x=xy[a],y=xy[a+1],u=xy[b],v=xy[b+1];
   const k=Math.floor(x/850)*65536+Math.floor(y/850);
   let t=tiles.get(k);
   if(!t){t={minX:x,minY:y,maxX:x,maxY:y,path:typeof Path2D==='undefined'?null:new Path2D(),list:[]};tiles.set(k,t)}
   t.minX=Math.min(t.minX,x,u);t.minY=Math.min(t.minY,y,v);
   t.maxX=Math.max(t.maxX,x,u);t.maxY=Math.max(t.maxY,y,v);
   if(t.path){t.path.moveTo(x,y);t.path.lineTo(u,v)}
   else t.list.push(x,y,u,v);
  }
  return [...tiles.values()];
 }
 function draw(tiles,c,w,h,scale,center,angle=0){
  // The camera is in rotated metres. Cull against the inverse-rotated
  // viewport, including the corners on narrow or very wide screens.
  const [u,v]=center,cs=Math.cos(angle),sn=Math.sin(angle);
  const x=cs*u+sn*v,y=cs*v-sn*u,rx=(w/2+14)/scale,ry=(h/2+16)/scale;
  const dx=Math.abs(cs)*rx+Math.abs(sn)*ry,dy=Math.abs(sn)*rx+Math.abs(cs)*ry;
  const visible=tiles.filter(t=>t.minX<=x+dx&&t.maxX>=x-dx&&t.minY<=y+dy&&t.maxY>=y-dy);
  c.save();c.translate(w/2-scale*u,h/2+6-scale*v);c.rotate(angle);c.scale(scale,scale);
  const width=Math.max(1.05,Math.min(11,scale*6));
  function stroke(col,weight){
   c.lineWidth=weight/scale;c.strokeStyle=col;
   for(const t of visible){
    if(t.path)c.stroke(t.path);
    else{c.beginPath();const a=t.list;for(let i=0;i<a.length;i+=4){c.moveTo(a[i],a[i+1]);c.lineTo(a[i+2],a[i+3])}c.stroke()}
   }
  }
  if(scale<.085)stroke('#9aafa7',Math.max(.5,scale*12));
  else{stroke('#c4d2cb',width+1.15);stroke('#fff',width)}
  c.restore();
 }
 return {decode,slice,drawIndex,draw};
})();
if(typeof module!=='undefined')module.exports=CityRoads;
