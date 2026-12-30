(function(){
 var box=document.getElementById('startup');
 function show(text){
  if(!box)return;
  box.hidden=false;
  box.textContent='网页暂时没有启动。'+text+' 请刷新页面，或在 Safari、Chrome 中打开。'
 }
 window.addEventListener('error',function(e){
  if(box&&!box.hidden)show(e.message||'组件加载失败。')
 });
 window.setTimeout(function(){if(box&&!box.hidden)show('加载超时。')},12000)
})();
