'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync('work/'+f,'utf8'),load=f=>JSON.parse(read(f+'.json')),data=name=>load('data/'+name);
fs.mkdirSync('docs',{recursive:true});
const write=(k,s)=>fs.writeFileSync('docs/'+k,s);
const encode=x=>JSON.stringify(x).replace(/</g,'\\u003c');
const T=require('./work/engine.js'),worker="if(typeof document==='undefined'&&typeof self!=='undefined'){self.onmessage=function({data}){try{const result=Trail.solve(data.edges,data.shapes,data.req,(i,total,n,phase)=>self.postMessage({i,total,n,phase}));self.postMessage({result})}catch(e){self.postMessage({error:e.message})}}}";
const engine="const TrailRelations="+encode(T.relations)+";\nconst TrailFamilies="+encode(T.families)+";\n"+read('local.js')+'\n'+"const TrailProfiles="+encode(load('profiles'))+";\n"+read('engine.js');
const boot=read('boot.js'),ui=read('network.js')+'\n'+read('ui.js');
const page=read('index.tpl'),files={},regions=[];
for(const city of ['Delft','Rotterdam','Den_Haag','sf']){
 const key=city==='Delft'?'delft':city,text=encode(data(key));files[city]='roads-'+city+'.json';
 write(files[city],text);
 regions.push('<script type="application/json" id="region_'+city+'">'+text+'</script>')
}
const db={shapes:data('shapes'),presets:load('presets'),nlpresets:data('nlpresets'),comparison:data('comparison'),startup:load('start'),cities:{},files};
// The first paint and cached route must belong to the same network.
const home=db.nlpresets.find(p=>p.source==='Delft'),delft=data('delft');
assert.deepEqual([...page.match(/<select id="source".*?<\/select>/)[0].matchAll(/<option value="([^"]+)"/g)].map(m=>m[1]), [...Object.keys(files),'custom']);
assert([...db.nlpresets,...db.presets].every(p=>Object.hasOwn(files,p.source)));
assert.equal(db.startup.source,home.source);
assert.equal(db.startup.id,home.id);
assert(db.startup.routes.length&&db.startup.routes.every(r=>r.qualified&&T.insideCity(r.origin,delft.border)));
const webDB={...db,cities:{Delft:delft},files:{...files,sf:files.sf+'?v=20261226'}};
for(const online of [true,false]){
 let html=page.replace('@@JSON@@',()=>encode({...(online?webDB:db),online})).replace('@@REGIONS@@',()=>online?'':regions.join('\n'));
 if(online){
  html=html.replace('@@BOOT@@','<script src="boot.js"></script>').replace('<script id="engine">@@ENGINE@@</script>','<script id="engine" src="engine.js?v=rotate1"></script>').replace('<script>@@UI@@</script>','<script src="app.js?v=rotate1"></script>').replace('正在打开沿路画… 如果预览窗口没有反应，请下载文件并用 Safari 或 Chrome 打开。','正在打开沿路画…').replace('离线路网 · 2026-12-28','本地计算 · 2026-12-28').replace('三个离线区域覆盖','Delft 随首页载入，其他两个区域按需载入，覆盖').replace('只在主动查询时发送区域边界','切换地区时可能加载相应的静态路网。只在主动查询 OSM 时发送区域边界');
  write('engine.js',engine+'\n'+worker);write('boot.js',boot);write('app.js',ui);
 }else html=html.replace('@@BOOT@@',()=>'<script>'+boot+'</script>').replace('@@ENGINE@@',()=>engine).replace('@@UI@@',()=>ui);
 const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(new Set(ids).size,ids.length);
 for(const m of ui.matchAll(/\$\('(\w+)'\)/g))assert(ids.includes(m[1]),m[1]);
 new vm.Script(engine+'\n'+worker+'\n'+ui);assert(!/@@[A-Z]+@@/.test(html));
 if(online)write('index.html',html);
 else if(process.argv[2])fs.writeFileSync(process.argv[2],html);
 console.log(online?'web':'offline',Buffer.byteLength(html));
}
