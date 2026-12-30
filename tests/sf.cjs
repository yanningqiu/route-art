'use strict';
// Run after node build.cjs. Exercise the files served by GitHub Pages.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const T=require('../work/engine.js'),C=require('../work/local.js');
const read=name=>fs.readFileSync(path.join(__dirname,'..','docs',name),'utf8');
const html=read('index.html');
const db=JSON.parse(html.match(/<script[^>]+id="data"[^>]*>(.*?)<\/script>/s)[1]);
assert.equal(db.startup.source,'Delft');
assert.deepEqual(Object.keys(db.cities),['Delft']);
const cities=['Delft','Rotterdam','Den_Haag','sf'];
assert.deepEqual(Object.keys(db.files),cities);
assert([...db.nlpresets,...db.presets].every(p=>cities.includes(p.source)));
assert(!db.sf&&!db.campus&&!db.city);
assert(!/Mission 样本|TU Delft 校园|历史街道/.test(html));
const sf=C.decode(JSON.parse(read(db.files.sf.split('?')[0])));
assert.deepEqual(sf.border[0],sf.border.at(-1));
// Check actual nearby edges, including areas outside the former Mission sample.
// The island probes need no walkable link to the mainland.
for(const [name,y,x] of [
 ['Golden Gate Park',37.77035,-122.50930],['Outer Sunset',37.7531,-122.5037],
 ['Presidio',37.7998,-122.4583],['Fisherman’s Wharf',37.8078,-122.4173],
 ['Bayview',37.7338,-122.3908],['Visitacion Valley',37.7130,-122.4052],
 ['Lake Merced',37.7227,-122.4843],['Treasure Island',37.8209,-122.37],
 ['Yerba Buena Island',37.8112,-122.3661],['Alcatraz',37.8267,-122.423]
]){
 const p=[y,x],F=T.frame(p);
 assert(T.insideCity(p,sf.border),name);
 const near=C.slice(sf,[y-.002,x-.003,y+.002,x+.003]);
 assert(near.some(e=>e[2].some(q=>Math.hypot(...F.xy(q))<=200)),name);
}
const start=[37.78020,-122.49215];
const req={id:61,featureMode:true,budget:660,allowRepeat:false};
for(const conditions of [{freeMode:true,autoLength:true},{start,km:6,tol:.05}]){
 const r=T.solve(sf,db.shapes,{...req,...conditions}).routes[0];
 assert(r?.qualified);
 assert.deepEqual(r.path[0],r.path.at(-1));
 if(conditions.freeMode)assert(T.insideCity(r.origin,sf.border));
 else{
  assert(Math.hypot(...T.frame(start).xy(r.path[0]))<=35);
  assert(Math.abs(r.km-conditions.km)<=conditions.km*conditions.tol);
 }
}
console.log('Passed Delft startup, SF lazy loading, coverage and heart loops.');
