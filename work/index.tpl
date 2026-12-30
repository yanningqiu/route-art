<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer">
<title>沿路画 · 用街道画出跑步路线</title>
<meta name="description" content="选一个图形，让沿路画在真实的步行路网上找一条像它的路线。支持 103 类图形、自由起点、指定里程和 GPX 导出。">
<meta property="og:type" content="website">
<meta property="og:title" content="沿路画 · 用街道画出跑步路线">
<meta property="og:description" content="爱心、鱼，还是一只狗？挑一个图形，看看身边的街道能画出什么。">
<meta property="og:url" content="https://yanningqiu.github.io/route-art/">
<meta property="og:image" content="https://yanningqiu.github.io/route-art/routes.png">
<meta property="og:image:alt" content="Delft 和旧金山路网上生成的六条图形路线">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#006956">
<style>
*{box-sizing:border-box} :root{--ink:#122f2d;--sub:#526a65;--sea:#006956;--line:#d6e0d9;--soft:#ecf4ee;--bg:#f4f6ef;--accent:#ee4d26}
body{margin:0;color:var(--ink);font:15px/1.58 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;background:var(--bg);font-variant-numeric:tabular-nums}
header,.frame,footer{max-width:1520px;margin:auto;padding:0 3.2vw}
header,.line,.row,.actions{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
header{height:84px}h1,h2,h3,p{margin:0}h1{font-size:24px;letter-spacing:-.05em;display:flex;align-items:center;gap:10px}h1 small{font-size:13px;font-weight:600;letter-spacing:.03em}h2{font-size:20px;letter-spacing:-.02em}h3{font-size:15px}small,.sub{color:var(--sub);font-size:13px}a{color:var(--sea)}
[hidden]{display:none!important}.frame{display:grid;grid-template-columns:322px minmax(0,1fr);gap:20px}
aside,article,.mapbox,dialog{background:white;border:1px solid var(--line);border-radius:18px}
aside{padding:21px 22px;align-self:start}aside section+section{margin-top:16px;padding-top:16px;border-top:1px solid var(--line)}
input,select,button{font:inherit;color:inherit;background:white;border:1px solid #cad7cf;border-radius:9px;padding:8px 11px;max-width:100%;min-height:40px}
button,select{cursor:pointer}button{font-size:14px;font-weight:560}
button:hover{border-color:var(--sea);background:#eff6f1}button:disabled{opacity:.55;cursor:default}
.primary,.on,.primary:hover{color:white;background:var(--sea);border-color:var(--sea)}
.on:hover{color:white;background:#075d50}.primary:hover{background:#005748}
:focus-visible{outline:3px solid #ee9d77;outline-offset:2px}
select,input:not([type=checkbox]){width:100%;font-size:14px}input[type=checkbox]{min-height:0;accent-color:var(--sea)}
label{display:block;color:var(--sub);font-weight:550;font-size:13px;margin:9px 0 5px}
#go{width:100%;font-size:16px;padding:12px}
.repeatOption{display:flex;align-items:center;gap:8px;min-height:44px;margin:9px 0 0;padding:8px 10px;background:var(--soft);border-radius:9px;color:var(--ink);font-size:14px;cursor:pointer}
.repeatOption small{margin-left:auto;font-weight:400}.repeatOption input{width:17px;height:17px;margin:0;cursor:pointer}
#retryFamily,#retryRepeat,#retrySearch{margin:8px 6px 2px 0;font-size:14px;min-height:40px}#retrySearch{background:var(--sea);color:white}#retryRepeat,#retryFamily{color:var(--sea);border-color:var(--sea)}
#choose{display:grid;grid-template-columns:76px 1fr auto;width:100%;align-items:center;gap:10px;margin-top:12px;text-align:left;background:#f9fbf7}
#choose b{font-size:17px} #choose span{overflow-wrap:anywhere}
#choose svg{height:54px}.sh{width:100%;height:78px;display:block}.two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.quick{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}.quick button{padding:4px 9px;font-size:13px;min-height:31px}
.line label{display:flex;align-items:center;gap:4px;margin:0}.pick{white-space:nowrap}#pointMode{display:flex;gap:5px;margin:11px 0 8px}#pointMode button{flex:1;padding:5px}
details{margin:11px 0 0}summary{cursor:pointer;color:var(--sea);font-weight:550;font-size:14px}
details p{font-size:13px;margin:7px 0;color:var(--sub)}
#live{margin-top:10px}.file{cursor:pointer;border:1px dashed var(--line);border-radius:8px;padding:9px}
content,main{display:block;min-width:0}.mapbox{position:relative;overflow:hidden;background:#e8ede6}
#map{display:block;width:100%;height:clamp(410px,59vh,745px);touch-action:none;cursor:crosshair}
.float,.z{position:absolute;background:rgba(255,255,255,.96);box-shadow:0 2px 12px #19403413;border-radius:10px}
.float{top:15px;left:15px;padding:9px 14px;font-size:14px;max-width:calc(100% - 85px);pointer-events:none}
.float small{display:block;font-size:12px}.z{right:15px;top:15px;display:grid;overflow:hidden}.z button{border:0;border-bottom:1px solid var(--line);border-radius:0;font-size:20px;min-width:43px;padding:4px 8px}
#fit{font-size:13px}.credit{position:absolute;bottom:0;right:0;font-size:11px;padding:3px 7px;background:#ffffffeb}
.mapview{position:relative}
.maptools,.toggles,.bearing{display:flex;align-items:center}
.maptools{flex-wrap:wrap;gap:7px 18px;padding:10px 12px;border-top:1px solid var(--line);background:#fff}
.toggles{gap:5px;flex:0 1 auto}
.toggles button{font-size:13px;padding:6px 10px;min-height:36px;white-space:nowrap}
.bearing{flex:1 0 202px;gap:10px;margin:0;color:var(--ink)}
.bearing span{font-size:13px;white-space:nowrap}
#turn{padding:0;margin:0;min-width:60px;flex:1;height:32px;min-height:32px;accent-color:var(--sea);cursor:pointer}
#bearing{color:var(--sea);min-width:46px;font-size:13px;font-weight:650;text-align:right;font-variant-numeric:tabular-nums}

article{margin-top:15px;padding:18px 22px}.pale{background:#f9fbf6}
#status{font-size:14px;color:var(--sub);line-height:1.75}#status.err{color:#ae3c1b}
#bar{height:5px;width:100%;margin-top:6px;accent-color:var(--sea)}
#choices{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:16px}
.routeCard{padding:10px;background:#fbfcf9;display:grid;grid-template-columns:80px minmax(0,1fr);align-items:center;gap:10px;text-align:left}
.routeCard svg{height:64px}.routeCard.sel{box-shadow:inset 0 0 0 1px var(--sea);border-color:var(--sea);background:var(--soft)}.routeCard b{display:block;font-size:17px}.routeCard small{display:block}.routeCard .repeatText{color:#972344}
.routeCard .badge,#grade{display:inline-block;font-size:12px;line-height:1.55;border-radius:5px;background:#d8eee4;color:#005143;padding:2px 6px}
.routeCard.preview .badge,#grade.preview{color:#933708;background:#ffead5}
.routeCard.preview.sel{background:#fff7ed;border-color:#c56125;box-shadow:inset 0 0 0 1px #c56125}
#maptitle.preview{color:#9a370a}#grade{font-weight:600;font-size:14px}
#choiceNote{display:block;margin:10px 0 6px}
#facts{display:flex;flex-wrap:wrap;gap:12px 32px;margin:10px 0 12px}#facts b{display:block;font-size:21px;font-weight:610}
#match{border-top:1px solid var(--line);padding-top:12px;margin:0 0 15px;font-size:14px}
#match .line{gap:3px 14px}#matchTitle{font-size:15px}#matchGaps{margin-top:3px}
.actions{justify-content:flex-start}.actions .sub{flex:1;min-width:155px}
#meta{margin-top:10px;font-size:13px;color:var(--sub)}
footer{padding-top:18px;padding-bottom:30px;font-size:13px;color:var(--sub)}footer a{margin-right:10px}
dialog{max-width:min(840px,94vw);width:100%;padding:20px;color:var(--ink);max-height:88vh}
dialog::backdrop{background:#122c2dd4}#library{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:9px}#library button{padding:10px 8px;line-height:1.5}#library small{display:block;font-size:11px;overflow-wrap:anywhere}#filter{margin:15px 0}
#runstate{color:var(--sea);font-size:13px}#mapnote{max-width:100%}#warn{margin-top:9px;font-size:12px;color:#8f4528}
@media(max-width:1050px){.frame{grid-template-columns:289px minmax(0,1fr);gap:12px}.routeCard{display:block;text-align:center;padding:7px}.routeCard svg{height:56px}aside{padding:16px}article{padding:15px}}
@media(max-width:760px){.frame{grid-template-columns:1fr}header{height:auto;padding-top:14px;padding-bottom:14px}h1{font-size:20px}h1 small{display:none}header button{font-size:12px;padding:5px 8px;min-height:33px}#map{height:405px}#library{grid-template-columns:repeat(3,minmax(0,1fr))}#choices{gap:6px}.routeCard b{font-size:14px}.routeCard small{font-size:11px}.actions .sub{flex-basis:100%}.float{font-size:12px}.routeCard svg{height:53px}.line{gap:5px}input:not([type=checkbox]),select{font-size:16px}#facts{gap:12px 22px}#facts b{font-size:18px}}
@media(min-width:761px){aside section:last-child{position:sticky;bottom:0;background:#fff;padding-bottom:8px;z-index:1}main{align-self:start;position:sticky;top:8px}}
@media(max-width:1100px){
 .toggles{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));width:100%;gap:4px}
 .toggles button{padding:5px 1px;font-size:13px}
 .maptools{padding:8px;gap:5px}
 .bearing{padding:0 5px}
}
@media(max-width:480px){.toggles button{font-size:12px}.routeCard .badge{font-size:11px;padding:2px 4px}#choices .routeCard{padding:6px 3px}}
@media(max-height:840px) and (min-width:761px){#map{height:clamp(345px,52vh,500px)}header{height:70px}aside section+section{padding-top:10px;margin-top:10px}#choose svg{height:44px}}
#extent{font-size:13px}#coverage{margin-bottom:6px;color:var(--sea)}#coverage.outside{color:#884322}#live .sub{font-size:12px;line-height:1.55}
@media(min-width:761px){aside section:last-child{position:static}main{max-height:unset}}
#atlas{max-width:min(1000px,96vw);padding:24px 28px;border:0;max-height:92dvh;background:#fefefd;color:#132f2c}
#atlas h2{font-size:23px}#atlas h2 small{font-size:14px;margin-left:6px}#atlas h3{font-size:21px;letter-spacing:-.02em}
#atlas h4{margin:17px 0 5px;font-size:14px;color:#0a6656}
#atlas p{font-size:14px;line-height:1.75}#atlas .sub,#specLegend{font-size:13px;color:var(--sub)}
.atlasSearch{display:grid;grid-template-columns:1fr 1.6fr 44px 44px;gap:8px;margin:17px 0 21px}
.specCols{display:grid;grid-template-columns:1.07fr 1fr;gap:28px}.specCols>div{min-width:0}
#specTabs{display:grid;grid-template-columns:repeat(3,1fr);gap:5px}
#specTabs button{padding:7px 2px;font-size:13px}
#specImg{background-color:#f0f5ef;background-image:radial-gradient(#d5e0d9 0.9px,transparent 0.9px);background-size:18px 18px;border-radius:13px;margin:10px 0;overflow:hidden}
#specImg svg{width:100%;height:auto;display:block}
#specHint{margin-top:5px}#relief{padding:0;min-height:20px;accent-color:var(--sea)}#specControl{padding:0 6px}
#specParts{margin-top:10px;display:grid;gap:6px}
#specParts button{display:flex;align-items:center;text-align:left;gap:9px;width:100%;font-size:14px;font-weight:450;padding:9px 10px}
#specParts button.active{border-color:var(--sea);background:#eff7f0}
#specParts i{font-style:normal;font-size:12px;padding:3px 6px;border-radius:5px;flex-shrink:0;font-weight:600}
#specParts i.core{background:#ffeadf;color:#a43b19}#specParts i.aux{background:#e2ebfb;color:#235794}
#specParts small{margin-left:auto;white-space:nowrap}#relatives{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}
#relatives button{display:flex;align-items:center;gap:5px;padding:5px 8px;font-size:13px}
#relatives svg{height:32px;width:38px}#allParts{color:var(--sea);font-size:12px;min-height:32px;padding:3px 8px}
.specBottom{border-top:1px solid var(--line);margin-top:16px;padding-top:14px}
#theory{margin-top:16px}#specLegend{display:flex;gap:15px;flex-wrap:wrap}
#openAtlas{width:100%;margin-top:8px;display:flex;align-items:center;justify-content:space-between;color:var(--sea);border:0;background:#edf5ee;text-align:left}
#inspectMatch{display:flex;align-items:center;gap:9px;margin:8px 0 0;background:#f2f6f1;border-radius:10px;padding:10px 12px}
#inspectMatch button{margin-left:auto;flex-shrink:0;font-size:13px;padding:6px 9px;min-height:33px}
#focusText{font-size:13px;line-height:1.7}#model{width:auto}#modelRow{margin-top:9px}
@media(max-width:750px){#atlas{padding:16px}.specCols{grid-template-columns:1fr;gap:13px}.atlasSearch{grid-template-columns:1fr 40px 40px;margin-bottom:12px}.atlasSearch input{grid-column:1/-1}#specImg svg{height:clamp(175px,31vh,300px)}#inspectMatch{align-items:flex-start;flex-wrap:wrap}#inspectMatch button{margin-left:0}#atlas h2{font-size:18px}#atlas h3{font-size:18px}.specBottom{gap:7px}}

#originBox{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:#f2f6f1;border-radius:10px;padding:10px 12px;margin:6px 0 14px}
#originBox button{font-size:13px;padding:6px 9px;min-height:33px}
#originText{user-select:all;overflow-wrap:anywhere;letter-spacing:.01em;font-size:14px}
#originBox span{flex:1;min-width:min(100%,190px)}
#originBox small{display:block;color:var(--sea)}
#focusText{flex:1;min-width:170px}
#freeHint,#modelHint,#onlineHint{display:block;margin:6px 0 0;font-size:12px;line-height:1.55}
#modePanel label,#modelRow{background:white;border:1px solid var(--line);margin:7px 0 0;min-height:38px;padding:7px 9px}
#modePanel label:has(:checked),#modelRow:has(:checked){background:var(--soft);border-color:#b3cec1}
#modePanel input,#modelRow input{flex-shrink:0}
#onlineHint{margin-bottom:6px}
#specLegend{gap:4px 13px}#specParts button>span{flex:1}
#atlas{overscroll-behavior:contain}
#specImg svg g:hover{opacity:1}
#atlasPick,.atlasSearch input{min-width:0}
#localInfo{display:flex;align-items:center;justify-content:space-between;margin-top:8px;gap:6px;flex-wrap:wrap}
#whole{font-size:13px;border-color:#207961;color:#006956;padding:5px 12px;min-height:34px}#whole.on{color:white}
#localInfo small{font-size:12px}#localInfo .boundsLegend{width:100%;color:#16689b}
#formExamples{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;margin:9px 0}
#formExamples span{text-align:center;background:#f6f7f2;border-radius:8px;padding:8px 2px 3px}
#formExamples svg{height:45px}#formExamples small{font-size:11px}
#familyHint,#avoidHint{display:block;font-size:12px;line-height:1.55;margin-top:6px}
#broadList{display:grid;grid-template-columns:repeat(5,1fr);gap:4px}
#broadList button{padding:3px 1px}
#openTrials{color:var(--sea);width:100%;margin-top:9px;font-size:13px;border-color:#aac6b9}
#trialGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;background:#f0f4ee;padding:10px;border-radius:14px}
.pair strong{grid-column:1/-1;font-size:14px}.pair button{padding:5px;font-size:13px}.pair svg{height:119px;margin:8px 0}
.pair small{font-size:12px}.pair span{font-variant-numeric:tabular-nums}
#trials select{width:auto}#trials p{font-size:13px;color:var(--sub);margin:10px 0}
#trialStats{font-weight:550}#trials h2{font-size:18px}#trials .line+div{margin-top:10px}
#trials{max-width:min(920px,95vw);padding:22px}
@media(max-width:710px){#trialGrid{grid-template-columns:1fr}#trials{padding:14px}.pair svg{height:101px}}
#startup{font-size:15px;max-width:1450px;margin:12px auto;padding:10px 20px;background:#dff0e7;border-radius:8px}
body{font-size:16px}label,button{font-size:14px}
#choose small,#openTrials,.quick button{font-size:14px}
.links{margin-bottom:6px}
.pdfGuide{padding:8px 11px;background:var(--soft);border:1px solid #cfe1d7;border-radius:9px;font-weight:600;display:inline-flex;align-items:center;font-size:14px;min-height:40px;text-decoration:none}
.pdfGuide:hover{border-color:var(--sea)}
@media(max-width:760px){header .pdfGuide{font-size:12px;padding:5px 7px;min-height:33px}}
@media(max-width:500px){header>.line{width:100%;justify-content:flex-start}header #info{display:none}header .pdfGuide{margin-left:auto}}
@media(max-width:760px){header>.line{gap:5px}header{gap:7px}header button{padding:5px 7px}}
</style></head>
<body>
<div id="startup" role="status">正在打开沿路画… 如果预览窗口没有反应，请下载文件并用 Safari 或 Chrome 打开。<noscript>此页面需要浏览器允许 JavaScript。</noscript></div>
@@BOOT@@
<header><h1><svg viewBox="0 0 44 44" width="38" height="38" aria-hidden="true"><rect width="44" height="44" rx="13" fill="#006956"/><path d="M10 28L15 10L32 14L34 31L23 24L10 28Z" fill="none" stroke="#fff" stroke-width="2.8" stroke-linejoin="round"/><circle cx="23" cy="24" r="4" fill="#ff8758"/></svg>沿路画 <small>轮廓实验室</small></h1>
<div class="line"><button id="samples">试试其他样例</button><button id="info">使用说明</button><a class="pdfGuide" href="https://yanningqiu.github.io/route-art/Route_Art_Guide.pdf?v=rotate1" target="_blank" rel="noopener">图文指南 PDF</a><button id="shareLink">分享网页</button></div></header>
<div class="frame"><aside>
<section><div class="line"><h2>规划跑步路线</h2><small>步行路网</small></div>
<button id="choose"><span id="icon"></span><span><b id="chosen"></b><br><small>切换形状 · 共 103 类</small></span><span>⌄</span></button>
<button id="openAtlas"><strong>轮廓图鉴</strong><small>关键部位与简化实验</small></button>
<label class="repeatOption"><input id="broadMode" type="checkbox" aria-describedby="familyHint">泛类搜索<small>试验 · 10 类</small></label>
<div id="broadPanel" hidden><div class="quick" id="broadList"></div><div id="formExamples"></div><small id="avoidHint"></small></div>
<small id="familyHint"></small>
<button id="openTrials">对比 10 类的实际路线</button>
<div class="quick" id="popular"></div>
<label id="modelRow" class="repeatOption"><input id="featureMode" type="checkbox" checked aria-describedby="modelHint">特征优先<small>实验模式</small></label>
<small id="modelHint">特征优先用 120 点比较轮廓，取消后沿用原版 60 点评分。两种误差不宜直接比较。</small>
</section>
<section>
<h3>搜索条件</h3>
<div id="modePanel">
<label class="repeatOption"><input type="checkbox" id="freeMode" checked aria-describedby="freeHint">区域内自由寻找<small>仅环线</small></label>
<small id="freeHint">在已加载的路网内寻找图案和起点。取消勾选可指定点位。</small>
<label class="repeatOption"><input type="checkbox" id="autoLength" checked>不限里程<small>自动尝试多种长度</small></label>
</div>
<div class="two" id="distanceFields" hidden><div><label for="km">目标距离 · km</label><input id="km" type="number" step="0.1" min="0.3" max="60" value="10"></div><div><label for="tol">里程容差</label><select id="tol"><option value=".03">±3%</option><option value=".05" selected>±5%</option><option value=".1">±10%</option></select></div></div>
<label class="repeatOption"><input type="checkbox" id="allowRepeat" aria-describedby="repeatHint">允许重走<small>最多占全程 25%</small></label>
<small id="repeatHint">优先找不重走的路线。重走距离计入总里程。</small></section>
<section>
<h3>路网与坐标</h3>
<label for="source">数据范围</label>
<select id="source"><option value="Delft">Delft · 代尔夫特及周边</option><option value="Rotterdam">Rotterdam · 鹿特丹及周边</option><option value="Den_Haag">Den Haag · 海牙及周边</option><option value="sf">旧金山 · 全市及周边</option><option value="custom">自选地区 · OSM 在线或导入</option></select>
<div id="localInfo" hidden><button id="whole" aria-pressed="false">查看全市</button><small id="roadDate"></small><small id="boundsLegend" class="boundsLegend">蓝线为市界，路线可以跨界。</small></div>
<div id="locationFields" hidden>
<div id="pointMode"><button data-point="start" class="on">起点</button><button data-point="end">终点</button><button data-point="via">必经点</button></div>
<small>点选地图或输入纬度、经度，允许偏移 35 m。</small>
<label for="start">起点</label><input id="start" autocomplete="off" spellcheck="false">
<div class="line" style="margin-top:10px"><label><input type="checkbox" id="loop" checked> 回到起点</label><label><input type="checkbox" id="include"> 指定必经点</label></div>
<div hidden id="endrow"><label for="end">终点</label><input id="end" autocomplete="off" spellcheck="false"></div>
<div hidden id="viarow"><label for="via">必经点</label><input id="via" autocomplete="off" spellcheck="false"></div>
</div>
<div id="live"><p id="coverage" class="sub"></p>
<small id="onlineHint">可使用已加载路网或导入文件。在线查询需取消「区域内自由寻找」和「不限里程」，指定点位与里程。</small>
<div id="onlineBox" hidden>
<div class="sub">点击查询会将范围发送给公开的 Overpass 服务，可据此推断所选位置。</div>
<button id="fetch" style="width:100%;margin-top:8px">获取附近步行路网</button>
</div>
<label class="file">导入本地 Overpass JSON<input id="file" type="file" accept=".json,application/json" hidden></label></div>
<p id="warn"></p>
</section>
<section><div class="line"><label for="budget">搜索量</label><select id="budget" style="width:auto"><option value="150">快速</option><option value="660" selected>标准</option><option value="1600">深入</option></select></div>
<button class="primary" id="go" style="margin-top:12px">生成路线</button><progress hidden id="bar" max="1"></progress>
<p class="sub" style="margin-top:9px">优先展示达标路线，最多保留三种方案。首次未达标时，特征优先和泛类模式会自动调整位置并尝试局部换路。</p></section>
</aside>
<main><div class="mapbox" id="mapbox">
<div class="mapview">
<canvas id="map" aria-label="道路与生成路线。可拖动、缩放或点选位置。下方滑杆可旋转地图。"></canvas>
<div class="float"><b id="maptitle">路网</b><small id="mapnote"></small></div>
<div class="z"><button id="zin" aria-label="放大">+</button><button id="zout" aria-label="缩小">−</button><button id="fit">全览</button><button id="extent" aria-pressed="false">范围</button></div>
<div class="credit"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> · ODbL</div>
</div>
<div class="maptools">
<div class="toggles">
<button id="upright" aria-pressed="false" title="按当前图形的方向摆正地图和轨迹">图形朝上</button>
<button id="north" class="on" aria-pressed="true" title="恢复正北朝上">北向地图</button>
<button id="art" aria-pressed="false" title="隐藏或显示街道">只看轨迹</button>
<button id="guide" aria-pressed="false">对照模板</button>
<button id="compare" aria-pressed="false" disabled>对比位置</button>
</div>
<label class="bearing" for="turn"><span>旋转</span><input id="turn" type="range" min="-180" max="180" step="1" value="0" aria-label="旋转地图" title="相对北向旋转，正数为顺时针"><output id="bearing" for="turn">0°</output></label>
</div>
</div>
<article><div class="line"><div class="line"><h2 id="heading">计算中</h2><span id="grade" hidden></span></div><span id="runstate"></span></div>
<p id="status" role="status" aria-live="polite"></p>
<button id="retrySearch" hidden>继续搜索</button><button id="retryFamily" hidden>换姿态搜 · 泛类</button><button id="retryRepeat" hidden>允许重走并重试</button>
<div id="output" hidden><div id="facts"></div>
<div id="originBox" hidden><span><small>建议起点 · 纬度，经度</small><b id="originText"></b></span><button id="copyOrigin">复制坐标</button><button id="lockOrigin">锁定此起点</button></div>
<small id="choiceNote"></small><div id="choices"></div>
<div id="match" aria-live="polite" aria-atomic="true">
<div class="line"><b id="matchTitle"></b><small>误差越小越像。排名和差距仅供参考。</small></div>
<p id="matchGaps"></p>
<div id="inspectMatch" hidden><span id="focusText"></span><button id="inspectRoad">查看路线对照</button></div></div>
<div class="actions"><button id="gpx" class="primary">导出 GPX</button><button id="geo">GeoJSON</button><button id="png">保存路线图</button><span class="sub" id="advice"></span></div>
<p id="meta"></p></div></article>
</main></div>
<footer><p class="links"><a href="https://github.com/yanningqiu/route-art" target="_blank" rel="noopener">GitHub</a> <a href="https://yanningqiu.github.io/route-art/routes.png" target="_blank" rel="noopener">查看六条示例</a></p>基于 OSM 的实验性路线规划。形状排序为几何估计。请在出发前核实路况、过街位置和通行规定。<details id="manual"><summary>操作、算法与数据来源</summary>
<p>首次打开默认选择 Delft · 代尔夫特及周边，显示预先计算的 3.72 km 爱心环线。首屏选取关键部位误差最小的达标示例，实际搜索还会考虑转弯等因素。点击「生成路线」开始计算。默认在已载入的路网内自由寻找环线，并自动尝试多种长度。四座城市先按路口密度挑选片区，再从片区中选择市界内的起点，路线可以跨界。快速、标准、深入搜索分别先看 1、2、3 个候选片区。普通特征模式在标准或深入搜索仍未达标时，还会尝试额外的放置方案。每个方案有自己的建议起点。点击「锁定此起点」把它填入坐标栏，再生成可从此处出发的方案。自由搜索时地图点击不会改动点位。</p>
<p>起点和里程可以分别指定。取消「区域内自由寻找」后可固定起终点、选择必经点。取消「不限里程」后可指定目标距离和容差。不限里程按路网和形状尝试 3、6 或 11 个参考尺度，最终不按目标公里数筛选。搜索量和路网范围有限，可能遗漏其他长度或位置。需要联网获取路网时，两项都应取消。路网载入后可重新开启任一选项。</p>
<p>「泛类搜索」适用于狗、猫、兔子、鸭、鱼、蝴蝶、树、爱心、汽车和房子。每类用原图及三个独立标注的新轮廓，允许横向伸缩和局部比例变化。核心点要保持间距与先后位置，还会检查相似类别。相较普通模式，允许更大的局部偏差，密集转弯会提示，过多时仍仅预览。换到其他类别会自动退出泛类模式。</p>
<p>「轮廓图鉴」展示各图形的主要识别部位、可简化处和易混淆的轮廓。模拟简化不会改动实际轨迹。特征优先模式用 120 个采样点比较整体轮廓，并评估各部位的偏移与弯折。原版按 60 点比较整体轮廓。两者的几何误差不代表人眼识别率。</p>
<p>指定点位时，可以在地图单击设置所选点，拖动平移，滚轮缩放。蓝绿色圆点表示起点，独立终点为深蓝色，必经点为紫色。可把起点设成图形必须经过的地方，生成回到原点的路线。每个坐标只接受 35 米内最近的有效路段。结果列出偏移，未验证点与路段间是否有围栏、河道等阻隔。</p>
<p>搜索会尝试不同的朝向和镜像，图形倾斜或倒置不会被扣分。地图默认「图形朝上」，街道、起终点和轨迹会一起转正。拖动「旋转」滑杆可向左或向右转 180°，红色指针指北。点「北向地图」恢复北朝上。视角只影响显示和保存的路线图，GPX 和 GeoJSON 始终使用真实坐标。</p>
<p>点击方案卡切换轨迹。缩略图各自转正并缩放，绿点为起点。卡片上的角度表示模板在北向地图上的顺时针转角，镜像时先左右翻转。「对比位置」会将所有方案按同一个方向画到地图上，实线表示当前选择，虚线表示其他方案。「对照模板」切换参考虚线。「只看轨迹」隐藏街道，再点一次可恢复。</p>
<p>如果没有达标路线，点「继续搜索」可在相同条件下尝试新的角度、位置和路径，并保留最接近的方案。「换姿态搜」切换到泛类，沿用当前点位、里程和重走设置。未达标的路线只能保存带提示的图片。地图对比线和模板不会写入导出文件。跟随原始轨迹时，避免让导航软件重算最短路。</p>
<p>默认不重走。勾选「允许重走」后仍优先找不重走的路线。沿同一路段再次经过时，无论方向，都会计入重走里程。比如 10 km 路线中有 500 m 原路返回，重走占比就是 5%。地图用深红色标出重走路段，GPX 保留每趟轨迹。重走距离不得超过实际全程的 25%。</p>
<p>先按目标轮廓的整体误差、关键转角、里程和路线条件筛选方案。选定方案后，再把轨迹与 103 类图形比较。轮廓误差是统一位置、大小和主轴方向后的双向 Chamfer 距离，越接近 0 越像。完整排名用于对照。泛类另行检查最易混淆的几类，如果其他类别的误差比目标低 0.006 以上，会降为预览。</p>
<p>转弯按简化轨迹上超过 45° 的方向变化估算，与导航语音次数可能不同。点位、桥隧、临时交通管制和限行关系仍需核查。只适用于步行与跑步实验，未实现骑行或逐向导航。</p>
<p>代尔夫特、鹿特丹、海牙和旧金山均内置了全市及周边的步行路网。点「查看全市」聚焦蓝线内的区域，点「范围」显示数据边界。旧金山覆盖半岛市区及湾内岛屿，蓝线按数据范围裁剪，部分岛屿与市区没有步行连接。想在特定街区规划时，可取消「区域内自由寻找」，放大地图选起点。路段按步行规则筛选，仍可能缺路。</p>
<p>荷兰三城路网和市界来自 <a href="https://download.geofabrik.de/europe/netherlands/zuid-holland.html" target="_blank" rel="noopener">Geofabrik Zuid-Holland</a>，数据时间为 2026-12-28 21:21 UTC。旧金山路网及市界来自 <a href="https://download.bbbike.org/osm/bbbike/SanFrancisco/" target="_blank" rel="noopener">BBBike San Francisco</a>，数据时间为 2026-12-26 00:00 UTC。© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>，数据库按 <a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a> 提供。地图按原始节点连接，未对路线作平滑或补线。</p>
<p>其他地区支持带有节点与道路的 Overpass JSON，或点击联网查询。按起终点、必经点与里程上限估算应查询的区域，最多分 4 块串行加载。点击地图右上的「范围」可查看绿框与紫色虚框，分别表示数据来源的边界和建议的在线查询边界。自由寻找或不限里程时仅显示已有数据的范围。导入文件的范围仅按现有路段外框估计，框内也可能缺路。地图只绘制通过当前筛选的道路。公开服务可能超时或被浏览器拦截。只在主动查询时发送区域边界，可据此推断所选位置。页面不请求定位，也不上传轨迹。跑步范围较大时建议使用本地路网文件。</p></details></footer>
<dialog id="trials" aria-labelledby="trialsTitle">
<div class="line"><h2 id="trialsTitle">同一类，两种找法</h2><button id="closeTrials">关闭 ×</button></div>
<div class="line"><select id="trialCity" aria-label="对比路网"><option value="Delft">Delft · 代尔夫特</option><option value="sf">旧金山 · 全市及周边</option></select><label><input id="trialLabels" type="checkbox" checked> 显示名称和姿态</label></div>
<p id="trialStats"></p>
<p>两边均为沿路生成的轨迹，已旋转、等比缩放。标准搜索量，自由选点，不限里程，不重走。点任一图可按相同条件重新搜索。隐藏名称后，可以先试着辨认轮廓。</p>
<div id="trialGrid"></div>
<p>绿色达标，棕色仅供预览。泛类允许部位比例和局部转折有更大变化。两种模式使用不同标准，不能据此推算人眼识别率。路网 © OpenStreetMap contributors · ODbL 1.0</p>
</dialog>
<dialog id="picker"><div class="line"><h2>选择轮廓</h2><button id="close">关闭 ×</button></div><input id="filter" type="search" placeholder="编号、中文名或英文名"><div id="library"></div></dialog>
<dialog id="atlas" aria-labelledby="atlasTitle">
<div class="line"><h2 id="atlasTitle">轮廓图鉴 <small>103 类</small></h2><button id="leaveAtlas">关闭 ×</button></div>
<div class="atlasSearch"><input type="search" id="atlasQuery" placeholder="编号、中文或英文" aria-label="在图鉴中查找"><select id="atlasPick" aria-label="图鉴类别"></select><button id="backSpec" aria-label="上一个">←</button><button id="nextSpec" aria-label="下一个">→</button></div>
<div class="specCols">
<div><div id="specTabs" class="line"><button id="specBase">关键部位</button><button id="specReduce">模拟简化</button><button id="specRoad">当前路线</button></div>
<div id="specImg"></div><div id="specControl" hidden><label for="relief">简化幅度 <span id="tolText"></span></label><input id="relief" type="range" min="0" max="15" step=".5" value="6"><label><input id="keep" type="checkbox" checked> 锁定核心点</label></div>
<div id="specLegend"></div>
<p class="sub" id="specHint"></p></div>
<div><div class="line"><h3 id="specName"></h3><button id="allParts">显示全部</button></div>
<div id="specParts"></div><h4>可以怎样简化</h4><p id="simplifyNote"></p>
<h4>容易混淆的轮廓</h4><div id="relatives"></div><p id="diffNote"></p></div>
</div>
<details id="theory"><summary>模型怎样利用这些部位</summary>
<p>标记来自本图的主模板，代表识别假设。核心部位在评分中权重为 3，辅助部位为 1。每个部位内部按平均与最差点合并，避免点多的部位天然占优。切换近似类别只改变图鉴视图。</p>
<p>特征优先模式会把部分搜索机会给关键位置附近有路的摆法。除整体轮廓外，还检查实际轨迹离标记有多远、两侧走向能否保住凹口或尖角。核心部位中最差的一组额外计入 35%。部位误差以模板长边为单位，越小越好。</p>
<p>模板自身的尖角与额外急转分开计算，所有真实转弯仍计入跑步负担。原版按 60 点计算整体轮廓误差，特征优先用 120 点。两个模式的误差数值不能直接比较。泛类模式另设相近类别检查。</p>
<p>本图鉴使用 AI 按现有轮廓逐类标注的参考点。普通形状变体按外框转移标记，局部可能错位。泛类的三款扩展轮廓各用独立标记。模拟简化只演示折线变化，不能保证人眼能认出图形，也不会改动道路或导出轨迹。</p>
</details>
<div class="line specBottom"><small>几何实验 · 尚未进行人群盲测</small><button class="primary" id="applySpec">使用此图形</button></div>
</dialog>

@@REGIONS@@
<script id="data" type="application/json">@@JSON@@</script>
<script id="engine">@@ENGINE@@</script>
<script>@@UI@@</script>
</body></html>
