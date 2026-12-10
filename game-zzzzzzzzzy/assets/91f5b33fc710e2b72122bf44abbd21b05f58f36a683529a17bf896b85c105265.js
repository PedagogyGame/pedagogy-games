/* Source-derived counts and fixed absolute density. No settlement/ruler proxies. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.AncientWorldsPopulation=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const finite=n=>typeof n==='number'&&Number.isFinite(n),integer=n=>finite(n)&&Number.isInteger(n),object=v=>v&&typeof v==='object'&&!Array.isArray(v),MAX_CELLS=131072,MIN_YEAR=500,MAX_YEAR=3200;
const levels=Object.freeze([.1,1,5,10,25,50,100]),stops=[[0,[224,196,139]],[.36,[208,151,90]],[.7,[170,88,52]],[1,[119,49,40]]];
function colorForDensity(density){
 if(!finite(density)||density<=0)return [0,0,0,0];
 const t=Math.max(0,Math.min(1,Math.log1p(density)/Math.log1p(100)));let a=stops[0],b=stops[1];
 for(let i=1;i<stops.length;i++){b=stops[i];a=stops[i-1];if(t<=b[0])break}
 const u=(t-a[0])/(b[0]-a[0]),rgb=a[1].map((n,i)=>Math.round(n+(b[1][i]-n)*u));
 // Vanish continuously in sparsely populated cells instead of tinting every
 // tiny positive source count with the same blanket desert wash.
 return [...rgb,Math.round(255*.8*Math.sqrt(t))];
}
const scale=Object.freeze(levels.map(density=>Object.freeze({density,rgba:Object.freeze(colorForDensity(density))})));
function validate(data){
 const errors=[],fail=message=>{if(errors.length<100)errors.push(message)};
 if(!object(data))return {valid:false,errors:['Population data must be an object.']};
 if(data.schemaVersion!==1)fail('Population schemaVersion must be 1.');
 if(data.id!=='population24')fail('Population dataset identity must be population24.');
 const g=data.grid,b=data.coverage?.bounds;
 if(!object(g)||!finite(g.west)||!finite(g.north)||!finite(g.stepDegrees)||g.stepDegrees<=0||g.stepDegrees>10||!integer(g.width)||!integer(g.height)||g.width<1||g.height<1||g.width>1440||g.height>720||g.width*g.height>MAX_CELLS){fail('A bounded finite regular population grid is required.');return {valid:false,errors}}
 const n=g.width*g.height,east=g.west+g.width*g.stepDegrees,south=g.north-g.height*g.stepDegrees;
 if(g.west< -180||east>180+1e-9||south< -90-1e-9||g.north>90)fail('Population grid lies outside geographic longitude/latitude bounds.');
 if(!Array.isArray(b)||b.length!==4||!b.every(finite)||b[0]>=b[2]||b[1]>=b[3]||b.some((v,i)=>Math.abs(v-[g.west,south,east,g.north][i])>1e-8))fail('Coverage bounds must exactly match the grid footprint.');
 if(!Array.isArray(data.areaKm2)||data.areaKm2.length!==n)fail('areaKm2 must provide one value per grid cell.');
 if(!Array.isArray(data.valid)||data.valid.length!==n)fail('valid must provide one explicit 0/1 value per grid cell.');
 if(errors.length)return {valid:false,errors};
 let validCells=0;
 for(let i=0;i<n;i++){
  const area=data.areaKm2[i],known=data.valid[i];
  if(known!==0&&known!==1)fail('Invalid source-validity flag at cell '+i+'.');
  if(!finite(area)||area<0||(known===1&&area<=0))fail('Invalid square-kilometre area at cell '+i+'.');
  if(known===1)validCells++;
 }
 if(!validCells)fail('Population data contains no valid source cells.');
 if(!Array.isArray(data.sources)||!data.sources.length||data.sources.length>256)fail('Population source provenance is required.');
 else {const ids=new Set();for(const s of data.sources){if(!object(s)||typeof s.id!=='string'||!s.id.trim()||ids.has(s.id))fail('Population source identifiers must be nonempty and unique.');else ids.add(s.id)}}
 if(!Array.isArray(data.frames)||data.frames.length<2||data.frames.length>64){fail('Between two and 64 source population frames are required.');return {valid:false,errors}}
 let previous=Infinity;
 for(const [k,f] of data.frames.entries()){
  if(!object(f)||!integer(f.yearBce)||f.yearBce< -2500||f.yearBce>12000||f.yearBce>=previous){fail('Source frames must have unique descending finite year coordinates.');continue}
  previous=f.yearBce;
  if(typeof f.sourceLabel!=='string'||!f.sourceLabel.trim())fail('Source frame '+k+' needs its original source-label convention.');
  if(!Array.isArray(f.population)||f.population.length!==n){fail('Source frame '+k+' has the wrong cell count.');continue}
  let known=0,total=0;
  for(let i=0;i<n;i++){
   const p=f.population[i];
   if(data.valid[i]===0){if(p!==null)fail('No-data cell '+i+' must remain null, not zero or an estimate.');continue}
   if(p===null)continue;
   if(!finite(p)||p<0||p>1e12||!finite(p/data.areaKm2[i])){fail('Invalid population count or density in frame '+k+', cell '+i+'.');continue}
   known++;total+=p;
  }
  if(!known)fail('Source frame '+k+' has no known population values.');
  if(!finite(total)||total>1e12)fail('Source frame '+k+' exceeds the bounded population total.');
 }
 if(!integer(data.frames[0]?.yearBce)||data.frames[0].yearBce<MAX_YEAR||!integer(data.frames[data.frames.length-1]?.yearBce)||data.frames[data.frames.length-1].yearBce>MIN_YEAR)fail('Source frames must bracket the complete 3200–500 BCE atlas; extrapolation is not allowed.');
 return {valid:errors.length===0,errors};
}
function compensated(values){let sum=0,c=0;for(const value of values){const y=value-c,t=sum+y;c=(t-sum)-y;sum=t}return sum}
function createModel(data){
 const result=validate(data);if(!result.valid)throw new TypeError(result.errors.join(' '));
 const grid=Object.freeze({...data.grid}),coverage=Object.freeze({...data.coverage,bounds:Object.freeze([...data.coverage.bounds])}),area=Float64Array.from(data.areaKm2),sourceValid=Uint8Array.from(data.valid),frames=data.frames.map(f=>({yearBce:f.yearBce,sourceLabel:f.sourceLabel,population:Float64Array.from(f.population,p=>p===null?NaN:p)})),cache=new Map();
 const sourceMetadata=JSON.parse(JSON.stringify(data.sources)),metadata=JSON.parse(JSON.stringify(data.metadata||{})),sourceValidCells=sourceValid.reduce((a,b)=>a+b,0);let sampleBuilds=0;
 function bracket(y){for(let i=0;i<frames.length;i++){if(y===frames[i].yearBce)return {older:i,younger:i,fraction:0};if(i<frames.length-1&&frames[i].yearBce>y&&y>frames[i+1].yearBce)return {older:i,younger:i+1,fraction:(frames[i].yearBce-y)/(frames[i].yearBce-frames[i+1].yearBce)}}throw new RangeError('Population source frames do not bracket this year.')}
 function build(y){
  const b=bracket(y),older=frames[b.older],younger=frames[b.younger],population=new Float64Array(area.length),density=new Float64Array(area.length),valid=new Uint8Array(area.length),counts=[],areas=[];population.fill(NaN);density.fill(NaN);let validCells=0;
  for(let i=0;i<area.length;i++){
   const a=older.population[i],z=younger.population[i];if(!sourceValid[i]||!Number.isFinite(a)||!Number.isFinite(z))continue;
   const value=b.older===b.younger?a:a+(z-a)*b.fraction;
   if(!finite(value)||value<0)throw new RangeError('Interpolated source population is invalid.');
   population[i]=value;density[i]=value/area[i];valid[i]=1;counts.push(value);areas.push(area[i]);validCells++;
  }
  sampleBuilds++;return {yearBce:y,bracket:Object.freeze({older:older.yearBce,younger:younger.yearBce,fraction:b.fraction,olderLabel:older.sourceLabel,youngerLabel:younger.sourceLabel}),population,density,valid,totalPopulation:validCells?compensated(counts):NaN,coveredAreaKm2:compensated(areas),validCells,sourceValidCells,complete:validCells===sourceValidCells,noDataCells:area.length-validCells};
 }
 function sample(yearBce){
  if(!integer(yearBce)||yearBce<MIN_YEAR||yearBce>MAX_YEAR)throw new RangeError('Population display year must be an integer from 3200 to 500 BCE.');
  let value=cache.get(yearBce);if(value){cache.delete(yearBce);cache.set(yearBce,value)}else{value=build(yearBce);cache.set(yearBce,value);while(cache.size>3)cache.delete(cache.keys().next().value)}
  // Caller-owned arrays prevent an inspector or renderer from poisoning cached data.
  return Object.freeze({...value,population:new Float64Array(value.population),density:new Float64Array(value.density),valid:new Uint8Array(value.valid)});
 }
 return Object.freeze({sample,grid,coverage,get sources(){return JSON.parse(JSON.stringify(sourceMetadata))},get metadata(){return JSON.parse(JSON.stringify(metadata))},get years(){return frames.map(f=>f.yearBce)},get stats(){return {sampleBuilds,sampleCacheEntries:cache.size,sourceCells:area.length,sourceFrames:frames.length}},clear(){cache.clear()}});
}
return Object.freeze({validate,createModel,colorForDensity,densityScale:scale,MIN_YEAR,MAX_YEAR,MAX_CELLS,meaning:'Estimated total human population divided by the declared aggregated cell area in square kilometres. The fixed absolute colour scale is shared by all dates; visual smoothing does not create finer population observations.'});
});

/* A bounded source-grid raster on the existing flat map plane, warped once upstream. */
(function(root,factory){const api=factory(typeof module==='object'&&module.exports?require('./population24_core.js'):root.AncientWorldsPopulation);if(typeof module==='object'&&module.exports)module.exports=api;else root.AncientWorldsPopulationRenderer=api})(typeof globalThis!=='undefined'?globalThis:this,function(Core){
'use strict';
const finite=n=>typeof n==='number'&&Number.isFinite(n),factoryDefault=()=>typeof document!=='undefined'?document.createElement('canvas'):null;
function create({model,canvasFactory=factoryDefault}={}){
 if(!model||typeof model.sample!=='function'||!model.grid||!model.coverage)throw new TypeError('Population renderer needs a validated population model.');
 const fields=new Map(),screens=new Map();let fieldBuilds=0,maskBuilds=0,imageDraws=0,lastYear=null,lastReason='not-drawn';
 function keep(map,key,value,limit){map.delete(key);map.set(key,value);while(map.size>limit){const oldest=map.keys().next().value,entry=map.get(oldest);if(map===fields&&entry.canvas){entry.canvas.width=0;entry.canvas.height=0}map.delete(oldest)}return value}
 function use(map,key){if(!map.has(key))return null;const value=map.get(key);map.delete(key);map.set(key,value);return value}
 function affine(project){
  let a,e,n;try{a=project(0,0);e=project(1,0);n=project(0,1)}catch(_){return null}
  if(![a,e,n].every(p=>Array.isArray(p)&&p.length>=2&&p.slice(0,2).every(finite)))return null;
  const m={a:e[0]-a[0],b:e[1]-a[1],c:n[0]-a[0],d:n[1]-a[1],e:a[0],f:a[1]};
  // This contract prevents applying the 4% display curve twice.
  if(m.a<=0||m.d>=0||Math.abs(m.b)>1e-8||Math.abs(m.c)>1e-8)return null;
  let probe;try{probe=project(2,2)}catch(_){return null}
  if(!Array.isArray(probe)||probe.length<2||!probe.slice(0,2).every(finite)||Math.abs(probe[0]-(2*m.a+m.e))>1e-6||Math.abs(probe[1]-(2*m.d+m.f))>1e-6)return null;
  return m;
 }
 function field(year){
  let entry=use(fields,year);if(entry)return entry;
  const sample=model.sample(year),g=model.grid,canvas=canvasFactory(g.width,g.height);if(!canvas||typeof canvas.getContext!=='function')return null;
  canvas.width=g.width;canvas.height=g.height;const context=canvas.getContext('2d');if(!context||typeof context.putImageData!=='function'||typeof context.createImageData!=='function')return null;
  const image=context.createImageData(g.width,g.height),runs=[];
  for(let row=0;row<g.height;row++){
   let start=-1;
   for(let col=0;col<=g.width;col++){
    const i=row*g.width+col,known=col<g.width&&sample.valid[i]===1;
    if(known){if(start<0)start=col;image.data.set(Core.colorForDensity(sample.density[i]),i*4)}
    else if(start>=0){runs.push([g.west+start*g.stepDegrees,g.north-(row+1)*g.stepDegrees,g.west+col*g.stepDegrees,g.north-row*g.stepDegrees]);start=-1}
   }
  }
  context.putImageData(image,0,0);fieldBuilds++;
  entry={year,canvas,runs,totalPopulation:sample.totalPopulation,coveredAreaKm2:sample.coveredAreaKm2,validCells:sample.validCells,noDataCells:sample.noDataCells,bracket:sample.bracket};
  return keep(fields,year,entry,2);
 }
 function projectedMask(entry,m){
  const key=[entry.year,m.a,m.d,m.e,m.f].join('|');let value=use(screens,key);if(value)return value;
  value=entry.runs.map(b=>({x:b[0]*m.a+m.e,y:b[3]*m.d+m.f,w:(b[2]-b[0])*m.a,h:(b[1]-b[3])*m.d}));maskBuilds++;return keep(screens,key,value,4);
 }
 function draw(ctx,{project,view,bounds,landPath,year,strength=.5}={}){
  const result={drawn:false,year,sourceCellDegrees:model.grid.stepDegrees,sourceBased:true};
  const stop=reason=>{lastReason=reason;return {...result,reason}};
  if(!finite(strength)||strength<0||strength>1)return stop('invalid-strength');
  if(strength===0)return stop('hidden');
  if(!Number.isInteger(year)||year<Core.MIN_YEAR||year>Core.MAX_YEAR)return stop('invalid-year');
  if(!ctx||!['save','restore','drawImage','clip','beginPath','rect'].every(k=>typeof ctx[k]==='function')||typeof project!=='function')return stop('canvas-unavailable');
  if(!bounds||![bounds.x,bounds.y,bounds.width,bounds.height].every(finite)||bounds.width<=0||bounds.height<=0)return stop('invalid-bounds');
  const m=affine(project);if(!m)return stop('flat-map-plane-required');
  const b=model.coverage.bounds,x=b[0]*m.a+m.e,y=b[3]*m.d+m.f,w=(b[2]-b[0])*m.a,h=(b[1]-b[3])*m.d;
  if(x+w<bounds.x||x>bounds.x+bounds.width||y+h<bounds.y||y>bounds.y+bounds.height)return stop('outside-coverage');
  const entry=field(year);if(!entry)return stop('raster-unavailable');
  const mask=projectedMask(entry,m);if(!mask.length)return stop('source-data-unavailable');
  ctx.save();
  try{
   ctx.beginPath();for(const r of mask)ctx.rect(r.x,r.y,r.w,r.h);ctx.clip();
   if(landPath){try{ctx.clip(landPath)}catch(_){return stop('land-mask-unavailable')}}
   ctx.globalCompositeOperation='multiply';ctx.globalAlpha=(finite(ctx.globalAlpha)?ctx.globalAlpha:1)*strength;ctx.imageSmoothingEnabled=true;if('imageSmoothingQuality' in ctx)ctx.imageSmoothingQuality='high';
   ctx.drawImage(entry.canvas,x,y,w,h);imageDraws++;lastYear=year;lastReason='drawn';
  }finally{ctx.restore()}
  return {...result,drawn:true,totalPopulation:entry.totalPopulation,coveredAreaKm2:entry.coveredAreaKm2,validCells:entry.validCells,noDataCells:entry.noDataCells,bracket:entry.bracket,legendMaximumDensity:100,display:'Softened colour from a coarse source grid; no finer population data is inferred.'};
 }
 function clear(){for(const entry of fields.values()){entry.canvas.width=0;entry.canvas.height=0}fields.clear();screens.clear();lastReason='cleared'}
 return Object.freeze({draw,clear,get stats(){return {fieldBuilds,screenMaskBuilds:maskBuilds,imageDraws,fieldCacheEntries:fields.size,screenMaskCacheEntries:screens.size,lastYear,lastReason}}});
}
return Object.freeze({create});
});

const POPULATION24_CONFIG={"schemaVersion":1,"mode":"streamed","assetBase":"./","descriptor":{"url":"./assets/ca84e7f329ebdefd752c6c6bf7e8044eb6bba941eb9d72ef8653c0940fe415fc.json","bytes":635548,"sha256":"ca84e7f329ebdefd752c6c6bf7e8044eb6bba941eb9d72ef8653c0940fe415fc","mimeType":"application/json"},"data":null};
/* Optional rough population, independent of research-record density and old preferences. */
(function(){
'use strict';
if(window.population24&&typeof window.population24.open==='function')return;
if(typeof POPULATION24_CONFIG==='undefined'||typeof AncientWorldsPopulation==='undefined'||typeof AncientWorldsPopulationRenderer==='undefined'||typeof terrainLayer==='undefined'||typeof terrainLayer.render!=='function'){
 document.querySelector('.detail-hud')?.append(' · Population unavailable; map retained');return;
}
const config=POPULATION24_CONFIG,KEY='ancient-worlds.population24.v1',DEFAULT=Object.freeze({schemaVersion:1,enabled:false,strength:.55}),MAX_BYTES=2*1024*1024;
let settings={...DEFAULT},notice='',state='idle',lastError='',model=null,renderer=null,pending=null,attemptUsed=false,requestCount=0,generation=0,dataRevision=0,closed=false,suspended=false,view=null,renderFault=false,lastPaint=null,hudKey='',sampleKey='',sampleSummary=null,sourceFrames=[];
function validSettings(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['schemaVersion','enabled','strength'].includes(k))||value.schemaVersion!==1||typeof value.enabled!=='boolean'||typeof value.strength!=='number'||!Number.isFinite(value.strength)||value.strength<0||value.strength>1)throw new TypeError('Population appearance needs schema version 1, an enabled flag and strength from 0 to 1.');
 return {schemaVersion:1,enabled:value.enabled,strength:value.strength};
}
try{const stored=localStorage.getItem(KEY);if(stored){if(stored.length>8192)throw Error('oversize');settings=validSettings(JSON.parse(stored))}}catch(_){notice='Saved population preferences could not be read. The default off setting is retained.'}
const style=el('style');style.textContent=`.p24{--p24-ink:#e9dcc1;--p24-muted:#c3cbbd;--p24-amber:#dfbb82}.p24 p{font-size:13px;line-height:1.75}.p24-hero{padding:21px;margin:18px 0;border:1px solid #9a8763;border-radius:9px;background:linear-gradient(130deg,#443b2c,#243539)}.p24 h3{font:27px/1.3 Georgia,serif;color:#f0d6a8;margin:7px 0 15px}.p24 .p24-muted{font-size:12px;color:var(--p24-muted)}.p24-kicker{font-size:10px;letter-spacing:.13em;text-transform:uppercase;color:#d6b681}.p24-controls{display:grid;gap:14px;margin:20px 0}.p24-controls label{display:flex;align-items:center;gap:11px;flex-wrap:wrap;font-size:13px}.p24-controls input[type=range]{width:min(310px,100%)}.p24-actions{display:flex;gap:9px;flex-wrap:wrap;margin:17px 0}.p24-status{min-height:1.6em;color:#e0c38e;font-size:12px;line-height:1.65}.p24-sources{border-top:1px solid #6c7765;padding-top:16px;margin-top:20px}.p24-sources summary{cursor:pointer;color:#e0d3b4}.p24-sources a{overflow-wrap:anywhere}.p24-source{border-left:1px solid #8c9876;padding-left:13px;margin:18px 0}.p24-legend{margin-top:7px;padding-top:7px;border-top:1px solid #bda27666;max-width:310px}.p24-legend-title{color:#e4c493;font-size:10px;line-height:1.5}.p24-legend-meta{font-size:9px;line-height:1.5;color:#c0c9b8}.p24-legend-bar{height:6px;border-radius:3px;margin:6px 0 4px;border:1px solid #c5ad7d55}.p24-legend-ticks{height:13px;position:relative;font-size:8px;color:#d9cfb9}.p24-legend-ticks span{position:absolute;transform:translateX(-50%);white-space:nowrap}.p24-legend-ticks span:first-child{transform:none}.p24-legend-ticks span:last-child{transform:translateX(-100%)}.p24 .p24-legend{max-width:100%;padding:14px;border:1px solid #7c8169;border-radius:7px;background:#1d3031}.p24 .p24-legend-title{font-size:12px}.p24 .p24-legend-meta{font-size:11px}#population24Legend{width:270px;max-width:100%;box-sizing:border-box}#population24Legend .p24-legend-title,#population24Legend .p24-legend-meta{height:1.5em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}@media(max-width:620px){.p24-hero{padding:16px}.p24 h3{font-size:24px}.p24 p{font-size:12px}.p24-legend{max-width:270px}}`;document.head.append(style);
const tools=$('stage').querySelector('.maptools'),launch=btn(tools,'Population',()=>open());launch.id='population24Control';launch.setAttribute('aria-haspopup','dialog');
const hud=$('stage').querySelector('.detail-hud'),legend=createLegend();legend.root.id='population24Legend';legend.root.classList.add('hidden');hud?.append(legend.root);
let reader=null;try{if(typeof AncientWorldsAssets!=='undefined')reader=AncientWorldsAssets.create({baseURL:new URL(config.assetBase,location.href).href,maxActive:1,maxQueued:2})}catch(error){lastError=error.message}
const originalRender=terrainLayer.render,world=window.worldController,originalWorldMode=world?.setEnabled;
const living=()=>world?.enabled!==false,desired=()=>!closed&&!suspended&&settings.enabled&&living()&&year<=3200;
function repaint(){if(closed)return;curvaturePaintKey='';invalidate()}
function cancel(reason){
 generation++;if(pending){pending.controller.abort();pending=null;if(!model)attemptUsed=false}
 if(!model)state=attemptUsed&&lastError?'error':reason==='original'||reason==='suspended'?'paused':'idle';
}
function cachedSummary(){
 if(!model||year>3200)return null;const key=dataRevision+'|'+year;if(sampleKey===key)return sampleSummary;
 const s=model.sample(year);sampleKey=key;return sampleSummary={yearBce:s.yearBce,totalPopulation:s.totalPopulation,coveredAreaKm2:s.coveredAreaKm2,validCells:s.validCells,sourceValidCells:s.sourceValidCells,complete:s.complete,bracket:s.bracket};
}
function roundedTotal(value){if(!Number.isFinite(value))return 'unavailable';return Number(value.toPrecision(2)).toLocaleString('en-US')}
function statusText(){
 if(closed)return 'Population layer closed.';
 if(!settings.enabled)return 'Population shading is off. Enable it to load the study-window estimates.';
 if(!living())return 'Population shading is paused in Original map. Your population setting is retained for Living world.';
 if(year>3200)return 'Population estimates in this layer begin at 3200 BCE.';
 if(suspended)return 'Population loading is paused while this page is suspended.';
 if(state==='loading')return 'Loading population estimates · the map remains available.';
 if(renderFault)return 'Population shading is unavailable on this view. The map is retained; Retry can redraw the verified data.';
 if(state==='error'||state==='unavailable')return 'Population estimates could not be loaded or verified. The map remains available. Retry when ready.';
 if(lastPaint?.reason==='land-mask-pending')return 'Population shading is waiting for the land reference. The map remains available.';
 if(model){const s=cachedSummary();if(!s?.validCells)return 'Population estimates are unavailable at this date; unknown data is left unshaded.';return 'Baseline estimates · '+year+' BCE · substantial uncertainty remains.'}
 return 'Enable population density to inspect this optional layer.';
}
function gradient(){return 'linear-gradient(90deg,'+Array.from({length:33},(_,i)=>{const t=i/32,d=Math.expm1(t*Math.log1p(100)),c=AncientWorldsPopulation.colorForDensity(d);return 'rgba('+c[0]+','+c[1]+','+c[2]+','+(c[3]/255*settings.strength).toFixed(4)+') '+(t*100).toFixed(2)+'%'}).join(',')+')'}
function createLegend(){
 const root=el('section','p24-legend'),title=el('div','p24-legend-title','Population · estimated people/km² of land'),bar=el('div','p24-legend-bar'),ticks=el('div','p24-legend-ticks'),meta=el('div','p24-legend-meta');
 root.setAttribute('aria-label','Population density legend');for(const stop of AncientWorldsPopulation.densityScale){const span=el('span','',stop.density===100?'100+':String(stop.density));span.style.left=(Math.log1p(stop.density)/Math.log1p(100)*100)+'%';ticks.append(span)}root.append(title,bar,ticks,meta);return {root,title,bar,ticks,meta};
}
function refresh(){
 if(closed)return;const active=settings.enabled&&living()&&!suspended,visible=active,status=statusText(),key=[settings.enabled,settings.strength,living(),suspended,state,renderFault,dataRevision,year,lastPaint?.drawn||false,lastPaint?.reason||'',notice].join('|');
 if(key!==hudKey){hudKey=key;const known=Boolean(model&&cachedSummary()?.validCells),landPending=lastPaint?.reason==='land-mask-pending';launch.classList.toggle('active',settings.enabled);launch.setAttribute('title','Population shading '+(settings.enabled?'on':'off')+' · open controls');legend.root.classList.toggle('hidden',!visible);legend.bar.style.background=gradient();const inkVisible=known&&!landPending&&!renderFault&&state==='ready';legend.bar.style.visibility=inkVisible?'visible':'hidden';legend.ticks.style.visibility=inkVisible?'visible':'hidden';
  legend.meta.textContent=landPending?'Land reference pending · shading paused':known&&!renderFault&&state==='ready'?(year+' BCE · '+(lastPaint?.reason==='outside-coverage'?'outside this layer’s coverage':'rough baseline · 0.5° cells')):state==='loading'?'Loading population estimates…':model&&!renderFault&&state==='ready'?'No population estimate at this date':'Population unavailable · use Retry';
 }
 if(view?.shell?.isConnected&&$('modal').contains(view.shell)&&!$('modalShade').classList.contains('hidden')&&view.key!==key){
  view.key=key;
  view.enabled.checked=settings.enabled;view.strength.value=String(Math.round(settings.strength*100));view.percent.textContent=Math.round(settings.strength*100)+'%';view.status.textContent=[status,notice].filter(Boolean).join(' ');view.retry.disabled=!settings.enabled||state==='loading'||!living()||suspended;
  const s=model?cachedSummary():null;view.sample.textContent=s?.validCells?'At '+year+' BCE, counts are interpolated between '+s.bracket.olderLabel+' and '+s.bracket.youngerLabel+'. '+(s.complete?'Study-window total':'Known-cell subtotal')+' about '+roundedTotal(s.totalPopulation)+' inhabitants.':'';
  view.legend.bar.style.background=gradient();view.legend.meta.textContent='Fixed absolute scale at every date. Shading intensity changes appearance, not population estimates.';
  if(view.sourceRevision!==dataRevision){populateSources(view.sourceRows);view.sourceRevision=dataRevision}
 }
}
function adopt(candidate){
 const checked=AncientWorldsPopulation.validate(candidate);if(!checked.valid)throw new TypeError(checked.errors.join(' '));
 const next=AncientWorldsPopulation.createModel(candidate),paint=AncientWorldsPopulationRenderer.create({model:next});
 renderer?.clear();model?.clear();model=next;renderer=paint;sourceFrames=candidate.frames.map(f=>({yearBce:f.yearBce,sourceLabel:f.sourceLabel}));dataRevision++;sampleKey='';sampleSummary=null;state='ready';lastError='';renderFault=false;lastPaint=null;
}
function ensure(){
 if(!desired()||model||pending||attemptUsed)return pending?.promise||Promise.resolve(Boolean(model));
 attemptUsed=true;state='loading';lastError='';const job={id:++generation,controller:new AbortController(),promise:null};pending=job;
 job.promise=Promise.resolve().then(()=>{
  if(job.id!==generation||job.controller.signal.aborted||!desired())throw Object.assign(new Error('Population load canceled'),{name:'AbortError'});
  if(config.mode==='embedded')return config.data;
  if(config.mode!=='streamed'||!reader||!/^https?:$/.test(location.protocol))throw Error('Use the local browser launcher or online game for streamed population data.');
  requestCount++;return reader.json(config.descriptor,{signal:job.controller.signal,maxBytes:MAX_BYTES});
 }).then(candidate=>{if(job.id!==generation||!desired()||job.controller.signal.aborted)return false;adopt(candidate);repaint();refresh();return true}).catch(error=>{
  if(job.id!==generation||closed||job.controller.signal.aborted)return false;
  state='error';lastError=error?.message||'Population data unavailable';refresh();return false;
 }).finally(()=>{if(pending===job)pending=null});refresh();return job.promise;
}
function setSettings(candidate){if(closed)return {...settings};const next=validSettings(candidate);settings=next;notice='';if(!settings.enabled)cancel('off');else if(!living())cancel('original');repaint();refresh();if(desired())void ensure();return {...settings}}
function setEnabled(value){if(typeof value!=='boolean')throw new TypeError('Population enabled must be boolean.');return setSettings({...settings,enabled:value})}
function setStrength(value){return setSettings({...settings,strength:value})}
function save(){if(closed)return false;try{localStorage.setItem(KEY,JSON.stringify(settings));notice='Population appearance saved on this device.'}catch(_){notice='Device preferences could not be saved. The current population drawing is retained.'}refresh()}
function reset(){if(closed)return false;setSettings({...DEFAULT});try{localStorage.removeItem(KEY);notice='Default population appearance restored; only its device preference was cleared.'}catch(_){notice='Default population appearance restored; the device preference could not be cleared.'}refresh()}
function retry(){if(closed||!settings.enabled||!living()||suspended)return Promise.resolve(false);if(model){renderer.clear();renderFault=false;lastPaint=null;state='ready';lastError='';repaint();refresh();return Promise.resolve(true)}cancel('retry');attemptUsed=false;state='idle';return ensure()}
function reconcileMode(){if(closed)return;if(!living()||suspended||year>3200){cancel(!living()?'original':suspended?'suspended':'outside-data-window');lastPaint=null}else if(desired())void ensure();refresh()}
function wrappedRender(context,options={}){
 const result=originalRender.apply(this,arguments);if(closed)return result;
 if(!living()||suspended||year>3200){if(pending)cancel(!living()?'original':suspended?'suspended':'outside-data-window');lastPaint=null;refresh();return result}
 if(settings.enabled&&renderer&&!renderFault){
  if(!options.landPath){lastPaint={drawn:false,reason:'land-mask-pending'};refresh();return result}
  let painted=null,last=null;try{
   const draw=project=>{const value=renderer.draw(context,{project,view:current,bounds:options.bounds,landPath:options.landPath,year,strength:settings.strength});last=value;if(value.drawn)painted=value};
   if(typeof worldCopies==='function')worldCopies(options.project,options.bounds,draw);else draw(options.project);
   lastPaint=painted||last||{drawn:false,reason:'outside-coverage'};
   if(['canvas-unavailable','flat-map-plane-required','raster-unavailable','land-mask-unavailable'].includes(lastPaint.reason)){renderFault=true;lastError=lastPaint.reason}
  }catch(error){renderFault=true;lastError=error?.message||'Population rendering unavailable';lastPaint=null}
 }
 refresh();return result;
}
terrainLayer.render=wrappedRender;
function wrappedMode(){const result=originalWorldMode.apply(this,arguments);reconcileMode();return result}
if(world&&typeof originalWorldMode==='function')world.setEnabled=wrappedMode;
const observer=typeof MutationObserver==='function'?new MutationObserver(reconcileMode):null;observer?.observe(document.body,{attributes:true,attributeFilter:['class']});
const offMap=window.mapView?.subscribe(()=>{if(!closed){reconcileMode();refresh()}});
function populateSources(rows){
 rows.replaceChildren();if(!model)return;
 for(const s of model.sources){const row=el('section','p24-source');p(row,s.title||s.id);for(const key of ['author','authors','attribution','license','access','meaning'])if(s[key])p(row,Array.isArray(s[key])?s[key].join(', '):String(s[key]),'p24-muted');if(/^https?:\/\//.test(s.url||'')){const link=el('a','source','Open source ↗');link.href=s.url;link.target='_blank';link.rel='noopener noreferrer';row.append(link)}rows.append(row)}
}
function sourceDetails(parent){
 const details=el('details','p24-sources');details.append(el('summary','','Sources, method and uncertainty'));
 p(details,'HYDE 3.3 population counts include urban and rural inhabitants. Ancient populations are reconstructed estimates with substantial uncertainty. This first layer shows the published baseline; uncertainty ranges are not displayed.');
 p(details,'The study window is 20°E–80°E and 4°N–50°N. Unshaded areas outside this window are outside this layer’s coverage. They do not indicate an absence of people. Counts from the source 5-arcminute cells are summed into 0.5° cells; density uses their aggregated HYDE land area.');
 p(details,'Counts are linearly interpolated between the coarse source dates. The colour field is softened for display, without creating finer local observations as you zoom. All dates use one fixed absolute density scale.');
 p(details,'The source folder’s 0 AD label is retained as the numeric interpolation anchor 0. This population layer displays 3200–500 BCE; this does not assert an actual historical year zero.');
 p(details,'The downloaded grid README states CC BY 3.0, while the data portal lists CC BY 4.0. Both notices and source provenance are retained with the dataset.');
 const a=el('a','source','HYDE 3.3 dataset, source documentation and notices ↗');a.href='https://doi.org/10.24416/UU01-94FNH0';a.target='_blank';a.rel='noopener noreferrer';details.append(a);
 const rows=el('div');populateSources(rows);details.append(rows);parent.append(details);return rows;
}
function open(){
 if(closed)return null;window.worldController?.pauseJourney?.();const box=modal('Population through time'),shell=el('section','p24'),hero=el('section','p24-hero');
 hero.append(el('div','p24-kicker','HUMAN POPULATION · A ROUGH RECONSTRUCTION'),el('h3','','People across the landscape'));p(hero,'Explore estimated human population density as the shared timeline changes. The shading includes urban and rural inhabitants and remains independent of kingdoms, ecology and this project’s research focus.');shell.append(hero);
 const controls=el('div','p24-controls'),enabledRow=el('label'),enabled=el('input');enabled.type='checkbox';enabled.checked=settings.enabled;enabled.setAttribute('aria-label','Show population density');enabled.onchange=()=>setEnabled(enabled.checked);enabledRow.append(enabled,document.createTextNode('Show population density'));controls.append(enabledRow);
 const strengthRow=el('label','','Shading intensity'),strength=el('input'),percent=el('span');strength.type='range';strength.min=0;strength.max=100;strength.step=1;strength.value=String(Math.round(settings.strength*100));strength.setAttribute('aria-label','Population shading intensity');strength.oninput=()=>setStrength(Number(strength.value)/100);strengthRow.append(strength,percent);controls.append(strengthRow);shell.append(controls);
 const status=el('p','p24-status');status.setAttribute('role','status');shell.append(status);const sample=el('p','p24-muted');shell.append(sample);const key=createLegend();shell.append(key.root);
 const actions=el('div','p24-actions');btn(actions,'Save population appearance',save);btn(actions,'Reset population appearance',reset);const retryButton=btn(actions,'Retry population data',()=>void retry());shell.append(actions);const sourceRows=sourceDetails(shell);box.append(shell);view={box,shell,enabled,strength,percent,status,sample,legend:key,retry:retryButton,sourceRows,sourceRevision:dataRevision};refresh();return box;
}
function pagehide(event){suspended=true;cancel('suspended');if(!event?.persisted)close();else refresh()}
function pageshow(){if(closed)return;suspended=false;reconcileMode();repaint()}
function close(){
 if(closed)return;closed=true;cancel('closed');observer?.disconnect();offMap?.();window.removeEventListener('pagehide',pagehide);window.removeEventListener('pageshow',pageshow);renderer?.clear();model?.clear();
 if(terrainLayer.render===wrappedRender)terrainLayer.render=originalRender;if(world&&world.setEnabled===wrappedMode)world.setEnabled=originalWorldMode;
 legend.root.remove();launch.remove();style.remove();view=null;state='closed';curvaturePaintKey='';invalidate();
}
window.addEventListener('pagehide',pagehide);window.addEventListener('pageshow',pageshow);
window.population24={open,setEnabled,setStrength,setSettings,retry,save,reset,close,get settings(){return {...settings}},get state(){return state},get stats(){return {state,enabled:settings.enabled,living:living(),closed,suspended,requestCount,automaticAttemptUsed:attemptUsed,pending:Boolean(pending),dataRevision,renderFault,lastError,render:renderer?.stats||null,assets:reader?.stats||null,sourceFrames:sourceFrames.map(f=>({...f}))}},get summary(){const s=closed?null:cachedSummary();return s?{...s,bracket:{...s.bracket}}:null},get densityScale(){return AncientWorldsPopulation.densityScale}};
reconcileMode();refresh();
})();

/* Source-qualified historical names. No translation, transliteration generation or geographic inference. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.AncientWorldsNames25=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const MIN_YEAR=500,MAX_YEAR=3200;
const SCRIPT_RANGES=Object.freeze({Cuneiform:[[0x12000,0x123ff],[0x12400,0x1254f]],EgyptianHieroglyphs:[[0x13000,0x1342f]],Phoenician:[[0x10900,0x1091f]],Ugaritic:[[0x10380,0x1039f]],ImperialAramaic:[[0x10840,0x1085f]],OldPersian:[[0x103a0,0x103df]],Hebrew:[[0x0590,0x05ff]],OldSouthArabian:[[0x10a60,0x10a7f]]});
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_:./-]{1,128}$/.test(s),plain=(s,max=3000)=>typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[\u0000-\u0008\u000b-\u001f\u007f\u202a-\u202e\u2066-\u2069<>]/.test(s);
const integer=(n,a,b)=>Number.isInteger(n)&&n>=a&&n<=b;
function validate(data){
 const errors=[];const check=(ok,message)=>{if(!ok)errors.push(message);return ok};
 if(!check(data&&typeof data==='object'&&!Array.isArray(data),'Historical-name data must be an object.'))return {valid:false,errors};
 check(data.schemaVersion===1,'Unsupported historical-name schema.');
 const languages=Array.isArray(data.languages)?data.languages:[],sources=Array.isArray(data.sources)?data.sources:[],forms=Array.isArray(data.forms)?data.forms:[];
 check(languages.length>0&&languages.length<=16,'Between one and sixteen languages are required.');check(sources.length>0&&sources.length<=200,'Between one and two hundred sources are required.');check(forms.length>0&&forms.length<=500,'Between one and five hundred historical forms are required.');
 const langs=new Map(),sourceIds=new Set(),formIds=new Set(),ranges=new Map();
 for(const l of languages){if(!l||typeof l!=='object'){check(false,'Invalid language record.');continue}check(id(l.id)&&!langs.has(l.id),'Language identifiers must be valid and unique.');check(plain(l.label,120),'Language label is required.');check(Object.hasOwn(SCRIPT_RANGES,l.script),'Unsupported or missing script.');check(['ltr','rtl'].includes(l.direction),'Explicit language direction is required.');check(id(l.fontKey),'A bundled font key is required.');langs.set(l.id,l)}
 for(const s of sources){if(!s||typeof s!=='object'){check(false,'Invalid source record.');continue}check(id(s.id)&&!sourceIds.has(s.id),'Source identifiers must be valid and unique.');sourceIds.add(s.id);check(plain(s.title,500),'A source title is required.');let safe=false;try{const u=new URL(s.url);safe=u.protocol==='https:'&&!u.username&&!u.password}catch(_){}check(safe,'Source URLs must use HTTPS without credentials.');}
 for(const f of forms){
  if(!f||typeof f!=='object'){check(false,'Invalid historical form.');continue}
  check(id(f.id)&&!formIds.has(f.id),'Historical-form identifiers must be valid and unique.');formIds.add(f.id);
  const language=langs.get(f.languageId);check(!!language,'A historical form must reference an entered language.');
  check(plain(f.english,250),'An English identification is required.');check(plain(f.transliteration,250),'A source transliteration is required.');check(['endonym','historical-name'].includes(f.nameKind),'A historical name kind is required.');
  const points=typeof f.text==='string'?[...f.text]:[];check(points.length>0&&points.length<=96&&f.text===f.text.trim(),'A complete original-script name is required.');
  const scriptRanges=SCRIPT_RANGES[language?.script]||[];check(points.every(c=>c===' '||scriptRanges.some(([a,b])=>c.codePointAt(0)>=a&&c.codePointAt(0)<=b))&&points.some(c=>c!==' '),'Original text must use the declared script, without bidi controls or editorial ASCII substitutes.');
  check(plain(f.attestationNote),'Attestation information is required.');check(plain(f.displayNote),'The historical display envelope must be explained.');
  const dates=f.dates,validDates=!!dates&&integer(dates.startBce,MIN_YEAR,MAX_YEAR)&&integer(dates.endBce,MIN_YEAR,MAX_YEAR)&&dates.startBce>=dates.endBce;check(validDates,'Historical-name display dates must be explicit within 3200–500 BCE.');check(integer(f.priority,0,100),'An explicit integer variant priority is required.');
  check(Array.isArray(f.sourceRefs)&&f.sourceRefs.length>0&&f.sourceRefs.length<=12,'A historical form requires source references.');for(const ref of Array.isArray(f.sourceRefs)?f.sourceRefs:[])check(ref&&sourceIds.has(ref.sourceId)&&plain(ref.locator,1000),'Each source reference needs an entered source and locator.');
  check(Array.isArray(f.targets)&&f.targets.length>0&&f.targets.length<=12,'A historical form requires exact atlas targets.');const seen=new Set();
  for(const t of Array.isArray(f.targets)?f.targets:[]){if(!check(t&&['place','period'].includes(t.type)&&id(t.id),'Historical names may target only an exact place or period identifier.'))continue;const key=t.type+'|'+t.id;check(!seen.has(key),'Repeated target in one historical form.');seen.add(key);if(validDates){const prior=ranges.get(key)||[];for(const p of prior)check(p.priority!==f.priority||dates.endBce>p.dates.startBce||dates.startBce<p.dates.endBce,'Overlapping variants need different explicit priorities: '+key);prior.push(f);ranges.set(key,prior)}}
 }
 return {valid:errors.length===0,errors};
}
function freeze(value){if(value&&typeof value==='object'){for(const v of Object.values(value))freeze(v);Object.freeze(value)}return value}
function create(data){
 const proof=validate(data);if(!proof.valid)throw new TypeError(proof.errors.join(' '));
 const copy=JSON.parse(JSON.stringify(data)),languages=copy.languages,sources=copy.sources,byLanguage=new Map(languages.map(l=>[l.id,l]));
 const forms=copy.forms.map(f=>{const l=byLanguage.get(f.languageId);return freeze({...f,languageLabel:l.label,script:l.script,direction:l.direction,fontKey:l.fontKey,sourceIds:[...new Set(f.sourceRefs.map(r=>r.sourceId))]})});
 const index=new Map();for(const form of forms)for(const target of form.targets){const key=target.type+'|'+target.id;if(!index.has(key))index.set(key,[]);index.get(key).push(form)}for(const list of index.values())list.sort((a,b)=>b.priority-a.priority||a.id.localeCompare(b.id));
 function lookup(type,targetId,yearBce){if(!['place','period'].includes(type)||!id(targetId)||!integer(yearBce,MIN_YEAR,MAX_YEAR))return null;return (index.get(type+'|'+targetId)||[]).find(f=>yearBce<=f.dates.startBce&&yearBce>=f.dates.endBce)||null}
 return Object.freeze({lookup,forms:Object.freeze(forms),languages:freeze(languages),sources:freeze(sources),coverage:copy.coverage?freeze(copy.coverage):null});
}
return Object.freeze({validate,create,MIN_YEAR,MAX_YEAR,SCRIPT_RANGES});
});

const NAMES25_CONFIG={"schemaVersion":1,"data":{"schemaVersion":1,"languages":[{"id":"sux","label":"Sumerian (written reference)","script":"Cuneiform","direction":"ltr","fontKey":"cuneiform"},{"id":"akk","label":"Akkadian","script":"Cuneiform","direction":"ltr","fontKey":"cuneiform"},{"id":"egy","label":"Egyptian","script":"EgyptianHieroglyphs","direction":"ltr","fontKey":"egyptian-hieroglyphs"},{"id":"hit","label":"Hittite","script":"Cuneiform","direction":"ltr","fontKey":"cuneiform"},{"id":"uga","label":"Ugaritic","script":"Ugaritic","direction":"ltr","fontKey":"ugaritic"},{"id":"phn","label":"Phoenician","script":"Phoenician","direction":"rtl","fontKey":"phoenician"},{"id":"peo","label":"Old Persian","script":"OldPersian","direction":"ltr","fontKey":"old-persian"},{"id":"obm","label":"Moabite","script":"Phoenician","direction":"rtl","fontKey":"phoenician"}],"sources":[{"id":"L25-EPSD-UNUG","title":"ePSD2, Unug, o0048210","url":"https://oracc2.museum.upenn.edu/epsd2/cbd/sux/o0048210.html","accessed":"2026-11-16","institution":"University of Pennsylvania / Oracc","evidence":"Unicode spelling table and corpus-period list"},{"id":"L25-EPSD-URIM","title":"ePSD2 royal glossary, Urim, o0048262","url":"https://build-oracc.museum.upenn.edu/epsd2/royal/cbd/qpn-x-places/U.html","accessed":"2026-11-16","institution":"University of Pennsylvania / Oracc","evidence":"Unicode spelling table and ED IIIb / Ur III / Old Babylonian distribution"},{"id":"L25-EPSD-NIBRU","title":"ePSD2, Nibru, o0046646","url":"https://oracc.museum.upenn.edu/epsd2/cbd/sux/o0046646.html","accessed":"2026-11-16","institution":"University of Pennsylvania / Oracc","evidence":"Unicode spelling table and corpus periods"},{"id":"L25-EPSD-LARSAM","title":"ePSD2 royal glossary, Larsam, o0045754","url":"https://oracc.museum.upenn.edu/epsd2/royal/cbd/qpn-x-places/onebigfile.html","accessed":"2026-11-16","institution":"University of Pennsylvania / Oracc","evidence":"Unicode spelling table, ED IIIb and Old Babylonian attestations"},{"id":"L25-EPSD-ERIDUG","title":"ePSD2, Eridug, o0044493","url":"https://oracc.museum.upenn.edu/epsd2/cbd/sux/o0044493.html","accessed":"2026-11-16","institution":"University of Pennsylvania / Oracc","evidence":"Unicode spelling table and corpus periods"},{"id":"L25-BTMAO-BABILI","title":"Babylonian Topographical Material Online, Babili","url":"https://oracc.museum.upenn.edu/btmao/cbd/qpn-x-places/B.html","accessed":"2026-11-16","institution":"Oracc / Babylonian Topographical Material Online","evidence":"Babili glossary gives the written form KÁ.DINGIR.RA.KI"},{"id":"L25-SAA13-ASSUR","title":"State Archives of Assyria 13, place glossary: Aššur","url":"https://oracc.museum.upenn.edu/saao/saa13/cbd/qpn-x-places/onebigfile.html","accessed":"2026-11-16","institution":"State Archives of Assyria Online / Oracc","evidence":"Neo-Assyrian corpus gives URU.aš-šur"},{"id":"L25-DCCLT-NINUA","title":"Digital Corpus of Cuneiform Lexical Texts: Ninua","url":"https://build-oracc.museum.upenn.edu/dcclt/cbd/qpn-x-places/summaries.html","accessed":"2026-11-16","institution":"University of California, Berkeley / Oracc","evidence":"Ninua, Old Babylonian and Neo-Assyrian, written ni-nu-a"},{"id":"L25-OSL","title":"Oracc Sign List: authoritative sign-to-Unicode mapping","url":"https://raw.githubusercontent.com/oracc/osl/master/00lib/osl.asl","accessed":"2026-11-16","institution":"Oracc","licenseNote":"The ASL source declares CC0.","evidence":"Mapping used only where a source provides sign transliteration rather than an already encoded word"},{"id":"L25-TLA-70010","title":"Thesaurus Linguae Aegyptiae, Mn-nfr — Memphis (lemma 70010)","url":"https://tla.digital/lemma/70010","accessed":"2026-11-16","institution":"Berlin-Brandenburg Academy of Sciences and Humanities / Saxon Academy of Sciences in Leipzig","evidence":"Egyptian lemma, normalized Unicode spelling or explicitly listed spelling variant, and corpus attestation span","renderingNotice":"Linear normalized spelling; no claim to reproduce a particular inscription layout or paleographic hand."},{"id":"L25-TLA-43350","title":"Thesaurus Linguae Aegyptiae, Wꜣs.t — Thebes (lemma 43350)","url":"https://tla.digital/lemma/43350","accessed":"2026-11-16","institution":"Berlin-Brandenburg Academy of Sciences and Humanities / Saxon Academy of Sciences in Leipzig","evidence":"Egyptian lemma, normalized Unicode spelling or explicitly listed spelling variant, and corpus attestation span","renderingNotice":"Linear normalized spelling; no claim to reproduce a particular inscription layout or paleographic hand."},{"id":"L25-TLA-22850","title":"Thesaurus Linguae Aegyptiae, Jwn.w — Heliopolis (lemma 22850)","url":"https://tla.digital/lemma/22850","accessed":"2026-11-16","institution":"Berlin-Brandenburg Academy of Sciences and Humanities / Saxon Academy of Sciences in Leipzig","evidence":"Egyptian lemma, normalized Unicode spelling or explicitly listed spelling variant, and corpus attestation span","renderingNotice":"Linear normalized spelling; no claim to reproduce a particular inscription layout or paleographic hand."},{"id":"L25-TLA-103","title":"Thesaurus Linguae Aegyptiae, Ꜣbḏ.w — Abydos (lemma 103)","url":"https://tla.digital/lemma/103","accessed":"2026-11-16","institution":"Berlin-Brandenburg Academy of Sciences and Humanities / Saxon Academy of Sciences in Leipzig","evidence":"Egyptian lemma, normalized Unicode spelling or explicitly listed spelling variant, and corpus attestation span","renderingNotice":"Linear normalized spelling; no claim to reproduce a particular inscription layout or paleographic hand."},{"id":"L25-TLA-81","title":"Thesaurus Linguae Aegyptiae, Ꜣbw — Elephantine (lemma 81)","url":"https://tla.digital/lemma/81","accessed":"2026-11-16","institution":"Berlin-Brandenburg Academy of Sciences and Humanities / Saxon Academy of Sciences in Leipzig","evidence":"Egyptian lemma, normalized Unicode spelling or explicitly listed spelling variant, and corpus attestation span","renderingNotice":"Linear normalized spelling; no claim to reproduce a particular inscription layout or paleographic hand."},{"id":"L25-TLA-233","title":"Thesaurus Linguae Aegyptiae, Ꜣḫ.t-Jtn — Akhetaten (lemma 233)","url":"https://tla.digital/lemma/233","accessed":"2026-11-16","institution":"Berlin-Brandenburg Academy of Sciences and Humanities / Saxon Academy of Sciences in Leipzig","evidence":"Egyptian lemma, normalized Unicode spelling or explicitly listed spelling variant, and corpus attestation span","renderingNotice":"Linear normalized spelling; no claim to reproduce a particular inscription layout or paleographic hand."},{"id":"L25-TLA-99860","title":"Thesaurus Linguae Aegyptiae, Ḥw.t-wꜥr.t — Avaris (lemma 99860)","url":"https://tla.digital/lemma/99860","accessed":"2026-11-16","institution":"Berlin-Brandenburg Academy of Sciences and Humanities / Saxon Academy of Sciences in Leipzig","evidence":"Canonical identifier of the Avaris place lemma. Direct page not inspected beyond verification gate; exact name, glyphs, place classification and corpus span are confirmed in its related PLACE99860 listing on primary TLA44740, separately cited.","renderingNotice":"Linear normalized spelling; no claim to reproduce a particular inscription layout or paleographic hand."},{"id":"L25-LAMAN-HATTUSA","title":"LAMAN: names in Hittite texts, CTH 14","url":"https://laman.hittites.org/cth/14/","accessed":"2026-11-16","authors":"M. Ali Akman, Michele Cammarosano, Adam Kryszeń","licenseNote":"Page declares CC BY-SA 4.0.","evidence":"KUB 36.100 reverse 5, URU ḫa-at-tu-ša, text classified Old/Middle Hittite with uncertainty"},{"id":"L25-UGARIT-DUL","title":"G. del Olmo Lete, El vocabulario de la agricultura de Ugarit, Aula Orientalis 37/1 (2019), 5–24","url":"https://www.ub.edu/ipoa/wp-content/uploads/2021/07/20191AuOrDelOlmo.pdf","accessed":"2026-11-16","institution":"University of Barcelona","evidence":"Page5 explicitly identifies ủgrt / ú-ga-rí-it as both city and territory; cites DUL27–28 for textual references"},{"id":"L25-UGARIT-RSO12","title":"D. Pardee, Les textes rituels, Ras Shamra-Ougarit XII","url":"https://www.mission-ougarit.fr/wp-content/pdf/mission_ougarit_publication_rso_121.pdf","accessed":"2026-11-16","institution":"Mission archéologique de Ras Shamra–Ougarit","evidence":"Primary scholarly edition of Ugaritic ritual corpus; Ugarit name written ùgrt"},{"id":"L25-UNICODE-UGAR","title":"Unicode character reference: Ugaritic","url":"https://www.unicode.org/charts/PDF/U10380.pdf","accessed":"2026-11-16","evidence":"U+1039C U, U+10382 GAMLA, U+10397 RASHA, U+1039A TO; character identities only, no chart images reproduced"},{"id":"L25-OXFORD-GBL","title":"The Semantics of Word Division in Northwest Semitic Writing Systems, section3.4.2","url":"https://ora.ox.ac.uk/objects/uuid:274e4b96-1684-416f-b06e-85148be80c89/files/sk3569535f","accessed":"2026-11-16","institution":"Oxford Research Archive","evidence":"KAI1.1,4.1 and7.2: mlk gbl, king of Byblos; indexed scholarly text inspected; direct download returned403"},{"id":"L25-UNICODE-PHNX","title":"Unicode character reference: Phoenician","url":"https://www.unicode.org/charts/PDF/U10900.pdf","accessed":"2026-11-16","evidence":"U+10902 GAML, U+10901 BET, U+1090B LAMD; character identities only, no chart images reproduced"},{"id":"L25-IRANICA-PARSA","title":"A. Shapur Shahbazi, Persepolis, Encyclopaedia Iranica","url":"https://www.iranicaonline.org/articles/persepolis/","accessed":"2026-11-16","evidence":"Names Persepolis as the acropolis of the city of Pārsa; publication2009, update2016"},{"id":"L25-IRANICA-CAPITALS","title":"Capital Cities, Encyclopaedia Iranica","url":"https://www.iranicaonline.org/articles/capital-cities/","accessed":"2026-11-16","evidence":"City of Pārsa construction began under Darius about520BCE"},{"id":"L25-UNICODE-XPEO","title":"Unicode character reference: Old Persian","url":"https://www.unicode.org/charts/PDF/U103A0.pdf","accessed":"2026-11-16","evidence":"U+103B1 PA, U+103A0 A, U+103BC RA, U+103BF SA; character identities only, no chart images reproduced"},{"id":"L25-TEIXIDOR-GBL","title":"Javier Teixidor, L’inscription d’Ahiram à nouveau, Syria64 (1987),137–140","url":"https://www.persee.fr/doc/syria_0039-7946_1987_num_64_1_6979","institution":"CNRS / Syria","evidence":"Primary epigraphic re-edition, p137: KAI1 line1 GBL; Ahiram inscription c1000BCE. Full page inspected.","accessed":"2026-11-16"},{"id":"L25-MNAMON-TYRE","title":"Mnamon: Ugaritic, Letter RS18.031 / KTU2.38","url":"https://mnamon.sns.it/index.php?id=30&lang=en&page=Esempi","institution":"Scuola Normale Superiore","evidence":"Primary letter transcription and translation, lines3 and12: ṣr = Tyre; Bordreuil/Pardee, ManualofUgaritic2009 text26; Hoftijzer1979 and Cunchillos1989 references. Corpus14th–12thcenturyBCE.","accessed":"2026-11-16"},{"id":"L25-ELAYI-PHN","title":"Josette Elayi, An Updated Chronology of the Reigns of Phoenician Kings during the Persian Period (539–333BCE),2006","url":"https://www.digitorient.com/wp/wp-content/uploads/2006/10/2Updated%20Chronology1.pdf","institution":"CNRS, Paris; author-hosted scholarly research","evidence":"PDF p4 explicitly gives Phoenician city names ṢDN, ṢR and GBL. PDF pp6–7 distinguish Sidonian chronology proposals, favor sixth-century context; specific reign bounds remain approximate. Full PDF inspected; text extraction corrupts ṣ, checked against visible PDF.","accessed":"2026-11-16"},{"id":"L25-UNIBO-ESHMUNAZAR","title":"The Phoenician Inscription of Eshmunazar: university text and translation","url":"https://spec.unibo.it/beni-archeologici/it/ammissione/fenicio.pdf/@@download/file/fenicio.pdf","institution":"University of Bologna","evidence":"KAI14 lines16/18: bṣdn, in Sidon; standalone consonantal toponym ṣdn identified by exact word segmentation, not plural demonym ṣdnm. Full primary text transcription and translation inspected.","accessed":"2026-11-16"},{"id":"L25-LAMAN-HATTI-OLD","title":"LAMAN, KBo10.2 / CTH4.II.A, Annals of ḪattušiliI","url":"https://laman.hittites.org/fragment/4704/","institution":"University of Naples; M.Ali Akman, Michele Cammarosano, Adam Kryszeń","license":"CC BY-SA4.0","evidence":"ColumnI line2 complete ḫa-at-ti with KUR URU classifiers; text concerns OldKingdom ḪattušiliI but extant copy classified jh (NewHittite). Full entry inspected.","accessed":"2026-11-16"},{"id":"L25-LAMAN-HATTI-LATE","title":"LAMAN, CTH68, Treaty of MuršiliII with Kupanta-Kurunta of Mira and Kuwaliya","url":"https://laman.hittites.org/cth/68/","institution":"University of Naples; M.Ali Akman, Michele Cammarosano, Adam Kryszeń","license":"CC BY-SA4.0","evidence":"KBo5.13 II26′ and KUB6.44 I2/IV35′: complete ḫa-at-ti with KUR URU. NewHittite text witnesses; full page inspected.","accessed":"2026-11-16"},{"id":"L25-KLOEKHORST-HATTI","title":"Alwin Kloekhorst, The Phonetics and Phonology of Hittite Intervocalic Fortis and Lenis Stops, BibliothecaOrientalis78 (2021)","url":"https://www.kloekhorst.nl/KloekhorstPhoneticsPhonologyHittiteFortisLenisStops2021.pdf","evidence":"Footnote29 explains HATTI in Hittite KUR URU HATTI is an Akkadogram for Hittite Ḫattuša. Written form must not be presented as a guaranteed spoken Hittite pronunciation.","accessed":"2026-11-16"},{"id":"L25-RINAP-ASSYRIA","title":"RINAP1, Tiglath-pileserIII47 / Q003460, obverse43","url":"https://oracc.museum.upenn.edu/rinap/rinap1/Q003460/","institution":"ORACC / University of Pennsylvania; Tadmor and Yamada edition","evidence":"Obverse43: a-na mi-ṣir KUR aš-šur GUR-ra, translated annexed to Assyria; no trailing KI in this selected occurrence. Catalog dates composition744–727BCE. Indexed corpus transliteration/translation inspected; direct open intermittently502.","accessed":"2026-11-16"},{"id":"L25-RIAO-ASSYRIA","title":"RIAO, AshurnasirpalII inscription Q004492, line1","url":"https://oracc.museum.upenn.edu/riao/Q004492/","institution":"ORACC / University of Pennsylvania","evidence":"Primary royal titulary MAN KUR aš-šur, king of Assyria. Earlier NeoAssyrian witness supporting the written country name; indexed corpus text inspected; direct open timed out.","accessed":"2026-11-16"},{"id":"L25-ALIZADEH-PARSA","title":"Kiumars Alizadeh, The Earliest Persians in Iran: Toponyms and Persian Ethnicity, DABIR7 (2020)","url":"https://bpb-us-e2.wpmucdn.com/sites.uci.edu/dist/4/2521/files/2020/05/7_03_DABIR-Issue-7_Alizadeh.pdf","institution":"University of California, Irvine, SamuelJordanCenter","evidence":"Article p40 / PDFp30: Bīsotūn DBI§6 line14 Pārsa, a toponym for southwest Persia (Fārs), distinguished from ethnonym uses and earlier debated Parsua/Parsumaš. Full scholarly primary-text analysis inspected.","accessed":"2026-11-16"},{"id":"L25-MNAMON-DIBON","title":"Mnamon: Moabite, Meša stone transcription and translation","url":"https://mnamon.sns.it/index.php?id=44&lang=en&page=Esempi","institution":"Scuola Normale Superiore","evidence":"Meša stone, second half of ninth centuryBCE: complete DYBN in lines21,28; translation Dibon. Use undisputed city-name sequence, not disputed bottom-line royal reconstruction. Full page inspected.","accessed":"2026-11-16"},{"id":"L25-TLA-44740-RELATED","title":"Thesaurus Linguae Aegyptiae, wꜥr.t (lemma44740), related PLACE lemma99860","url":"https://tla.digital/lemma/44740","accessed":"2026-11-16","institution":"Berlin-Brandenburg Academy of Sciences and Humanities / Saxon Academy of Sciences in Leipzig","evidence":"Cached primary related-lemmata listing explicitly identifies PLACE99860 as Avaris, prints 𓉗𓏏𓉐𓂾𓏏𓊖 and corpus1548–1198BCE, Wb1,287.8. Separately listed institution852422 is a later Osiris sanctuary and is excluded. Direct download was a verification page, not lemma content."}],"forms":[{"id":"L25-URUK-SUX","targets":[{"type":"place","id":"PL912986"}],"english":"Uruk","languageId":"sux","text":"𒀕𒆠","transliteration":"Unug; unug{ki}","dates":{"startBce":2600,"endBce":1600},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-EPSD-UNUG","locator":"o0048210, spelling[1] and ED IIIa through Old Babylonian corpus periods"}],"attestationNote":"ePSD2 prints this exact Unicode spelling. Sumerian Unug is linked to Akkadian Uruk in its lexical associations. The initial pass uses the conservative Early Dynastic-to-Old Babylonian reference window.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-UR-SUX","targets":[{"type":"place","id":"PL912985"}],"english":"Ur","languageId":"sux","text":"𒋀𒀕𒆠","transliteration":"Urim; urim₂{ki}","dates":{"startBce":2500,"endBce":1600},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-EPSD-URIM","locator":"Urim o0048262, spelling[2], with ED IIIb, Old Akkadian, Ur III and Old Babylonian examples"}],"attestationNote":"The royal glossary prints this exact Unicode spelling; the alternative urim₅ spelling is not substituted. The KI sign is a written place classifier, not a pronounced part of Urim.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-NIPPUR-SUX","targets":[{"type":"place","id":"PL912910"}],"english":"Nippur","languageId":"sux","text":"𒂗𒆤𒆠","transliteration":"Nibru; nibru{ki}","dates":{"startBce":2600,"endBce":1600},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-EPSD-NIBRU","locator":"o0046646 spelling[1]; ED IIIa through Old Babylonian corpus periods"}],"attestationNote":"Exact ePSD2 Unicode spelling of the Sumerian place name; no inference from the individual signs is made.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-LARSA-SUX","targets":[{"type":"place","id":"PL912897"}],"english":"Larsa","languageId":"sux","text":"𒌓𒀕𒆠","transliteration":"Larsam; larsam{ki}","dates":{"startBce":2500,"endBce":1600},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-EPSD-LARSAM","locator":"Larsam o0045754 spelling[1], ED IIIb and Old Babylonian attestations"}],"attestationNote":"Exact Unicode spelling in ePSD2 royal glossary, with the normalized Sumerian place-name reading Larsam.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-ERIDU-SUX","targets":[{"type":"place","id":"PL912845"}],"english":"Eridu","languageId":"sux","text":"𒉣𒆠","transliteration":"Eridug; eridug{ki}","dates":{"startBce":2500,"endBce":1600},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-EPSD-ERIDUG","locator":"o0044493 spelling[1], ED IIIb through Old Babylonian corpus periods"}],"attestationNote":"Exact ePSD2 Unicode spelling, normalized as Sumerian Eridug. It is a reference name, not a reconstruction of the changing settlement footprint.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-BABYLON-AKK","targets":[{"type":"place","id":"PL893951"}],"english":"Babylon","languageId":"akk","text":"𒆍𒀭𒊏𒆠","transliteration":"Bābili; KÁ.DINGIR.RA.KI","dates":{"startBce":2000,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-BTMAO-BABILI","locator":"Babili entry, written form KÁ.DINGIR.RA.KI"},{"sourceId":"L25-OSL","locator":"KA₂ + AN(DINGIR) + RA + KI Unicode sign mappings"}],"attestationNote":"A normalized Unicode rendering of an explicitly attested logographic spelling read Bābili in Akkadian. Many historical spellings exist; this is one conventional reference form. The window denotes the Babylonian written tradition, not the earliest dated instance of this exact sign sequence.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-ASSUR-AKK","targets":[{"type":"place","id":"PL893945"}],"english":"Assur","languageId":"akk","text":"𒌷𒀸𒋩","transliteration":"Aššur; URU.aš-šur","dates":{"startBce":911,"endBce":609},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-SAA13-ASSUR","locator":"Aššur place entry: URU.aš-šur"},{"sourceId":"L25-OSL","locator":"URU + AŠ + ŠUR Unicode mappings"}],"attestationNote":"Source-qualified Neo-Assyrian city spelling, with the city classifier URU. It is not the divine name with DINGIR and is not a modern Syriac or Arabic replacement.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-NINEVEH-AKK","targets":[{"type":"place","id":"PL874621"}],"english":"Nineveh","languageId":"akk","text":"𒉌𒉡𒀀","transliteration":"Ninua; ni-nu-a","dates":{"startBce":2000,"endBce":609},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-DCCLT-NINUA","locator":"Ninua[1], Old Babylonian and Neo-Assyrian, written ni-nu-a"},{"sourceId":"L25-OSL","locator":"NI + NU + A Unicode mappings"}],"attestationNote":"Normalized Unicode conversion of the source sign transliteration. The Old Babylonian-to-Neo-Assyrian display envelope is not an inferred annual attestation or a settlement occupation span.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-MEMPHIS-EGY","targets":[{"type":"place","id":"PL736963"}],"english":"Memphis","languageId":"egy","text":"𓏠𓈖𓄤𓉴𓊖","transliteration":"Mn-nfr","dates":{"startBce":1539,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-TLA-70010","locator":"Lemma70010 normalized hieroglyphic spelling; corpus span1539BCE–30BCE"}],"attestationNote":"TLA prints this exact normalized spelling. The earlier name of Memphis is not silently replaced with Mn-nfr before the source corpus window.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-THEBES-EGY","targets":[{"type":"place","id":"PL786017"}],"english":"Thebes","languageId":"egy","text":"𓋆𓏏𓊖","transliteration":"Wꜣs.t","dates":{"startBce":2008,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-TLA-43350","locator":"Lemma43350, explicitly listed spelling 𓋆𓏏𓊖; corpus span2008BCE–324CE"}],"attestationNote":"A directly listed TLA variant of the Egyptian place name. The font displays a normalized horizontal line rather than an inscription-specific quadrat arrangement.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-HELIOPOLIS-EGY","targets":[{"type":"place","id":"PL727117"}],"english":"Heliopolis","languageId":"egy","text":"𓇋𓏌𓊖","transliteration":"Jwn.w","dates":{"startBce":2686,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-TLA-22850","locator":"Lemma22850, explicitly listed spelling 𓇋𓏌𓊖; corpus span2686BCE–324CE"}],"attestationNote":"An explicitly listed spelling variant is selected instead of the newer extended-Unicode headword glyph. The source documents the Egyptian name, not a modern Arabic label.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-ABYDOS-EGY","targets":[{"type":"place","id":"PL756512"}],"english":"Abydos","languageId":"egy","text":"𓍋𓃀𓈋𓊖","transliteration":"Ꜣbḏ.w","dates":{"startBce":2686,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-TLA-103","locator":"Lemma103 normalized hieroglyphic spelling; corpus span2686BCE–324CE"}],"attestationNote":"Exact TLA normalized hieroglyphic spelling of Abydos. The corpus span is a lemma-level attestation envelope, not the first/last year of this individual visual variant.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-ELEPHANTINE-EGY","targets":[{"type":"place","id":"PL786021"}],"english":"Elephantine","languageId":"egy","text":"𓍋𓃀𓃰𓅱𓎶𓈉","transliteration":"Ꜣbw","dates":{"startBce":2686,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-TLA-81","locator":"Lemma81 normalized hieroglyphic spelling; lemma corpus spans3350BCE–324CE"}],"attestationNote":"Exact TLA normalized spelling; its lemma includes very early evidence. This first display is conservatively limited to the Old Kingdom and later, without projecting this normalized spelling into the earliest writing.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-AKHETATEN-EGY","targets":[{"type":"place","id":"PL149576487"}],"english":"Akhetaten / Amarna","languageId":"egy","text":"𓈌𓐍𓏏𓇋𓏏𓈖𓇳","transliteration":"Ꜣḫ.t-Jtn","dates":{"startBce":1353,"endBce":664},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-TLA-233","locator":"Lemma233 normalized hieroglyphic spelling; corpus span1353BCE–664BCE"}],"attestationNote":"Exact TLA normalized spelling. Later textual recollection of the name does not establish that the royal city continued to operate through664BCE.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-AVARIS-EGY","targets":[{"type":"place","id":"PL727080"}],"english":"Avaris","languageId":"egy","text":"𓉗𓏏𓉐𓂾𓏏𓊖","transliteration":"Ḥw.t-wꜥr.t","dates":{"startBce":1548,"endBce":1198},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-TLA-44740-RELATED","locator":"Related lemmata: PLACE99860, Avaris, 𓉗𓏏𓉐𓂾𓏏𓊖, 12 corpus sentences,1548–1198BCE,Wb1,287.8; excludes institution852422"},{"sourceId":"L25-TLA-99860","locator":"Canonical PLACE identifier; direct access verification-gated, actual printed confirmation in related PLACE listing on lemma44740"}],"attestationNote":"The exact printed name and glyph sequence are confirmed in the primary TLA44740 related-lemmata listing for PLACE99860, Avaris. Direct lemma99860 access was verification-gated. The separately listed later Osiris sanctuary, institution852422, supplies no glyphs or dates to this record.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-HATTUSA-HIT","targets":[{"type":"place","id":"PL283602441"}],"english":"Hattusa","languageId":"hit","text":"𒌷𒄩𒀜𒌅𒊭","transliteration":"Ḫattuša; URU.ḫa-at-tu-ša","dates":{"startBce":1650,"endBce":1180},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-LAMAN-HATTUSA","locator":"CTH14; KUB36.100 reverse5: URU ḫa-at-tu-ša, ah./mh?"},{"sourceId":"L25-OSL","locator":"URU + ḪA + AT + TU + ŠA Unicode mappings"}],"attestationNote":"The complete source sign sequence is normalized into Unicode, preserving the unpronounced city classifier. The broad Old-to-Late Hittite reference window is editorial; it does not turn a copy-date classification into an exact founding date.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-UGARIT-UGA","targets":[{"type":"place","id":"UGARIT"}],"english":"Ugarit / Ras Shamra","languageId":"uga","text":"𐎜𐎂𐎗𐎚","transliteration":"ủgrt","dates":{"startBce":1400,"endBce":1180},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-UGARIT-DUL","locator":"Page5, ủgrt; DUL27–28 reference"},{"sourceId":"L25-UGARIT-RSO12","locator":"Ritual corpus, toponym ùgrt"},{"sourceId":"L25-UNICODE-UGAR","locator":"U+1039C U + U+10382 GAMLA + U+10397 RASHA + U+1039A TO"}],"attestationNote":"Unicode conversion of the scholarly consonantal spelling, including Ugaritic u-aleph rather than a generic a-aleph. The city and kingdom shared this toponym; this record targets only the actual city label.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-BYBLOS-PHN","targets":[{"type":"place","id":"PL668216"}],"english":"Byblos","languageId":"phn","text":"𐤂𐤁𐤋","transliteration":"gbl","dates":{"startBce":1000,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-TEIXIDOR-GBL","locator":"Syria64 (1987),p137, Ahiram/KAI1 line1: MLK GBL; c1000BCE"},{"sourceId":"L25-OXFORD-GBL","locator":"Section3.4.2, KAI1.1/4.1/7.2: mlk gbl, king of Byblos"},{"sourceId":"L25-UNICODE-PHNX","locator":"GAML + BET + LAMD"}],"attestationNote":"Normalized Phoenician letters for the attested consonantal name gbl. No unattested vowels are inserted into the original-script line. The conservative Iron Age display window is separate from the much longer history of the site.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-PERSEPOLIS-PEO","targets":[{"type":"place","id":"PL922695"}],"english":"Persepolis","languageId":"peo","text":"𐎱𐎠𐎼𐎿","transliteration":"Pārsa","dates":{"startBce":520,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-IRANICA-PARSA","locator":"Opening identification: acropolis of the city of Pārsa"},{"sourceId":"L25-IRANICA-CAPITALS","locator":"Pārsa construction beginning about520BCE"},{"sourceId":"L25-UNICODE-XPEO","locator":"PA + A + RA + SA"}],"attestationNote":"A normalized Old Persian rendering of the ancient city name Pārsa. The name also designated Persia; it is not assigned to every Persian province or to all earlier Anshan periods.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-TYRE-UGA","targets":[{"type":"place","id":"PL678437"}],"english":"Tyre","languageId":"uga","text":"𐎕𐎗","transliteration":"ṣr","dates":{"startBce":1400,"endBce":1180},"priority":50,"nameKind":"historical-name","sourceRefs":[{"sourceId":"L25-MNAMON-TYRE","locator":"RS18.031 / KTU2.38 lines3,12; king of Tyre and ships at Tyre"},{"sourceId":"L25-UNICODE-UGAR","locator":"U+10395 SADE + U+10397 RASHA"}],"attestationNote":"Historical Ugaritic diplomatic spelling of Tyre, from a letter issued by its king but probably translated from Akkadian. This is not a claim that Ugaritic was the exclusive vernacular of Tyre. The display window follows the corpus horizon, not a precisely dated individual letter.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-TYRE-PHN","targets":[{"type":"place","id":"PL678437"}],"english":"Tyre","languageId":"phn","text":"𐤑𐤓","transliteration":"ṣr","dates":{"startBce":539,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-ELAYI-PHN","locator":"PDFp4: Phoenician name of Tyre, ṢR"},{"sourceId":"L25-UNICODE-PHNX","locator":"U+10911 SADE + U+10913 ROSH"}],"attestationNote":"Consonantal Phoenician city name explicitly stated in Elayi’s original epigraphic-historical synthesis. The restricted Persian-period display is an editorial reference envelope. A specific pre500BCE artifact spelling is not claimed here; this is the scholar’s normalized historical name rather than a dated local epigraphic facsimile.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-SIDON-PHN","targets":[{"type":"place","id":"PL678393"}],"english":"Sidon","languageId":"phn","text":"𐤑𐤃𐤍","transliteration":"ṣdn","dates":{"startBce":550,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-UNIBO-ESHMUNAZAR","locator":"KAI14 lines16,18; BṢDN, in Sidon; p2 of transcription"},{"sourceId":"L25-ELAYI-PHN","locator":"PDFp4 identifies ṢDN; pp6–7 explain higher sixth-century dating and approximations"},{"sourceId":"L25-UNICODE-PHNX","locator":"SADE + DELT + NUN"}],"attestationNote":"Phoenician city name selected from b-ṣdn in Eshmunazar’s inscription, preserving the base city name and excluding the prefixed preposition. It is distinct from ṣdnm, Sidonians. The sixth-century display follows Elayi’s higher chronology; alternative fifth-century dating exists and is not silently resolved by this optional label.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-HATTI-HIT","targets":[{"type":"period","id":"CA04"},{"type":"period","id":"CA05"},{"type":"period","id":"CA06"}],"english":"Ḫatti / Hittite kingdom","languageId":"hit","text":"𒆳𒌷𒄩𒀜𒋾","transliteration":"Ḫatti (written Akkadogram); KUR.URU.ḫa-at-ti","dates":{"startBce":1650,"endBce":1180},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-LAMAN-HATTI-OLD","locator":"KBo10.2 / CTH4.II.A columnI line2, KUR URU ḫa-at-ti; NewHittite copy of OldKingdom annals"},{"sourceId":"L25-LAMAN-HATTI-LATE","locator":"KBo5.13 II26′; KUB6.44 I2/IV35′: KUR URU ḫa-at-ti"},{"sourceId":"L25-KLOEKHORST-HATTI","locator":"Footnote29: HATTI is an Akkadogram in Hittite writing"},{"sourceId":"L25-OSL","locator":"KUR + URU + ḪA + AT + TI Unicode mappings"}],"attestationNote":"Country name used in Hittite writing, retaining the country and city classifiers. Ḫatti is the conventional reading of an Akkadogram, not a guaranteed spoken Hittite pronunciation. Targets refer only to the Hittite-kingdom component of the captions; this does not rename the Kaska, assign boundaries, or turn a later manuscript into a contemporary OldKingdom artifact.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-ASSYRIA-AKK","targets":[{"type":"period","id":"NM12"}],"english":"Assyria / Neo-Assyrian kingdom","languageId":"akk","text":"𒆳𒀸𒋩","transliteration":"māt Aššur; KUR.aš-šur","dates":{"startBce":911,"endBce":609},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-RINAP-ASSYRIA","locator":"Tiglath-pileserIII47 obverse43, Q003460: KUR aš-šur; selected country occurrence without trailing KI"},{"sourceId":"L25-RIAO-ASSYRIA","locator":"Q004492 line1: MAN KUR aš-šur, king of Assyria"},{"sourceId":"L25-OSL","locator":"KUR + AŠ + ŠUR Unicode mappings"}],"attestationNote":"Country-name spelling with KUR, distinct from the URU-classified city Aššur record. The NeoAssyrian atlas-period window limits display, while source witnesses are actual royal texts within that period. The modern prefix Neo- and the word empire have not been translated into invented ancient words.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-PERSIA-PEO","targets":[{"type":"period","id":"FA08"}],"english":"Persia / Achaemenid heartland","languageId":"peo","text":"𐎱𐎠𐎼𐎿","transliteration":"Pārsa","dates":{"startBce":520,"endBce":500},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-ALIZADEH-PARSA","locator":"Articlep40 / PDFp30: DBcolumnI §6 line14, Pārsa as southwest Persian country"},{"sourceId":"L25-UNICODE-XPEO","locator":"PA + A + RA + SA"}],"attestationNote":"Pārsa as the Persian homeland in Darius’s Bīsotūn inscription, corresponding to the existing Fārs/Anshan heartland caption. This country use is separate from the Persepolis city-name record. It does not rename the entire multinational empire or project OldPersian script back onto earlier Anshan. Display begins conservatively within Darius’s inscriptional era.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."},{"id":"L25-DIBON-OBM","targets":[{"type":"place","id":"PL697654"}],"english":"Dibon","languageId":"obm","text":"𐤃𐤉𐤁𐤍","transliteration":"dybn","dates":{"startBce":850,"endBce":800},"priority":50,"nameKind":"endonym","sourceRefs":[{"sourceId":"L25-MNAMON-DIBON","locator":"Meša stone lines21,28: DYBN; second half of ninth centuryBCE"},{"sourceId":"L25-UNICODE-PHNX","locator":"DELT + YOD + BET + NUN"}],"attestationNote":"Moabite city spelling from Meša’s inscription. Unicode Phoenician-block letters encode the shared early NorthwestSemitic letter identities; the typeface is a normalized comparison, not a reproduction of the particular Moabite hand. The deliberately narrow ninth-century envelope does not imply Dibon disappeared afterward.","displayNote":"A conservative editorial display window for a sourced historical written name. It is not a year-by-year spelling series, an occupation span, a claim of exclusive spoken language, or a facsimile of ancient handwriting."}],"coverage":{"status":"curated source-backed proposal with explicit evidence qualifications; not exhaustive","placeCount":22,"formCount":26,"languageCount":8,"sourceQualification":"All source facts come from academic dictionaries, scholarly corpora/editions, authoritative subject scholarship or normative character references. Unicode conversion is identified where the source supplies transliteration. No modern geographic-language assignment.","datePolicy":"Display dates are explicit conservative editorial name-reference envelopes, not annual observations, language-frontier polygons, city occupation dates or dates for a particular paleographic font. Lemma-level source spans may include historical recollections.","omissions":"No guessed readings for undeciphered scripts; no modern square-Hebrew/Arabic/Persian stand-ins; no automatic translation of editorial dynasty numbers or entire composite regions. Hebrew, Aramaic, Hurrian and Elamite forms await specific qualified records. Tyre Phoenician is a scholar-stated normalized form without a dated pre500 artifact locator; preserve that qualification.","periodTargetCount":5,"realmFormCount":3}},"fonts":[{"key":"cuneiform","family":"AW25Cuneiform","bytes":298032,"sha256":"4a92af1f332ccd2d64375e98ca6becf79a26e50381fda3e268a44c90f8699be0","mimeType":"font/woff2","url":"./assets/4a92af1f332ccd2d64375e98ca6becf79a26e50381fda3e268a44c90f8699be0.woff2"},{"key":"egyptian-hieroglyphs","family":"AW25Egyptian","bytes":265168,"sha256":"d81f5f673ac465bc84646e16e93c315bfe9d15fba0f6a520309e01539b6260c6","mimeType":"font/woff2","url":"./assets/d81f5f673ac465bc84646e16e93c315bfe9d15fba0f6a520309e01539b6260c6.woff2"},{"key":"old-persian","family":"AW25OldPersian","bytes":4908,"sha256":"8f1fe97c70d27985a886f1bce45dd88a81b3b65360674f1b37f2981e9ceced1f","mimeType":"font/woff2","url":"./assets/8f1fe97c70d27985a886f1bce45dd88a81b3b65360674f1b37f2981e9ceced1f.woff2"},{"key":"phoenician","family":"AW25Phoenician","bytes":3384,"sha256":"1fd27b9dd8475be099eee4e5b046b2de400b1f8ada59ddc923a75889cc953f00","mimeType":"font/woff2","url":"./assets/1fd27b9dd8475be099eee4e5b046b2de400b1f8ada59ddc923a75889cc953f00.woff2"},{"key":"ugaritic","family":"AW25Ugaritic","bytes":2880,"sha256":"ff632ea6c0fedca176494f1aaa40db9a1ca2bc71a2831d52ab8280351816b4a4","mimeType":"font/woff2","url":"./assets/ff632ea6c0fedca176494f1aaa40db9a1ca2bc71a2831d52ab8280351816b4a4.woff2"}],"assetBase":"./","fontLicense":{"url":"./assets/c14d6dac822aae95c63b3954e8274735dd0effc9212a60f0505e9d1cc359d849.txt","bytes":5359,"sha256":"c14d6dac822aae95c63b3954e8274735dd0effc9212a60f0505e9d1cc359d849","mimeType":"text/plain"},"fontLicenseText":"Ancient Worlds original-language label fonts — derived Noto faces\n\nModifications: full original repertoire retained; WOFF2 packaging and AW25 family/PostScript names only. Outlines, advance metrics, character mappings and source notices remain exact. No endorsement by Noto Project authors is implied.\n\nCopyright 2022 The Noto Project Authors (https://github.com/notofonts/cuneiform)\nCopyright 2022 The Noto Project Authors (https://github.com/notofonts/egyptian-hieroglyphs)\nCopyright 2022 The Noto Project Authors (https://github.com/notofonts/phoenician)\nCopyright 2022 The Noto Project Authors (https://github.com/notofonts/ugaritic)\nCopyright 2022 The Noto Project Authors (https://github.com/notofonts/imperial-aramaic)\nCopyright 2022 The Noto Project Authors (https://github.com/notofonts/old-persian)\nCopyright 2022 The Noto Project Authors (https://github.com/notofonts/hebrew)\nCopyright 2024 The Noto Project Authors (https://github.com/notofonts/hebrew)\nCopyright 2022 The Noto Project Authors (https://github.com/notofonts/old-south-arabian)\n\nFamilies: AW25Cuneiform, AW25Egyptian, AW25Phoenician, AW25Ugaritic, AW25Aramaic, AW25OldPersian, AW25Hebrew, AW25SouthArabian\n\nExact upstream OFL.txt files are retained separately per face. The common SIL Open Font License follows.\nSIL OPEN FONT LICENSE Version 1.1 - 26 February 2007\n-----------------------------------------------------------\n\nPREAMBLE\nThe goals of the Open Font License (OFL) are to stimulate worldwide\ndevelopment of collaborative font projects, to support the font creation\nefforts of academic and linguistic communities, and to provide a free and\nopen framework in which fonts may be shared and improved in partnership\nwith others.\n\nThe OFL allows the licensed fonts to be used, studied, modified and\nredistributed freely as long as they are not sold by themselves. The\nfonts, including any derivative works, can be bundled, embedded, \nredistributed and/or sold with any software provided that any reserved\nnames are not used by derivative works. The fonts and derivatives,\nhowever, cannot be released under any other type of license. The\nrequirement for fonts to remain under this license does not apply\nto any document created using the fonts or their derivatives.\n\nDEFINITIONS\n\"Font Software\" refers to the set of files released by the Copyright\nHolder(s) under this license and clearly marked as such. This may\ninclude source files, build scripts and documentation.\n\n\"Reserved Font Name\" refers to any names specified as such after the\ncopyright statement(s).\n\n\"Original Version\" refers to the collection of Font Software components as\ndistributed by the Copyright Holder(s).\n\n\"Modified Version\" refers to any derivative made by adding to, deleting,\nor substituting -- in part or in whole -- any of the components of the\nOriginal Version, by changing formats or by porting the Font Software to a\nnew environment.\n\n\"Author\" refers to any designer, engineer, programmer, technical\nwriter or other person who contributed to the Font Software.\n\nPERMISSION & CONDITIONS\nPermission is hereby granted, free of charge, to any person obtaining\na copy of the Font Software, to use, study, copy, merge, embed, modify,\nredistribute, and sell modified and unmodified copies of the Font\nSoftware, subject to the following conditions:\n\n1) Neither the Font Software nor any of its individual components,\nin Original or Modified Versions, may be sold by itself.\n\n2) Original or Modified Versions of the Font Software may be bundled,\nredistributed and/or sold with any software, provided that each copy\ncontains the above copyright notice and this license. These can be\nincluded either as stand-alone text files, human-readable headers or\nin the appropriate machine-readable metadata fields within text or\nbinary files as long as those fields can be easily viewed by the user.\n\n3) No Modified Version of the Font Software may use the Reserved Font\nName(s) unless explicit written permission is granted by the corresponding\nCopyright Holder. This restriction only applies to the primary font name as\npresented to the users.\n\n4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font\nSoftware shall not be used to promote, endorse or advertise any\nModified Version, except to acknowledge the contribution(s) of the\nCopyright Holder(s) and the Author(s) or with their explicit written\npermission.\n\n5) The Font Software, modified or unmodified, in part or in whole,\nmust be distributed entirely under this license, and must not be\ndistributed under any other license. The requirement for fonts to\nremain under this license does not apply to any document created\nusing the Font Software.\n\nTERMINATION\nThis license becomes null and void if any of the above conditions are\nnot met.\n\nDISCLAIMER\nTHE FONT SOFTWARE IS PROVIDED \"AS IS\", WITHOUT WARRANTY OF ANY KIND,\nEXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF\nMERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT\nOF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE\nCOPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,\nINCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL\nDAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING\nFROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM\nOTHER DEALINGS IN THE FONT SOFTWARE.\n"};
/* Additive original-language renderer. The retained renderer is used exactly while off. */
/* Living atlas canvas overlays. Every geographic anchor comes from the caller.
 * Ribbons are schematic connections, medallions are symbols, and context names
 * are captions: this renderer creates no borders, coastlines or habitat areas.
 * Coordinates and dimensions are CSS pixels in the caller's current transform.
 * `time` is requestAnimationFrame time in milliseconds. No animation is scheduled
 * here; a reduced-motion draw is independent of time.
 * Optional finishStrength0–1 refines the emblems and ink treatment only. The
 * Label metrics are independent of finish so material changes cannot relayout
 * the captions. Geographic anchors and symbolic interaction radii stay unchanged.
 */
(function(root,factory){
  'use strict';
  const previous=root.AncientWorldsWorldRenderer||(typeof require==='function'?require('./world_renderer.js'):null),enhanced=factory();
  const active=()=>!!root.originalLanguages25?.enabled&&root.worldController?.enabled!==false;
  const settleTimers=new WeakMap(),pendingSettles=new Set(),now=()=>root.performance?.now?.()??Date.now();
  function settle(c,delay){
    const old=settleTimers.get(c);if(!delay||!active()){if(old){root.clearTimeout(old.timer);settleTimers.delete(c);pendingSettles.delete(old)}return}
    if(typeof root.setTimeout!=='function'||typeof root.invalidate!=='function')return;
    const due=now()+delay;if(old&&old.due<=due+3)return;if(old){root.clearTimeout(old.timer);pendingSettles.delete(old)}
    const record={timer:null,due,context:c};record.timer=root.setTimeout(()=>{settleTimers.delete(c);pendingSettles.delete(record);if(active())root.invalidate()},delay);settleTimers.set(c,record);pendingSettles.add(record);
  }
  root.addEventListener?.('pagehide',()=>{for(const record of pendingSettles){root.clearTimeout(record.timer);settleTimers.delete(record.context)}pendingSettles.clear()});
  const api=Object.freeze({...enhanced,draw(c,o){if(!active()){settle(c,0);return previous.draw(c,o)}const result=enhanced.draw(c,{...o,names25:root.originalLanguages25});if(o?.pass==='foreground')settle(c,enhanced.layoutStats(c).settleDelayMs||0);return result},layoutStats(c){return active()?enhanced.layoutStats(c):previous.layoutStats(c)}});
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.AncientWorldsWorldRenderer=api;
})(typeof globalThis!=='undefined'?globalThis:typeof window!=='undefined'?window:this,function(){
  'use strict';
  const TAU=Math.PI*2;
  const palette=Object.freeze({gold:'#ddbf83',ivory:'#eee4cd',teal:'#99c3c6',sage:'#aec59b',ink:'#14262a',shadow:'#081419'});
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const finite=n=>typeof n==='number'&&Number.isFinite(n);
  const labelOf=item=>String(item.label||item.name||'');
  function hashString(value){
    let h=2166136261;
    const s=String(value||'');
    for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619)}
    return (h>>>0)/4294967296;
  }
  function classifyStatus(status){
    const s=String(status||'').toLowerCase();
    if(['dated','evidence','dated-evidence','active','matching'].includes(s))return 'dated';
    if(s==='window'||s.includes('uncertainty')||s.includes('dating-window'))return 'window';
    return 'reference';
  }
  function normalizeBox(box){
    if(!box)return null;
    const x=finite(box.x)?box.x:box.left,y=finite(box.y)?box.y:box.top;
    const w=finite(box.w)?box.w:finite(box.width)?box.width:box.right-x;
    const h=finite(box.h)?box.h:finite(box.height)?box.height:box.bottom-y;
    return [x,y,w,h].every(finite)&&w>=0&&h>=0?{x,y,w,h}:null;
  }
  const boxesIntersect=(a,b,pad=0)=>a.x<b.x+b.w+pad&&a.x+a.w+pad>b.x&&a.y<b.y+b.h+pad&&a.y+a.h+pad>b.y;
  function projectPoint(project,point){
    if(!point||!finite(point.lon)||!finite(point.lat))return null;
    const p=project(point.lon,point.lat);
    const x=Array.isArray(p)?p[0]:p&&p.x,y=Array.isArray(p)?p[1]:p&&p.y;
    return finite(x)&&finite(y)?{x,y}:null;
  }
  const inView=(p,w,h,pad=0)=>p&&p.x>=-pad&&p.y>=-pad&&p.x<=w+pad&&p.y<=h+pad;
  function roundRect(c,x,y,w,h,r){
    r=Math.min(r,w/2,h/2);c.beginPath();c.moveTo(x+r,y);c.lineTo(x+w-r,y);c.quadraticCurveTo(x+w,y,x+w,y+r);c.lineTo(x+w,y+h-r);c.quadraticCurveTo(x+w,y+h,x+w-r,y+h);c.lineTo(x+r,y+h);c.quadraticCurveTo(x,y+h,x,y+h-r);c.lineTo(x,y+r);c.quadraticCurveTo(x,y,x+r,y);c.closePath();
  }
  function line(c,points){
    c.beginPath();points.forEach((p,i)=>i?c.lineTo(p.x,p.y):c.moveTo(p.x,p.y));
  }
  // Rounded corners stay inside the supplied screen-space polyline's corner
  // triangles. No new geographic control points are inferred or persisted.
  function routeGeometry(points,project){
    const groups=[];let group=[];
    for(const raw of Array.isArray(points)?points:[]){
      const p=projectPoint(project,raw);
      if(!p){if(group.length>1)groups.push(group);group=[];continue}
      const last=group[group.length-1];
      if(!last||Math.hypot(p.x-last.x,p.y-last.y)>.05)group.push(p);
    }
    if(group.length>1)groups.push(group);
    return groups.map(input=>{
      const output=[input[0]];
      for(let i=1;i<input.length-1;i++){
        const a=input[i-1],b=input[i],d=input[i+1],ab=Math.hypot(b.x-a.x,b.y-a.y),bd=Math.hypot(d.x-b.x,d.y-b.y);
        const r=Math.min(12,ab*.16,bd*.16);
        const start={x:b.x+(a.x-b.x)*r/ab,y:b.y+(a.y-b.y)*r/ab};
        const end={x:b.x+(d.x-b.x)*r/bd,y:b.y+(d.y-b.y)*r/bd};
        output.push(start);
        const steps=Math.max(2,Math.ceil(r/2));
        for(let k=1;k<=steps;k++){
          const t=k/steps,u=1-t;
          output.push({x:u*u*start.x+2*u*t*b.x+t*t*end.x,y:u*u*start.y+2*u*t*b.y+t*t*end.y});
        }
      }
      output.push(input[input.length-1]);
      let length=0,minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
      output.forEach((p,i)=>{if(i)length+=Math.hypot(p.x-output[i-1].x,p.y-output[i-1].y);p.distance=length;minX=Math.min(minX,p.x);minY=Math.min(minY,p.y);maxX=Math.max(maxX,p.x);maxY=Math.max(maxY,p.y)});
      return {points:output,length,bounds:{x:minX,y:minY,w:maxX-minX,h:maxY-minY}};
    }).filter(g=>g.length>.1);
  }
  function pointAtDistance(geometry,distance){
    const points=geometry&&geometry.points;
    if(!points||points.length<2)return null;
    const d=clamp(distance,0,geometry.length);let low=1,high=points.length-1;
    while(low<high){const middle=(low+high)>>1;if(points[middle].distance<d)low=middle+1;else high=middle}
    const a=points[low-1],b=points[low],length=b.distance-a.distance,t=length?(d-a.distance)/length:0;
    return {x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,angle:Math.atan2(b.y-a.y,b.x-a.x)};
  }
  function clipSegment(a,b,width,height,pad=0){
    const dx=b.x-a.x,dy=b.y-a.y,p=[-dx,dx,-dy,dy],q=[a.x+pad,width+pad-a.x,a.y+pad,height+pad-a.y];
    let start=0,end=1;
    for(let i=0;i<4;i++){
      if(Math.abs(p[i])<1e-12){if(q[i]<0)return null;continue}
      const t=q[i]/p[i];
      if(p[i]<0)start=Math.max(start,t);else end=Math.min(end,t);
      if(start>end)return null;
    }
    return [{x:a.x+dx*start,y:a.y+dy*start},{x:a.x+dx*end,y:a.y+dy*end}];
  }
  function visibleSegments(g,width,height){
    const segments=[];
    for(let i=1;i<g.points.length;i++){const segment=clipSegment(g.points[i-1],g.points[i],width,height,2);if(segment)segments.push(segment)}
    return segments;
  }
  function connectionStyle(item){
    if(Array.isArray(item.interactionIds)&&item.interactionIds.length){
      const colors={trade:'#94b9bc',diplomacy:'#d0c098',alliance:'#a9bc95',conflict:'#c18e7c',administration:'#aaa5be'};
      return {interaction:true,water:false,color:colors[item.interactionType]||'#b4b7ad',dash:[3,6]};
    }
    const water=/sea|maritime|water|sail|river|coast|ship/i.test(String(item.mode||''));
    return {water,color:water?palette.teal:palette.gold,dash:water?[1,5.6]:[5.5,5.8]};
  }
  function makeHit(type,item,p,radius,rect){
    const hit={type,id:item.id,x:p.x,y:p.y,radius,label:labelOf(item)};
    if(rect){hit.rect=rect;if(rect.placementId)hit.placementId=rect.placementId;}
    return hit;
  }
  function routeHits(item,segments,hits){
    let count=0,last=null;
    for(const [a,b] of segments){
      const length=Math.hypot(b.x-a.x,b.y-a.y),steps=Math.max(1,Math.ceil(length/20));
      for(let i=0;i<=steps&&count<250;i++){
        const t=i/steps,p={x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};
        if(last&&Math.hypot(p.x-last.x,p.y-last.y)<13)continue;
        hits.push(makeHit('connection',item,p,12));last=p;count++;
      }
    }
  }
  const mix=(a,b,t)=>'#'+[1,3,5].map(i=>Math.round(parseInt(a.slice(i,i+2),16)*(1-t)+parseInt(b.slice(i,i+2),16)*t).toString(16).padStart(2,'0')).join('');
  function material(c,r,dated,finish){if(typeof c.createRadialGradient==='function'){const g=c.createRadialGradient(-r*.32,-r*.4,r*.08,0,0,r);if(g&&typeof g.addColorStop==='function'){const base=dated?'#dabb84':'#102228';g.addColorStop(0,mix(base,dated?'#f0dca6':'#345255',finish));g.addColorStop(.58,mix(base,dated?'#d4b77b':'#19373c',finish));g.addColorStop(1,mix(base,dated?'#927543':'#0c2028',finish));return g}}return mix(dated?'#dabb84':'#102228',dated?'#dbc18b':'#183238',finish)}
  function drawInteraction(c,item,g,style,width,height,hits,segments,finish){
    // A static source relation has neither traveling glints nor a moving dash.
    // The modest open chevron denotes an explicitly directed single record.
    c.save();c.lineCap='round';c.lineJoin='round';c.setLineDash([]);c.lineDashOffset=0;line(c,g.points);
    c.strokeStyle=palette.shadow;c.globalAlpha=.42;c.lineWidth=2.8-.4*finish;c.stroke();
    c.strokeStyle=style.color;c.globalAlpha=.17;c.lineWidth=1.15;c.stroke();
    c.setLineDash(style.dash);c.globalAlpha=.68;c.lineWidth=1.05-.15*finish;c.stroke();c.setLineDash([]);
    if(item.interactionIds.length===1&&item.direction==='one-way'&&g.length>70){
      const p=pointAtDistance(g,g.length*.66),r=4.2;
      if(inView(p,width,height,5)){c.beginPath();c.moveTo(p.x-Math.cos(p.angle-.55)*r,p.y-Math.sin(p.angle-.55)*r);c.lineTo(p.x,p.y);c.lineTo(p.x-Math.cos(p.angle+.55)*r,p.y-Math.sin(p.angle+.55)*r);c.globalAlpha=.7;c.lineWidth=.95;c.stroke()}
    }
    c.restore();routeHits(item,segments,hits);
  }
  function drawRegionalAnchors(c,item,project,width,height){
    const points=(item.points||[]).filter(p=>p.kind==='region').map(p=>projectPoint(project,p)).filter(p=>inView(p,width,height,4));
    if(!points.length)return;c.save();c.setLineDash([]);c.strokeStyle=connectionStyle(item).color;c.globalAlpha=.75;c.lineWidth=.9;
    // Hollow rings mark editorial regional references, never invented cities.
    for(const p of points){c.beginPath();c.arc(p.x,p.y,3.5,0,TAU);c.stroke()}c.restore();
  }
  function drawConnection(c,item,g,clock,reduced,width,height,hits,finish=0){
    if(!boxesIntersect(g.bounds,{x:0,y:0,w:width,h:height},8))return;
    const segments=visibleSegments(g,width,height);if(!segments.length)return;
    const style=connectionStyle(item),seed=hashString(item.id);
    if(style.interaction){drawInteraction(c,item,g,style,width,height,hits,segments,finish);return}
    c.save();c.lineCap='round';c.lineJoin='round';c.setLineDash([]);
    line(c,g.points);
    if(finish){
      c.strokeStyle=palette.shadow;c.globalAlpha=.66;c.lineWidth=4.2+(2.6-4.2)*finish;c.stroke();
      c.strokeStyle=style.color;c.globalAlpha=.09+(.25-.09)*finish;c.lineWidth=6.6+(1.6-6.6)*finish;c.stroke();
      c.setLineDash(style.water?[.8,4.8]:[4.2,4.8]);c.lineDashOffset=reduced?0:-(clock*.003+seed*20);c.globalAlpha=.88;c.lineWidth=style.water?1.65+(1.05-1.65)*finish:1.35+(.9-1.35)*finish;c.stroke();c.setLineDash([]);
      c.strokeStyle=palette.ivory;c.globalAlpha=.24*finish;c.lineWidth=.35;c.stroke();
    }else{
      c.strokeStyle=palette.shadow;c.globalAlpha=.68;c.lineWidth=4.2;c.stroke();
      c.strokeStyle=style.color;c.globalAlpha=.09;c.lineWidth=6.6;c.stroke();
      c.globalAlpha=.18;c.lineWidth=.65;c.stroke();
      c.setLineDash(style.dash);c.lineDashOffset=reduced?0:-(clock*.003+seed*20);
      c.globalAlpha=.87;c.lineWidth=style.water?1.65:1.35;c.stroke();c.setLineDash([]);
    }
    // Opposing slow glints convey activity without asserting a trade direction.
    // Their phase is deterministic, so paused/reduced-motion frames stay fixed.
    const phase=(clock*.008+seed*g.length)%g.length;
    for(let i=0;i<(g.length>190?2:1);i++){
      const d=i?g.length-phase:phase,p=pointAtDistance(g,d);
      if(!inView(p,width,height,10))continue;
      const tail=pointAtDistance(g,clamp(d+(i?9:-9),0,g.length));
      c.beginPath();c.moveTo(tail.x,tail.y);c.lineTo(p.x,p.y);c.strokeStyle=style.color;c.globalAlpha=.38;c.lineWidth=1.9+(1.15-1.9)*finish;c.stroke();
      c.beginPath();c.arc(p.x,p.y,1.35+(.85-1.35)*finish,0,TAU);c.fillStyle=palette.ivory;c.globalAlpha=.72;c.fill();
      if(style.water){c.globalAlpha=.23;c.lineWidth=.7;c.beginPath();c.arc(p.x,p.y,3.6,p.angle+.8,p.angle+2.4);c.strokeStyle=style.color;c.stroke()}
    }
    c.restore();routeHits(item,segments,hits);
  }
  function drawCityGlyph(c,kind,r,ink){
    c.strokeStyle=ink;c.fillStyle=ink;c.lineWidth=.85;c.lineJoin='round';c.lineCap='round';
    const s=r/9;c.save();c.scale(s,s);
    if(/port|harbo[u]?r|coast|maritime/i.test(String(kind||''))){
      // A vessel emblem denotes a port-related evidence note, not a vessel count
      // or a reconstructed ancient harbour plan.
      c.beginPath();c.moveTo(-5.5,1.7);c.lineTo(-3.8,4.2);c.quadraticCurveTo(.2,5.5,4.1,3.5);c.lineTo(5.5,1.7);c.closePath();c.fill();
      c.beginPath();c.moveTo(-.6,1.6);c.lineTo(-.6,-5.5);c.stroke();
      c.beginPath();c.moveTo(.4,-4.9);c.quadraticCurveTo(2.8,-3.2,4.2,.4);c.lineTo(.4,.4);c.closePath();c.fill();
      c.globalAlpha=.65;c.beginPath();c.moveTo(-5.2,6.1);c.quadraticCurveTo(-2.5,5.1,0,6.1);c.quadraticCurveTo(2.4,7,5.2,6);c.stroke();
    }else if(/royal|capital|court/i.test(String(kind||''))){
      // Stepped civic architecture and a diamond are symbolic royal-context
      // marks. No architectural plan or precise capital extent is implied.
      c.fillRect(-5.7,1.2,11.4,3.6);c.fillRect(-3.9,-1.1,7.8,2.6);c.fillRect(-2.1,-3.3,4.2,2.7);
      c.beginPath();c.moveTo(0,-7);c.lineTo(1.4,-5.3);c.lineTo(0,-3.9);c.lineTo(-1.4,-5.3);c.closePath();c.fill();
      c.fillStyle=palette.ink;c.fillRect(-.75,2.1,1.5,2.7);
      c.strokeStyle=ink;c.beginPath();c.moveTo(-6.1,5.8);c.lineTo(6.1,5.8);c.stroke();
    }else{
      // A clustered civic emblem, rather than a recovered skyline or footprint.
      c.fillRect(-5.8,-.8,3.2,5.5);c.fillRect(-1.9,-4,3.8,8.7);c.fillRect(2.6,-2,3.2,6.7);
      c.beginPath();c.moveTo(-6.2,-1.4);c.lineTo(-2.2,-1.4);c.moveTo(-2.3,-4.6);c.lineTo(2.3,-4.6);c.moveTo(2.2,-2.6);c.lineTo(6.2,-2.6);c.stroke();
      c.fillStyle=palette.ink;c.fillRect(-.75,2,1.5,2.7);c.fillRect(-4.9,.6,1,1.1);c.fillRect(3.6,-.5,1,1.1);
      c.strokeStyle=ink;c.beginPath();c.moveTo(-6.3,5.6);c.lineTo(6.3,5.6);c.stroke();
    }
    c.restore();
  }
  function drawEngravedCity(c,item,r,status,finish){
    const dated=status==='dated',rim=dated?'#ddc18a':'#9bbec0',ink=dated?'#243638':'#d8dfd1';
    c.beginPath();c.ellipse(.6,r*.7,r*.91,r*.31,0,0,TAU);c.fillStyle='rgba(3,12,15,.32)';c.fill();
    c.beginPath();c.arc(0,0,r+.8,0,TAU);c.fillStyle='#102328';c.fill();c.lineWidth=.75;c.strokeStyle=dated?'rgba(242,220,168,.7)':'rgba(164,200,200,.4)';c.stroke();
    c.beginPath();c.arc(0,0,r-.1,0,TAU);c.fillStyle=material(c,r,dated,finish);c.fill();c.strokeStyle=rim;c.lineWidth=1.1;
    if(!dated)c.setLineDash(status==='window'?[1.3,2.8]:[3.3,2.3]);c.stroke();c.setLineDash([]);
    c.beginPath();c.arc(0,-.2,r-1.25,Math.PI+.16,TAU-.15);c.strokeStyle=dated?'rgba(255,245,209,.88)':'rgba(208,231,225,.65)';c.lineWidth=.6;c.stroke();
    c.beginPath();c.arc(.1,.15,r-1.05,.12,Math.PI-.1);c.strokeStyle=dated?'rgba(76,56,31,.75)':'rgba(2,13,19,.72)';c.lineWidth=.85;c.stroke();
    c.beginPath();c.arc(0,0,r-2.15,0,TAU);c.strokeStyle=dated?'rgba(82,64,40,.3)':'rgba(168,204,198,.2)';c.lineWidth=.45;c.stroke();
    if(r>=9.3){c.beginPath();for(let i=0;i<12;i++){const angle=i*TAU/12,x=Math.cos(angle)*(r-1.55),y=Math.sin(angle)*(r-1.55);c.moveTo(x+.24,y);c.arc(x,y,.24,0,TAU)}c.fillStyle=dated?'rgba(255,239,193,.72)':'rgba(189,221,214,.48)';c.globalAlpha=finish;c.fill();c.globalAlpha=1}
    c.save();c.shadowColor=dated?'rgba(255,239,196,.6)':'rgba(0,9,14,.8)';c.shadowOffsetX=.25;c.shadowOffsetY=.55;c.shadowBlur=0;drawCityGlyph(c,item.kind,r*.9,ink);c.restore();
    // These cuts ornament the existing symbolic emblem. They add no mapped
    // buildings, harbour geometry, feature counts or archaeological footprint.
    if(r>=9.3){c.save();c.scale(r*.9/9,r*.9/9);c.strokeStyle=dated?'rgba(240,215,164,.65)':'rgba(12,35,40,.75)';c.lineWidth=.5;c.globalAlpha=finish;c.beginPath();
      if(/port|harbo[u]?r|coast|maritime/i.test(String(item.kind||''))){c.moveTo(.7,-3.9);c.lineTo(3.3,-.3);c.moveTo(-4,2.7);c.lineTo(3.7,2.7);c.moveTo(-2.8,3.1);c.lineTo(-2.5,4);c.moveTo(.2,3.2);c.lineTo(.2,4.3);c.moveTo(2.5,3);c.lineTo(2.3,3.8)}
      else if(/royal|capital|court/i.test(String(item.kind||''))){c.moveTo(-4.9,2);c.lineTo(4.9,2);c.moveTo(-3.2,-.3);c.lineTo(3.2,-.3);c.moveTo(-1.5,-2.5);c.lineTo(1.5,-2.5)}
      else {c.moveTo(-5,.2);c.lineTo(-3.3,.2);c.moveTo(-1.2,-2.9);c.lineTo(1.2,-2.9);c.moveTo(3.3,-.9);c.lineTo(5,-.9);c.moveTo(-5.1,3.6);c.lineTo(-3.1,3.6);c.moveTo(3.2,3.6);c.lineTo(5.1,3.6)}
      c.stroke();c.restore()}
  }
  function drawCity(c,entry,finish=0){
    const {item,p,r,compact}=entry,status=classifyStatus(item.status);
    c.save();c.translate(p.x,p.y);c.setLineDash([]);c.lineWidth=1;
    if(compact){
      c.beginPath();c.arc(0,0,3,0,TAU);c.fillStyle=palette.ink;c.fill();c.strokeStyle=status==='dated'?palette.gold:palette.teal;c.stroke();
      if(status==='dated'){c.beginPath();c.arc(0,0,1.25,0,TAU);c.fillStyle=palette.gold;c.fill()}
      c.restore();return;
    }
    if(finish){drawEngravedCity(c,item,r,status,finish);c.restore();return}
    c.beginPath();c.ellipse(1,r*.68,r*.95,r*.37,0,0,TAU);c.fillStyle='rgba(4,13,17,.23)';c.fill();
    c.beginPath();c.arc(0,0,r+2.5,0,TAU);c.strokeStyle=status==='dated'?'rgba(233,207,155,.25)':'rgba(142,175,177,.17)';c.lineWidth=.7;c.stroke();
    c.beginPath();c.arc(0,0,r,0,TAU);
    c.fillStyle=status==='dated'?'rgba(218,189,132,.96)':'rgba(16,34,40,.91)';c.fill();
    c.strokeStyle=status==='dated'?'#f5e1af':palette.teal;c.lineWidth=status==='dated'?.9:1;
    if(status!=='dated')c.setLineDash(status==='window'?[1.3,2.8]:[3.3,2.3]);c.stroke();c.setLineDash([]);
    drawCityGlyph(c,item.kind,r,status==='dated'?'#203034':'#c1d1c8');
    c.restore();
  }
  function ecologyKind(kind){
    const s=String(kind||'');
    if(/wet|reed|marsh|water|hydro|lake|river/i.test(s))return 'water';
    if(/field|crop|farm|agric|grain|land-use/i.test(s))return 'field';
    if(/animal|fauna|herd/i.test(s))return 'fauna';
    return 'leaf';
  }
  function drawEcology(c,entry){
    const {item,p,r}=entry,status=classifyStatus(item.status),kind=ecologyKind(item.kind);
    c.save();c.translate(p.x,p.y);c.lineCap='round';c.lineJoin='round';c.lineWidth=.9;
    c.beginPath();c.arc(0,0,r,0,TAU);c.fillStyle='rgba(17,36,34,.88)';c.fill();
    c.strokeStyle=status==='dated'?'#cfce9c':palette.sage;c.setLineDash(status==='dated'?[]:[1.25,2.6]);c.stroke();c.setLineDash([]);
    c.strokeStyle='#bfcca7';c.fillStyle='#b8c69f';
    if(kind==='water'){
      c.strokeStyle='#add1cf';c.fillStyle='rgba(153,195,198,.2)';
      c.beginPath();c.moveTo(0,-5.4);c.bezierCurveTo(-1.2,-3.3,-4.3,-.1,-3.9,2);c.bezierCurveTo(-3.6,5.4,3.8,5.4,3.9,2);c.bezierCurveTo(4.1,-.1,1.2,-3.3,0,-5.4);c.closePath();c.fill();c.stroke();
      c.globalAlpha=.72;c.beginPath();c.moveTo(-5.4,6.1);c.quadraticCurveTo(-2.6,5.1,0,6);c.quadraticCurveTo(2.6,6.9,5.4,6);c.stroke();
    }else if(kind==='field'){
      c.beginPath();c.moveTo(0,5);c.lineTo(0,-5);c.stroke();
      for(let i=0;i<3;i++){const y=-3+i*2;c.beginPath();c.moveTo(0,y+1);c.quadraticCurveTo(-4,y,-2.5,y-1.5);c.moveTo(0,y+1);c.quadraticCurveTo(4,y,2.5,y-1.5);c.stroke()}
    }else if(kind==='fauna'){
      c.beginPath();c.ellipse(0,0,3.8,2,0,0,TAU);c.fill();c.beginPath();c.arc(3.6,-2,1.5,0,TAU);c.fill();
      c.beginPath();c.moveTo(-2,1);c.lineTo(-2.5,4);c.moveTo(2,1);c.lineTo(2.5,4);c.stroke();
    }else{
      c.beginPath();c.moveTo(-3.6,3.6);c.quadraticCurveTo(-5,-3,4.3,-5);c.quadraticCurveTo(5,3.7,-3.6,3.6);c.stroke();
      c.beginPath();c.moveTo(-4.6,5);c.lineTo(2,-2.8);c.moveTo(-.9,.9);c.lineTo(1.9,1.1);c.moveTo(-1,1);c.lineTo(-2,-1.8);c.moveTo(.5,-.8);c.lineTo(2.6,-.6);c.stroke();
    }
    // The small static cue classifies the note; it does not show an amount,
    // geographic coverage or animated environmental change.
    const trend=String(item.trend||'');
    if(trend==='dry'){
      c.strokeStyle='#d9c19a';c.globalAlpha=.88;c.lineWidth=1.1;c.beginPath();c.moveTo(-3.5,4.4);c.lineTo(3.6,-3.5);c.stroke();
    }else if(trend==='pollen-increase'||trend==='pollen-decrease'){
      c.strokeStyle='#d8dfbf';c.lineWidth=.9;c.globalAlpha=.92;c.beginPath();c.moveTo(r-1,-r+2);c.lineTo(r+3,-r+2);if(trend==='pollen-increase'){c.moveTo(r+1,-r);c.lineTo(r+1,-r+4)}c.stroke();
    }else if(trend==='channel-change'){
      c.strokeStyle='#add1cf';c.lineWidth=.9;c.beginPath();c.moveTo(-r-1,2);c.quadraticCurveTo(-r-4,-1,-r-1,-3);c.stroke();
    }
    c.restore();
  }
  function fitText(c,text,maxWidth){
    let value=String(text||'');
    if(c.measureText(value).width<=maxWidth)return value;
    while(value.length>3&&c.measureText(value+'…').width>maxWidth)value=value.slice(0,-1);
    return value+'…';
  }
  function available(rect,occupied,width,height,pad=3){
    return rect.x>=7&&rect.y>=8&&rect.x+rect.w<=width-7&&rect.y+rect.h<=height-8&&!occupied.some(b=>boxesIntersect(rect,b,pad));
  }
  // A remembered candidate is recalculated at the current projected anchor;
  // no screen position, geographic coordinate or interaction radius is frozen.
  // Retain with zero collision padding; enter a new slot with extra clearance.
  // A brief conflict hides text before moving it, rather than oscillating sides.
  function createLabelLayout(options={}){
    const maximum=options.maxEntries===undefined?512:options.maxEntries;
    if(!Number.isInteger(maximum)||maximum<1||maximum>512)throw new RangeError('Label cache must hold between 1 and 512 entries.');
    const now=typeof options.now==='function'?options.now:()=>globalThis.performance?.now?.()??Date.now(),dwellMs=450;
    const entries=new Map();let frame=0,changes=0,epoch,semanticChange=false,nextSettle=Infinity;
    function entry(key){key=String(key);let e=entries.get(key);if(e)entries.delete(key);else e={id:key,placementId:null,blocked:0,lastSwitch:-1000,lastSwitchAt:-Infinity};e.seen=frame;entries.set(key,e);while(entries.size>maximum)entries.delete(entries.keys().next().value);return e}
    function choose(key,candidates,occupied,width,height,pad=3,anchor=null,subtitleBucket=null){
      const e=entry(key),clock=now(),allCandidates=candidates;
      // A title-only bilingual block must not repeatedly grow a subtitle and
      // collide again as zoom oscillates. Reset this choice only for a changed
      // semantic date/layer/setting or an actual hysteretic title-font bucket.
      if(subtitleBucket!==null){const token=String(epoch)+'|'+subtitleBucket;if(e.subtitleToken!==token){e.subtitleToken=token;e.subtitleMode=null}if(e.subtitleMode!==null)candidates=candidates.filter(c=>!!c.showSub===e.subtitleMode)}
      const previous=candidates.find(c=>c.placementId===e.placementId),others=occupied.filter(b=>b.labelOwner!==String(key));let chosen=null;
      const enters=(candidate,padding)=>available(candidate,occupied,width,height,0)&&available(candidate,others,width,height,padding);
      if(previous&&available(previous,occupied,width,height,0)){chosen=previous;e.blocked=0}
      else if(e.placementId!==null){
        e.blocked++;
        const clipped=previous?Math.max(7-previous.x,8-previous.y,previous.x+previous.w-width+7,previous.y+previous.h-height+8,0):0;
        const moved=anchor&&e.anchor?Math.hypot(anchor.x-e.anchor.x,anchor.y-e.anchor.y):0;
        let alternative=candidates.find(c=>enters(c,pad+5))||null;
        // A full block may downgrade once when only its optional subtitle is
        // obstructed. It cannot regrow that subtitle within the same bucket.
        if(!alternative&&subtitleBucket!==null&&e.subtitleMode===true)alternative=allCandidates.find(c=>!c.showSub&&enters(c,pad+5))||null;
        if(alternative){
          if(semanticChange||(clock-e.lastSwitchAt>=dwellMs&&(clipped>16||moved>48||e.blocked>=3)))chosen=alternative;
          else nextSettle=Math.min(nextSettle,Math.max(e.lastSwitchAt+dwellMs,clock+40));
        }
      }else chosen=candidates.find(c=>available(c,occupied,width,height,pad))||null;
      if(anchor)e.anchor={x:anchor.x,y:anchor.y};
      if(chosen){if(e.placementId!==chosen.placementId){if(e.placementId!==null)changes++;e.lastSwitch=frame;e.lastSwitchAt=clock}e.placementId=chosen.placementId;e.blocked=0;e.drawn=frame;e.rect={x:chosen.x,y:chosen.y,w:chosen.w,h:chosen.h};if(subtitleBucket!==null)e.subtitleMode=!!chosen.showSub}
      return chosen;
    }
    function font(key,span,kind){
      const e=entry(key);let value=e.font;
      if(kind==='context'){
        if(value===undefined)value=span>90?14:span<30?16:15;
        else if(span>92)value=14;else if(span<28)value=16;else if(value===14&&span<88||value===16&&span>32)value=15;
      }else {if(value===undefined)value=span>90?11:12;else if(span>92)value=11;else if(span<88)value=12}
      return e.font=value;
    }
    function compact(key,distance,threshold){const e=entry(key);if(e.compact===undefined)e.compact=distance<threshold;else if(e.compact&&distance>threshold+3)e.compact=false;else if(!e.compact&&distance<threshold-2)e.compact=true;return e.compact}
    return Object.freeze({beginFrame(token){frame++;semanticChange=epoch!==undefined&&token!==epoch;epoch=token;nextSettle=Infinity},choose,font,compact,stats(){return {size:entries.size,maxEntries:maximum,frame,placementChanges:changes,settleDelayMs:Number.isFinite(nextSettle)?Math.max(1,Math.ceil(nextSettle-now())):0,placements:[...entries.values()].filter(e=>e.placementId!==null&&e.seen===frame).map(e=>({id:e.id,placementId:e.placementId,visible:e.drawn===frame,rect:e.drawn===frame?{...e.rect}:null}))}}});
  }
  const labelLayouts=new WeakMap();
  function layoutFor(context){let layout=labelLayouts.get(context);if(!layout){layout=createLabelLayout();labelLayouts.set(context,layout)}return layout}
  function layoutStats(context){return labelLayouts.get(context)?.stats()||{size:0,maxEntries:512,frame:0,placementChanges:0,placements:[]}}
  // A complete attested string is measured in its loaded font. Never truncate
  // UTF-16: cuneiform and Egyptian signs live beyond the BMP.
  function nativeMetrics(c,row,names,maxWidth){
    if(!row||!names)return null;
    const text=String(row.text||'');if(!text)return null;
    c.save();let result=null;
    try{for(const size of [15,14,13,12,11]){const font=names.font(row,size);if(!font)break;c.font=font;const m=c.measureText(text);if(m.width<=maxWidth){result={text,font,width:m.width,height:Math.max(20,Math.ceil((m.actualBoundingBoxAscent||size)+(m.actualBoundingBoxDescent||3))+4),direction:row.direction==='rtl'?'rtl':'ltr'};break}}}finally{c.restore()}
    return result||{tooWide:true};
  }
  function nativeRow(o,type,id,year){return o.names25?.lookup(type,id,year)||null}
  function paintNative(c,native,left,right,y,color){
    if(!native||native.tooWide)return;c.save();c.font=native.font;c.direction=native.direction;c.textAlign=native.direction==='rtl'?'right':'left';c.textBaseline='middle';c.lineJoin='round';c.lineWidth=2.3;c.strokeStyle='rgba(6,18,22,.86)';c.fillStyle=color||'#e8dcbf';const x=native.direction==='rtl'?right:left;c.strokeText(native.text,x,y);c.fillText(native.text,x,y);c.restore();
  }
  function placeLabel(c,text,p,r,settings,occupied,width,height){
    c.font=settings.font;const maxWidth=settings.maxWidth||180;
    // A stable two-line city name preserves words at close view. Geometry is
    // measured in CSS pixels and uses the same remembered four placement IDs.
    const lines=settings.maxLines>1?wrapWords(c,text,maxWidth,settings.maxLines):[];
    if(!lines.length){const fitted=fitText(c,text,maxWidth);if(!fitted)return null;lines.push(fitted)}
    const lineHeight=settings.lineHeight||14;
    const native=nativeMetrics(c,settings.nativeRow,settings.names25,maxWidth);if(native?.tooWide)return null;const englishHeight=lines.length>1?Math.max(settings.height||20,lines.length*lineHeight+6):(settings.height||20);const w=Math.ceil(Math.max(...lines.map(t=>c.measureText(t).width),native?.width||0))+12,h=englishHeight+(native?native.height+2:0),gap=r+5;
    const candidates=[{x:p.x+gap,y:p.y-h/2,w,h,placementId:'right'},{x:p.x-gap-w,y:p.y-h/2,w,h,placementId:'left'},{x:p.x-w/2,y:p.y-gap-h,w,h,placementId:'above'},{x:p.x-w/2,y:p.y+gap,w,h,placementId:'below'}];
    const rect=settings.layout.choose(settings.key,candidates,occupied,width,height,settings.pad||3,p);
    if(!rect)return null;occupied.push(rect);
    c.save();c.font=settings.font;c.textAlign='left';c.textBaseline='middle';
    if(settings.finish){if(settings.finish<1){roundRect(c,rect.x,rect.y,rect.w,rect.h,3);c.fillStyle='rgba(10,25,30,'+(.78*(1-settings.finish))+')';c.fill()}c.lineJoin='round';c.lineWidth=2.4;c.strokeStyle='rgba(6,18,22,'+(.84*settings.finish)+')';for(let i=0;i<lines.length;i++)c.strokeText(lines[i],rect.x+6,rect.y+englishHeight/2+(i-(lines.length-1)/2)*lineHeight+.2)}
    else {roundRect(c,rect.x,rect.y,rect.w,rect.h,3);c.fillStyle='rgba(10,25,30,.78)';c.fill()}
    c.fillStyle=settings.color||palette.ivory;for(let i=0;i<lines.length;i++)c.fillText(lines[i],rect.x+6,rect.y+englishHeight/2+(i-(lines.length-1)/2)*lineHeight+.2);if(native)paintNative(c,native,rect.x+6,rect.x+rect.w-6,rect.y+englishHeight+native.height/2,settings.color);c.restore();
    return rect;
  }
  function sorted(items){
    return (Array.isArray(items)?items:[]).filter(item=>item&&item.id!==undefined).slice().sort((a,b)=>Number(classifyStatus(b.status)==='dated')-Number(classifyStatus(a.status)==='dated')||String(a.id).localeCompare(String(b.id)));
  }
  function pointEntries(items,project,width,height,radius){
    return sorted(items).map(item=>({item,p:projectPoint(project,item),r:radius})).filter(e=>inView(e.p,width,height,0));
  }
  function existingLabelNear(p,boxes,r){
    // The original locator layer already names most cities. Keep that name rather
    // than adding a duplicate caption on another side of the same medallion.
    return boxes.some(b=>b.y<=p.y+5&&b.y+b.h>=p.y-5&&b.x<=p.x+r+13&&b.x+b.w>=p.x-r-4);
  }
  function contextOrder(items){
    const rank=kind=>/political/i.test(kind)?0:/mixed/i.test(kind)?1:/archaeo/i.test(kind)?2:3;
    // Higher explicit priority wins scarce caption space. It changes layout
    // preference only; historical status and supplied anchors remain untouched.
    const priority=item=>finite(item.priority)?item.priority:0;
    return sorted(items).sort((a,b)=>priority(b)-priority(a)||rank(a.kind||'')-rank(b.kind||'')||hashString(a.id)-hashString(b.id));
  }
  function wrapWords(c,text,maxWidth,maxLines=2){
    const words=String(text||'').trim().split(/\s+/).filter(Boolean),lines=[];
    let current='';
    for(const word of words){
      const candidate=current?current+' '+word:word;
      if(c.measureText(candidate).width<=maxWidth){current=candidate;continue}
      if(current)lines.push(current);
      if(c.measureText(word).width>maxWidth||lines.length>=maxLines)return [];
      current=word;
    }
    if(current)lines.push(current);
    return lines.length<=maxLines?lines:[];
  }
  function drawContext(c,item,p,occupied,width,height,span,finish=0,layout,o){
    const key='context/'+item.id,fontSize=layout.font(key,span,'context');
    const font='italic '+fontSize+'px Georgia, serif';c.font=font;
    const maxWidth=Math.min(230,Math.max(145,width*.35));
    let titles=wrapWords(c,labelOf(item),maxWidth,2);
    // Keeping a caption unplaced is preferable to displaying a chopped name.
    // Full names remain available in the accessible world journal.
    if(!titles.length)return null;
    const titleWidth=Math.max(...titles.map(t=>c.measureText(t).width));
    const sub=item.subLabel?String(item.subLabel):'';
    c.font='10.5px system-ui, sans-serif';const subtitle=fitText(c,sub,Math.min(210,maxWidth));
    const native=nativeMetrics(c,nativeRow(o,'period',item.periods?.[0]?.refId,o.model?.year),o.names25,maxWidth);if(native?.tooWide)return null;const nativeHeight=native?native.height+2:0;const w=Math.ceil(Math.max(titleWidth,c.measureText(subtitle).width,native?.width||0))+20;
    const lineHeight=Math.ceil(fontSize+1),titleHeight=titles.length*lineHeight;
    // Alternate placements are screen layout only, without historical extent.
    const offsets=[[0,-13],[0,-37],[0,12],[-22,-13],[22,-13],[-36,-37],[36,-37],[-36,12],[36,12],[0,-60],[0,36],[-55,-13],[55,-13]];
    const alternatives=offsets.map(([dx,dy])=>({x:p.x-w/2+dx,y:p.y+dy}));
    const candidates=[];
    for(const full of subtitle?[true,false]:[false]){const h=titleHeight+nativeHeight+9+(full?15:0);alternatives.forEach((a,i)=>candidates.push({...a,w,h,showSub:full,placementId:'offset-'+i+(full?'-full':'-title')}))}
    const rect=layout.choose(key,candidates,occupied,width,height,7,p,fontSize),showSub=!!rect?.showSub;
    if(!rect)return null;occupied.push(rect);
    const x=rect.x+rect.w/2,y=rect.y+6+lineHeight/2;
    c.save();
    if(finish<1){roundRect(c,rect.x+3,rect.y+1,rect.w-6,rect.h-2,4);c.fillStyle=finish?'rgba(10,24,29,'+(.39*(1-finish))+')':'rgba(10,24,29,.39)';c.fill()}
    c.textAlign='center';c.textBaseline='middle';c.font=font;c.lineJoin='round';c.lineWidth=2.4;c.strokeStyle='rgba(9,20,24,.84)';
    c.fillStyle=/research|gap/i.test(item.kind||'')?'#a3aaa0':finish?'#f0dfb9':'#e7d4aa';
    for(let i=0;i<titles.length;i++){c.strokeText(titles[i],x,y+i*lineHeight);c.fillText(titles[i],x,y+i*lineHeight)}
    if(native){c.save();c.translate(x,0);paintNative(c,native,-native.width/2,native.width/2,rect.y+titleHeight+native.height/2+5,'#e5d3ae');c.restore()}
    if(showSub){const sy=rect.y+titleHeight+nativeHeight+11;c.font='10.5px system-ui, sans-serif';c.lineWidth=2;c.strokeStyle='rgba(9,20,24,.82)';c.strokeText(subtitle,x,sy);c.fillStyle='#c3cec3';c.fillText(subtitle,x,sy)}
    c.restore();return rect;
  }
  function drawRouteLabel(c,item,geometries,occupied,width,height,finish=0,layout){
    let best=null,bestLength=0;
    for(const g of geometries)for(const [a,b] of visibleSegments(g,width,height)){
      const length=Math.hypot(b.x-a.x,b.y-a.y);
      if(length>bestLength){bestLength=length;best={x:(a.x+b.x)/2,y:(a.y+b.y)/2}}
    }
    if(!best||bestLength<130)return null;
    if(Array.isArray(item.interactionIds)&&item.interactionIds.length){
      c.font='11px Georgia, serif';if(!wrapWords(c,labelOf(item),190,2).length)return null;
      const rect=placeLabel(c,labelOf(item),best,5,{font:'11px Georgia, serif',maxWidth:190,maxLines:2,lineHeight:13,height:19,color:connectionStyle(item).color,pad:6,finish,layout,key:'connection/'+item.id},occupied,width,height);
      return rect?makeHit('connection',item,best,8,rect):null;
    }
    const rect=placeLabel(c,labelOf(item),best,5,{font:'italic 10px Georgia, serif',maxWidth:165,height:18,color:connectionStyle(item).color,pad:6,finish,layout,key:'connection/'+item.id},occupied,width,height);
    return rect?makeHit('connection',item,best,8,rect):null;
  }
  function draw(ctx,options){
    const o=options||{},width=o.width,height=o.height,project=o.project;
    if(!ctx||!finite(width)||!finite(height)||width<=0||height<=0||typeof project!=='function')return [];
    if(o.pass!=='underlay'&&o.pass!=='foreground')return [];
    const model=o.model||{},layers=o.layers||{},hits=[],span=finite(o.span)?o.span:52,finish=finite(o.finishStrength)?clamp(o.finishStrength,0,1):0;
    const clock=o.reducedMotion?0:finite(o.time)?Math.max(0,o.time):0;
    const routes=layers.connections===false?[]:sorted(model.connections).map(item=>{const routeProject=typeof o.projectRoute==='function'?o.projectRoute(item.points):project;return {item,project:routeProject,geometries:routeGeometry(item.points,routeProject)}});
    ctx.save();
    try{
      ctx.beginPath();ctx.rect(0,0,width,height);ctx.clip();ctx.globalAlpha=1;ctx.setLineDash([]);ctx.lineDashOffset=0;ctx.shadowBlur=0;ctx.shadowOffsetX=ctx.shadowOffsetY=0;
      if(o.pass==='underlay'){
        for(const route of routes){for(const geometry of route.geometries)drawConnection(ctx,route.item,geometry,clock,!!o.reducedMotion,width,height,hits,finish);if(route.geometries.length&&Array.isArray(route.item.interactionIds)&&route.item.interactionIds.length)drawRegionalAnchors(ctx,route.item,route.project,width,height)}
        return hits;
      }
      const layout=layoutFor(ctx),showLabels=o.showLabels!==false;layout.beginFrame([model.year??'',showLabels,layers.cities!==false,layers.connections!==false,layers.kingdoms!==false,layers.ecology!==false,o.names25?.revision??''].join('|'));
      const originals=(Array.isArray(o.existingLabelBoxes)?o.existingLabelBoxes:[]).map(normalizeBox).filter(Boolean),occupied=originals.slice();
      const radius=clamp(11.7-span*.028,7.5,12.3);
      const allCities=layers.cities===false?[]:pointEntries(model.cities,project,width,height,radius),cities=allCities.filter(e=>!e.item.supplemental),supplementalCities=allCities.filter(e=>e.item.supplemental);
      const ecology=layers.ecology===false?[]:pointEntries(model.ecology,project,width,height,7.8);
      const previous=[];
      for(const e of cities){
        const nearest=previous.length?Math.min(...previous.map(p=>Math.hypot(p.x-e.p.x,p.y-e.p.y))):Infinity;e.compact=layout.compact('city/'+e.item.id,nearest,radius*2+3);if(!e.compact)previous.push(e.p);
        if(e.compact)e.r=3;
        occupied.push({x:e.p.x-e.r-2,y:e.p.y-e.r-2,w:e.r*2+4,h:e.r*2+4,labelOwner:'city/'+e.item.id});drawCity(ctx,e,finish);
      }
      // Symbols are reserved before placing any captions, including ecological
      // notes. Collision decisions never mutate the caller's original rectangles.
      for(const e of ecology){occupied.push({x:e.p.x-e.r-2,y:e.p.y-e.r-2,w:e.r*2+4,h:e.r*2+4,labelOwner:'ecology/'+e.item.id});drawEcology(ctx,e)}
      let cityLabels=0;
      const maxCityLabels=finite(o.maxCityLabels)?Math.max(0,Math.floor(o.maxCityLabels)):Math.max(3,Math.floor(width/(span>85?140:span>45?100:72)));
      for(const e of cities){
        let rect=null;
        if(showLabels&&!e.compact&&cityLabels<maxCityLabels&&!existingLabelNear(e.p,originals,e.r)){
          rect=placeLabel(ctx,labelOf(e.item),e.p,e.r,{font:'500 '+layout.font('city/'+e.item.id,span,'city')+'px Georgia, serif',maxWidth:Math.min(210,Math.max(155,width*.27)),maxLines:2,lineHeight:14,height:20,color:classifyStatus(e.item.status)==='dated'?'#e8d7af':'#ccd6cb',finish,layout,key:'city/'+e.item.id,nativeRow:nativeRow(o,'place',e.item.placeId||e.item.id,model.year),names25:o.names25},occupied,width,height);
          if(rect)cityLabels++;
        }
        hits.push(makeHit('city',e.item,e.p,Math.max(7,e.r+2),rect));
      }
      if(showLabels&&layers.kingdoms!==false){
        const maximum=finite(o.maxContextLabels)?Math.max(0,Math.floor(o.maxContextLabels)):Math.min(5,Math.max(1,Math.floor(width/145)));
        let count=0;
        for(const item of contextOrder(model.contexts)){
          if(count>=maximum)break;const p=projectPoint(project,item);if(!inView(p,width,height,0))continue;
          const rect=drawContext(ctx,item,p,occupied,width,height,span,finish,layout,o);
          if(rect){hits.push(makeHit('context',item,p,6,rect));count++}
        }
      }
      let ecologyLabels=0;
      const maxEcologyLabels=finite(o.maxEcologyLabels)?Math.max(0,Math.floor(o.maxEcologyLabels)):Math.max(1,Math.floor(width/(span>80?260:190)));
      for(const e of ecology){
        let rect=null;
        if(showLabels&&ecologyLabels<maxEcologyLabels){
          rect=placeLabel(ctx,labelOf(e.item),e.p,e.r,{font:'10px Georgia, serif',maxWidth:150,height:18,color:'#c0cbae',pad:5,layout,key:'ecology/'+e.item.id},occupied,width,height);
          if(rect)ecologyLabels++;
        }
        hits.push(makeHit('ecology',e.item,e.p,e.r+3,rect));
      }
      if(showLabels&&span<85){
        let count=0;
        const labelRoutes=[...routes.filter(r=>!r.item.interactionIds?.length),...routes.filter(r=>r.item.interactionIds?.length)];
        for(const route of labelRoutes){
          if(count>=Math.max(1,Math.floor(width/330)))break;
          const hit=drawRouteLabel(ctx,route.item,route.geometries,occupied,width,height,finish,layout);if(hit){hits.push(hit);count++}
        }
      }
      // Additional site evidence cannot displace the retained cities or regional
      // captions. Its base geographic locator already exists below this pass.
      // Omit a duplicate foreground emblem when it would cover existing ink;
      // also omit its point hit so an earlier caption keeps its click target.
      for(const e of supplementalCities){
        const nearest=previous.length?Math.min(...previous.map(p=>Math.hypot(p.x-e.p.x,p.y-e.p.y))):Infinity;e.compact=layout.compact('city/'+e.item.id,nearest,radius*2+3);if(e.compact)e.r=3;
        const glyph={x:e.p.x-e.r-2,y:e.p.y-e.r-2,w:e.r*2+4,h:e.r*2+4,labelOwner:'city/'+e.item.id};
        if(occupied.some(b=>boxesIntersect(glyph,b,2)))continue;
        occupied.push(glyph);previous.push(e.p);drawCity(ctx,e,finish);let rect=null;
        if(showLabels&&!e.compact&&cityLabels<maxCityLabels){
          rect=placeLabel(ctx,labelOf(e.item),e.p,e.r,{font:'500 '+layout.font('city/'+e.item.id,span,'city')+'px Georgia, serif',maxWidth:Math.min(210,Math.max(155,width*.27)),maxLines:2,lineHeight:14,height:20,color:classifyStatus(e.item.status)==='dated'?'#e8d7af':'#ccd6cb',finish,layout,key:'city/'+e.item.id,nativeRow:nativeRow(o,'place',e.item.placeId||e.item.id,model.year),names25:o.names25},occupied,width,height);
          if(rect)cityLabels++;
        }
        hits.push(makeHit('city',e.item,e.p,Math.max(7,e.r+2),rect));
      }
      return hits;
    }finally{ctx.restore()}
  }
  return Object.freeze({draw,palette,hashString,classifyStatus,normalizeBox,boxesIntersect,projectPoint,routeGeometry,pointAtDistance,clipSegment,createLabelLayout,layoutStats});
});

/* Original locator labels reserve the whole bilingual block before foreground layout. */
(function(){
'use strict';
if(typeof drawMap!=='function'||window.languages25MapInstalled)return;
window.languages25MapInstalled=true;
const retained=drawMap;
function drawNames25Map(){if(cw<=1||ch<=1)return;drawMapReference();
 if($('rivers').checked&&current.span>=2){ctx.strokeStyle='#83bdcc9c';ctx.lineWidth=.9;for(const [riverIndex,river] of D.rivers.entries()){const points=window.awLandscapeRiver?window.awLandscapeRiver(riverIndex,river.points):river.points;drawMapPath(points)}}
 if(window.awWorldPass)window.awWorldPass('underlay');
 const named=$('labels').checked,dated=$('datedSites').checked;hits=[];const boxes=[];ctx.font='11px system-ui';const all=(window.worldController?.enabled===false?D.places:[...D.places,...(typeof INTERREGIONAL_PLACES==='undefined'?[]:INTERREGIONAL_PLACES)]).filter(p=>p.located&&(!dated||dateOnly(p))).sort((a,b)=>(b.id===selectedPlace)-(a.id===selectedPlace)||Number(dateOnly(b))-Number(dateOnly(a)));
 for(const place of all){const [x,y]=project(place.lon,place.lat);if(x<0||x>cw||y<0||y>ch-24)continue;const native=window.originalLanguages25?.lookup('place',place.id,year);let nativeFont=null,nativeWidth=0,nativeHeight=0;if(native){for(const size of [14,13,12,11]){const font=window.originalLanguages25.font(native,size);if(!font)break;ctx.font=font;const metric=ctx.measureText(native.text);if(metric.width<=Math.min(230,cw-30)){nativeFont=font;nativeWidth=metric.width;nativeHeight=Math.max(20,Math.ceil((metric.actualBoundingBoxAscent||size)+(metric.actualBoundingBoxDescent||3))+4);break}}}ctx.font='11px system-ui';const w=Math.max(ctx.measureText(place.name).width,nativeWidth);let show=named&&(window.worldController?.enabled===false||current.span<=100||place.id===selectedPlace)&&(!window.awWorldPlaceLabel||window.awWorldPlaceLabel(place));const rect={x:Math.min(x+9,cw-w-18),y:y-10,w:w+12,h:20+(nativeFont?nativeHeight+2:0)};if(native&&!nativeFont)show=false;if(rect.x<7||rect.y+rect.h>ch-8)show=false;if(place.id!==selectedPlace&&boxes.some(b=>rect.x<b.x+b.w&&rect.x+rect.w>b.x&&rect.y<b.y+b.h&&rect.y+rect.h>b.y))show=false;if(show)boxes.push(rect);const isSelected=place.id===selectedPlace,finish=window.centralFinish?.effectiveStrength||0,quiet=finish&&!dateOnly(place)&&!isSelected;ctx.globalAlpha=quiet?1-.28*finish:1;ctx.fillStyle=isSelected?'#f0d598':'#102129df';ctx.beginPath();ctx.arc(x,y,isSelected?5:quiet?3.5-1.35*finish:window.worldController?.enabled===false?3.5:current.span>160?1.8:current.span>90?2.5:3.5,0,Math.PI*2);ctx.fill();ctx.strokeStyle=dateOnly(place)?'#dfc58d':'#d2e0dc';ctx.lineWidth=dateOnly(place)?2:quiet?.65:1;ctx.stroke();if(dateOnly(place)){ctx.fillStyle='#dfc58d';ctx.beginPath();ctx.arc(x,y,2,0,Math.PI*2);ctx.fill()}if(show){ctx.fillStyle=isSelected?'#e0c88b':'#102129df';ctx.fillRect(rect.x,rect.y,rect.w,rect.h);ctx.fillStyle=isSelected?'#142228':'#e1dfd1';ctx.fillText(place.name,rect.x+6,y+4);if(nativeFont){ctx.save();ctx.font=nativeFont;ctx.direction=native.direction==='rtl'?'rtl':'ltr';ctx.textAlign=native.direction==='rtl'?'right':'left';ctx.textBaseline='middle';ctx.fillText(native.text,native.direction==='rtl'?rect.x+rect.w-6:rect.x+6,rect.y+20+nativeHeight/2);ctx.restore()}}hits.push({x,y,p:place,rect:show?rect:null})}ctx.globalAlpha=1;
 const noRecord=window.worldController?.enabled!==false&&hits.length===0&&!window.evidence31InView?.();const badge=$('medallion');if(badge&&typeof badge.classList?.toggle==='function')badge.classList.toggle('aw-physical-only',noRecord);const stage=$('stage');if(stage&&typeof stage.classList?.toggle==='function')stage.classList.toggle('aw-physical-context',noRecord);
 const vignette=ctx.createRadialGradient(cw*.48,ch*.42,ch*.22,cw*.5,ch*.5,Math.max(cw,ch)*.75);vignette.addColorStop(0,'#00000000');vignette.addColorStop(1,window.centralFinish?.effectiveStrength?'#14262d27':'#0712186b');ctx.fillStyle=vignette;ctx.fillRect(0,0,cw,ch);if(window.awWorldPass)window.awWorldPass('foreground',boxes);drawMapScale();terrainLayer.update(current,cw,ch);window.awWorldViewChanged?.();
}
drawMap=function(){if(!window.originalLanguages25?.enabled||window.worldController?.enabled===false)return retained.apply(this,arguments);return drawNames25Map.apply(this,arguments)};
})();

/* Independently saved historical-name display. No source records or old settings are changed. */
(function(){
'use strict';
if(window.originalLanguages25)return;
const config=typeof NAMES25_CONFIG==='object'?NAMES25_CONFIG:null,KEY='ancient-worlds.original-languages25.v1';
if(!config||config.schemaVersion!==1||typeof AncientWorldsNames25==='undefined')return;
let model=null,closed=false,suspended=false,wanted=false,ready=false,state='off',revision=0,generation=0,pending=null,error='',sourcePanel=null,attemptUsed=false;
const loaded=new Map(),families=new Map(),ownedFaces=[];
try{const saved=JSON.parse(localStorage.getItem(KEY)||'null');if(saved?.schemaVersion===1&&typeof saved.enabled==='boolean')wanted=saved.enabled}catch(_){}
const tools=$('stage')?.querySelector('.maptools');if(!tools)return;
const label=el('label'),input=el('input');input.type='checkbox';input.id='originalLanguages25';input.setAttribute('aria-label','Original languages');input.checked=wanted;label.append(input,document.createTextNode('Original languages'));tools.append(label);
const sourceButton=btn(tools,'Language sources',()=>openSources());sourceButton.id='languageSources25';sourceButton.setAttribute('aria-haspopup','dialog');
const style=el('style');style.textContent='.names25-native{font-style:normal;letter-spacing:0;line-height:1.7}.names25-card{padding:14px 16px;border-left:2px solid #9c9873;background:#22363299;margin:14px 0}.names25-card h3{font:21px Georgia,serif;margin:0 0 9px}.names25-card p{line-height:1.7;margin:7px 0}.names25-note{color:#c7c8b8;font-size:12px}.names25-status{min-height:2.5em;line-height:1.5;color:#dec795}.names25-card a{overflow-wrap:anywhere}.names25-script{font-size:24px;padding:7px 0;overflow-wrap:anywhere}';document.head.append(style);
const living=()=>window.worldController?.enabled!==false;
const active=()=>!closed&&!suspended&&wanted&&ready&&living();
function repaint(){curvaturePaintKey='';invalidate()}
function status(){return closed?'Original-language display is closed.':!wanted?'Original-language labels are off.':!living()?'Paused in Original map; your language preference is retained.':state==='loading'?'Loading verified historical-script fonts; English labels remain available.':state==='error'?'Original-language fonts could not be loaded or verified. English labels remain available. Use Retry.':ready?'Original-language labels appear where a dated, sourced form is available.':'Preparing historical names.'}
function sync(){input.checked=wanted;input.setAttribute('aria-busy',String(state==='loading'));label.title=status();sourceButton.title=status();if(sourcePanel?.isConnected&&!$('modalShade').classList.contains('hidden'))renderSources(sourcePanel)}
function cancel(){generation++;if(pending){pending.abort();pending=null}if(!ready)state=wanted?'idle':'off'}
function persist(){try{localStorage.setItem(KEY,JSON.stringify({schemaVersion:1,enabled:wanted}))}catch(_){error='This device could not save the appearance preference.'}}
function setEnabled(value){if(typeof value!=='boolean')throw new TypeError('Original-language visibility must be boolean.');if(closed)return false;wanted=value;revision++;persist();if(!wanted){cancel();state=ready?'ready':'off'}else if(ready)state='ready';else{attemptUsed=false;void ensure()}repaint();sync();return true}
function aborted(signal){if(signal.aborted)throw Object.assign(new Error('Historical-font loading canceled.'),{name:'AbortError'})}
function waitWithAbort(promise,signal){aborted(signal);return new Promise((resolve,reject)=>{const stop=()=>{signal.removeEventListener('abort',stop);reject(Object.assign(new Error('Historical-font loading canceled.'),{name:'AbortError'}))};signal.addEventListener('abort',stop,{once:true});Promise.resolve(promise).then(value=>{signal.removeEventListener('abort',stop);resolve(value)},reason=>{signal.removeEventListener('abort',stop);reject(reason)})})}
async function digest(raw){if(!globalThis.crypto?.subtle?.digest)throw new Error('Verified historical fonts require browser SHA-256 support.');return [...new Uint8Array(await crypto.subtle.digest('SHA-256',raw))].map(n=>n.toString(16).padStart(2,'0')).join('')}
function descriptors(){
 const rows=config.fonts;if(!Array.isArray(rows)||rows.length<1||rows.length>8)throw new Error('A bounded historical-font catalogue is required.');let total=0;const keys=new Set();
 for(const f of rows){if(!f||typeof f.key!=='string'||!/^[-a-zA-Z0-9_]{1,64}$/.test(f.key)||keys.has(f.key)||typeof f.family!=='string'||!/^[-a-zA-Z0-9_ ]{1,64}$/.test(f.family)||!Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>1024*1024||!/^[a-f0-9]{64}$/.test(f.sha256)||f.mimeType!=='font/woff2')throw new Error('Invalid historical-font descriptor.');keys.add(f.key);total+=f.bytes;families.set(f.key,f.family)}
 if(total>2*1024*1024)throw new Error('Historical-font total exceeds the byte budget.');
 for(const language of model.languages||config.data.languages||[])if(!keys.has(language.fontKey))throw new Error('A historical language has no packaged font.');return rows;
}
async function readVerified(f,signal){
 aborted(signal);let bytes;
 if(typeof f.base64==='string'){
  if(f.base64.length>Math.ceil(f.bytes/3)*4+4)throw new Error('Embedded historical font exceeds its declared size.');const text=atob(f.base64);bytes=Uint8Array.from(text,c=>c.charCodeAt(0)).buffer;
 }else{
  const base=new URL(config.assetBase||'./',location.href),url=new URL(f.url,base),match=/^\.\/?assets\/([a-f0-9]{64})\.woff2$/.exec(f.url||'');
  if(!match||match[1]!==f.sha256||!['https:','http:'].includes(url.protocol)||url.origin!==base.origin||url.search||url.hash||!url.href.startsWith(new URL('./assets/',base).href))throw new Error('An exact same-origin packaged font is required.');
  const response=await fetch(url.href,{signal,mode:'same-origin',credentials:'omit',cache:'force-cache',referrerPolicy:'no-referrer'});if(!response.ok)throw new Error('Historical font returned HTTP '+response.status);
  if(Number(response.headers?.get?.('Content-Length'))>f.bytes)throw new Error('Historical font exceeds its declared size.');
  if(response.body?.getReader){const reader=response.body.getReader(),parts=[];let size=0,finished=false;try{while(true){aborted(signal);const chunk=await waitWithAbort(reader.read(),signal);if(chunk.done){finished=true;break}size+=chunk.value.byteLength;if(size>f.bytes)throw new Error('Historical font exceeds its byte limit.');parts.push(chunk.value)}const all=new Uint8Array(size);let offset=0;for(const part of parts){all.set(part,offset);offset+=part.byteLength}bytes=all.buffer}finally{if(!finished)reader.cancel().catch(()=>{});try{reader.releaseLock()}catch(_){}}}else bytes=await response.arrayBuffer();
 }
 aborted(signal);if(bytes.byteLength!==f.bytes||await digest(bytes)!==f.sha256)throw new Error('Historical-font byte identity differs.');aborted(signal);return bytes;
}
async function ensure(){
 if(closed||suspended||!wanted||ready||pending||attemptUsed)return false;attemptUsed=true;state='loading';error='';const controller=new AbortController(),ticket=++generation;pending=controller;sync();
 const timer=setTimeout(()=>controller.abort(),15000);let next=[];
 try{
  if(typeof FontFace!=='function'||!document.fonts?.add)throw new Error('This browser cannot load packaged historical fonts.');
  if(!model){const validation=AncientWorldsNames25.validate(config.data);if(!validation.valid)throw new Error('Historical name records failed validation.');model=AncientWorldsNames25.create(config.data)}
  const rows=descriptors();let cursor=0;const results=new Array(rows.length);
  async function worker(){while(cursor<rows.length){const i=cursor++,f=rows[i],raw=await readVerified(f,controller.signal);aborted(controller.signal);const face=new FontFace(f.family,raw,{style:'normal',weight:'400',display:'block'});await waitWithAbort(face.load(),controller.signal);aborted(controller.signal);results[i]={face,key:f.key}}}
  await Promise.all(Array.from({length:Math.min(2,rows.length)},worker));aborted(controller.signal);
  if(ticket!==generation||closed||suspended||!wanted)return false;
  next=results;for(const item of next){document.fonts.add(item.face);ownedFaces.push(item.face);loaded.set(item.key,item.face)}ready=true;state='ready';revision++;repaint();return true;
 }catch(e){controller.abort();if(ticket===generation&&!closed){state=wanted&&!suspended?'error':'off';error=e?.name==='AbortError'?'Font loading was canceled or timed out.':String(e?.message||e)}}finally{clearTimeout(timer);if(pending===controller)pending=null;if(ticket===generation)sync()}
 return false;
}
function retry(){if(closed||!wanted)return Promise.resolve(false);cancel();attemptUsed=false;error='';return ensure()}
function lookup(type,id,atYear){return active()?model.lookup(type,id,atYear):null}
function font(row,size=15){const family=families.get(row?.fontKey);return family&&loaded.has(row.fontKey)&&Number.isFinite(size)&&size>=10&&size<=30?size+'px "'+family+'"':null}
function paragraph(parent,text,cls=''){if(text)parent.append(el('p',cls,String(text)))}
function languageCaption(row,language){
 const label=row.languageLabel||language.label||row.languageId,script=row.script||language.script||'';
 const scripts={Cuneiform:'cuneiform',EgyptianHieroglyphs:'hieroglyphs',Phoenician:'alphabetic script',Ugaritic:'cuneiform alphabet',ImperialAramaic:'alphabetic script',OldPersian:'cuneiform',Hebrew:'alphabetic script',OldSouthArabian:'alphabetic script'};
 const readable=script==='Phoenician'&&/^Moabite\b/i.test(label)?'early alphabetic script':scripts[script]||script.replace(/([a-z])([A-Z])/g,'$1 $2');
 return readable&&readable.toLowerCase()!==label.toLowerCase()?label+' · '+readable:label;
}
function renderSources(box){
 box.replaceChildren(el('h3','','Historical names and scripts'),el('p','names25-status',status()));
 paragraph(box,'This optional line shows a sourced historical name in its associated language and script, below the English label. Forms are selected by place or historical period and date, rather than assigned from modern national languages.','names25-note');
 paragraph(box,'A blank second line means no suitable sourced form is entered. Historical polity terms and regional endonyms are distinguished; editorial dynasty numbers and modern archaeological labels are not translated into invented ancient titles. Script layout may be normalized Unicode transcription, as the individual notes explain.','names25-note');
 const fontNotices=el('details');fontNotices.append(el('summary','','Historical-script fonts and licence'));paragraph(fontNotices,'Historical scripts use bundled Noto fonts under the SIL Open Font License. These normalized glyphs are reading aids, not reproductions of individual inscriptions or period-specific handwriting.','names25-note');
 if(typeof config.fontLicenseText==='string'){const pre=el('pre','',config.fontLicenseText);pre.style.whiteSpace='pre-wrap';pre.style.font='11px/1.5 system-ui';fontNotices.append(pre)}else if(config.fontLicense){try{const f=config.fontLicense,base=new URL(config.assetBase||'./',location.href),u=new URL(f.url,base),match=/^\.\/assets\/([a-f0-9]{64})\.txt$/.exec(f.url||'');if(match&&match[1]===f.sha256&&u.origin===base.origin&&!u.search&&!u.hash){const a=el('a','','Read bundled font copyright and licence notices');a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';fontNotices.append(a)}}catch(_){}}
 box.append(fontNotices);
 if(error)paragraph(box,error,'names25-note');if(wanted&&!ready)btn(box,'Retry original-language fonts',()=>void retry());
 const rows=model?.forms||config.data.forms||[],sources=new Map((model?.sources||config.data.sources||[]).map(s=>[s.id,s])),languages=new Map((model?.languages||config.data.languages||[]).map(l=>[l.id,l]));
 for(const row of rows){const language=languages.get(row.languageId)||{},card=el('section','names25-card');card.append(el('h3','',row.english||row.id||'Historical name'));paragraph(card,languageCaption(row,language)+' · '+row.dates.startBce+'–'+row.dates.endBce+' BCE','names25-note');
  const enriched={...row,fontKey:row.fontKey||language.fontKey,direction:row.direction||language.direction};const css=font(enriched,24);if(css){const native=el('div','names25-script names25-native',row.text);native.style.font=css;native.setAttribute('dir',enriched.direction==='rtl'?'rtl':'ltr');card.append(native)}else paragraph(card,'Enable original languages to load the packaged script font.','names25-note');
  paragraph(card,row.transliteration,'names25-native');paragraph(card,row.attestationNote);paragraph(card,row.displayNote,'names25-note');
  for(const ref of row.sourceRefs||[]){const source=sources.get(ref.sourceId);if(!source)continue;const a=el('a','',source.title);a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';card.append(a);paragraph(card,ref.locator,'names25-note')}
  box.append(card);
 }
}
function openSources(){if(closed)return;const box=modal('Original languages');sourcePanel=el('div','names25-sources');box.append(sourcePanel);renderSources(sourcePanel)}
input.onchange=()=>setEnabled(input.checked);
let previousLiving=living();const observer=typeof MutationObserver==='function'?new MutationObserver(()=>{const now=living();if(now!==previousLiving){previousLiving=now;revision++;repaint();sync()}}):null;observer?.observe(document.body,{attributes:true,attributeFilter:['class']});
function hide(event){suspended=true;cancel();revision++;if(!event.persisted)close()}
function show(){if(closed)return;suspended=false;attemptUsed=false;if(wanted&&!ready)void ensure();revision++;repaint();sync()}
function close(){if(closed)return;closed=true;cancel();observer?.disconnect();window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',show);for(const face of ownedFaces)document.fonts.delete?.(face);loaded.clear();label.remove();sourceButton.remove();style.remove();repaint()}
window.originalLanguages25=Object.freeze({get enabled(){return active()},get ready(){return ready&&!closed},get revision(){return revision},get state(){return state},get wanted(){return wanted},get error(){return error},lookup,font,setEnabled,retry,openSources,close});
window.addEventListener('pagehide',hide);window.addEventListener('pageshow',show);sync();if(wanted)void ensure();
})();

/* Qualified reference points and dated activity; never territorial/industrial footprints. */
(function(factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else window.AncientWorldsPhysicalEconomy26=api})(function(){
'use strict';
const categories=Object.freeze(['mountain','river','port','metal']),categoryNames=Object.freeze({mountain:'Mountains & ranges',river:'Rivers',port:'Ports & harbors',metal:'Metals & production'}),activities=new Set(['port','extraction','ore-processing','smelting','metalworking','exchange']);
const copy=x=>JSON.parse(JSON.stringify(x)),finite=n=>typeof n==='number'&&Number.isFinite(n),unique=a=>[...new Set(a)];
function freeze(v){if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v)}return v}
function text(v,max=4000){return typeof v==='string'&&v.trim().length>0&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]/u.test(v)}
const id=v=>typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,99}$/.test(v);
const known=d=>!!d&&d.known===true&&Number.isInteger(d.startBce)&&Number.isInteger(d.endBce)&&d.startBce>=d.endBce&&d.startBce<=12000&&d.endBce>=1;
const includes=(d,y)=>known(d)&&d.startBce>=y&&y>=d.endBce,playable=y=>Number.isInteger(y)&&y>=500&&y<=6000;
const physical=f=>f.category==='mountain'||f.category==='river';
function activityCategories(e){const types=e.activityTypes||[];return [...(types.includes('port')?['port']:[]),...(types.some(t=>['extraction','ore-processing','smelting','metalworking'].includes(t))?['metal']:[])]}
function availableCategories(f){return physical(f)?[f.category]:unique([f.category,...f.evidence.flatMap(activityCategories)])}
function validate(data,identities={}){
 const errors=[],fail=m=>errors.push(m),regions=identities.regionIds?new Set(identities.regionIds):null,places=identities.placeIds?new Set(identities.placeIds):null;
 if(!data||data.schemaVersion!==1||!Array.isArray(data.sources)||!Array.isArray(data.features)||data.sources.length>128||!data.sources.length||data.features.length<1||data.features.length>48)return {valid:false,errors:['A bounded version1 geography/resource catalogue is required.']};
 const sourceIds=new Set(),featureIds=new Set(),evidenceIds=new Set();
 for(const s of data.sources){if(!s||!id(s.id)||sourceIds.has(s.id)||!text(s.title,500)||typeof s.url!=='string'||s.url.length>2500||!/^https:\/\//.test(s.url)){fail('Invalid or duplicate source.');continue}try{const u=new URL(s.url);if(u.username||u.password)fail('Source credentials are not allowed.')}catch(_){fail('Invalid source URL.')}sourceIds.add(s.id)}
 const resolved=ids=>Array.isArray(ids)&&ids.length>0&&ids.length<=20&&new Set(ids).size===ids.length&&ids.every(v=>sourceIds.has(v));
 for(const f of data.features){
  if(!f||!id(f.id)||featureIds.has(f.id)){fail('Invalid or duplicate feature ID.');continue}featureIds.add(f.id);
  if(!categories.includes(f.category)||!text(f.name,180)||!text(f.summary)||!text(f.significance)||!text(f.limits))fail('Feature text/category is incomplete: '+f.id);
  if(!Array.isArray(f.regionIds)||f.regionIds.length<1||f.regionIds.length>8||new Set(f.regionIds).size!==f.regionIds.length||f.regionIds.some(r=>!id(r)||(regions&&!regions.has(r))))fail('Unresolved feature region: '+f.id);
  if(!Array.isArray(f.placeIds)||f.placeIds.length>12||new Set(f.placeIds).size!==f.placeIds.length||f.placeIds.some(p=>!id(p)||(places&&!places.has(p))))fail('Unresolved feature place: '+f.id);
  const p=f.location;if(!p||!finite(p.lon)||!finite(p.lat)||p.lon< -180||p.lon>180||p.lat< -80||p.lat>80||!['editorial-reference','existing-place'].includes(p.kind)||!text(p.basis)||p.kind==='existing-place'&&!f.placeIds?.length)fail('A qualified finite reference point is required: '+f.id);
  if(!finite(f.viewSpan)||f.viewSpan<.16||f.viewSpan>60||!resolved(f.sourceIds))fail('Invalid feature camera or sources: '+f.id);
  if(f.sourceRefs!==undefined&&(!Array.isArray(f.sourceRefs)||f.sourceRefs.length>24||f.sourceRefs.some(r=>!r||!sourceIds.has(r.sourceId)||!text(r.locator,2000))))fail('Unresolved feature source passage: '+f.id);
  if(!Array.isArray(f.evidence)||f.evidence.length>16){fail('A bounded evidence list is required: '+f.id);continue}
  for(const e of f.evidence){
   if(!e||!id(e.id)||evidenceIds.has(e.id)){fail('Invalid or duplicate evidence ID.');continue}evidenceIds.add(e.id);
   if(!text(e.label,250)||!text(e.claim)||!resolved(e.sourceIds)||!e.dates||typeof e.dates.known!=='boolean'||!text(e.dates.label,700)||!text(e.dates.basis)||e.dates.known&&!known(e.dates)||!e.dates.known&&(e.dates.startBce!=null||e.dates.endBce!=null))fail('Evidence needs qualified dates and resolved sources: '+e.id);
   if(e.activityTypes!==undefined&&(!Array.isArray(e.activityTypes)||new Set(e.activityTypes).size!==e.activityTypes.length||e.activityTypes.some(a=>!activities.has(a))))fail('Unknown production/harbor activity: '+e.id);
   if(!physical(f)&&(!Array.isArray(e.activityTypes)||!e.activityTypes.length))fail('Historical activity types must be explicit: '+e.id);
   if(e.limits!==undefined&&!text(e.limits))fail('Evidence limits must be readable: '+e.id);
  }
 }
 return {valid:errors.length===0,errors};
}
function normalizeSettings(v){
 if(!v||v.schemaVersion!==1||typeof v.enabled!=='boolean'||!v.categories||Object.keys(v).some(k=>!['schemaVersion','enabled','categories'].includes(k))||Object.keys(v.categories).length!==4||categories.some(k=>typeof v.categories[k]!=='boolean'))throw new TypeError('A complete version1 geography/resource preference is required.');
 return {schemaVersion:1,enabled:v.enabled,categories:Object.fromEntries(categories.map(k=>[k,v.categories[k]]))};
}
const defaults=()=>({schemaVersion:1,enabled:true,categories:Object.fromEntries(categories.map(k=>[k,true]))});
function stateAt(f,y){
 if(!playable(y))throw new RangeError('Use an integer atlas year between6000 and500BCE.');
 const evidence=f.evidence.filter(e=>includes(e.dates,y)),activeCategories=physical(f)?[f.category]:unique(evidence.flatMap(activityCategories));
 return {feature:f,evidence,active:activeCategories.length>0,activeCategories,physical:physical(f),status:physical(f)?'Physical reference · historical use is separate':activeCategories.length?'Within an entered evidence window':f.evidence.some(e=>known(e.dates))?'Outside entered activity windows':'Activity dates unresolved'};
}
function create(data,identities={}){
 const result=validate(data,identities);if(!result.valid)throw new TypeError(result.errors.join(' '));const catalogue=freeze(copy(data)),byId=new Map(catalogue.features.map(f=>[f.id,f]));
 return Object.freeze({data:catalogue,features:catalogue.features,sources:catalogue.sources,get:id=>byId.get(id)||null,atYear(id,y){const f=byId.get(id);return f?stateAt(f,y):null},
  filter({query='',category='',placeId='',currentOnly=false,year=1370}={}){if(!playable(year))throw new RangeError('Invalid atlas year.');const q=String(query).trim().toLocaleLowerCase();return catalogue.features.filter(f=>(!category||availableCategories(f).includes(category))&&(!placeId||f.placeIds.includes(placeId))&&(!q||[f.name,f.summary,f.significance,...f.evidence.map(e=>e.label)].join(' ').toLocaleLowerCase().includes(q))&&(!currentOnly||physical(f)||f.evidence.some(e=>includes(e.dates,year)&&(!category||activityCategories(e).includes(category)))))},
  visible(y,settings=defaults(),selectedId=''){const s=normalizeSettings(settings);if(!playable(y))throw new RangeError('Invalid atlas year.');if(!s.enabled)return [];return catalogue.features.map(f=>({...stateAt(f,y),selected:f.id===selectedId})).filter(row=>row.activeCategories.some(c=>s.categories[c])||row.selected&&availableCategories(row.feature).some(c=>s.categories[c])).map(row=>({...row,displayCategory:row.activeCategories.find(c=>c===row.feature.category&&s.categories[c])||row.activeCategories.find(c=>s.categories[c])||row.feature.category,referenceOnly:!row.activeCategories.some(c=>s.categories[c])}))},
  camera(id){const f=byId.get(id);if(!f)throw new RangeError('Unknown geography/resource feature.');return {lon:f.location.lon,lat:f.location.lat,span:f.viewSpan}},
  evidenceYear(id,evidenceId,currentYear){const e=byId.get(id)?.evidence.find(e=>e.id===evidenceId);if(!e||!known(e.dates))return null;const start=Math.min(3200,e.dates.startBce),end=Math.max(500,e.dates.endBce);return start>=end?(playable(currentYear)&&currentYear<=start&&currentYear>=end?currentYear:end):null},
  timelineEntries(){return catalogue.features.flatMap(f=>f.evidence.filter(e=>known(e.dates)&&e.dates.startBce>=500&&e.dates.endBce<=3200).map(e=>({id:'physical26/'+e.id,sector:'cities',kind:activityCategories(e).length===1&&activityCategories(e)[0]==='port'?'Harbor evidence window':'Production / landscape-use evidence window',label:f.name+' · '+e.label,detail:e.claim,note:[e.limits,f.limits,'Entered evidence windows do not establish continuous activity, political control or an industrial footprint.'].filter(Boolean).join(' '),dateSemantics:e.dates.basis,refType:'physical26-evidence',refId:e.id,featureId:f.id,placeId:f.placeIds[0]||'',regionIds:[...f.regionIds],ranges:[{...e.dates,regionId:'',roleLabel:e.label,sourceIds:[...e.sourceIds]}],sourceIds:unique([...f.sourceIds,...e.sourceIds]),supplemental:true,territoryGeometry:false})))},
  registerTimeline(index,sourceMap){
   if(!index||!Array.isArray(index.entries)||!Array.isArray(index.sourceIds)||!Array.isArray(index.regionIds)||!(sourceMap instanceof Map))throw new TypeError('An existing timeline and source register are required.');
   const entries=this.timelineEntries(),existing=new Set(index.entries.map(e=>e.id));if(entries.some(e=>existing.has(e.id)||e.regionIds.some(r=>!index.regionIds.includes(r))))throw new TypeError('Timeline identities conflict; nothing was added.');
   for(const s of catalogue.sources)if(sourceMap.has(s.id)&&JSON.stringify(sourceMap.get(s.id))!==JSON.stringify(s))throw new TypeError('Timeline source identity conflicts; nothing was added.');
   index.entries.push(...copy(entries));for(const s of catalogue.sources){if(!sourceMap.has(s.id))sourceMap.set(s.id,copy(s));if(!index.sourceIds.includes(s.id))index.sourceIds.push(s.id)}return entries.length;
  }
 });
}
return Object.freeze({categories,categoryNames,validate,create,known,includes,playable,defaults,normalizeSettings,stateAt,activityCategories,availableCategories});
});

const PHYSICAL_ECONOMY26_DATA={"schemaVersion":1,"edition":"Physical Geography and Resources26","period":{"startBce":3200,"endBce":500},"policy":{"physicalReferences":"Editorial geographic viewing points; not ancient channel geometry, precise range limits or surveyed boundaries.","historicalActivity":"Evidence windows and distinct activities, not continuous operation or political control.","olderRecords":"Original records and chronology remain unchanged. Existing place IDs retain exact representative coordinates."},"sources":[{"id":"PE26-P-S01","title":"Alonso-González et al. (2021), Snowpack dynamics in the Lebanese mountains","url":"https://hess.copernicus.org/articles/25/4455/2021/hess-25-4455-2021.html","authority":"Primary research article, Hydrology and Earth System Sciences 25,4455–4471, doi:10.5194/hess-25-4455-2021","locator":"Section 2, Study area; abstract; discussion around Figures 8–9","access":"Actual publisher HTML inspected. The numerical snow reanalysis covers2010–2017; none of its modern values is backdated."},{"id":"PE26-P-S02","title":"Duman, Robertson, Elmacı and Kara (2017), Palaeozoic-Recent geological development and uplift of the Amanos Mountains","url":"https://doi.org/10.1080/09853111.2017.1323428","authority":"Primary field-based geological research, Geodinamica Acta 29,103–138; University of Edinburgh and Turkish MTA coauthors","locator":"Abstract; pp.103–105 regional setting; p.133 conclusions","access":"Indexed primary publisher/institutional article text inspected. Direct publisher open returned 403; institutional PDF exceeded web-reader 10 MB limit. No geometry, illustrations or extensive excerpts copied.","alternateUrls":["https://www.pure.ed.ac.uk/ws/portalfiles/portal/37320927/Palaeozoic_Recent_geological_development_and_uplift_of_the_Amanos_Mountains_S_Turkey_in_the_critically_located_northwesternmost_corner_of_the_Arabian.pdf"]},{"id":"PE26-P-S03","title":"Taurus Mountains, Turkey — STS078-740-076","url":"https://eol.jsc.nasa.gov/Collections/EarthFromSpace/printinfo.pl?PHOTO=STS078-740-76","authority":"NASA-JSC Gateway to Astronaut Photography of Earth, official image metadata and caption","locator":"Caption, Geographic Region/Features fields and Center Lat x Lon field","access":"Actual NASA metadata/caption opened. Source photo-center 36.5N,33.5E is used only as the previously established regional viewing center. No image copied."},{"id":"PE26-P-S04","title":"Ridges and Valleys of the Zagros Mountains","url":"https://science.nasa.gov/earth/earth-observatory/ridges-and-valleys-of-the-zagros-mountains-150811/","authority":"NASA Earth Observatory / NASA-JSC, official physical-geography caption,8 January 2023","locator":"First three caption paragraphs; photograph ISS066-E-182850 acquired 7 February 2022","access":"Actual NASA article opened. It describes a southern portion of the larger range; this record adds no surveyed mountain outline or ancient ridge geometry."},{"id":"PE26-P-S05","title":"UN-ESCWA and BGR (2013), Shared Tributaries of the Euphrates River","url":"https://waterinventory.org/sites/waterinventory.org/files/chapters/Chapter-02-Shared-Tribiutaries-of-the-Euphrates-River-web_0.pdf","authority":"Official Inventory of Shared Water Resources in Western Asia, Chapter 2","locator":"Printed pp.87–88 Balikh/Jallab; pp90–94 Khabour and groundwater","access":"Actual 19-page official chapter text inspected. Modern irrigation and drainage changes are not ancient inputs. No figure geometry was traced."},{"id":"PE26-P-S06","title":"UN-ESCWA and BGR (2013), Shared Tributaries of the Tigris River","url":"https://waterinventory.org/sites/waterinventory.org/files/chapters/Chapter-04-Shared-Tributaries-of-the-Tigris-web_1.pdf","authority":"Official Inventory of Shared Water Resources in Western Asia, Chapter 4","locator":"Printed p.136 Greater Zab; p.138 Lesser Zab; p.139 Diyala; p.142 groundwater","access":"Actual 19-page official chapter text inspected. Source is internally inconsistent about Greater Zab headwater altitude/location; those precise headwater assertions are excluded. Modern flow volumes and reservoirs are not ancient inputs."},{"id":"PE26-P-S07","title":"UN-ESCWA and BGR (2013), Orontes River Basin","url":"https://waterinventory.org/sites/waterinventory.org/files/chapters/Chapter-07-Orontes-River-Basin-web_1.pdf","authority":"Official Inventory of Shared Water Resources in Western Asia, Chapter 7","locator":"Printed p.228 geography, overview map and basin descriptions","access":"Actual 21-page official chapter text inspected. Dams, canalized reaches and present basin water use are not projected into 3200–500 BCE. Differing published total lengths are omitted."},{"id":"PE26-P-S08","title":"Litani River Authority — River and basin description","url":"https://www.litani.gov.lb/en-us/aboutlra/worldbankagreement","authority":"Lebanese National Authority for the Litani River, official basin-management agency","locator":"Litani River Authority and Lebanon RESRP Project, opening geographic paragraph","access":"Actual agency HTML opened. The description supports broad river direction and outlet; its modern dam, hydropower and flow figures are excluded."},{"id":"P26-C-MINET","title":"Coastal settlements of Ugarit: Minet el-Beida","url":"https://archeologie.culture.gouv.fr/ougarit/fr/les-etablissements-cotiers-de-la-capitale","authority":"French Ministry of Culture / Ras Shamra–Ugarit mission","locator":"Minet el-Beida section: fourteenth-century growth, storage structures, absence of excavated harbourworks","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-BYBLOS","title":"Nicolas Grimal: Byblos, Phoenician port","url":"https://podcasts.institutdefrance.fr/emissions/focus-sur/nicolas-grimal-un-egyptologue-a-byblos-port-phenicien","authority":"Institut de France; Nicolas Grimal, Collège de France","locator":"Programme description: second-millennium BCE study; maritime timber exchange with Egypt","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-TYRE","title":"Ugaritic examples: letter RS18.031 / KTU2.38","url":"https://mnamon.sns.it/index.php?id=30&lang=en&page=Esempi","authority":"Scuola Normale Superiore, Mnamon","locator":"Letter RS18.031, lines10–25 and translation; header dates writing tradition to14th–12th centuries BCE","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-DOR","title":"Tel Dor excavation project: Area D2","url":"https://dor.huji.ac.il/areaD2.html","authority":"Hebrew University of Jerusalem excavation project","locator":"Persian-period probable harbour stores; Iron2b–c, phase6 iron-processing waste; earlier quay remains have qualified dates","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-DOR-IR","title":"Tel Dor excavation project: Iron Age","url":"https://dor.huji.ac.il/periods_IR.html","authority":"Hebrew University of Jerusalem excavation project","locator":"Historical outline late8th–7th-century commercial context; AreaD2 phases6–7; AreaG phase10 scrap-copper recasting","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-HST","title":"Interregional trade at Hala Sultan Tekke, Cyprus","url":"https://doi.org/10.1016/j.jasrep.2022.103722","authority":"Peter M. Fischer; Journal of Archaeological Science: Reports47 (2023),103722","locator":"Abstract: harbour-city exchange in15th–12th centuries BCE, copper-based production/distribution","access":"Publisher abstract inspected; source-specific end of city-use horizon supplied by expedition report below."},{"id":"P26-C-HST-2026","title":"Hala Sultan Tekke: excavation season2026","url":"https://www.fischerarchaeology.se/?page_id=3390","authority":"Peter M. Fischer, excavation director","locator":"Opening: foundation no later than17th century BCE, destruction/abandonment around1150BCE; metallurgical evidence","access":"Expedition report states it follows submission to the Cyprus Department of Antiquities; inspected provider text, not a generalized encyclopedia."},{"id":"P26-C-HST-METAL","title":"Hala Sultan Tekke: analysis of metallurgical debris","url":"https://leventis-chair.cyi.ac.cy/the-project/hala-sultan-tekke/","authority":"A. G. Leventis Archaeological Science Laboratories, Cyprus Institute","locator":"Slag analysis confirms copper smelting; crucibles/tuyères also demonstrate bronze processing","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-HST-WORK","title":"The New Swedish Cyprus Expedition2019: preliminary results","url":"https://biblio.ugent.be/publication/8732352","authority":"P. Fischer, T. Bürge and contributors; Opuscula13 (2020),73–111; institutional bibliography","locator":"Abstract: CW1 copper-producing workshop, slag/ash/furnace, preliminary13th-century date; DOI10.30549/opathrom-13-03","access":"Full institutional abstract inspected. CW1 workshop dating is distinct from the separate CQ1 Stratum3 statement and from older15th–14th-century occupation strata."},{"id":"P26-C-KITION","title":"Copper metallurgy in Iron Age Kition","url":"https://www.persee.fr/doc/cchyp_0761-8271_2016_num_46_1_1677","authority":"Vasiliki Kassianidou; CCEC46 (2016),71–88","locator":"p71: Northern workshops remained active in11th century; FloorII date1125/1100–1050BCE and subsequent industrial abandonment","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-KITION-12","title":"Traditions and innovations during the12th-to-11th-century BC transition in Cyprus: new data from Kition-Bamboula","url":"https://journals.openedition.org/cchyp/1024","authority":"Artemis Georgiou, Anna Georgiadou, Sabine Fourrier; CCEC52–53 (2022–2023)","locator":"Kathari discussion:12th-century Northern copper workshops; continuation into early11th-century FloorII","access":"Indexed primary-provider PDF text inspected at /cchyp/pdf/1024. HTML verification-gated; University of Cyprus duplicate PDF exceeded browser10MiB limit. Start-century statement comes from indexed paper text; p71 of independently opened Kassianidou2016 supplies the11th-century end qualification."},{"id":"P26-C-ENKOMI","title":"One city to rule them all? Copper production in Enkomi: metallurgical ceramics","url":"https://repository.cyi.ac.cy/bitstream/CyI/2275/1/Ioannides%20et%20al.%202024%20-%20One%20city%20to%20rule%20them%20all%EF%80%A5.pdf","authority":"D. Ioannides, V. Kassianidou, G. Papasavvas; Archaeological and Anthropological Sciences16 (2024),165","locator":"Context/Table1 and conclusions: AreaIII secondary metallurgy, LC phase ranges; analysis is a subset of the whole site","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-TIMNA","title":"A new chronological framework for Iron Age copper production at Timna","url":"https://cris.tau.ac.il/en/publications/a-new-chronological-framework-for-iron-age-copper-production-at-t/","authority":"E. Ben-Yosef, R. Shaar, L. Tauxe, H. Ron; BASOR367 (2012),31–71","locator":"Abstract: Site30 excavations,11 new radiocarbon dates,11th–9th centuries BCE; DOI10.5615/bullamerschoorie.367.0031","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-TIMNA-LBA","title":"Copper technology in the Arabah during the Iron Age","url":"https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0260518","authority":"Research authors; PLOS ONE (2021),e0260518","locator":"Introduction: Timna under Egyptian industrial administration from end14th to mid12th century BCE, followed by Iron Age expansion","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-FAYNAN","title":"Up the Wadi: development of an Iron Age industrial landscape in Faynan","url":"https://anthropology.ucsd.edu/_files/2020%20Bliss%20et%20al%20Levy%20Up%20the%20Wadi%20Development%20of%20an%20Iron%20Age%20Industrial%20Landscape%20in%20Faynan%20Jordan%20JFA.pdf","authority":"B. Liss, M. Howland, B. Lorentzen, C. Smitheram, M. Najjar, T. Levy; JFA (2020)","locator":"Articlep1: Khirbat en-Nahas smelting dated12th–9th centuries BCE; stronger10th–9th-century production; DOI10.1080/00934690.2020.1747792","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-FAYNAN-ALT","title":"Faynan, Nomads and the Western Negev: a critical reappraisal","url":"https://doi.org/10.1080/00310328.2023.2277628","authority":"Research authors; Palestine Exploration Quarterly (2023)","locator":"Sections2–4 reassess early production and political/social interpretations; role of local nomads versus external organization remains debated","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-KESTEL","title":"Göltepe–Kestel archaeological site","url":"https://www.camardi.gov.tr/goltepe-kestel-oren-yeri","authority":"Republic of Türkiye, Çamardı district government; account of Niğde Museum/Chicago excavation","locator":"Early Bronze Age3200–2000BCE; mine extraction distinguished from ore-processing settlement","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-KESTEL-EXC","title":"Excavations at Kestel mine: the final season","url":"https://isac.uchicago.edu/sites/oi.uchicago.edu/files/uploads/shared/docs/ar/91-00/96-97/96-97_Annual-Report_upd.pdf","authority":"K. Aslıhan Yener; Oriental Institute Annual Report1996–1997","locator":"Kestel excavation report, printedp58: third-millennium ore extraction and later reuse of abandoned shaft","access":"Primary excavation report indexed text inspected; old project HTML redirects to the new project search and is not used as content proof."},{"id":"P26-C-GOLTEPE-LOC","title":"Göltepe, Kestel: site record","url":"https://www.levantineceramics.org/sites/3136-goltepe-kestel","authority":"Levantine Ceramics Project; entry by Aslıhan Yener","locator":"Site coordinates37.8015954N,34.934957E; contemporary settlement opposite mine; cited Hacar–Yener2020 ceramic groups","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-KESTEL-LOC","title":"Getty Thesaurus of Geographic Names: Kestel","url":"https://www.getty.edu/vow/TGNFullDisplay?english=N&find=bassano+del+grappa&nation=&place=inhabited+place&subjectid=7026158","authority":"Getty Research Institute, TGN7026158","locator":"Prehistoric site record:37.8120N,34.9170E; representative locator, not a surveyed mine entrance","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-JARF","title":"Wadi el-Jarf archaeological project","url":"https://www.ifao.egnet.net/archeologie/ouadi-el-jarf/","authority":"Institut français d’archéologie orientale / project directors","locator":"Project account: brief occupation under Snefru/Khufu, approximate2600–2500BCE; intermittent expedition harbour, boat galleries, coastal facilities","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-JARF-MAP","title":"Un port de la IVe dynastie au Ouadi al-Jarf","url":"https://www.ifao.egnet.net/bifao/112/24","authority":"P. Tallet, G. Marouard, D. Laisney; BIFAO112 (2012),399–446","locator":"Regional site map printedp428 and excavation descriptions; coastal Zone6 distinct from inland galleries","access":"Official catalogue abstract and indexed author-paper map text inspected. Direct official PDF timed out. Rounded camera is an editorial locator within the coastal complex, not a transcription of a survey point."},{"id":"P26-C-BAHRAIN","title":"Qal’at al-Bahrain: ancient harbour and capital of Dilmun","url":"https://whc.unesco.org/en/list/1192/","authority":"UNESCO World Heritage Centre","locator":"Description and Outstanding Universal Value: stratified trading-port site and Dilmun capital; later Portuguese fort distinct from ancient phases","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-BAHRAIN-TIME","title":"Bahrain history timeline","url":"https://culture.gov.bh/en/eservices/BahrainHistoryTimeline/","authority":"Bahrain Authority for Culture and Antiquities","locator":"Early Dilmun entries: movement of political centre2300–2000BCE, earliest city at Qal’at;2000–1800BCE sequence","access":"Primary-provider indexed text inspected; repeated direct browser requests timed out. No later Tylos-period port statement is used to date Bronze Age harbourworks."},{"id":"P26-C-BAHRAIN-MET","title":"Arabian Peninsula,2000–1000BCE","url":"https://www.metmuseum.org/pt/toah/ht/03/wap.html","authority":"Metropolitan Museum of Art, Heilbrunn Timeline","locator":"Opening and2000–1800BCE entry: peak early-second-millennium Dilmun prosperity and trade","access":"Museum indexed chronology used for regional phase context, not site-specific quay construction."},{"id":"P26-C-TIMNA-LOC","title":"Pleiades746825: Timnah / Timna Valley public dataset","url":"https://raw.githubusercontent.com/isawnyu/pleiades.datasets/main/data/json/7/4/6/8/746825.json","authority":"Pleiades / ISAW, New York University","locator":"reprPoint[34.978762,29.7625105], derived from two modern locators; not a point for Site30","access":"Official public JSON downloaded and inspected; retained privately as pleiades_746825.json. Pleiades public blog independently distinguishes Timna Valley from Tel Batash/Timnah and Arabian Timna."},{"id":"P26-C-HST-LOC","title":"Hala Sultan Tekke / Dromolaxia Vizatzia: site record","url":"https://www.levantineceramics.org/sites/1597-hala-sultan-tekke-dromolaxia-vizatzia","authority":"Levantine Ceramics Project","locator":"Site coordinates34.886421N,33.604677E; this is the Bronze Age archaeological settlement, not the later mosque","access":"Primary/institutional provider text inspected on 2026-11-16."},{"id":"P26-C-NAHAS-LOC","title":"Khirbat en-Nahas slag locality, Mindat205805","url":"https://www.mindat.org/loc-205805.html","authority":"Hudson Institute of Mineralogy / Mindat","locator":"WGS84 register point30.68056N,35.43611E; rounded here for navigation only","access":"Literal coordinate fields inspected. Mineralogical register used for modern location only, not for archaeological dates, legendary identities or political attribution."},{"id":"P26-C-BASE-LOC","title":"Retained Ancient Worlds25 place locators","url":"https://pedagogygame.com/game-zzzzzzzzzy/","authority":"Existing verified atlas; Pleiades-derived base and Connections20 locators","locator":"Exact local immutable atlas.places and connections20_integration.places coordinates","access":"Existing locator IDs and numeric coordinates are reused unchanged; original source notes continue to apply. This row is a provenance bridge, not independent archaeological evidence."}],"features":[{"id":"PE26-M-LEBANON","name":"Mount Lebanon","category":"mountain","summary":"A mountain range running roughly parallel to the Mediterranean coast, west of the Beqaa. Its karst terrain admits rainfall and snowmelt into underground drainage.","significance":"Gives the coastal cities a visible upland setting and helps explain the contrast between the seaward slopes and the interior valley.","limits":"Modern physical reference. No ancient cedar extent, snow amount, timber-extraction date or mountain boundary is assigned.","regionIds":["LC"],"placeIds":["PL668216","PL678437"],"location":{"lon":35.9,"lat":34.05,"basis":"Rounded viewing point on the western Lebanon uplands; editorial navigation choice.","kind":"editorial-reference"},"viewSpan":2.5,"existingViewId":"LF22-V03","sourceIds":["PE26-P-S01"],"sourceRefs":[{"sourceId":"PE26-P-S01","locator":"Section 2, Study area; abstract and discussion around Figures 8–9"}],"evidence":[]},{"id":"PE26-M-ANTILEBANON","name":"Anti-Lebanon","category":"mountain","summary":"The eastern of the two major Lebanon mountain ranges lies beyond the Beqaa. Modern studies distinguish its comparatively sheltered, drier setting from Mount Lebanon.","significance":"Makes the mountain–valley–mountain arrangement legible while navigating between the coast and inland Syria.","limits":"A modern regional description, not a quantitative reconstruction of Bronze or Iron Age precipitation or vegetation.","regionIds":["SY","LC"],"placeIds":["PL678106"],"location":{"lon":36.25,"lat":33.8,"basis":"Rounded viewing point in the eastern uplands; not a surveyed summit or range centroid.","kind":"editorial-reference"},"viewSpan":2.4,"existingViewId":"LF22-V03","sourceIds":["PE26-P-S01"],"sourceRefs":[{"sourceId":"PE26-P-S01","locator":"Section 2; discussion around Figures 8–9, rain-shadow distinction"}],"evidence":[]},{"id":"PE26-M-HERMON","name":"Mount Hermon","category":"mountain","summary":"A prominent high part of the Anti-Lebanon system. The modern hydrological study identifies Hermon as that range's 2814-metre summit.","significance":"Provides a recognizable highland reference at the meeting of the inland Syrian and southern Levantine map views.","limits":"The marker is a rounded viewing reference, not the measured summit. Modern height does not establish ancient snow cover, springs, political boundaries or religious use.","regionIds":["SY","SL"],"placeIds":[],"location":{"lon":35.85,"lat":33.4,"basis":"Rounded regional camera near the Hermon massif, rather than a surveyed peak coordinate.","kind":"editorial-reference"},"viewSpan":1.5,"sourceIds":["PE26-P-S01"],"sourceRefs":[{"sourceId":"PE26-P-S01","locator":"Section 2, Study area, Mount Hermon peak"}],"evidence":[]},{"id":"PE26-M-AMANUS","name":"Amanus / Amanos Mountains","category":"mountain","summary":"A broadly north–south mountain belt beside the northeastern Mediterranean, at the northwestern edge of the Arabian plate.","significance":"Helps orient the Gulf of Iskenderun, the nearby Amuq lowlands and the transition between Cilicia and the northern Levant.","limits":"Physical setting only. No ancient pass, military route, timber district or political frontier is drawn from the geological study.","regionIds":["SE","SY"],"placeIds":["PL309866128"],"location":{"lon":36.35,"lat":36.75,"basis":"Rounded viewing point along the mountain belt; not a surveyed summit or political border.","kind":"editorial-reference"},"viewSpan":3,"sourceIds":["PE26-P-S02"],"sourceRefs":[{"sourceId":"PE26-P-S02","locator":"Abstract and pp.103–105 regional setting; p.133 Amik Basin discussion"}],"evidence":[]},{"id":"PE26-M-TAURUS","name":"Taurus Mountains","category":"mountain","summary":"The mountain belt along the southern margin of the Anatolian plateau includes deeply eroded limestone terrain, karst and incised drainage.","significance":"Provides the large upland framework behind the Cilician coast and connects the existing southern-Taurus and upper-Tigris landscape studies.","limits":"Broad physical reference, not an ancient route or ore-working claim. A modern geological mineral occurrence alone does not establish prehistoric extraction.","regionIds":["CA","SE"],"placeIds":[],"location":{"lon":33.5,"lat":36.5,"basis":"Existing LF22-V09 camera and NASA photograph center; neither a range centroid nor a surveyed summit.","kind":"editorial-reference"},"viewSpan":6,"existingViewId":"LF22-V09","sourceIds":["PE26-P-S03"],"sourceRefs":[{"sourceId":"PE26-P-S03","locator":"NASA caption and Center Lat x Lon field 36.5N33.5E"}],"evidence":[]},{"id":"PE26-M-ZAGROS","name":"Zagros Mountains","category":"mountain","summary":"A long folded mountain belt with repeated ridges and intervening valleys along the eastern side of the Mesopotamian foreland.","significance":"Places the northeastern river tributaries, Susiana and the Iranian plateau in a shared physical landscape.","limits":"The view pin represents part of a very long range. It does not mark a mountain boundary, ancient crossing, ethnic homeland or reconstructed frontier.","regionIds":["NZ","CZ","EL","FA"],"placeIds":["PL912936"],"location":{"lon":48.4,"lat":33,"basis":"Rounded editorial viewing point for the southwestern mountain belt; not a surveyed centroid.","kind":"editorial-reference"},"viewSpan":9,"existingViewId":"LF22-V04","sourceIds":["PE26-P-S04"],"sourceRefs":[{"sourceId":"PE26-P-S04","locator":"Opening caption paragraphs on the range, folded ridges and valleys"}],"evidence":[]},{"id":"PE26-R-ORONTES","name":"Orontes / Asi River","category":"river","summary":"The Orontes rises in the Beqaa, follows a predominantly northward course past the Homs and Hama area, then reaches the Mediterranean near Samandag.","significance":"Adds the major river corridor running through inland Syria and toward the northern Levantine coast.","limits":"Modern geographic reference; the point is a view pin, not a channel trace. Dammed lakes, canalized reaches and ancient river alignments remain separate questions.","regionIds":["SY","LC","SE"],"placeIds":["PL668182","PL309866128"],"location":{"lon":36.65,"lat":35.25,"basis":"Rounded editorial middle-basin viewing point near the Hama/Ghab region; not a hydrological measurement.","kind":"editorial-reference"},"viewSpan":3.6,"sourceIds":["PE26-P-S07"],"sourceRefs":[{"sourceId":"PE26-P-S07","locator":"Printed p.228, geographic course and outlet description"}],"evidence":[]},{"id":"PE26-R-LITANI","name":"Litani River","category":"river","summary":"The Litani rises in the Beqaa, runs south and then west, and reaches the Mediterranean north of Tyre.","significance":"Shows how an interior valley connects physically toward the southern Lebanese coast, complementing the northward Orontes.","limits":"This is broad modern geography. No ancient discharge, irrigation system, navigable route or modern reservoir is added to the timeline.","regionIds":["LC"],"placeIds":["PL678437"],"location":{"lon":35.65,"lat":33.45,"basis":"Rounded regional view of the southern Litani basin; not an exact channel point.","kind":"editorial-reference"},"viewSpan":2.1,"sourceIds":["PE26-P-S08"],"sourceRefs":[{"sourceId":"PE26-P-S08","locator":"Opening basin geography paragraph, southward/westward flow and outlet north of Tyre"}],"evidence":[]},{"id":"PE26-R-BALIKH","name":"Balikh River","category":"river","summary":"A Euphrates tributary linking the Ain al Arous spring area near Tell Abyad with the river near Raqqa; the Jallab belongs to its upstream system.","significance":"Names a river corridor missing from the earlier broad-scale river catalogue in the western Jazira.","limits":"Modern irrigation return flows have altered this system. Its recent flow regime is not an ancient perennial-flow measurement, and no new channel line is supplied.","regionIds":["SY","NM"],"placeIds":["PL658427"],"location":{"lon":39.05,"lat":36.25,"basis":"Rounded editorial viewing point in the Balikh valley; not a spring or confluence survey.","kind":"editorial-reference"},"viewSpan":2.5,"sourceIds":["PE26-P-S05"],"sourceRefs":[{"sourceId":"PE26-P-S05","locator":"Printed pp.87–88, Balikh/Jallab geography and modern hydrological changes"}],"evidence":[]},{"id":"PE26-R-KHABUR","name":"Khabur / Khabour River","category":"river","summary":"The Syrian Khabur gathers water across the upper Jazira and joins the Euphrates near Deir ez-Zor. Major springs near Ras al Ain feed the system.","significance":"Makes the Khabur basin legible beside existing Tell Halaf and Tell Brak records.","limits":"This is the Euphrates tributary, not the Feesh Khabour tributary of the Tigris. Modern flow loss and irrigation cannot establish ancient river levels or exact courses.","regionIds":["NM","SY"],"placeIds":["PL874739","PL874735"],"location":{"lon":40.7,"lat":36.3,"basis":"Rounded upper/middle-basin viewing point, not a surveyed river centerline.","kind":"editorial-reference"},"viewSpan":3.6,"sourceIds":["PE26-P-S05"],"sourceRefs":[{"sourceId":"PE26-P-S05","locator":"Printed pp.90–94, Khabour course, Ras al Ain springs and modern alterations"}],"evidence":[]},{"id":"PE26-R-GREATERZAB","name":"Greater Zab","category":"river","summary":"A major highland tributary of the Tigris, joining it south of modern Mosul.","significance":"Adds an important physical reference in the eastern Assyrian landscape beside the existing Nineveh record.","limits":"A modern regional reference only. The source differs internally on precise headwater descriptions, which are excluded. No ancient discharge or crossing is inferred.","regionIds":["NM","NZ"],"placeIds":["PL874621"],"location":{"lon":43.7,"lat":36.35,"basis":"Rounded editorial view of the lower mountain-to-plain reach, not an exact channel point.","kind":"editorial-reference"},"viewSpan":3.2,"sourceIds":["PE26-P-S06"],"sourceRefs":[{"sourceId":"PE26-P-S06","locator":"Printed p.136, Greater Zab; comparep.142 before using headwater assertions"}],"evidence":[]},{"id":"PE26-R-LESSERZAB","name":"Lesser Zab","category":"river","summary":"Rising in the Zagros, the Lesser Zab runs south of the Greater Zab through canyon country before joining the Tigris.","significance":"Distinguishes the two Zab systems and links the northern Mesopotamian plain to its eastern mountain setting.","limits":"The view is a modern physical reference. Modern reservoirs, canal schemes and measured flow volumes are not backdated to the playable centuries.","regionIds":["NM","NZ"],"placeIds":["PL893945"],"location":{"lon":44.45,"lat":35.8,"basis":"Rounded editorial viewing point in the Lesser Zab region; not a dam, crossing or channel survey.","kind":"editorial-reference"},"viewSpan":3,"sourceIds":["PE26-P-S06"],"sourceRefs":[{"sourceId":"PE26-P-S06","locator":"Printed p.138, Lesser Zab geography and modern infrastructure"}],"evidence":[]},{"id":"PE26-R-DIYALA","name":"Diyala River","category":"river","summary":"A Zagros-fed river system flowing toward the Tigris south of modern Baghdad; Sirwan is one of its principal tributaries.","significance":"Gives the existing Eshnunna record a broader eastern river-basin setting.","limits":"The title groups connected modern waterways; it does not assert that every reach had one ancient name. Modern dams and basin measurements do not reconstruct an ancient course.","regionIds":["SM","CZ"],"placeIds":["PL90720956"],"location":{"lon":45,"lat":34.2,"basis":"Rounded editorial middle-basin camera, not a surveyed site, ancient irrigation channel or river alignment.","kind":"editorial-reference"},"viewSpan":3.7,"sourceIds":["PE26-P-S06"],"sourceRefs":[{"sourceId":"PE26-P-S06","locator":"Printed p.139, Diyala geography and tributaries"}],"evidence":[]},{"id":"P26-CENTER-MAHADU","name":"Mahadu · Minet el-Beida","category":"port","summary":"A coastal exchange settlement closely connected with inland Ugarit.","significance":"The capital and its port served complementary roles in Late Bronze Age maritime exchange.","limits":"Commercial storage is reported, but missing excavated harbourworks do not establish that quays never existed. No harbour footprint or connecting street is reconstructed.","regionIds":["LC"],"placeIds":["C20-MINET"],"location":{"lon":35.7764238,"lat":35.6078548,"kind":"existing-place","basis":"Exact retained C20-MINET representative locator; not an excavated harbour or industrial boundary."},"viewSpan":0.35,"sourceIds":["P26-C-MINET","P26-C-BASE-LOC"],"sourceRefs":[{"sourceId":"P26-C-MINET","locator":"Minet el-Beida section"}],"evidence":[{"id":"P26-E-MAHADU-GROWTH","label":"Fourteenth-century BCE commercial growth","claim":"The mission reports strong development from the fourteenth century alongside increasing international exchange.","dates":{"known":true,"startBce":1400,"endBce":1300,"label":"Fourteenth-century BCE commercial growth","basis":"Century-level growth-reference window already preserved in Connections 20; not the full port lifespan."},"sourceIds":["P26-C-MINET"],"activityTypes":["port","exchange"],"limits":"Neither opening/closure dates nor annual traffic are established."}]},{"id":"P26-CENTER-BYBLOS","name":"Byblos · timber port","category":"port","summary":"Byblos linked the Lebanese coast and its hinterland with Egypt through maritime exchange.","significance":"Cedar and shipbuilding connections help explain the importance of the port beyond the city’s own walls.","limits":"The second-millennium display is a research-reference envelope, not a claim that the harbour operated unchanged every year. No precise Bronze Age basin shape is supplied.","regionIds":["LC"],"placeIds":["PL668216"],"location":{"lon":35.64612465977221,"lat":34.11924879240043,"kind":"existing-place","basis":"Exact retained PL668216 representative locator; not an excavated harbour or industrial boundary."},"viewSpan":0.7,"sourceIds":["P26-C-BYBLOS","P26-C-BASE-LOC"],"sourceRefs":[{"sourceId":"P26-C-BYBLOS","locator":"Programme description, second millennium and Lebanese timber"}],"evidence":[{"id":"P26-E-BYBLOS-II-MILL","label":"Second-millennium BCE maritime context","claim":"The institutional account focuses on second-millennium Byblos and its port’s timber exchange with Egypt.","dates":{"known":true,"startBce":2000,"endBce":1000,"label":"Second-millennium BCE maritime context","basis":"Editorial conversion of the source’s second-millennium BCE focus into a broad reference envelope."},"sourceIds":["P26-C-BYBLOS"],"activityTypes":["port","exchange"],"limits":"This is not the foundation date, whole site occupation span or an annual shipping series."}]},{"id":"P26-CENTER-TYRE","name":"Tyre · maritime exchange","category":"port","summary":"Late Bronze Age correspondence places Tyre within an active seaborne network connecting Ugarit, Egypt and Acco.","significance":"A documented shipping episode connects several ports without requiring a guessed sailing route.","limits":"The letter concerns one episode and cannot establish continuous traffic or a surveyed harbour layout. Its broad writing-tradition horizon is not an exact event date.","regionIds":["LC"],"placeIds":["PL678437"],"location":{"lon":35.201829000000004,"lat":33.2693355,"kind":"existing-place","basis":"Exact retained PL678437 representative locator; not an excavated harbour or industrial boundary."},"viewSpan":0.65,"sourceIds":["P26-C-TYRE","P26-C-BASE-LOC"],"sourceRefs":[{"sourceId":"P26-C-TYRE","locator":"Letter RS18.031/KTU2.38, lines 10–25 and translation"}],"evidence":[{"id":"P26-E-TYRE-SHIPS","label":"Fourteenth–twelfth-century BCE corpus horizon","claim":"RS18.031 reports Ugaritic ships bound for Egypt encountering a storm at Tyre and subsequently reaching Acco.","dates":{"known":true,"startBce":1400,"endBce":1100,"label":"Fourteenth–twelfth-century BCE corpus horizon","basis":"Broad editorial envelope from the provider’s 14th–12th-century Ugaritic writing horizon; the individual letter has no exact calendar year here."},"sourceIds":["P26-C-TYRE"],"activityTypes":["port","exchange"],"limits":"No journey line, commercial volume or language-exclusive territory is inferred."}]},{"id":"P26-CENTER-DOR","name":"Dor · harbour and workshops","category":"port","summary":"Dor combines coastal exchange evidence with separately dated metal-processing remains.","significance":"Harbour storage and industrial evidence show how a port could support craft production as well as shipping.","limits":"Probable stores, quays and industrial deposits belong to different phases; no single unchanged port plan or uninterrupted production is implied.","regionIds":["LC"],"placeIds":["PL678121"],"location":{"lon":34.9171161349434,"lat":32.61789891000158,"kind":"existing-place","basis":"Exact retained PL678121 representative locator; not an excavated harbour or industrial boundary."},"viewSpan":0.6,"sourceIds":["P26-C-DOR","P26-C-DOR-IR","P26-C-BASE-LOC"],"sourceRefs":[{"sourceId":"P26-C-DOR","locator":"Hellenistic–Persian and Iron 2b–c sections"},{"sourceId":"P26-C-DOR-IR","locator":"Historical outline; Area D2 phases 6–7"}],"evidence":[{"id":"P26-E-DOR-IRON","label":"Late-eighth–seventh-century BCE industrial context","claim":"Area D2 phase 6 contains iron-processing waste alongside Assyrian-period storage containers.","dates":{"known":true,"startBce":730,"endBce":600,"label":"Late-eighth–seventh-century BCE industrial context","basis":"Approximate editorial late 8th–7th-century envelope combining D2’s Assyrian-period phase description with the project’s historical overview."},"sourceIds":["P26-C-DOR","P26-C-DOR-IR"],"activityTypes":["metalworking","exchange"],"limits":"Iron processing is reported; ore mining or primary iron smelting is not established by this record."},{"id":"P26-E-DOR-PERSIAN","label":"Persian-period harbour storage reference","claim":"Long, narrow halls in Area D2 are interpreted by the excavators as probable harbour storehouses.","dates":{"known":true,"startBce":539,"endBce":332,"label":"Persian-period harbour storage reference","basis":"Broad conventional Persian-period reference envelope used to expose archaeological phase information; not a construction date or a local conquest date."},"sourceIds":["P26-C-DOR"],"activityTypes":["port","exchange"],"limits":"The halls’ harbour function is probable; playable display stops at 500 BCE without treating that as abandonment."}]},{"id":"P26-CENTER-HST","name":"Hala Sultan Tekke · harbour city","category":"port","summary":"A Late Bronze Age harbour settlement on the Larnaca Salt Lake margin, with wide-ranging imports and separately dated copper-production evidence.","significance":"A sheltered maritime setting and urban metallurgy made this a major exchange hub.","limits":"Port and production dates are separate. Lab-confirmed smelting/bronze-processing finds have no independently assigned numeric sample horizon here; they do not activate metallurgy across the older trade window. The modern name does not identify the ancient city or its harbour edge.","regionIds":["CY"],"placeIds":[],"location":{"lon":33.604677,"lat":34.886421,"kind":"editorial-reference","basis":"Levantine Ceramics Project archaeological-site point; source HST-LOC. Not the mosque or a reconstructed coastline."},"viewSpan":0.7,"sourceIds":["P26-C-HST","P26-C-HST-2026","P26-C-HST-METAL","P26-C-HST-WORK","P26-C-HST-LOC"],"sourceRefs":[{"sourceId":"P26-C-HST","locator":"Abstract, fifteenth–twelfth-century exchange"},{"sourceId":"P26-C-HST-2026","locator":"Opening chronological summary"},{"sourceId":"P26-C-HST-METAL","locator":"Slag/crucibles analysis: technical identification, no numeric sample date applied"},{"sourceId":"P26-C-HST-WORK","locator":"Abstract, CW1 copper-producing workshop; preliminary 13th-century date"},{"sourceId":"P26-C-HST-LOC","locator":"Site Information, coordinates"}],"evidence":[{"id":"P26-E-HST-LBA","label":"Fifteenth–mid-twelfth-century BCE exchange horizon","claim":"Research documents the harbour city’s interregional exchange from the fifteenth through twelfth centuries.","dates":{"known":true,"startBce":1500,"endBce":1150,"label":"Fifteenth–mid-twelfth-century BCE exchange horizon","basis":"The 15th–12th-century trade horizon is conservatively ended near the expedition’s approximate 1150 BCE abandonment; it is independent of workshop dating."},"sourceIds":["P26-C-HST","P26-C-HST-2026"],"activityTypes":["port","exchange"],"limits":"This envelope is neither continuous shipping nor dated copper/bronze-production evidence."},{"id":"P26-E-HST-COPPER","label":"Thirteenth-century BCE copper-production context","claim":"The 2019 excavations found a copper-producing workshop in CW1 with slag, ash and furnace remains, preliminarily dated to the thirteenth century.","dates":{"known":true,"startBce":1300,"endBce":1200,"label":"Thirteenth-century BCE copper-production context","basis":"Conservative century envelope for the independently described CW1 workshop; older occupation or imports do not extend it backward."},"sourceIds":["P26-C-HST-WORK"],"activityTypes":["metalworking"],"limits":"The date belongs to the CW1 production context; it is not silently applied to every lab sample, primary-smelting furnace or bronze-processing find."}]},{"id":"P26-CENTER-KITION","name":"Kition · copper workshops","category":"metal","summary":"The Kathari Northern Workshops processed copper near a sacred precinct and continued into the early Iron Age.","significance":"Kition helps distinguish the survival of a town and temples from the shorter life of particular industrial workshops.","limits":"This record concerns copper processing, not a newly proven local mine or primary ore-smelting furnace. A later rebuilt sanctuary does not mean the earlier workshops continued.","regionIds":["CY"],"placeIds":["PL707534"],"location":{"lon":33.631981412248784,"lat":34.92118210391698,"kind":"existing-place","basis":"Exact retained PL707534 representative locator; not an excavated harbour or industrial boundary."},"viewSpan":0.65,"sourceIds":["P26-C-KITION","P26-C-KITION-12","P26-C-BASE-LOC"],"sourceRefs":[{"sourceId":"P26-C-KITION","locator":"p 71, Northern Workshops and Floor II"},{"sourceId":"P26-C-KITION-12","locator":"Kathari, Northern Workshops,12th century and early 11th-century continuation"}],"evidence":[{"id":"P26-E-KITION-WORK","label":"Twelfth–eleventh-century BCE workshop horizon","claim":"Northern Workshops associated with Kathari’s temples processed copper during the twelfth century and remained active into Floor II in the eleventh.","dates":{"known":true,"startBce":1200,"endBce":1050,"label":"Twelfth–eleventh-century BCE workshop horizon","basis":"Century-level start from the Kathari discussion; approximate 1050 BCE end from Floor II1125/1100–1050 in Kassianidou 2016. Not an exact earthquake year."},"sourceIds":["P26-C-KITION","P26-C-KITION-12"],"activityTypes":["metalworking"],"limits":"The settlement and temples have other phases; this envelope is specific to the reviewed copper workshops."}]},{"id":"P26-CENTER-ENKOMI","name":"Enkomi · secondary copper metallurgy","category":"metal","summary":"Area III technical ceramics document later stages of copper production, including refining, remelting and casting.","significance":"Separating ore extraction, primary smelting and urban finishing makes Cyprus’s copper economy more legible.","limits":"The 2024 analysis samples Area III, not the entire city. Its sample catalogue contains IA through IIIB but no IIIC entry; the city’s later 1050 BCE phase end is therefore not assigned to this evidence. No island-wide political control follows.","regionIds":["CY"],"placeIds":["PL13818291"],"location":{"lon":33.8702488,"lat":35.1659327,"kind":"existing-place","basis":"Exact retained PL13818291 representative locator; not an excavated harbour or industrial boundary."},"viewSpan":0.65,"sourceIds":["P26-C-ENKOMI","P26-C-BASE-LOC"],"sourceRefs":[{"sourceId":"P26-C-ENKOMI","locator":"Tables 1–2, printed pp. 3–5: IA and IIIB samples; no IIIC sample; conclusions on secondary metallurgy"}],"evidence":[{"id":"P26-E-ENKOMI-WORK","label":"Area III sampled-level reference envelope","claim":"Sampled technical ceramics, including IA and IIIB contexts, support secondary copper-metallurgical activities in Area III.","dates":{"known":true,"startBce":1650,"endBce":1125,"label":"Area III sampled-level reference envelope","basis":"Table 2 includes IA ENK2695B/ENK2353 and IIIB ENK2886a–c/ENK1485/ENK4077a. Table 1 places IA from 1680/1650 and IIIB ending 1125/1100;1650–1125 conservatively uses the inward alternatives. IIIC 1050 endpoint is excluded."},"sourceIds":["P26-C-ENKOMI"],"activityTypes":["metalworking"],"limits":"This envelope joins sampled phases without claiming annual continuity. Primary ore-smelting and alloy fabrication in other quarters are separate questions."}]},{"id":"P26-CENTER-TIMNA","name":"Timna · copper-production district","category":"metal","summary":"Timna preserves mining and smelting evidence from distinct Late Bronze and early Iron Age phases.","significance":"Its desert industrial sites connect mineral resources, fuel demand and long-distance metal circulation.","limits":"The locator represents the valley, not Site 30, a specific mine entrance or an industrial boundary. Political and ethnic attributions remain interpretations, not map borders.","regionIds":["SL"],"placeIds":[],"location":{"lon":34.978762,"lat":29.7625105,"kind":"editorial-reference","basis":"Exact Pleiades 746825 representative point from two modern locators. Used as valley navigation only; not a geodetic point for excavated Site 30."},"viewSpan":0.8,"sourceIds":["P26-C-TIMNA","P26-C-TIMNA-LBA","P26-C-TIMNA-LOC"],"sourceRefs":[{"sourceId":"P26-C-TIMNA","locator":"Abstract, Site 30 and 11 radiocarbon dates"},{"sourceId":"P26-C-TIMNA-LBA","locator":"Introduction, Late Bronze versus Iron Age operations"},{"sourceId":"P26-C-TIMNA-LOC","locator":"reprPoint and constituent modern locations"}],"evidence":[{"id":"P26-E-TIMNA-LBA","label":"Late-fourteenth–mid-twelfth-century BCE industrial context","claim":"Research situates Timna’s Late Bronze copper operations within Egyptian industrial administration.","dates":{"known":true,"startBce":1350,"endBce":1150,"label":"Late-fourteenth–mid-twelfth-century BCE industrial context","basis":"Rounded editorial expression of end 14th to mid 12th centuries in the cited research introduction; not a precise foundation or closure date."},"sourceIds":["P26-C-TIMNA-LBA"],"activityTypes":["extraction","smelting"],"limits":"This does not assign Egyptian control to all later copper production."},{"id":"P26-E-TIMNA-IA","label":"Eleventh–ninth-century BCE copper production","claim":"Site 30 excavation and radiocarbon evidence place a major production phase in the eleventh through ninth centuries BCE.","dates":{"known":true,"startBce":1100,"endBce":800,"label":"Eleventh–ninth-century BCE copper production","basis":"Rounded century bounds for the published Site 30 chronological framework; activity elsewhere in the valley has separate evidence."},"sourceIds":["P26-C-TIMNA"],"activityTypes":["smelting"],"limits":"The date applies to the reviewed production evidence, not every valley mine or furnace."}]},{"id":"P26-CENTER-NAHAS","name":"Khirbat en-Nahas · Faynan copper","category":"metal","summary":"A large copper-smelting center within the wider Faynan industrial landscape.","significance":"Excavated slag, furnace material and dated contexts reveal changing production on a scale larger than a single household workshop.","limits":"The feature is one site within Faynan, not the whole ore district. Competing accounts of its social and political organization are retained; no biblical identification or ethnic ownership is assigned.","regionIds":["TJ"],"placeIds":[],"location":{"lon":35.44,"lat":30.68,"kind":"editorial-reference","basis":"Rounded from the Mindat 205805 WGS84 slag-locality register point 35.43611E,30.68056N; reference navigation only, not an excavated boundary."},"viewSpan":0.85,"sourceIds":["P26-C-FAYNAN","P26-C-FAYNAN-ALT","P26-C-NAHAS-LOC"],"sourceRefs":[{"sourceId":"P26-C-FAYNAN","locator":"Article p. 1, Khirbat en-Nahas dating and intensity"},{"sourceId":"P26-C-FAYNAN-ALT","locator":"Sections 2–4, chronology and organization reassessment"},{"sourceId":"P26-C-NAHAS-LOC","locator":"WGS84 coordinate fields, locality 205805"}],"evidence":[{"id":"P26-E-NAHAS-IA","label":"Twelfth–ninth-century BCE smelting horizon","claim":"The excavation synthesis places Khirbat en-Nahas smelting in the twelfth–ninth centuries, with a more intensive tenth–ninth-century phase.","dates":{"known":true,"startBce":1200,"endBce":800,"label":"Twelfth–ninth-century BCE smelting horizon","basis":"Rounded century envelope from the primary 2020 excavation synthesis; does not make production uniform throughout four centuries."},"sourceIds":["P26-C-FAYNAN"],"activityTypes":["smelting"],"limits":"Later critiques debate early deposits and organization. The record encodes smelting evidence rather than an Edomite territorial claim."}]},{"id":"P26-CENTER-KESTEL","name":"Kestel · tin mine","category":"metal","summary":"An Early Bronze Age mining site associated with the separate processing settlement at Göltepe.","significance":"Tin extraction in the Taurus shows one part of the supply chain behind bronze-making.","limits":"The record does not make Kestel the sole source of Near Eastern tin or convert estimated yields into proven production totals. Shaft reuse after extraction is distinguished from mining.","regionIds":["CA","SE"],"placeIds":[],"location":{"lon":34.917,"lat":37.812,"kind":"editorial-reference","basis":"Getty TGN7026158 prehistoric-site representative point. Accuracy is not independently surveyed here; not a mine-entrance footprint."},"viewSpan":0.7,"sourceIds":["P26-C-KESTEL","P26-C-KESTEL-EXC","P26-C-KESTEL-LOC"],"sourceRefs":[{"sourceId":"P26-C-KESTEL","locator":"Mine and processing-settlement distinction"},{"sourceId":"P26-C-KESTEL-EXC","locator":"Kestel final-season report, printed p. 58"},{"sourceId":"P26-C-KESTEL-LOC","locator":"TGN7026158 coordinates"}],"evidence":[{"id":"P26-E-KESTEL-EBA","label":"Third-millennium BCE mining reference","claim":"Excavation reports identify Early Bronze II–III ore extraction associated with Göltepe.","dates":{"known":true,"startBce":3000,"endBce":2000,"label":"Third-millennium BCE mining reference","basis":"Conservative third-millennium envelope from excavated Early Bronze evidence; raw older uncalibrated radiocarbon numbers are not relabelled as calibrated BCE."},"sourceIds":["P26-C-KESTEL","P26-C-KESTEL-EXC"],"activityTypes":["extraction"],"limits":"This envelope is neither a continuous-production claim nor the full range of every reported radiocarbon sample."}]},{"id":"P26-CENTER-GOLTEPE","name":"Göltepe · tin-processing settlement","category":"metal","summary":"A workshop and habitation settlement associated with the nearby, separately located Kestel mine.","significance":"Ore-processing tools and technical ceramics connect extraction with subsequent material preparation.","limits":"Kestel and Göltepe remain distinct places. The record follows the excavators’ tin-processing interpretation without treating it as proof of sole-source supply or a mapped transport road.","regionIds":["CA","SE"],"placeIds":[],"location":{"lon":34.934957,"lat":37.8015954,"kind":"editorial-reference","basis":"Excavator-contributed Levantine Ceramics Project site point. Modern representative location, not an excavated settlement perimeter."},"viewSpan":0.7,"sourceIds":["P26-C-KESTEL","P26-C-GOLTEPE-LOC"],"sourceRefs":[{"sourceId":"P26-C-KESTEL","locator":"Contemporary ore-processing workshop/settlement"},{"sourceId":"P26-C-GOLTEPE-LOC","locator":"Site description, coordinates and dated ceramic groups"}],"evidence":[{"id":"P26-E-GOLTEPE-EBA","label":"Third-millennium BCE processing reference","claim":"The settlement’s ore-processing evidence is associated with the Early Bronze Age Kestel mining complex.","dates":{"known":true,"startBce":3000,"endBce":2000,"label":"Third-millennium BCE processing reference","basis":"Conservative third-millennium display inside the government’s broader Early Bronze 3200–2000 BCE framework; LCP ceramics independently include 2450–2200 BCE groups."},"sourceIds":["P26-C-KESTEL","P26-C-GOLTEPE-LOC"],"activityTypes":["ore-processing"],"limits":"No annual output series, workshop plan or exact mine-to-settlement route is reconstructed."}]},{"id":"P26-CENTER-JARF","name":"Wadi el-Jarf · expedition harbour","category":"port","summary":"An early Fourth Dynasty Red Sea harbour complex with boat-storage galleries, anchors and coastal facilities.","significance":"Intermittent maritime expeditions linked the Nile-side organization of labour and materials with the Red Sea coast.","limits":"The source’s approximate royal-period reference is distinct from the atlas’s retained reign dates. The point marks an editorial coastal view, not an exact jetty or the inland gallery complex.","regionIds":["EG"],"placeIds":[],"location":{"lon":32.68,"lat":28.89,"kind":"editorial-reference","basis":"Rounded navigation point in coastal Zone 6 of the published Wadi el-Jarf complex; regional map BIFAO112,p 428. Not a surveyed quay vertex."},"viewSpan":1.0,"sourceIds":["P26-C-JARF","P26-C-JARF-MAP"],"sourceRefs":[{"sourceId":"P26-C-JARF","locator":"Project chronology and boat-storage organization"},{"sourceId":"P26-C-JARF-MAP","locator":"Regional map,p 428; coastal installations versus inland galleries"}],"evidence":[{"id":"P26-E-JARF-OLD","label":"Early Fourth Dynasty harbour reference","claim":"IFAO identifies short, intermittent occupation under Snefru and Khufu, with storage for dismantled boats and coastal harbour installations.","dates":{"known":true,"startBce":2600,"endBce":2500,"label":"Early Fourth Dynasty harbour reference","basis":"The project’s approximate 2600–2500 BCE convention is retained as a source-specific envelope; it does not overwrite existing royal chronology."},"sourceIds":["P26-C-JARF"],"activityTypes":["port"],"limits":"Intermittent expedition use is not a continuously operating urban port; no precise sea route is assigned."}]},{"id":"P26-CENTER-BAHRAIN","name":"Qal’at al-Bahrain · Dilmun exchange","category":"port","summary":"A stratified harbour and urban center central to Dilmun’s Gulf connections.","significance":"The site helps connect Mesopotamian exchange with island-based storage and commerce.","limits":"The later Portuguese fort is not an ancient port model. The Early Dilmun commercial envelope gives regional phase context, not a surveyed quay date or a uniform Dilmun territorial outline.","regionIds":["AD"],"placeIds":["PL932478"],"location":{"lon":50.520646916667566,"lat":26.232943443450107,"kind":"existing-place","basis":"Exact retained PL932478 representative locator; not an excavated harbour or industrial boundary."},"viewSpan":0.8,"sourceIds":["P26-C-BAHRAIN","P26-C-BAHRAIN-TIME","P26-C-BAHRAIN-MET","P26-C-BASE-LOC"],"sourceRefs":[{"sourceId":"P26-C-BAHRAIN","locator":"Description and Outstanding Universal Value"},{"sourceId":"P26-C-BAHRAIN-TIME","locator":"Early Dilmun/City 1 entries and 2000–1800 BCE context"},{"sourceId":"P26-C-BAHRAIN-MET","locator":"Opening;2000–1800 BCE chronology"}],"evidence":[{"id":"P26-E-BAHRAIN-EARLY","label":"Early-second-millennium BCE commercial context","claim":"The Dilmun capital and trading-port identification is viewed alongside the early-second-millennium high point of Gulf exchange.","dates":{"known":true,"startBce":2000,"endBce":1800,"label":"Early-second-millennium BCE commercial context","basis":"Broad Early Dilmun commercial-reference window from institutional chronology, combined with UNESCO’s site identity; not an independently dated harbour construction phase."},"sourceIds":["P26-C-BAHRAIN","P26-C-BAHRAIN-TIME","P26-C-BAHRAIN-MET"],"activityTypes":["port","exchange"],"limits":"The dating of individual facilities and periods of interruption remain separate from this regional commercial context."}]}]};
/* Quiet, bounded reference symbols. The caller supplies already-curved coordinates.
 * Retained bilingual label blocks always get first claim on the canvas. */
(function(factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else window.AncientWorldsPhysicalRenderer26=api})(function(){
'use strict';
const finite=n=>typeof n==='number'&&Number.isFinite(n),clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
function box(b){return b&&['x','y','w','h'].every(k=>finite(b[k]))&&b.w>0&&b.h>0?{x:b.x,y:b.y,w:b.w,h:b.h}:null}
const overlaps=(a,b,p=0)=>a.x<b.x+b.w+p&&a.x+a.w>b.x-p&&a.y<b.y+b.h+p&&a.y+a.h>b.y-p;
function label(context,text,max){
 const words=String(text).split(/\s+/),lines=[];let line='';
 for(const word of words){if(context.measureText(word).width>max)return null;const next=line?line+' '+word:word;if(context.measureText(next).width>max){lines.push(line);line=word}else line=next}if(line)lines.push(line);return lines.length<=3?lines:null;
}
function symbol(c,kind,x,y,selected,reference){
 const color=kind==='river'?'#9bc5c9':kind==='metal'?'#d2a87c':kind==='port'?'#b4ccbd':'#d7cfaf';
 c.strokeStyle=selected?'#f0d69c':color;c.fillStyle=selected?'#293b32e8':'#14292c9c';c.lineWidth=selected?1.65:1.1;c.setLineDash(reference?[2,2]:[]);
 if(selected){c.beginPath();c.arc(x,y,9,0,Math.PI*2);c.stroke()}
 c.beginPath();
 if(kind==='mountain'){c.moveTo(x-5,y+4);c.lineTo(x,y-5);c.lineTo(x+5,y+4);c.closePath();c.fill();c.stroke();c.beginPath();c.moveTo(x-2,y-1);c.lineTo(x,y+1);c.lineTo(x+2,y-1);c.stroke()}
 else if(kind==='river'){c.moveTo(x-6,y-2);c.bezierCurveTo(x-3,y-6,x-2,y+3,x+1,y);c.bezierCurveTo(x+4,y-4,x+4,y+4,x+7,y+1);c.stroke()}
 else if(kind==='port'){c.moveTo(x,y-5);c.lineTo(x,y+5);c.moveTo(x-4,y-2);c.lineTo(x+4,y-2);c.moveTo(x-5,y+1);c.quadraticCurveTo(x-5,y+6,x,y+6);c.quadraticCurveTo(x+5,y+6,x+5,y+1);c.stroke();c.beginPath();c.arc(x,y-6,1.5,0,Math.PI*2);c.stroke()}
 else{c.moveTo(x-6,y-3);c.lineTo(x+6,y-3);c.lineTo(x+3,y);c.lineTo(x+2,y+4);c.lineTo(x-3,y+4);c.lineTo(x-3,y);c.lineTo(x-6,y-1);c.closePath();c.fill();c.stroke()}
}
function create(){
 let last={drawn:0,labels:0,collisionOmissions:0,visibleCandidates:0,maximum:40};
 return Object.freeze({get stats(){return {...last}},draw(c,o={}){
  const width=o.width,height=o.height;last={drawn:0,labels:0,collisionOmissions:0,visibleCandidates:0,maximum:40};
  if(!c||!finite(width)||!finite(height)||width<30||height<30||typeof o.project!=='function'||!Array.isArray(o.rows)||o.rows.length>48)return [];
  const occupied=(o.occupied||[]).map(box).filter(Boolean),hits=[];const rows=[...o.rows].sort((a,b)=>Number(b.selected)-Number(a.selected)||String(a.feature.id).localeCompare(String(b.feature.id)));
  c.save();try{c.beginPath();c.rect(0,0,width,height);c.clip();c.globalAlpha=1;c.setLineDash([]);c.shadowBlur=0;c.shadowOffsetX=0;c.shadowOffsetY=0;
   for(const row of rows){
    if(last.drawn>=40)break;if(o.span>120&&!row.selected)continue;
    const p=o.project(row.feature.location.lon,row.feature.location.lat);if(!Array.isArray(p)||p.length<2||!p.every(finite))continue;const [x,y]=p;
    if(x<12||x>width-12||y<12||y>height-12)continue;last.visibleCandidates++;
    const glyph={x:x-9,y:y-10,w:18,h:20};if(occupied.some(b=>overlaps(glyph,b,3))){last.collisionOmissions++;continue}
    occupied.push(glyph);symbol(c,row.displayCategory||row.feature.category,x,y,row.selected,row.referenceOnly);last.drawn++;
    let rect=null;
    if(row.selected&&o.showLabels!==false){
     c.font='500 12px Georgia, serif';const lines=label(c,row.feature.name,Math.min(220,width-35));
     if(lines){const w=Math.ceil(Math.max(...lines.map(line=>c.measureText(line).width)))+16,h=lines.length*15+12;const candidate={x:clamp(x+16,8,Math.max(8,width-w-8)),y:clamp(y-h/2,8,Math.max(8,height-h-8)),w,h};
      if(candidate.x+candidate.w<=width-7&&candidate.y+candidate.h<=height-7&&!occupied.some(b=>overlaps(candidate,b,3))){rect=candidate;c.fillStyle='#14292eea';c.fillRect(rect.x,rect.y,rect.w,rect.h);c.strokeStyle='#b4a776';c.lineWidth=.7;c.strokeRect(rect.x+.5,rect.y+.5,rect.w-1,rect.h-1);c.textAlign='left';c.textBaseline='middle';c.fillStyle='#ecdfbf';for(let i=0;i<lines.length;i++)c.fillText(lines[i],rect.x+8,rect.y+13+i*15);occupied.push(rect);last.labels++}
     }
    }
    hits.push({id:row.feature.id,x,y,radius:9,rect,referenceOnly:!!row.referenceOnly});
   }
  }finally{c.restore()}return hits;
 }});
}
return Object.freeze({create,overlaps,box});
});

/* Geography/resource evidence joins the existing map, drawers and shared timeline. */
(function(){
'use strict';
if(window.physicalEconomy26||typeof PHYSICAL_ECONOMY26_DATA==='undefined'||typeof AncientWorldsPhysicalEconomy26==='undefined'||typeof AncientWorldsPhysicalRenderer26==='undefined')return;
const Core=AncientWorldsPhysicalEconomy26,KEY='ancient-worlds.physical-economy26.v1',tools=$('stage')?.querySelector('.maptools');if(!tools)return;
const atlasPlaces=[...(D.places||[]),...(typeof INTERREGIONAL_PLACES==='undefined'?[]:INTERREGIONAL_PLACES)],placeById=new Map(atlasPlaces.map(p=>[p.id,p]));
let model;try{model=Core.create(PHYSICAL_ECONOMY26_DATA,{regionIds:D.regions.map(r=>r.id),placeIds:[...placeById.keys()]})}catch(e){const note=el('span','','Geography & resources unavailable');note.setAttribute('role','status');tools.append(note);return}
const sourceById=new Map(model.sources.map(s=>[s.id,s])),renderer=AncientWorldsPhysicalRenderer26.create();
let settings=Core.defaults(),selectedId='',closed=false,featureHits=[],view=null,revision=0,notice='',timelineCount=0;
const state={query:'',category:'',currentOnly:false,placeId:'',focusId:''};
try{const saved=localStorage.getItem(KEY);if(saved)settings=Core.normalizeSettings(JSON.parse(saved))}catch(_){notice='The saved symbol preference could not be read. Default appearance is retained.'}
function redraw(){if(closed)return;revision++;curvaturePaintKey='';invalidate()}
function saveSettings(candidate){const next=Core.normalizeSettings(candidate);settings=next;try{localStorage.setItem(KEY,JSON.stringify(next));notice='Symbol preferences saved on this device.'}catch(_){notice='This device could not save the symbol preferences.'}redraw();refresh();return {...settings,categories:{...settings.categories}}}
try{if(window.timelineIntegrator?.index&&typeof sources!=='undefined')timelineCount=model.registerTimeline(window.timelineIntegrator.index,sources)}catch(e){notice='The geography catalogue is available; its shared-timeline addition could not be registered.'}
if(timelineCount&&Array.isArray(changes)&&window.AncientWorldsTimeline){const merged=[...new Set([...changes,...AncientWorldsTimeline.boundaries(window.timelineIntegrator.index)])].sort((a,b)=>b-a);changes.splice(0,changes.length,...merged)}
const timelineTitles=new Map(model.timelineEntries().map(e=>[e.label,e.featureId]));
const style=el('style');style.textContent=`.pe26{color:#e4dfcb}.pe26 p{font-size:13px;line-height:1.75}.pe26-hero{padding:22px 24px;margin:17px 0;border:1px solid #6d8274;border-radius:10px;background:linear-gradient(125deg,#30483b,#19343c)}.pe26-hero h3{font:29px/1.25 Georgia,serif;color:#eddfbc;margin:8px 0 13px}.pe26-kicker{font-size:10px;letter-spacing:.13em;text-transform:uppercase;color:#b4c9b9}.pe26-metrics{display:flex;flex-wrap:wrap;gap:16px;margin:17px 0 0;color:#d7cfb5;font-size:12px}.pe26-filters{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:12px;margin:17px 0}.pe26-filters label{display:flex;flex-direction:column;gap:7px;font-size:12px}.pe26-filters input,.pe26-filters select{font-size:13px;width:100%;min-width:0;box-sizing:border-box}.pe26-options{display:flex;gap:10px 18px;flex-wrap:wrap;padding:13px 15px;border:1px solid #516e5c;border-radius:7px;background:#233a32}.pe26-options label{display:flex;align-items:center;gap:8px;font-size:12px}.pe26-options input{width:auto}.pe26-summary{font-size:12px!important;color:#c0d1c3;min-height:1.7em}.pe26-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin:16px 0}.pe26-card{padding:20px;border:1px solid #526f60;border-left:2px solid #a5b59c;border-radius:8px;background:linear-gradient(130deg,#243c33,#193138);min-width:0;overflow-wrap:anywhere}.pe26-card[data-selected=true]{border-color:#c3b27c}.pe26-card h3{font:23px/1.3 Georgia,serif;color:#eee0bd;margin:8px 0 13px}.pe26-card h3:focus{outline:2px solid #d7c18a;outline-offset:4px}.pe26-note{font-size:12px!important;color:#baccc0}.pe26-date{font-size:12px!important;color:#dfce9d}.pe26-activity{padding:12px 0;border-top:1px solid #4b6558;margin-top:13px}.pe26-activity h4{font:17px/1.4 Georgia,serif;color:#e5d7b3;margin:4px 0 8px}.pe26-actions{display:flex;gap:8px;flex-wrap:wrap;margin:15px 0}.pe26-actions button{font-size:12px}.pe26-card details{border-top:1px solid #4a6557;margin-top:15px;padding-top:11px}.pe26-card summary{cursor:pointer;color:#d2dccb;font-size:12px}.pe26-source{border-left:1px solid #83947a;padding-left:12px;margin:13px 0}.pe26-source p{font-size:12px;line-height:1.7;margin:7px 0}.pe26-source a{font-size:12px;overflow-wrap:anywhere}.pe26-context{margin:15px 0;padding:13px 15px;border:1px solid #6d806b;border-radius:7px;background:#284036}.pe26-context p{font-size:12px;line-height:1.7}.pe26-empty{padding:22px;border:1px dashed #657e69;border-radius:8px;font-size:13px;color:#c1d1c3}@media(max-width:700px){.pe26-grid,.pe26-filters{grid-template-columns:1fr}.pe26-hero,.pe26-card{padding:17px}.pe26-hero h3{font-size:25px}.pe26-card h3{font-size:22px}}`;document.head.append(style);
const launch=btn(tools,'Geography & resources',()=>open());launch.id='physicalEconomy26Control';launch.setAttribute('aria-haspopup','dialog');
function ownPanel(){return !!view?.shell?.isConnected&&!$('modalShade').classList.contains('hidden')}
function paragraph(parent,text,cls=''){if(text)parent.append(el('p',cls,String(text)))}
function categoryLabel(f){return Core.availableCategories(f).map(c=>Core.categoryNames[c]).join(' · ')}
function dateLabel(d){return Core.known(d)?'c. '+d.startBce+'–'+d.endBce+' BCE · '+d.label:d.label}
function citations(parent,f,evidence=null){
 const ids=[...new Set(evidence?evidence.sourceIds:f.sourceIds)],details=el('details');details.append(el('summary','','Sources, passages & location limits'));
 for(const id of ids){const s=sourceById.get(id);if(!s)continue;const row=el('section','pe26-source'),a=el('a','',s.title);a.href=s.url;a.target='_blank';a.rel='noopener noreferrer';row.append(a);paragraph(row,s.authority,'pe26-note');const refs=(f.sourceRefs||[]).filter(r=>r.sourceId===id);for(const ref of refs)paragraph(row,ref.locator);if(!refs.length)paragraph(row,s.locator);paragraph(row,s.access,'pe26-note');details.append(row)}
 if(!evidence){paragraph(details,f.limits,'pe26-note');paragraph(details,f.location.basis,'pe26-note');paragraph(details,'The point and viewing scale locate the subject. They draw no mountain extent, river course, harbor boundary or industrial footprint.','pe26-note')}
 parent.append(details);
}
function select(id,options={}){
 const f=model.get(id);if(!f)throw new RangeError('Unknown geography/resource feature.');selectedId=id;
 if(options.evidenceId){const y=model.evidenceYear(id,options.evidenceId,year);if(y!==null)setYear(y)}
 if(options.locate!==false){window.worldController?.pauseJourney?.();if(window.worldController?.enabled===false)window.worldController.setEnabled(true);selectedPlace=null;if(window.evidenceDialogGuard?.close)window.evidenceDialogGuard.close();else $('modalShade').classList.add('hidden');window.mapView?.set(model.camera(id))}
 redraw();refresh();return f;
}
function card(f){
 const row=model.atYear(f.id,year),evidenceRows=state.category&&!row.physical?f.evidence.filter(e=>Core.activityCategories(e).includes(state.category)):f.evidence,scopedStatus=row.physical?row.status:evidenceRows.some(e=>Core.includes(e.dates,year))?'Within an entered '+(state.category==='port'?'harbor':state.category==='metal'?'production':'activity')+' evidence window':evidenceRows.some(e=>Core.known(e.dates))?'Outside entered '+(state.category==='port'?'harbor':state.category==='metal'?'production':'activity')+' evidence windows':'No dated '+(state.category==='port'?'harbor':state.category==='metal'?'production':'activity')+' window entered',box=el('article','pe26-card');box.dataset.featureId=f.id;box.dataset.selected=String(f.id===selectedId);box.append(el('div','pe26-kicker',categoryLabel(f)));const title=el('h3','',f.name);title.tabIndex=-1;box.append(title);paragraph(box,f.summary);paragraph(box,f.significance,'pe26-note');paragraph(box,scopedStatus+(row.physical?'':' · '+year+' BCE'),'pe26-date');
 const actions=el('div','pe26-actions');btn(actions,'View landscape',()=>select(f.id));for(const id of f.placeIds){const place=placeById.get(id);if(place)btn(actions,'Open '+place.name,()=>{if(window.evidenceDialogGuard?.close)window.evidenceDialogGuard.close();else $('modalShade').classList.add('hidden');if(D.places.some(p=>p.id===id))openPlace(place);else window.interregionalPanel?.openPlace(id)})}if(window.timelineIntegrator?.open)btn(actions,'Regional timeline',()=>{if(window.evidenceDialogGuard?.close)window.evidenceDialogGuard.close();else $('modalShade').classList.add('hidden');window.timelineIntegrator.open({regionId:f.regionIds[0],sector:'cities'})});if(f.existingViewId&&window.landforms22?.data?.views?.some(v=>v.id===f.existingViewId))btn(actions,'Related landform study',()=>{select(f.id,{locate:false});window.landforms22.locate(f.existingViewId)});box.append(actions);
 for(const e of evidenceRows){const item=el('section','pe26-activity');item.append(el('h4','',e.label));paragraph(item,(e.activityTypes||[]).map(t=>({port:'Harbor / maritime role',extraction:'Ore extraction','ore-processing':'Ore processing',smelting:'Smelting',metalworking:'Metalworking',exchange:'Exchange context'}[t]||t)).join(' · '),'pe26-kicker');paragraph(item,e.claim);paragraph(item,dateLabel(e.dates),'pe26-date');const interpretation=el('details');interpretation.append(el('summary','','Evidence & interpretation'));paragraph(interpretation,e.dates.basis,'pe26-note');paragraph(interpretation,Core.includes(e.dates,year)?'Atlas year is inside this entered evidence window.':'Atlas year is outside this evidence window.','pe26-note');paragraph(interpretation,e.limits,'pe26-note');item.append(interpretation);
  if(Core.known(e.dates)&&window.AncientWorldsInfographics?.renderRanges)item.append(AncientWorldsInfographics.renderRanges([e.dates],{label:'Entered evidence window',kind:'cities',year}));const at=model.evidenceYear(f.id,e.id,year);if(at!==null)btn(item,'View evidence at '+at+' BCE',()=>select(f.id,{evidenceId:e.id}));citations(item,f,e);box.append(item)}
 citations(box,f);window.mapNotes27?.refineFeatureCard(box,f.id);return {box,title};
}
function refresh(){
 if(!ownPanel())return;const scroll=view.box.scrollTop,key=[year,state.query,state.category,state.currentOnly,state.placeId,selectedId,JSON.stringify(settings)].join('|');if(view.key===key)return;view.key=key;
 view.date.textContent='Atlas reading point · '+year+' BCE';view.status.textContent=notice;
 const rows=model.filter({...state,year}).filter(f=>!state.focusId||f.id===state.focusId),nodes=rows.map(card);view.summary.textContent=rows.length+' of '+model.features.length+' geographic / resource subjects'+(state.currentOnly?' · current evidence and physical context':' · all entered evidence windows');view.body.replaceChildren(...nodes.map(n=>n.box));if(!nodes.length)view.body.append(el('p','pe26-empty','No subjects match these filters. Try all categories or clear the search.'));view.box.scrollTop=scroll;
}
function open(options={}){
 if(window.mapNotes27&&!options.fullDetails)return window.mapNotes27.openGeography(options);
 state.focusId=options.featureId&&model.get(options.featureId)?options.featureId:'';
 if(closed)return null;window.worldController?.pauseJourney?.();if(options.featureId&&model.get(options.featureId)){selectedId=options.featureId;state.query='';state.category='';state.currentOnly=false;state.placeId=''}else if(options.placeId!==undefined){state.placeId=options.placeId;state.query='';state.category='';state.currentOnly=false}else if(options.category!==undefined){state.category=Core.categories.includes(options.category)?options.category:'';state.query='';state.placeId=''}
 const box=modal('Geography & resources'),shell=el('section','pe26'),hero=el('section','pe26-hero');hero.append(el('div','pe26-kicker','Stone · water · harbors · production'),el('h3','','The setting of a connected world'));paragraph(hero,'Explore the mountains and rivers around settlements, and the evidence for ports, ore extraction, smelting and metalworking. Physical setting and dated human activity keep their separate meanings.');const date=el('p','pe26-date'),metrics=el('div','pe26-metrics');for(const [n,label] of [[model.features.filter(f=>['mountain','river'].includes(f.category)).length,'physical subjects'],[model.features.filter(f=>['port','metal'].includes(f.category)).length,'harbor / production subjects'],[timelineCount,'shared-timeline evidence entries']])metrics.append(el('span','',n+' '+label));hero.append(date,metrics);shell.append(hero);
 const filters=el('div','pe26-filters'),searchLabel=el('label','','Search geography & resources'),search=el('input');search.type='search';search.setAttribute('aria-label','Search geography & resources');search.placeholder='Mountain, river, harbor, copper…';search.value=state.query;searchLabel.append(search);const categoryLabel=el('label','','Category'),category=el('select');category.setAttribute('aria-label','Geography category');for(const [id,label] of [['','All subjects'],...Core.categories.map(k=>[k,Core.categoryNames[k]])]){const option=el('option','',label);option.value=id;category.append(option)}category.value=state.category;categoryLabel.append(category);filters.append(searchLabel,categoryLabel);shell.append(filters);
 const optionsBox=el('div','pe26-options');function toggle(label,checked,fn){const row=el('label'),input=el('input');input.type='checkbox';input.checked=checked;input.setAttribute('aria-label',label);input.onchange=()=>fn(input.checked);row.append(input,document.createTextNode(label));optionsBox.append(row);return input}
 toggle('Show geography & resource symbols',settings.enabled,enabled=>saveSettings({...settings,enabled}));for(const kind of Core.categories)toggle('Map '+Core.categoryNames[kind].toLowerCase(),settings.categories[kind],enabled=>saveSettings({...settings,categories:{...settings.categories,[kind]:enabled}}));toggle('Current evidence and physical context only',state.currentOnly,value=>{state.currentOnly=value;refresh()});shell.append(optionsBox);
 if(state.placeId){const context=el('div','pe26-context');paragraph(context,'Linked to '+(placeById.get(state.placeId)?.name||state.placeId));btn(context,'Show all places',()=>{state.placeId='';open()});shell.append(context)}
 const status=el('p','pe26-note');status.setAttribute('role','status');const summary=el('p','pe26-summary');summary.setAttribute('role','status');const body=el('div','pe26-grid');shell.append(status,summary,body);paragraph(shell,'Symbols are reference points. Dated evidence windows do not establish continuous operation, exclusive access, political control or the full extent of a harbor or production district. Existing city labels take visual priority.','pe26-note');box.append(shell);view={box,shell,date,status,summary,body,key:''};search.oninput=()=>{state.query=search.value;refresh()};category.onchange=()=>{state.category=category.value;refresh()};refresh();
 if(options.featureId){const chosen=body.querySelector('[data-feature-id="'+options.featureId+'"] h3');chosen?.scrollIntoView?.({block:'nearest',behavior:'auto'});chosen?.focus?.({preventScroll:true})}return box;
}
const retainedRenderer=AncientWorldsWorldRenderer;
const wrappedRenderer=Object.freeze({...retainedRenderer,draw(context,options){const result=retainedRenderer.draw(context,options);if(options?.pass!=='foreground')return result;featureHits=[];if(closed||window.worldController?.enabled===false||!settings.enabled)return result;
 const oldHits=Array.isArray(result)?result:[],baseHits=typeof hits==='undefined'?[]:hits,occupied=[...(options.existingLabelBoxes||[])];for(const h of [...oldHits,...baseHits]){if(h.rect)occupied.push(h.rect);if(Number.isFinite(h.x)&&Number.isFinite(h.y)){const r=Number.isFinite(h.radius)?h.radius:5;occupied.push({x:h.x-r-2,y:h.y-r-2,w:r*2+4,h:r*2+4})}}
 featureHits=renderer.draw(context,{width:options.width,height:options.height,project:options.project,span:options.span,showLabels:options.showLabels,rows:model.visible(year,settings,selectedId).filter(r=>!window.laterWorld28?.hasJoinedFeature(r.feature.id,year)),occupied});return result;
}});window.AncientWorldsWorldRenderer=wrappedRenderer;
const previousPointer=canvas.onpointerup;function pointer(e){if(!closed&&settings.enabled&&window.worldController?.enabled!==false&&drag&&!drag.moved){const found=[...featureHits].reverse().find(h=>Math.hypot(e.offsetX-h.x,e.offsetY-h.y)<=h.radius||(h.rect&&e.offsetX>=h.rect.x&&e.offsetX<=h.rect.x+h.rect.w&&e.offsetY>=h.rect.y&&e.offsetY<=h.rect.y+h.rect.h));if(found){drag=null;canvas.style.cursor='grab';if(canvas.hasPointerCapture?.(e.pointerId))canvas.releasePointerCapture(e.pointerId);selectedId=found.id;open({featureId:found.id});redraw();return}}return previousPointer?.call(this,e)}canvas.onpointerup=pointer;
if(typeof openPlace==='function'){const previous=openPlace;openPlace=function(place,...args){const result=previous.call(this,place,...args);if(closed||!place?.id)return result;const related=model.filter({placeId:place.id,year});if(related.length){const drawer=$('drawer'),shortcut=el('section','pe26-context');btn(shortcut,'Geography & resources · '+related.length+' related '+(related.length===1?'subject':'subjects'),()=>open({placeId:place.id}),'fullbutton');drawer?.insertBefore(shortcut,drawer.children[3]||null)}return result};if(typeof atlasTest==='object')atlasTest.openPlace=openPlace}
function decorateModal(){
 const box=$('modal');if(closed||!box||$('modalShade').classList.contains('hidden')||box.querySelector('#physicalEconomy26Context'))return;const title=box.querySelector('h2')?.textContent,featureId=timelineTitles.get(title);if(title!=='Landforms and close detail'&&!featureId)return;
 const context=el('section','pe26-context');context.id='physicalEconomy26Context';if(featureId)btn(context,'Open geography & resources',()=>open({featureId}),'fullbutton');else{paragraph(context,'Named mountains, river settings and the evidence for harbors and metal production are available with geographic views and source notes.');btn(context,'Explore geography & resources',()=>open(),'fullbutton')}const hero=box.querySelector('.lf22-hero');if(hero)hero.append(context);else box.append(context);
}
const observer=typeof MutationObserver==='function'?new MutationObserver(decorateModal):null;observer?.observe($('modal'),{childList:true,subtree:true});
const offMap=window.mapView?.subscribe(()=>refresh());const previousYear=setYear;setYear=function(...args){const result=previousYear.apply(this,args);refresh();return result};if(typeof atlasTest==='object')atlasTest.setYear=setYear;
window.physicalEconomy26={open,select,redraw,get data(){return model.data},get state(){return {enabled:settings.enabled,active:!closed&&settings.enabled&&window.worldController?.enabled!==false,selectedId,year,revision,settings:{...settings,categories:{...settings.categories}},timelineEntries:timelineCount,stats:renderer.stats}},setSettings:saveSettings,close(){if(ownPanel()){if(window.evidenceDialogGuard?.close)window.evidenceDialogGuard.close();else $('modalShade').classList.add('hidden')}},atYear:y=>model.visible(y,settings,selectedId)};
window.addEventListener('pagehide',event=>{if(event?.persisted)return;closed=true;featureHits=[];observer?.disconnect();offMap?.();if(canvas.onpointerup===pointer)canvas.onpointerup=previousPointer;if(window.AncientWorldsWorldRenderer===wrappedRenderer)window.AncientWorldsWorldRenderer=retainedRenderer});
redraw();
})();

const MAP_NOTES27_DATA={"schemaVersion":1,"edition":"Map Notes27: port refinements","createdDate":"2026-11-16","baseCatalogueSha256":"6e7991bcd8ab00e472a320a7afc7aaf225a2300376d6f5af80441dcc37879b86","policy":{"additiveOnly":true,"changesOriginalCatalogue":false,"changesCoordinates":false,"changesActivityWindows":false,"addsRoutesOrHarbourGeometry":false,"connectionsMeaning":"Related reading and source-supported context, not newly drawn roads, voyages, trade-volume estimates or political control."},"sources":[{"id":"P27-S-BYBLOS-2025","title":"Francis-Allouche (2025), Byblos et la mer: les abords maritimes et le système portuaire antique","url":"https://aibl.fr/collections/tome-65-byblos-et-la-mer-les-abords-maritimes-et-le-systeme-portuaire-antique/","authority":"Académie des Inscriptions et Belles-Lettres; monograph by Martine Francis-Allouche with preface by Nicolas Grimal","locator":"Présentation, final paragraph: twelve field operations; buried basin at southern foot of Byblos acropolis","access":"Actual institutional monograph presentation inspected 2026-11-16. Full 376-page book not accessed. Reported confirmation is qualitative; no basin geometry or construction-year chronology copied."},{"id":"P27-S-TYRE-2005","title":"Marriner et al. (2005), Geoarchaeology of Tyre’s ancient northern harbour, Phoenicia","url":"https://doi.org/10.1016/j.jas.2005.03.019","alternateUrls":["https://www.ancientportsantiques.com/wp-content/uploads/Documents/PLACES/Levant/Tyr/Tyr-Marriner2005.pdf"],"authority":"Primary research paper, Journal of Archaeological Science 32 (2005),1302–1327","locator":"Abstract and introduction, printed pp. 1302–1303; geomorphological conclusions, printed p. 1322","access":"Publisher indexed abstract inspected; direct publisher request 403. Full 26-page primary-paper PDF inspected via Ancient Ports Antiques copy. Only broad natural shelter and changing basin context used; no chronology inferred from unconverted BP values and no geometry digitized."},{"id":"P27-S-HST-2015","title":"Devillers, Brown and Morhange (2015), Paleo-environmental evolution of the Larnaca Salt Lakes and second-millennium settlement","url":"https://doi.org/10.1016/j.jasrep.2014.11.004","alternateUrls":["https://cris.haifa.ac.il/en/publications/paleo-environmental-evolution-of-the-larnaca-salt-lakes-cyprus-an/"],"authority":"Primary coring/geomorphological research, Journal of Archaeological Science: Reports 1 (2015),73–80","locator":"Abstract, introduction, Natural channels section and conclusions","access":"Actual University of Haifa institutional abstract plus indexed publisher sections inspected. Direct publisher request 403. Primary study identifies an ancient lagoon and two natural channels; no channel vectors copied. Its c. 1600–1175 BCE interpretation remains attributed separately from newer expedition dating."},{"id":"P27-S-HST-GU2023","title":"University of Gothenburg (2023), Cyprus’s copper deposits and the harbour city of Hala Sultan Tekke","url":"https://www.gu.se/en/news/cypruss-copper-deposits-created-one-of-the-most-important-trade-hubs-in-the-bronze-age","authority":"University of Gothenburg; excavation director Peter M. Fischer explains the 2023 imports study","locator":"Large quantities of imported goods and Trade flourished for 500 years sections; description of well-protected harbour","access":"Actual university provider article inspected 2026-11-16. Explicit 1500–1150 BCE trade-hub interval independently corroborates the retained 26 commercial window. Imports are evidence of exchange connections, not proof of direct voyages from every find’s material source."},{"id":"P27-S-KITION-MISSION","title":"Kition: a capital city of Cyprus","url":"https://archeologie.culture.gouv.fr/proche-orient/en/kition-capital-city-of-Cyprus","authority":"French Ministry of Culture / French archaeological mission at Kition","locator":"Bamboula harbour: fourth-century BCE fleet shelter","access":"Primary/institutional provider indexed caption inspected 2026-11-16. Direct page initially returned only limited extract and later unexpected status. Used only for a scope warning: the famous fourth-century military harbour is later than the atlas 500 BCE endpoint; no new playable port phase is assigned."}],"relatedMetalNotes":[{"featureId":"P26-CENTER-KITION","brief":"At Kition, copper workshops near the sacred precinct form a production story distinct from the city’s later famous naval harbour.","detailParagraphs":["Copper processing in the Kathari workshops is documented in twelfth–eleventh-century BCE contexts. The often-illustrated military shipsheds at Bamboula date to the fourth century BCE, after this map’s 500 BCE endpoint; they represent a later chapter of the city’s maritime history."],"sourceIds":["P26-C-KITION","P26-C-KITION-12","P27-S-KITION-MISSION"],"relatedFeatureIds":["P26-CENTER-HST","P26-CENTER-ENKOMI"],"essentialCaution":"Later naval-harbour remains do not date the earlier copper workshops.","noticePolicy":{"brief":"","detail":"Kathari’s copper workshops and Bamboula’s later naval facilities have distinct archaeological contexts."},"sourceRefs":[{"sourceId":"P27-S-KITION-MISSION","locator":"Bamboula harbour caption: fourth-century BCE shipsheds"},{"sourceId":"P26-C-KITION","locator":"p.71, Northern Workshops and FloorII"}],"chronologyNote":"The Kathari copper-workshop evidence spans approximately 1200–1050 BCE. The fourth-century BCE naval-harbour remains belong to a later period."},{"featureId":"P26-CENTER-ENKOMI","brief":"Enkomi’s sampled workshops show copper being refined, remelted and cast, complementing the harbour and production stories elsewhere on Cyprus.","detailParagraphs":["Technical ceramics from Area III document later stages of copper production in particular excavated contexts. Refining, remelting and casting connect Enkomi to Cyprus’s broader copper economy; this study does not establish a harbour basin or a specific sea route."],"sourceIds":["P26-C-ENKOMI"],"relatedFeatureIds":["P26-CENTER-HST","P26-CENTER-KITION"],"essentialCaution":"AreaIII samples represent particular production contexts, not the whole city.","noticePolicy":{"brief":"","detail":"The Area III samples reveal particular production contexts, not the whole city’s industrial history."},"sourceRefs":[{"sourceId":"P26-C-ENKOMI","locator":"Tables 1–2 and conclusions: AreaIII sampled phases, secondary copper metallurgy"}],"chronologyNote":"The sampled phases span approximately 1650–1125 BCE. This broad range describes the archaeological contexts represented in the study, rather than continuous annual production."}],"noticePolicy":{"brief":"Show a concise positive description and a source-qualified activity/status line when needed. No generic missing-information section.","physicalContext":"A named mountain or river does not require an occupation-date warning. Keep physical/modern-reference meaning in accessible source notes and the existing map legend.","outsideEvidenceWindow":"Do not say absent, inactive, abandoned or no port. Say that the currently entered evidence concerns another period, with optional jump to it.","unlocatedGeometry":"No general warning is needed when only a representative symbol is drawn. Keep locator/boundary limits in full source details.","interpretiveClaims":"Keep words such as probable beside the claim they qualify. Keep source-specific chronology and port/workshop distinctions where the user reaches those claims.","unavailableRuntimeData":"Retain actual unavailable-source/failed-loader/retry notices because they describe a real technical condition.","emptyFields":"Omit empty sections rather than display generic no-information boxes. Preserve the original raw fields in full research/source records."},"ports":[{"featureId":"P26-CENTER-MAHADU","brief":"In a sheltered cove beside Ugarit, Mahadu joined the inland capital to Mediterranean shipping and coastal exchange.","setting":"Protected coastal cove near the inland capital of Ugarit.","role":"A coastal exchange settlement serving the capital’s maritime connections.","detailParagraphs":["The Ras Shamra–Ugarit mission reports marked growth from the fourteenth century BCE and probable commercial warehouses. Texts also refer to a quay and a harbour official, although harbourworks have not been excavated. The texts therefore add evidence of built facilities to the remains found on land.","Mahadu and Ugarit were complementary places: a coastal port and an inland capital. Their separate map points locate the settlements; the harbour basin, warehouses and connecting roads are not shown as excavated plans."],"sourceIds":["P26-C-MINET"],"chronologyNote":"The 1400–1300 BCE window describes the mission’s fourteenth-century commercial-growth reference, rather than the port’s complete lifespan.","essentialCaution":"Quays are text-attested; their excavated layout is not established here.","relatedFeatureIds":[],"relatedPlaceIds":["C20-MINET","UGARIT"],"noticePolicy":{"brief":"","detail":"Written evidence for quays and archaeological evidence for their layout answer different questions."},"sourceRefs":[{"sourceId":"P26-C-MINET","locator":"Minet el-Beida, paragraphs 1–3: cove, growth, warehouses and text-attested quay/harbour official"}]},{"featureId":"P26-CENTER-BYBLOS","brief":"Byblos connected the Lebanese timber hinterland with Egypt; research has identified a buried harbour basin below the city’s southern acropolis.","setting":"Lebanese coast below the city’s southern acropolis, opening toward a timber-rich hinterland.","role":"A maritime outlet linking hinterland timber and Egyptian demand.","detailParagraphs":["Byblos’s maritime importance is supported by textual and iconographic evidence for timber exports, chiefly toward Egypt. The 2025 presentation of Byblos et la mer reports that twelve archaeological and geoarchaeological operations confirmed a buried basin at the southern foot of the acropolis.","The buried basin gives the ancient waterfront a clearer setting. Its precise outline and construction date are not supplied here, and the present small harbour represents a different stage of the city’s coastal landscape."],"sourceIds":["P26-C-BYBLOS","P27-S-BYBLOS-2025"],"chronologyNote":"The 2000–1000 BCE window describes second-millennium maritime context; the basin finding is not independently dated here.","essentialCaution":"The buried basin is reported, but its ancient outline is not drawn.","relatedFeatureIds":["PE26-M-LEBANON"],"relatedPlaceIds":["PL668216"],"noticePolicy":{"brief":"","detail":"A buried basin is reported at the southern foot of the acropolis; its precise ancient outline and construction date remain separate questions."},"sourceRefs":[{"sourceId":"P27-S-BYBLOS-2025","locator":"Présentation, final paragraph: confirmed buried basin after twelve operations; no numeric construction date imported"}]},{"featureId":"P26-CENTER-TYRE","brief":"Tyre’s sheltered northern anchorage joins a coastal story of ships, storms and exchange linking Ugarit, Egypt and Acco.","setting":"A north-facing anchorage partly sheltered by sandstone reefs.","role":"Maritime exchange and shelter within the Levantine coastal network.","detailParagraphs":["Coring research describes a naturally sheltered Bronze Age cove, followed by major later changes to the northern harbour. Parts of the ancient basin now lie beneath the built city, so the modern fishing harbour is only part of the older port landscape.","In letter RS 18.031 the king of Tyre reports the rescue of cargo and crews from Ugaritic ships caught in a storm while bound for Egypt; the ships subsequently moored at Acco. This is a specific documented episode, not a measured shipping lane or an annual trade series."],"sourceIds":["P26-C-TYRE","P27-S-TYRE-2005"],"chronologyNote":"The 1400–1100 BCE window reflects the broad period of the Ugaritic writing corpus. It is not an exact date for the letter or the full lifespan of Tyre’s port.","essentialCaution":"The letter documents one episode; its exact calendar year is not assigned.","relatedFeatureIds":["P26-CENTER-MAHADU","PE26-R-LITANI"],"relatedPlaceIds":["PL678437","UGARIT"],"noticePolicy":{"brief":"The letter’s exact calendar year is not assigned.","detail":"The letter records a particular episode, with no exact calendar year assigned."},"sourceRefs":[{"sourceId":"P27-S-TYRE-2005","locator":"Abstract and printed pp.1302–1303: natural shelter and buried ancient harbour context"},{"sourceId":"P26-C-TYRE","locator":"Letter RS18.031, translation lines 10–25: storm, rescue of cargo/crews, Acco"}]},{"featureId":"P26-CENTER-DOR","brief":"Above Dor’s southern bay, harbour-related buildings and metalworking remains reveal a coastal town whose waterfront changed through successive phases.","setting":"Settlement edge above the southern bay.","role":"Harbour storage and craft production, documented in separate archaeological phases.","detailParagraphs":["The excavation project describes quays below Area D2 with a broad Late Bronze–Iron II attribution. In Persian-period phases, long narrow halls are interpreted as probable harbour storehouses. Their form and use need not represent every earlier waterfront phase.","Iron-processing debris belongs to a separate Assyrian-period industrial context. Coastal exchange and urban production form connected parts of Dor’s story, supported by remains from different phases."],"sourceIds":["P26-C-DOR","P26-C-DOR-IR"],"chronologyNote":"Iron-processing evidence belongs to the 730–600 BCE context; probable harbour storage is associated with the 539–332 BCE Persian period. The map’s 500 BCE endpoint does not mark the site’s abandonment.","essentialCaution":"The Persian-period halls are probable harbour stores; iron-processing evidence belongs to another phase.","relatedFeatureIds":[],"relatedPlaceIds":["PL678121"],"noticePolicy":{"brief":"","detail":"The halls’ harbour-storage function is probable, while the iron-processing remains belong to another phase."},"sourceRefs":[{"sourceId":"P26-C-DOR","locator":"AreaD2, opening, Persian phases 3–5 and IronIIb–c phases 6–7"}]},{"featureId":"P26-CENTER-HST","brief":"On an ancient sheltered lagoon, Hala Sultan Tekke brought copper production and imported goods into a far-reaching Late Bronze Age exchange hub.","setting":"Western shore of the ancient lagoon represented today by the Larnaca Salt Lakes.","role":"A harbour city connecting urban production with interregional exchange.","detailParagraphs":["Coring and geomorphological work confirms a second-millennium coastal lagoon with natural sea connections. This setting explains maritime access at a site that now appears beside salt lakes rather than an open harbour.","Imported ceramics and prestige goods, together with copper production, support wide exchange contacts. Objects from distant regions need not mean a direct voyage from each region to this port. Workshop dates remain distinct from the wider 1500–1150 BCE commercial horizon."],"sourceIds":["P26-C-HST","P26-C-HST-2026","P26-C-HST-WORK","P27-S-HST-2015","P27-S-HST-GU2023"],"chronologyNote":"The university’s 2023 account places the trade hub in 1500–1150 BCE. Devillers and colleagues’ 2015 study describes harbour use around 1600–1175 BCE, a different research interpretation. The CW1 workshop is dated separately to the thirteenth century BCE.","essentialCaution":"The ancient lagoon and the present salt-lake shoreline differ.","relatedFeatureIds":["P26-CENTER-KITION","P26-CENTER-ENKOMI"],"relatedPlaceIds":[],"noticePolicy":{"brief":"Ancient lagoon setting; the present shoreline is a modern reference.","detail":"The lagoon’s ancient sea connections explain a harbour setting that differs from today’s salt-lake shoreline. Port and workshop evidence have separate dates."},"sourceRefs":[{"sourceId":"P27-S-HST-2015","locator":"Abstract and conclusion: marine lagoon and source-specific harbour-use chronology"},{"sourceId":"P27-S-HST-GU2023","locator":"Large quantities of imported goods: explicit 1500–1150 BCE trade interval; not workshop dates"}]},{"featureId":"P26-CENTER-JARF","brief":"Wadi el-Jarf was an expedition harbour: boats, anchors and equipment waited here between voyages organized from the Nile valley.","setting":"Gulf of Suez coast near the eastern outlet of Wadi Araba.","role":"An intermittently used royal expedition base rather than a permanently busy commercial town.","detailParagraphs":["IFAO describes a deliberately sheltered coastal installation with a substantial jetty, expedition camps and stored anchors. Inland galleries held dismantled boats and equipment for reuse; those galleries and the waterfront were different parts of the complex.","The project places brief use under Snefru and Khufu and relates the harbour to state expeditions across the Gulf of Suez. The harbour connects the story of Nile-valley organisation with desert transport and coastal preparation; the precise journeys are not reconstructed here."],"sourceIds":["P26-C-JARF","P26-C-JARF-MAP"],"chronologyNote":"IFAO places this brief phase around 2600–2500 BCE, using its own approximate chronology for Snefru and Khufu. The expeditions were intermittent, with no securely established timetable of departures.","essentialCaution":"Intermittent expedition use; the plotted point represents the coastal complex.","relatedFeatureIds":[],"relatedPlaceIds":[],"noticePolicy":{"brief":"","detail":"Intermittent expedition use explains the storage galleries and equipment left between voyages."},"sourceRefs":[{"sourceId":"P26-C-JARF","locator":"Intermittent harbours, galleries/boat storage and early Fourth Dynasty chronological summary"}]},{"featureId":"P26-CENTER-BAHRAIN","brief":"Qal’at al-Bahrain joined a Dilmun urban centre to Gulf exchange, with storage and commerce linking the island to wider maritime networks.","setting":"Stratified settlement beside Bahrain’s northern coast.","role":"A Dilmun trading-port and urban centre within Gulf exchange.","detailParagraphs":["UNESCO identifies the site as a trading port and Dilmun capital, with successive residential, commercial and public remains. Bahrain’s institutional chronology places the capital’s commercial high point at the opening of the second millennium BCE, connecting Mesopotamia with the Indus sphere.","The archaeological tell contains many later phases. The conspicuous Portuguese fort and later channel structures belong to other periods and are not models for an Early Dilmun waterfront."],"sourceIds":["P26-C-BAHRAIN","P26-C-BAHRAIN-TIME","P26-C-BAHRAIN-MET"],"chronologyNote":"The 2000–1800 BCE window describes a commercial high point. It does not date harbour construction, imply an unchanging waterfront or mark the port’s closure.","essentialCaution":"The 2000–1800 BCE window represents commercial context, not the port’s full lifespan.","relatedFeatureIds":[],"relatedPlaceIds":["PL932478"],"noticePolicy":{"brief":"","detail":"Early Dilmun commerce, later harbour structures and the Portuguese fort belong to different periods."},"sourceRefs":[{"sourceId":"P26-C-BAHRAIN","locator":"Description and Outstanding Universal Value: port, tell and successive phases"},{"sourceId":"P26-C-BAHRAIN-TIME","locator":"Early Dilmun 2000/1800 BCE entry: capital’s commercial high point and Mesopotamia/Indus context"}]}]};
/* Concise, source-preserving readings for the map. No history is inferred here. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;root.AncientWorldsMapNotes27=api})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const clean=value=>typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
const known=d=>!!d&&d.known===true&&Number.isInteger(d.startBce)&&Number.isInteger(d.endBce)&&d.startBce>=d.endBce&&d.endBce>0;
const includes=(d,y)=>known(d)&&Number.isFinite(y)&&y<=d.startBce&&y>=d.endBce;
const date=d=>known(d)?(d.startBce===d.endBce?d.startBce:d.startBce+'–'+d.endBce)+' BCE':clean(d?.label);
const unique=values=>[...new Set((values||[]).filter(Boolean))];
function portLookup(data={}){return new Map([...(data.ports||data.portNotes||[]),...(data.relatedMetalNotes||[])].map(p=>[p.featureId,p]))}
function relatedFeatures(placeId,features=[]){return features.filter(f=>(f.placeIds||[]).includes(placeId))}
function datedPlaceEvidence(place,features=[],additional=[]){return [...(place?.evidence||[]),...relatedFeatures(place?.id,features).flatMap(f=>f.evidence||[]),...additional].filter(e=>known(e.dates))}
function status(evidence,y,{physical=false,subject='activity'}={}){
 if(physical)return '';
 const dated=(evidence||[]).filter(e=>known(e.dates)),active=dated.filter(e=>includes(e.dates,y));
 if(active.length)return (active.every(e=>e.evidenceClass==='reign-context')?'Reign context for ':'At ')+y+' BCE · '+unique(active.map(e=>clean(e.label))).slice(0,2).join(' · ');
 if(dated.length)return 'Recorded '+subject+': '+unique(dated.map(e=>date(e.dates))).slice(0,3).join('; ')+'. The selected year falls outside these entered windows.';
 return 'Geographic reference · no dated local activity is assigned to '+y+' BCE.';
}
function feature(f,y,ports=new Map()){
 const note=ports.get(f.id),physical=['mountain','river'].includes(f.category);
 return {id:f.id,name:f.name,kind:'feature',kicker:physical?(f.category==='mountain'?'Mountain landscape':'River landscape'):(f.category==='port'?'Harbor & hinterland':'Production & exchange'),copy:clean(note?.brief)||clean(f.summary),companion:note?'':clean(f.significance),status:status(f.evidence,y,{physical,subject:'local evidence'}),notice:clean(note?.noticePolicy?.brief),sourceIds:unique([...(f.sourceIds||[]),...(note?.sourceIds||[])]),relatedFeatureIds:unique(note?.relatedFeatureIds),relatedPlaceIds:unique([...(note?.relatedPlaceIds||[]),...(f.placeIds||[])]),physical,refinement:note||null};
}
function place(p,y,{features=[],ports=new Map(),regionName='',additionalEvidence=[]}={}){
 const related=relatedFeatures(p.id,features),refined=related.find(f=>ports.has(f.id)),note=refined?ports.get(refined.id):null,evidence=datedPlaceEvidence(p,features,additionalEvidence),active=evidence.filter(e=>includes(e.dates,y)),reading=active.find(e=>clean(e.claim||e.note)),claim=clean(reading?.claim||reading?.note);
 return {id:p.id,name:p.name,kind:'place',kicker:regionName||'Place in the regional world',copy:clean(note?.brief)||claim||clean(p.description)||clean(p.note),companion:'',status:status(evidence,y,{subject:'local evidence and study references'}),notice:p.located===false?'Location or identification remains unresolved; this place is not plotted.':clean(note?.noticePolicy?.brief),sourceIds:unique([...(p.sourceIds||[]),...related.flatMap(f=>f.sourceIds||[]),...(note?.sourceIds||[]),...active.flatMap(e=>e.sourceIds||[])]),relatedFeatureIds:related.map(f=>f.id),relatedPlaceIds:unique(note?.relatedPlaceIds).filter(id=>id!==p.id)};
}
function person(p,y){
 const roles=[...(p.rolePhases||[]),...(p.regionalRoles||[])].filter(r=>includes(r.dates,y));
 return {id:p.id,name:p.name,kind:'person',kicker:clean(p.group)||'People & dynasties',copy:clean(p.role)||clean(p.note),companion:'',status:roles.length?'At '+y+' BCE · '+unique(roles.map(r=>r.label)).join(' · '):includes(p.dates,y)?date(p.dates):known(p.dates)?'Recorded range: '+date(p.dates)+'. The selected year falls outside it.':clean(p.dates?.label)||'No numerical reign or office interval is assigned.',notice:'',sourceIds:unique(p.sourceIds),relatedFeatureIds:[],relatedPlaceIds:[]};
}
function relationshipLinks(id,rows,personMap){const out=[];for(const r of rows||[]){if(r.decisionId||!Array.isArray(r.sourceIds)||!r.sourceIds.length||![r.fromId,r.toId].includes(id))continue;const otherId=r.fromId===id?r.toId:r.fromId,other=personMap.get(otherId);if(!other)continue;const label=r.type==='parent_child'?(r.fromId===id?'Child':'Parent'):r.type==='marriage'?'Marriage':r.type==='succession'?(r.fromId===id?'Successor':'Predecessor'):clean(r.label)||clean(r.type).replaceAll('_',' ');out.push({personId:otherId,label:label+' · '+other.name+(r.certainty&&r.certainty!=='attested'?' · '+r.certainty:''),relationshipId:r.id,type:r.type,sourceIds:[...r.sourceIds]})}return out}
function event(r,y,kind='event'){return {id:r.id,name:r.title,kind,kicker:kind==='trade'?'Exchange across regions':clean(r.kind)||'Historical event',copy:clean(r.description)||clean(r.goods),companion:clean(r.mechanism),status:known(r.dates)?date(r.dates)+(includes(r.dates,y)?' · includes '+y+' BCE':' · outside the selected year'):clean(r.dates?.label)||'Date remains unassigned.',notice:clean(r.caution),sourceIds:unique(r.sourceIds),relatedFeatureIds:[],relatedPlaceIds:[]}}
return Object.freeze({clean,known,includes,date,unique,portLookup,relatedFeatures,datedPlaceEvidence,status,feature,place,person,relationshipLinks,event});
});

/* One quiet reading over the map; full evidence remains an explicit next step. */
(function(){
'use strict';
if(window.mapNotes27||typeof AncientWorldsMapNotes27==='undefined')return;
const Core=AncientWorldsMapNotes27,stage=$('stage');if(!stage)return;
const data=typeof MAP_NOTES27_DATA==='undefined'?{}:MAP_NOTES27_DATA,features=window.physicalEconomy26?.data?.features||[],featureById=new Map(features.map(f=>[f.id,f])),ports=Core.portLookup(data);
const allPlaces=[...(D.places||[]),...(typeof INTERREGIONAL_PLACES==='undefined'?[]:INTERREGIONAL_PLACES)],placeById=new Map(allPlaces.map(p=>[p.id,p]));
const extraSources=new Map([...(window.physicalEconomy26?.data?.sources||[]),...(data.sources||[])].map(s=>[s.id,s]));
const legacy={place:typeof openPlace==='function'?openPlace:null,person:typeof openPerson==='function'?openPerson:null,event:typeof openEvent==='function'?openEvent:null,trade:typeof openTrade==='function'?openTrade:null};
let selectedNote=null,openState=false,disposed=false,previousFocus=null,bypass=0,positionFrame=0,reserved=null,lastYear=year,browseState={query:'',category:'',placeId:''};
const style=el('style');style.id='mapNotes27Style';style.textContent=`
.mn27{position:absolute;right:14px;top:var(--mn27-top,115px);width:min(380px,calc(100% - 28px));max-height:var(--mn27-height,440px);z-index:12;display:flex;flex-direction:column;color:#e8e2d0;background:linear-gradient(145deg,#233a35f7,#132a30fa);border:1px solid #81917b;border-top-color:#c6b78a;border-radius:10px;box-shadow:0 12px 40px #0005;overflow:hidden;animation:mn27-enter .16s ease-out;scrollbar-gutter:stable;isolation:isolate}
.mn27 header{display:block;min-height:0;height:auto;padding:18px 20px 0;background:none;border:0;flex:none}.mn27 .mn27-kicker{font:10px/1.5 system-ui;letter-spacing:.12em;text-transform:uppercase;color:#b4c8b5;padding-right:24px}.mn27 h2{font:27px/1.17 Georgia,serif;color:#f0e1bc;letter-spacing:0;margin:8px 18px 4px 0;overflow-wrap:anywhere}.mn27 h2:focus{outline:none}.mn27-close{position:absolute;right:10px;top:10px;background:transparent!important;border-color:transparent!important;font-size:20px;padding:2px 7px}.mn27-body{padding:0 20px 18px;overflow:auto;overscroll-behavior:contain;min-height:0}.mn27 p{font-size:13px;line-height:1.7;margin:12px 0;overflow-wrap:anywhere}.mn27 .mn27-year{font:11px/1.5 system-ui;color:#c0d0c0;margin:9px 0 12px}.mn27 .mn27-status{font-size:11px;line-height:1.6;color:#d9c99e}.mn27 .mn27-caution{font-size:11px;color:#d6cdad;border-left:1px solid #ad9b70;padding-left:10px}.mn27 .mn27-companion{font-size:12px;color:#b8cbbc}.mn27-actions{display:flex;gap:7px 12px;flex-wrap:wrap;border-top:1px solid #64786b7a;margin-top:15px;padding-top:13px;align-items:center}.mn27-actions button{font-size:12px;padding:7px 10px}.mn27-primary{background:#344b3b;border-color:#afa77d;color:#f1e1b6}.mn27-related{border-top:1px solid #64786b7a;margin-top:15px;padding-top:11px}.mn27-related h3{font:10px/1.5 system-ui;letter-spacing:.08em;text-transform:uppercase;color:#b7cbbb;margin:0 0 6px}.mn27-links{display:flex;gap:2px 9px;flex-wrap:wrap}.mn27-link{font-size:12px;text-align:left;padding:4px 0;border:0;border-radius:0;color:#c4dbcf;background:transparent}.mn27-link:hover,.mn27-link:focus-visible{color:#f0dfb1;background:none;text-decoration:underline}.mn27-region{font-size:11px!important;color:#bacbbd}.mn27-filters{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}.mn27-filters button{font-size:11px;padding:5px 8px}.mn27-filters button[aria-pressed=true]{border-color:#c3b482;background:#375044}.mn27-search{width:100%;font-size:12px;margin:3px 0 6px}.mn27-list{margin:0;padding:0;list-style:none}.mn27-list>li+li{border-top:1px solid #4d6a5c7a}.mn27-result{display:block;width:100%;text-align:left;border:0;border-radius:0;background:none;padding:12px 0}.mn27-result strong{display:block;font:18px/1.35 Georgia,serif;color:#eedfbb}.mn27-result span{display:block;font-size:11px;color:#bbcebf;line-height:1.6;margin-top:4px}.mn27-result:hover,.mn27-result:focus-visible{background:#a8bc9710}.mn27-count{font-size:10px!important;color:#adbfaf;margin:8px 0}.mn27-back{display:block;font-size:12px;margin:10px 0 15px;padding:6px 0;background:none;border:0;color:#c5d4bc}.mn27-details{margin-top:18px;padding-top:15px;border-top:1px solid #64786b7a}.mn27-details p{line-height:1.8}.mn27-details h3{font-size:24px}.mn27-refined{color:#e1deca}.mn27-refined p{font-size:13px;line-height:1.8}.mn27-full .pe26-grid{display:block}.mn27-full .pe26-card{border:0;border-radius:0;border-bottom:1px solid #6c837266;background:none;padding:22px 0;margin:0}.mn27-full .pe26-card[data-selected=true]{border-left:2px solid #c6b783;padding-left:17px}.mn27-full .pe26-hero{border:0;background:none;padding:8px 0;margin:10px 0}.mn27-full .pe26-options{border:0;border-top:1px solid #607d6666;border-bottom:1px solid #607d6666;border-radius:0;background:none;padding:12px 0}.mn27-full .pe26-context{border:0;border-radius:0;background:none;border-bottom:1px solid #607d6666;padding:8px 0}.mn27-full .note{background:transparent;border-left-width:1px}.mn27-full .source{background:transparent}.mn27-full .pe26-activity{border-top-color:#4b655855}.mn27-full .pe26-card details{border-top-color:#4b655855}.mn27-full .pe26-source{border:0;padding-left:0}.mn27-full .pe26-actions{gap:4px 12px}.mn27-full .pe26-actions button{background:transparent;border-width:0;border-bottom:1px solid #80957a;border-radius:0;padding:4px 0}.mn27-full .aw-con-card{background:none;border:0;border-bottom:1px solid #64786b7a;border-radius:0;padding:18px 0}.mn27-full .aw-con-hero{background:none;border:0;padding:8px 0}.mn27 .hidden{display:none!important}
@keyframes mn27-enter{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}
@media(max-width:760px){.stage.mn27-open .maptools{flex-wrap:nowrap;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:thin;padding-bottom:5px;align-items:center}.stage.mn27-open .maptools>*{flex:0 0 auto;white-space:nowrap}.mn27{position:fixed;left:12px;right:12px;top:auto;bottom:var(--mn27-bottom,145px);width:auto;max-height:min(36vh,270px);border-radius:10px}.mn27 header{padding:14px 17px 0}.mn27-body{padding:0 17px 14px}.mn27 h2{font-size:24px}.mn27 p{font-size:12px;line-height:1.65}.mn27 .mn27-companion{display:none}.mn27-related{margin-top:12px;padding-top:8px}}
@media(prefers-reduced-motion:reduce){.mn27{animation:none;transition:none}.mn27 *{scroll-behavior:auto}}
.reduced .mn27{animation:none;transition:none}`;document.head.append(style);
const panel=el('section','mn27 hidden');panel.id='mapNotes27';panel.setAttribute('role','region');panel.setAttribute('aria-labelledby','mapNotes27Title');stage.append(panel);
const head=el('header'),kicker=el('div','mn27-kicker'),title=el('h2');title.id='mapNotes27Title';title.tabIndex=-1;const dismiss=btn(head,'×',()=>close(),'mn27-close');dismiss.setAttribute('aria-label','Close map overview');head.append(kicker,title);const body=el('div','mn27-body');panel.append(head,body);
function paragraph(parent,value,cls=''){const text=Core.clean(value);if(text)parent.append(el('p',cls,text))}
function closeDetails(){if(!$('modalShade')?.classList.contains('hidden')){if(window.evidenceDialogGuard?.close)window.evidenceDialogGuard.close();else $('modalShade').classList.add('hidden')}if($('drawer'))$('drawer').classList.add('hidden');if(typeof drawerRecord!=='undefined')drawerRecord=null}
function paint(){if(typeof invalidate==='function')invalidate()}
function position(){positionFrame=0;if(disposed||!openState){reserved=null;return}const r=stage.getBoundingClientRect(),t=stage.querySelector('.maptools')?.getBoundingClientRect(),footer=document.querySelector('.timeline')?.getBoundingClientRect(),top=Math.max(15,(t?.bottom||r.top+95)-r.top+12);const height=Math.max(130,r.height-top-14);const bottom=Math.max(12,window.innerHeight-(footer?.top||r.bottom)+8);panel.style.setProperty('--mn27-top',Math.round(top)+'px');panel.style.setProperty('--mn27-height',Math.round(height)+'px');panel.style.setProperty('--mn27-bottom',Math.round(bottom)+'px');const box=panel.getBoundingClientRect(),next={x:box.left-r.left-7,y:box.top-r.top-7,w:box.width+14,h:box.height+14};if(!reserved||Object.keys(next).some(k=>Math.abs(next[k]-reserved[k])>.5)){reserved=next;paint()}}
function schedulePosition(){if(!positionFrame&&!disposed)positionFrame=requestAnimationFrame(position)}
function focusTarget(node){if(!node?.isConnected||node===document.body||node===document.documentElement||panel.contains(node))return false;for(let at=node;at;at=at.parentElement||at.parentNode)if(at.hidden||at.classList?.contains('hidden')||at.getAttribute?.('aria-hidden')==='true')return false;return true}
function close({restoreFocus=true}={}){if(!openState)return;const ownedFocus=panel.contains(document.activeElement);openState=false;panel.classList.add('hidden');stage.classList.remove('mn27-open');reserved=null;paint();if(restoreFocus&&ownedFocus){const target=focusTarget(previousFocus)?previousFocus:$('map');target?.focus?.({preventScroll:true})}}
function reveal({focus=true}={}){if(disposed)return panel;window.worldController?.pauseJourney?.();if(!openState){const active=document.activeElement;if(!active?.classList?.contains('mn27-back')&&focusTarget(active))previousFocus=active}closeDetails();if(typeof mode==='function'&&typeof full!=='undefined'&&full)mode(false);openState=true;stage.classList.add('mn27-open');panel.classList.remove('hidden');schedulePosition();if(focus)title.focus({preventScroll:true});return panel}
function fullCall(fn){bypass++;try{return fn()}finally{bypass--}}
function getRecord(kind,id){if(kind==='feature')return featureById.get(id);if(kind==='place')return placeById.get(id)||window.laterWorld28?.getPlace(id);if(kind==='person')return people.get(id);if(kind==='event')return D.events.find(e=>e.id===id);if(kind==='trade')return D.trade.find(e=>e.id===id);if(kind==='connection')return window.worldController?.engine?.interactions?.getRecord(id);return null}
function additionalPlaceEvidence(id){const rows=[...(window.laterWorld28?.placeEvidence(id)||[])];if(typeof TIMELINE_CITY_PHASES!=='undefined')for(const phase of TIMELINE_CITY_PHASES.phases||[])if(phase.placeId===id)rows.push({label:phase.label,dates:phase.dates,note:phase.claim,sourceIds:phase.sourceIds});if(typeof LIVING_DATA!=='undefined')for(const study of LIVING_DATA.scenes||[])if(study.placeId===id&&Number.isInteger(study.referenceYearBce))rows.push({label:'Interpreted landscape study · '+study.name,dates:{known:true,startBce:study.referenceYearBce,endBce:study.referenceYearBce},note:study.dateBasis,sourceIds:study.sourceIds});if(typeof TIMELINE_HUB_PILOT!=='undefined')for(const claim of TIMELINE_HUB_PILOT.claims||[])if(claim.id==='UGARIT-PILOT-PORT'&&claim.placeId===id)rows.push({label:'Ugarit city dossier / Mahadu growth horizon · original Ugarit locator',dates:claim.date,note:claim.claim,sourceIds:(claim.sourceRefs||[]).map(r=>r.sourceId)});return rows}
function overview(record){const {kind,id}=record,r=getRecord(kind,id);if(kind==='feature'&&r)return Core.feature(r,year,ports);if(kind==='place'&&r)return Core.place(r,year,{features,ports,regionName:regions.get(r.region)?.name,additionalEvidence:additionalPlaceEvidence(r.id)});if(kind==='person'&&r)return Core.person(r,year);if(['event','trade'].includes(kind)&&r)return Core.event(r,year,kind);
 const world=window.worldController?.model;if(kind==='city'){const c=world?.cities.find(c=>c.id===id);if(!c)return null;const place=placeById.get(c.placeId)||window.laterWorld28?.getPlace(c.placeId);const info=place?Core.place(place,year,{features,ports,regionName:regions.get(c.regionId)?.name,additionalEvidence:additionalPlaceEvidence(place.id)}):{name:c.name,copy:'',sourceIds:[],relatedFeatureIds:[],relatedPlaceIds:[]};return {...info,kind,id,name:c.name,kicker:({production:'Production & exchange',port:'Harbor & hinterland','sacred-landscape':'Sacred landscape','royal-center':'Royal centre & local landscape'}[c.kind]||'City & local landscape'),copy:info.copy||Core.clean(c.evidence[0]?.note),status:Core.status(c.evidence,year),city:c}}
 if(kind==='context'){const c=world?.contexts.find(c=>c.id===id);if(!c)return null;return {kind,id,name:regions.get(c.regionId)?.name||c.label,kicker:'Regional histories · '+year+' BCE',copy:Core.clean(c.periods?.[0]?.label||c.label),companion:Core.clean(c.periods?.[0]?.note),status:'Regional context · local evidence is shown separately',sourceIds:Core.unique(c.periods.flatMap(p=>p.sourceIds||[])),relatedFeatureIds:features.filter(f=>f.regionIds.includes(c.regionId)).slice(0,3).map(f=>f.id),relatedPlaceIds:[],context:c}}
 if(kind==='ecology'){const e=world?.ecology.find(e=>e.id===id);if(!e)return null;const profile=typeof ECOLOGY_DATA==='undefined'?null:ECOLOGY_DATA.profiles.find(p=>p.id===e.profileId);return {kind,id,name:profile?.name||e.label,kicker:'Water, vegetation & landscape',copy:Core.clean(e.evidence?.note)||Core.clean(profile?.vegetation)||Core.clean(e.label),companion:profile?.hydrology?'General setting · '+Core.clean(profile.hydrology):'',status:e.evidence?'Ecology research at '+year+' BCE':'General landscape setting · '+year+' BCE reading point',sourceIds:profile?.sourceId?[profile.sourceId]:[],relatedFeatureIds:features.filter(f=>f.regionIds.some(id=>(e.evidence?.regionIds||[]).includes(id))).slice(0,3).map(f=>f.id),relatedPlaceIds:[],ecology:e}}
 if(kind==='connection'&&r)return {kind,id,name:r.title,kicker:'Relations across places',copy:Core.clean(r.claim||r.description),companion:'',status:Core.known(r.dates)?Core.date(r.dates)+(Core.includes(r.dates,year)?' · includes '+year+' BCE':' · outside the selected year'):'Relative or undated relation',notice:Core.clean(r.limits),sourceIds:r.sourceIds||[],relatedFeatureIds:[],relatedPlaceIds:[],connection:r};
 if(kind==='worldConnection'){const c=world?.connections.find(c=>c.id===id);if(!c)return null;return {kind,id,name:c.record?.title||c.label,kicker:'Exchange & connections',copy:Core.clean(c.record?.goods||c.record?.claim||c.label),companion:Core.clean(c.record?.mechanism),status:Core.date(c.dates),notice:'This is a schematic relationship, not a surveyed road.',sourceIds:c.sourceIds||[],relatedFeatureIds:[],relatedPlaceIds:c.points.map(p=>p.placeId).filter(Boolean),worldConnection:c}}
 return null;
}
function addLinks(parent,heading,items){if(!items.length)return;const section=el('section','mn27-related');section.append(el('h3','',heading));const links=el('div','mn27-links');for(const item of items)btn(links,item.label,item.action,'mn27-link');section.append(links);parent.append(section)}
function related(info){const items=[],seen=new Set();function add(id,label,action){if(id===info.id||seen.has(id))return;seen.add(id);items.push({label,action})}for(const id of info.relatedFeatureIds||[]){const f=featureById.get(id);if(f)add(id,f.name,()=>openFeature(id))}for(const id of info.relatedPlaceIds||[]){const p=placeById.get(id);if(p)add(id,p.name,()=>show({kind:'place',id}))}return items.slice(0,5)}
function locate(info){if(info.kind==='feature'){window.physicalEconomy26?.select(info.id);return}const p=info.kind==='place'?getRecord('place',info.id):info.city?getRecord('place',info.city.placeId):null;if(p?.located&&Number.isFinite(p.lon)&&Number.isFinite(p.lat)){if(window.worldController?.enabled===false)window.worldController.setEnabled(true);selectedPlace=p.id;window.mapView?.set({lon:p.lon,lat:p.lat,span:Math.min(20,typeof current==='undefined'?20:current.span)});paint();return}if(info.kind==='context'){const anchor=(typeof WORLD_LINKS==='undefined'?[]:WORLD_LINKS.regionalLabelAnchors||[]).find(a=>a.regionId===info.id);if(anchor)window.mapView?.set({lon:anchor.lon,lat:anchor.lat,span:25})}}
function renderNote({focus=false,resetScroll=false}={}){const previousScroll=body.scrollTop;if(!selectedNote)return;const info=overview(selectedNote);if(!info){close({restoreFocus:false});return}kicker.textContent=info.kicker;title.textContent=info.name;body.replaceChildren();paragraph(body,'Atlas · '+year+' BCE','mn27-year');paragraph(body,info.copy);if(info.companion&&info.companion!==info.copy)paragraph(body,info.companion,'mn27-companion');paragraph(body,info.status,'mn27-status');paragraph(body,info.notice,'mn27-caution');
 const place=info.kind==='place'?getRecord('place',info.id):info.city?getRecord('place',info.city.placeId):null;if(place){const periods=D.periods.filter(p=>p.region===place.region&&Core.includes(p.dates,year));if(periods.length)paragraph(body,'Regional reading · '+Core.unique(periods.map(p=>p.label)).slice(0,2).join(' · '),'mn27-region')}
 addLinks(body,'Follow the landscape',related(info));if(info.kind==='person'&&typeof relations!=='undefined')addLinks(body,'Sourced relationships',Core.relationshipLinks(info.id,relations.get(info.id)||[],people).slice(0,3).map(r=>({label:r.label,action:()=>{const person=people.get(r.personId);if(typeof selectPerson==='function')selectPerson(person);else show({kind:'person',id:r.personId})}})));if(info.context?.people?.length)addLinks(body,'People in this regional reading',info.context.people.slice(0,3).map(p=>({label:p.label,action:()=>show({kind:'person',id:p.refId})})));
 if(place&&window.worldController?.engine?.interactions){const links=window.worldController.engine.interactions.filter({placeId:place.id,temporal:'active',year}).slice(0,2);addLinks(body,'Connections at this date',links.map(r=>({label:r.title,action:()=>show({kind:'connection',id:r.id})})))}
 const actions=el('div','mn27-actions');btn(actions,'Full evidence & sources →',()=>openFull(info.kind,info.id),'mn27-primary');if(info.kind==='feature'||place?.located)btn(actions,'Centre on map',()=>locate(info));if(info.kind==='person'&&window.timelineIntegrator?.open){const person=people.get(info.id),regionId=(person?.region||'').split(' ').find(id=>regions.has(id));if(regionId)btn(actions,'Regional timeline',()=>{close({restoreFocus:false});window.timelineIntegrator.open({regionId,sector:'dynasties'})})}btn(actions,'Browse the landscape',()=>openGeography(),'mn27-link');body.append(actions);reveal({focus});body.scrollTop=resetScroll?0:previousScroll;}
function show(selection,{focus=true}={}){selectedNote=selection;renderNote({focus,resetScroll:true});return panel}
function openFeature(id,options={}){if(!featureById.has(id))return null;if(options.locate)window.physicalEconomy26?.select(id);else window.physicalEconomy26?.select(id,{locate:false});return show({kind:'feature',id},options)}
function openPlaceBrief(place,options={}){if(!place?.id)return null;placeById.set(place.id,place);selectedPlace=place.id;if(options.focus&&place.located)window.mapView?.set({lon:place.lon,lat:place.lat,span:20});paint();return show({kind:'place',id:place.id},{focus:options.focusPanel!==false})}
function sourceDetails(parent,ids){const list=Core.unique(ids);if(!list.length)return;const details=el('details');details.append(el('summary','','Sources & research notes'));for(const id of list){const s=extraSources.get(id)||sources.get(id);if(!s)continue;const row=el('section','mn27-details');const a=el('a','',s.title||id);if(/^https?:\/\//.test(s.url||'')){a.href=s.url;a.target='_blank';a.rel='noopener noreferrer'}row.append(a);paragraph(row,s.authority||s.publisher);paragraph(row,s.locator);paragraph(row,s.access);details.append(row)}parent.append(details)}
function addRefinement(parent,f){const note=ports.get(f.id);if(!note||parent.querySelector('[data-refinement-id="'+f.id+'"]'))return;const section=el('section','mn27-refined mn27-details');section.dataset.refinementId=f.id;section.append(el('h3','','Harbor, landscape & connections'));for(const text of note.detailParagraphs||[])paragraph(section,text);paragraph(section,note.chronologyNote,'pe26-date');const limits=el('details');limits.append(el('summary','','How to read this evidence'));paragraph(limits,note.essentialCaution);for(const ref of note.sourceRefs||[])paragraph(limits,ref.locator);section.append(limits);sourceDetails(section,note.sourceIds);parent.append(section)}
function addPlaceEvidence(box,id){
 const rows=window.laterWorld28?.placeEvidence(id)||[];if(!rows.length||box.querySelector('[data-later-world28]'))return;
 const section=el('section','mn27-details');section.dataset.laterWorld28=id;section.append(el('h3','','Local evidence through time'));
 for(const e of [...rows].sort((a,b)=>Number(Core.includes(b.dates,year))-Number(Core.includes(a.dates,year)))){const active=Core.includes(e.dates,year),row=active?el('section','mn27-details'):el('details','mn27-details');row.append(el(active?'h4':'summary','',e.label+' · '+Core.date(e.dates)+(active?' · includes '+year+' BCE':'')));paragraph(row,e.claim||e.note);paragraph(row,e.temporalMeaning||e.dates?.basis,'mn27-status');paragraph(row,e.limits,'mn27-caution');sourceDetails(row,e.sourceIds);section.append(row)}
 box.append(section);
}
function decorateFull(box,selection){if(!box)return;box.classList.add('mn27-full');const back=btn(box,'← Back to the map overview',()=>{closeDetails();if(selection?.kind==='ecology'){if(typeof ecologyTest!=='undefined'&&ecologyTest.close)ecologyTest.close();else $('ecologyPanel')?.classList.add('hidden')}if(selection)show(selection)},'mn27-back');const heading=box.querySelector('h1,h2');if(heading)heading.after(back);else box.prepend(back);if(selection?.kind==='feature'){const f=featureById.get(selection.id);const card=box.querySelector('[data-feature-id="'+selection.id+'"]');if(card&&f)addRefinement(card,f)}else if(selection?.kind==='place'){for(const f of Core.relatedFeatures(selection.id,features))addRefinement(box,f);addPlaceEvidence(box,selection.id)}return box}
function openFull(kind,id){const selection=kind?{kind,id}:selectedNote;close({restoreFocus:false});if(!selection)return fullCall(()=>decorateFull(window.physicalEconomy26?.open({fullDetails:true}),null));const r=getRecord(selection.kind,selection.id);return fullCall(()=>{let result;if(selection.kind==='feature')result=window.physicalEconomy26?.open({featureId:selection.id,fullDetails:true});else if(legacy[selection.kind]&&r)result=legacy[selection.kind](r);else if(selection.kind==='city')result=window.worldController?.openCity(selection.id);else if(selection.kind==='context')result=window.worldController?.openContext(selection.id);else if(selection.kind==='ecology')result=window.worldController?.openEcology(selection.id);else if(selection.kind==='connection')result=window.interregionalPanel?.openRecord(selection.id);else if(selection.kind==='worldConnection')result=window.worldController?.openConnection(selection.id);const ecologyBox=$('ecologyPanel');const box=!$('modalShade')?.classList.contains('hidden')?$('modal'):!$('drawer')?.classList.contains('hidden')?$('drawer'):selection.kind==='ecology'&&ecologyBox&&!ecologyBox.classList.contains('hidden')?ecologyBox:null;decorateFull(box,selection);return result||box})}
function renderBrowse({focus=false,resetScroll=true}={}){const previousScroll=body.scrollTop;selectedNote=null;kicker.textContent='The connected landscape';title.textContent='Land, water & exchange';body.replaceChildren();paragraph(body,'Follow a mountain, river or harbor while keeping the regional world in view.','mn27-companion');const search=el('input','mn27-search');search.type='search';search.placeholder='Find a landscape, port or resource';search.value=browseState.query;search.setAttribute('aria-label','Find geography and resources');body.append(search);const filters=el('div','mn27-filters');for(const [id,label]of [['','All'],['port','Ports'],['river','Rivers'],['mountain','Mountains'],['metal','Metals']]){const b=btn(filters,label,()=>{browseState.category=id;renderBrowse()});b.setAttribute('aria-pressed',String(id===browseState.category))}body.append(filters);const count=el('p','mn27-count'),list=el('ul','mn27-list');body.append(count,list);
 function results(){const q=browseState.query.trim().toLowerCase(),rows=features.filter(f=>(!browseState.placeId||f.placeIds.includes(browseState.placeId))&&(!browseState.category||(AncientWorldsPhysicalEconomy26.availableCategories(f)||[]).includes(browseState.category))&&(!q||[f.name,f.summary,f.significance,...(f.aliases||[])].join(' ').toLowerCase().includes(q)));count.textContent=rows.length+' subjects · atlas '+year+' BCE';list.replaceChildren();for(const f of rows){const row=el('li'),button=btn(row,'',()=>openFeature(f.id),'mn27-result');button.append(el('strong','',f.name),el('span','',ports.get(f.id)?.setting||f.significance||f.summary));list.append(row)}if(!rows.length)paragraph(list,'No subjects match. Clear the search or choose another category.','mn27-count')}
 search.oninput=()=>{browseState.query=search.value;results()};results();const actions=el('div','mn27-actions');btn(actions,'Full catalogue & sources →',()=>{close({restoreFocus:false});const box=fullCall(()=>window.physicalEconomy26?.open({fullDetails:true,category:browseState.category,placeId:browseState.placeId}));decorateFull(box,null);for(const card of box?.querySelectorAll('[data-feature-id]')||[]){const f=featureById.get(card.dataset.featureId);if(f)addRefinement(card,f)}});if(browseState.placeId)btn(actions,'All places',()=>{browseState.placeId='';renderBrowse()});body.append(actions);reveal({focus});body.scrollTop=resetScroll?0:previousScroll;}
function openGeography(options={}){if(options.featureId)return openFeature(options.featureId);browseState={query:'',category:options.category||'',placeId:options.placeId||''};renderBrowse({focus:true});return panel}
function openHit(hit){if(bypass||disposed||!hit)return false;if(hit.type==='city'){show({kind:'city',id:hit.id});return true}if(hit.type==='context'){show({kind:'context',id:hit.id});return true}if(hit.type==='ecology'){show({kind:'ecology',id:hit.id});return true}if(hit.type==='connection'){const c=window.worldController?.model?.connections.find(c=>c.id===hit.id),ids=c?.interactionIds||[];if(ids.length===1)show({kind:'connection',id:ids[0]});else show({kind:'worldConnection',id:hit.id});return true}return false}
if(legacy.place){openPlace=function(place,focus=false,animate=true){if(bypass)return legacy.place.call(this,place,focus,animate);if(animate===false&&!$('drawer').classList.contains('hidden'))return decorateFull(legacy.place.call(this,place,focus,animate)||$('drawer'),{kind:'place',id:place.id});return openPlaceBrief(place,{focus})};if(typeof atlasTest==='object')atlasTest.openPlace=openPlace}
if(legacy.person){openPerson=function(person,animate=true){if(bypass)return legacy.person.call(this,person,animate);if(animate===false&&!$('drawer').classList.contains('hidden'))return decorateFull(legacy.person.call(this,person,animate)||$('drawer'),{kind:'person',id:person.id});return show({kind:'person',id:person.id})};if(typeof atlasTest==='object')atlasTest.openPerson=openPerson}
if(legacy.event){openEvent=function(record){return bypass?legacy.event.call(this,record):show({kind:'event',id:record.id})};if(typeof atlasTest==='object')atlasTest.openEvent=openEvent}
if(legacy.trade){openTrade=function(record){return bypass?legacy.trade.call(this,record):show({kind:'trade',id:record.id})};if(typeof atlasTest==='object')atlasTest.openTrade=openTrade}
const oldSetYear=setYear;setYear=function(...args){const result=oldSetYear.apply(this,args);if(year!==lastYear){lastYear=year;if(openState){if(selectedNote)renderNote();else renderBrowse({resetScroll:false})}}return result};if(typeof atlasTest==='object')atlasTest.setYear=setYear;
const oldRenderer=window.AncientWorldsWorldRenderer;const newRenderer=oldRenderer?Object.freeze({...oldRenderer,draw(ctx,options){return oldRenderer.draw(ctx,reserved&&openState?{...options,existingLabelBoxes:[...(options.existingLabelBoxes||[]),reserved]}:options)}}):null;if(newRenderer)window.AncientWorldsWorldRenderer=newRenderer;
function escape(event){if(event.key==='Escape'&&openState&&$('modalShade')?.classList.contains('hidden')){event.preventDefault();event.stopImmediatePropagation();close()}}document.addEventListener('keydown',escape,true);window.addEventListener('resize',schedulePosition);
const observer=typeof ResizeObserver==='function'?new ResizeObserver(schedulePosition):null;for(const node of [stage,stage.querySelector('.maptools'),panel,document.querySelector('.timeline')])if(node)observer?.observe(node);
window.mapNotes27={refineFeatureCard(box,id){const f=featureById.get(id);if(f&&box)addRefinement(box,f)},openGeography,openFeature,openPlace:openPlaceBrief,openHit,openFull,close,placeHasDatedEvidence:id=>Core.datedPlaceEvidence(placeById.get(id),features,additionalPlaceEvidence(id)).length>0,get state(){return {open:openState,selection:selectedNote?{...selectedNote}:null,year,sourceRefinements:ports.size,reserved:reserved?{...reserved}:null}},get data(){return data}};
window.addEventListener('pagehide',event=>{if(event?.persisted)return;disposed=true;stage.classList.remove('mn27-open');observer?.disconnect();document.removeEventListener('keydown',escape,true);window.removeEventListener('resize',schedulePosition);if(positionFrame)cancelAnimationFrame(positionFrame);if(window.AncientWorldsWorldRenderer===newRenderer)window.AncientWorldsWorldRenderer=oldRenderer});
})();

/* Additive typed place evidence. Coordinates never create occupation dates. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.AncientWorldsLaterWorld28=api})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const copy=v=>JSON.parse(JSON.stringify(v)),unique=v=>[...new Set((v||[]).filter(Boolean))];
const valid=d=>!!d&&d.known===true&&Number.isInteger(d.startBce)&&Number.isInteger(d.endBce)&&d.startBce>=d.endBce&&d.endBce>0;
const within=(d,y)=>valid(d)&&y<=d.startBce&&y>=d.endBce,playable=y=>Number.isInteger(y)&&y>=500&&y<=6000;
const point=p=>p?.located===true&&Number.isFinite(p.lon)&&Number.isFinite(p.lat)&&Math.abs(p.lon)<=180&&Math.abs(p.lat)<=90,text=v=>typeof v==='string'&&v.trim().length>0;
function freeze(v){if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v)}return v}
function normalizePlace(p){return {...copy(p),aliases:copy(p.aliases||[]),region:p.region||p.regionId,located:p.located===true,lon:p.located===true?p.lon:null,lat:p.located===true?p.lat:null,evidence:copy(p.evidence||[]),sourceIds:unique([...(p.sourceIds||[]),...(p.coordinateSourceIds||[])]),note:p.note||p.identityLimits||'',rawRecord:p.rawRecord||JSON.stringify(p),supplemental:true}}
function validate({atlas,data,physicalData={features:[],sources:[]},existingPlaces=[],existingSources=[]}){
 const errors=[],fail=s=>errors.push(s),regions=new Set((atlas?.regions||[]).map(r=>r.id)),placeIds=new Set([...(atlas?.places||[]),...existingPlaces].map(p=>p.id)),sourceIds=new Set([...(atlas?.sources||[]),...existingSources,...(physicalData.sources||[])].map(s=>s.id));
 if(!data||data.schemaVersion!==1||!['sources','places','cityPhases','interactions'].every(k=>Array.isArray(data[k])))return {valid:false,errors:['A version1 source/place/phase/interaction packet is required.']};
 if(data.sources.length>320||data.places.length>88||data.cityPhases.length>240||data.interactions.length>80)fail('Packet exceeds its reviewable record budget.');
 const newSources=new Set(),phaseIds=new Set();
 for(const s of data.sources){if(!text(s.id)||newSources.has(s.id)||!text(s.title)||!/^https?:\/\//.test(s.url||''))fail('Invalid or duplicate source.');newSources.add(s.id);sourceIds.add(s.id)}
 const refs=(ids,id)=>{if(!Array.isArray(ids)||!ids.length||ids.some(s=>!sourceIds.has(s)))fail(id+': unresolved sources.')};
 const dates=(d,id)=>{if(!valid(d)||!text(d.label)||!text(d.basis))fail(id+': an explicit qualified numerical evidence window is required.')};
 for(const p of data.places){if(!text(p.id)||placeIds.has(p.id)||!text(p.name)||!regions.has(p.region||p.regionId))fail('Place identity, name or region conflicts: '+p.id);placeIds.add(p.id);if(typeof p.located!=='boolean'||p.located&&!point(p)||!p.located&&(p.lon!=null||p.lat!=null))fail(p.id+': invalid or invented coordinates.');if(!text(p.coordinateSemantics)||!text(p.identityLimits||p.note))fail(p.id+': location/identity limits required.');refs(p.sourceIds,p.id);for(const e of p.evidence||[]){dates(e.dates,p.id);refs(e.sourceIds,p.id);if(!text(e.label)||!text(e.note||e.claim))fail(p.id+': evidence needs a claim.')}}
 for(const p of data.cityPhases){if(!text(p.id)||phaseIds.has(p.id)||!placeIds.has(p.placeId)||!text(p.label)||!text(p.claim)||!text(p.limits)||!text(p.evidenceClass)||!regions.has(p.regionId))fail('Phase identity, claim, class or geography incomplete: '+p.id);phaseIds.add(p.id);dates(p.dates,p.id);refs(p.sourceIds,p.id)}
 const relationIds=new Set();for(const r of data.interactions){if(!text(r.id)||relationIds.has(r.id)||!text(r.claim)||!text(r.evidenceClass))fail('Relation identity or claim incomplete: '+r.id);relationIds.add(r.id);refs(r.sourceIds,r.id);if(r.dates?.known)dates(r.dates,r.id);else if(r.dates?.known!==false||r.dates.startBce!=null||r.dates.endBce!=null)fail(r.id+': invalid unresolved dates.');for(const side of ['from','to'])if(r[side+'PlaceId']&&!placeIds.has(r[side+'PlaceId']))fail(r.id+': unresolved endpoint.');if((r.regionIds||[]).some(id=>!regions.has(id)))fail(r.id+': unresolved region.')}
 return {valid:!errors.length,errors};
}
function create(options){
 const {atlas,physicalData={features:[],sources:[]},existingPlaces=[],existingSources=[]}=options,result=validate(options);if(!result.valid)throw new TypeError(result.errors.join('\n'));
 const data=freeze(copy(options.data)),places=new Map([...atlas.places,...existingPlaces].map(p=>[p.id,freeze(copy(p))])),sources=new Map([...atlas.sources,...existingSources,...(physicalData.sources||[]),...data.sources].map(s=>[s.id,freeze(copy(s))])),addedPlaces=[];
 for(const raw of data.places){const p=freeze(normalizePlace(raw));places.set(p.id,p);addedPlaces.push(p)}
 const rows=[],phaseById=new Map(data.cityPhases.map(p=>[p.id,p]));
 for(const p of data.cityPhases)rows.push({id:'city-phase/'+p.id,phaseId:p.id,placeId:p.placeId,label:p.label,dates:p.dates,kind:p.contextOnly?(p.contextKind||'sacred-landscape'):p.kind||'city',contextOnly:p.contextOnly===true,status:p.dates.startBce===p.dates.endBce?'reference':'dated',evidenceClass:p.evidenceClass,note:p.claim,claim:p.claim,limits:p.limits,sourceIds:[...p.sourceIds],temporalMeaning:p.dates.basis,spatialMeaning:p.spatialMeaning||'Evidence at this qualified site locator; no territory or urban footprint is drawn.',origin:'later-world28'});
 for(const p of addedPlaces)for(const [i,e] of p.evidence.entries())rows.push({id:'added-place/'+p.id+'/'+i,placeId:p.id,label:e.label,dates:e.dates,kind:e.kind||'city',status:e.dates.startBce===e.dates.endBce?'reference':'window',evidenceClass:e.evidenceClass||'source-specific place evidence',note:e.note||e.claim,claim:e.note||e.claim,limits:e.limits||p.note,sourceIds:unique([...p.sourceIds,...e.sourceIds]),temporalMeaning:e.dates.basis,origin:'later-world28'});
 // Standalone harbor/production districts keep their editorial reference
 // identities and original coordinate limits; they never become city claims.
 for(const f of physicalData.features||[]){
  if(!['port','metal'].includes(f.category))continue;let ids=(f.placeIds||[]).filter(id=>places.has(id));
  if(!ids.length){const id='L28-FEATURE/'+f.id,p=freeze({id,name:f.name,aliases:[],region:f.regionIds[0],located:true,lon:f.location.lon,lat:f.location.lat,description:f.summary,note:f.limits,coordinateSemantics:f.location.basis,sourceIds:unique(f.sourceIds),evidence:[],supplemental:true,referenceFeatureId:f.id,referenceOnlyLocation:true,rawRecord:JSON.stringify(f)});if(!point(p))continue;places.set(id,p);addedPlaces.push(p);ids=[id]}
  for(const e of f.evidence||[]){if(!valid(e.dates))continue;const types=e.activityTypes||[],kind=types.includes('port')?'port':types.some(t=>['extraction','ore-processing','smelting','metalworking'].includes(t))?'production':null;if(!kind)continue;
   for(const placeId of ids)rows.push({id:'physical26/'+e.id,placeId,featureId:f.id,label:e.label,dates:copy(e.dates),kind,status:'window',activityTypes:[...types],evidenceClass:'source-specific '+(kind==='port'?'harbor':'production')+' evidence',note:e.claim,claim:e.claim,limits:[e.limits,f.limits].filter(Boolean).join(' '),sourceIds:unique([...(f.sourceIds||[]),...(e.sourceIds||[])]),temporalMeaning:e.dates.basis,spatialMeaning:f.location.basis,origin:'physical26'});
  }
 }
 const byPlace=new Map();for(const row of rows){if(!byPlace.has(row.placeId))byPlace.set(row.placeId,[]);if(!byPlace.get(row.placeId).some(e=>e.id===row.id))byPlace.get(row.placeId).push(freeze(row))}
 const changeYears=unique([...rows.map(e=>e.dates),...data.interactions.map(e=>e.dates)].filter(valid).flatMap(d=>[d.startBce,d.endBce,d.endBce-1])).filter(playable).sort((a,b)=>b-a),cache=new Map();
 function atYear(y){if(!playable(y))throw new RangeError('Use an integer atlas year between6000 and500BCE.');if(cache.has(y))return copy(cache.get(y));const active=[];for(const [id,evidence] of byPlace){const p=places.get(id),matching=evidence.filter(e=>within(e.dates,y));if(!point(p)||!matching.length)continue;const kinds=unique(matching.map(e=>e.kind)),kind=kinds.includes('port')?'port':kinds.includes('royal-center')?'royal-center':kinds.includes('city')?'city':kinds[0];active.push({id,placeId:id,lon:p.lon,lat:p.lat,name:p.name,label:p.name,phaseLabel:matching[0].label,kind,kinds,status:matching.some(e=>e.status==='dated')?'dated':'window',regionId:p.region,sourceIds:unique(matching.flatMap(e=>e.sourceIds)),evidence:matching,studyIds:[],supplemental:true,...(p.referenceFeatureId?{referenceFeatureId:p.referenceFeatureId}:{})})}const model=freeze({year:y,places:active});cache.set(y,model);if(cache.size>12)cache.delete(cache.keys().next().value);return copy(model)}
 function augment(base,y=base.year){const result=copy(base),joined=new Map((result.cities||[]).map(c=>[c.placeId,c]));for(const extra of atYear(y).places){const prior=joined.get(extra.placeId);if(!prior){joined.set(extra.placeId,extra);continue}const ids=new Set(prior.evidence.map(e=>e.id));prior.evidence.push(...extra.evidence.filter(e=>!ids.has(e.id)));prior.sourceIds=unique([...prior.sourceIds,...extra.sourceIds]);prior.kinds=unique([prior.kind,...(extra.kinds||[])]);if(extra.kind==='port')prior.kind='port';else if(extra.kind==='royal-center'&&prior.kind!=='port')prior.kind='royal-center';if(prior.status!=='dated'&&extra.status==='dated')prior.status='dated'}result.cities=[...joined.values()];result.counts={...result.counts,cities:joined.size,datedPlaces:joined.size,placeEvidence:result.cities.reduce((n,c)=>n+c.evidence.length,0),productionPlaces:result.cities.filter(c=>c.kind==='production'||c.kinds?.includes('production')).length};result.countLabel='dated places';result.countSemantics='Distinct located subjects with an entered dated claim or explicit study reference; not all ancient cities, total population, or continuous occupation.';return result}
 function placeEvidence(id,y){return copy(byPlace.get(id)||[]).map(e=>({...e,...(playable(y)?{active:within(e.dates,y)}:{})}))}
 function timelineEntries(){const entries=data.cityPhases.map(p=>({id:'city-phase/'+p.id,sector:'cities',kind:p.contextOnly?(p.contextCaption||'Sacred landscape context'):p.evidenceClass==='reign-context'?'Site-linked royal context':'Source-specific place evidence',phaseKind:p.contextOnly?(p.contextKind||'sacred-landscape'):p.kind||'city',contextOnly:p.contextOnly===true,label:p.label,detail:p.claim,note:p.limits,dateSemantics:p.dates.basis,evidenceClass:p.evidenceClass,refType:'city-phase',refId:p.id,placeId:p.placeId,regionIds:[p.regionId],ranges:[{...copy(p.dates),regionId:p.regionId,roleLabel:p.label,sourceIds:[...p.sourceIds]}],sourceIds:[...p.sourceIds],supplemental:true,territoryGeometry:false}));
  for(const p of data.places)entries.push({id:'added-place/'+p.id,sector:'cities',kind:'Additional place evidence',label:p.name,detail:p.description||p.coordinateSemantics,note:p.identityLimits||p.note,refType:'added-place',refId:p.id,placeId:p.id,regionIds:[p.regionId||p.region],ranges:(p.evidence||[]).map(e=>({...copy(e.dates),regionId:p.regionId||p.region,roleLabel:e.label,sourceIds:[...e.sourceIds]})),sourceIds:unique([...(p.sourceIds||[]),...(p.coordinateSourceIds||[]),...(p.evidence||[]).flatMap(e=>e.sourceIds)]),supplemental:true,territoryGeometry:false});
  for(const r of data.interactions)entries.push({id:'interregional/'+r.id,sector:['trade','diplomacy'].includes(r.type)?'cities':'kingdoms',kind:({trade:'Trade & material evidence',diplomacy:'Diplomacy & correspondence',alliance:'Alliance & treaty evidence',conflict:'Conflict & campaign evidence',administration:'Institutional connection'}[r.type]||'Interregional evidence'),label:r.title,detail:r.claim,note:r.limits,dateSemantics:r.dates?.basis,evidenceClass:r.evidenceClass,reviewStatus:r.status||'qualified',refType:'interregional',refId:r.id,regionIds:[...r.regionIds],ranges:[{...copy(r.dates),regionId:'',roleLabel:r.dates.label,sourceIds:[...r.sourceIds]}],sourceIds:[...r.sourceIds],supplemental:true,territoryGeometry:false});return entries;
 }
 function registerTimeline(index,sourceMap){if(!index||!Array.isArray(index.entries)||!Array.isArray(index.sourceIds)||!Array.isArray(index.regionIds)||!(sourceMap instanceof Map))throw new TypeError('A shared timeline/source register is required.');const entries=timelineEntries(),existing=new Map(index.entries.map(e=>[e.id,e]));if(entries.some(e=>e.regionIds.some(id=>!index.regionIds.includes(id))))throw new TypeError('Unresolved shared-timeline region; no additions registered.');for(const e of entries)if(existing.has(e.id)&&JSON.stringify(existing.get(e.id))!==JSON.stringify(e))throw new TypeError('Timeline entry identity conflict; no additions registered.');for(const s of [...(physicalData.sources||[]),...data.sources])if(sourceMap.has(s.id)&&JSON.stringify(sourceMap.get(s.id))!==JSON.stringify(s))throw new TypeError('Source identity conflict; no additions registered.');const additions=entries.filter(e=>!existing.has(e.id));index.entries.push(...copy(additions));for(const s of [...(physicalData.sources||[]),...data.sources]){if(!sourceMap.has(s.id))sourceMap.set(s.id,copy(s));if(!index.sourceIds.includes(s.id))index.sourceIds.push(s.id)}return additions.length}
 return Object.freeze({data,places,sources,phaseById,addedPlaces:freeze(copy(addedPlaces)),atYear,augment,placeEvidence,getPlace:id=>places.has(id)?copy(places.get(id)):null,timelineEntries,registerTimeline,changeYears:Object.freeze(changeYears),get cacheSize(){return cache.size}});
}
return Object.freeze({valid,within,playable,validate,create});
});

/* Reconnect later evidence to the retained world, shared timeline and brief. */
(function(){
'use strict';
if(window.laterWorld28||typeof LATER_WORLD28_DATA==='undefined'||typeof AncientWorldsLaterWorld28==='undefined'||!window.worldController?.engine)return;
const world=window.worldController,engine=world.engine,physicalData=window.physicalEconomy26?.data||(typeof PHYSICAL_ECONOMY26_DATA==='undefined'?{sources:[],features:[]}:PHYSICAL_ECONOMY26_DATA),sourceMap=typeof sources==='undefined'?engine.sources:sources;
const model=AncientWorldsLaterWorld28.create({atlas:D,data:LATER_WORLD28_DATA,physicalData,existingPlaces:[...engine.places.values()],existingSources:[...sourceMap.values()]});
// Old closures and panels retain the same interaction object. A new validated
// engine supplies its source-linked additive catalogue and methods.
let mergedInteractions=null;
if(engine.interactions&&typeof AncientWorldsInteractions!=='undefined'&&typeof INTERREGIONAL_DATA!=='undefined'){
 const merge=(left,right)=>{const out=new Map((left||[]).map(v=>[v.id,v]));for(const v of right||[]){if(out.has(v.id)&&JSON.stringify(out.get(v.id))!==JSON.stringify(v))throw new TypeError('Conflicting interaction identity: '+v.id);out.set(v.id,v)}return [...out.values()]};
 const interactionPlaces=(LATER_WORLD28_DATA.places||[]).map(p=>({...p,regionId:p.regionId||p.region,identityLimits:p.identityLimits||p.note,coordinateSourceIds:p.coordinateSourceIds||p.sourceIds}));
 mergedInteractions=AncientWorldsInteractions.create({atlas:D,data:{schemaVersion:1,sources:merge(INTERREGIONAL_DATA.sources,LATER_WORLD28_DATA.sources),places:merge(INTERREGIONAL_DATA.places,interactionPlaces),records:merge(INTERREGIONAL_DATA.records,LATER_WORLD28_DATA.interactions)},anchors:typeof WORLD_LINKS==='undefined'?[]:WORLD_LINKS.regionalLabelAnchors||[]});
}
const timelineCount=window.timelineIntegrator?.index?model.registerTimeline(window.timelineIntegrator.index,sourceMap):0;
for(const [id,p] of model.places)if(!engine.places.has(id))engine.places.set(id,p);
for(const [id,s] of model.sources)if(!engine.sources.has(id))engine.sources.set(id,s);
for(const [id,p] of model.phaseById)engine.phaseById.set(id,p);
if(mergedInteractions)Object.assign(engine.interactions,mergedInteractions);
const previousAtYear=engine.atYear;engine.atYear=function(y){return model.augment(previousAtYear.call(engine,y),y)};
engine.changeYears.splice(0,engine.changeYears.length,...[...new Set([...engine.changeYears,...model.changeYears])].sort((a,b)=>b-a));
if(typeof changes!=='undefined'&&Array.isArray(changes))changes.splice(0,changes.length,...[...new Set([...changes,...engine.changeYears])].sort((a,b)=>b-a));
const referenceNames=/^(Memphis|Thebes|Abydos|Tanis|Elephantine|Heliopolis|Pi-Ramesses|Avaris|Nineveh|Nimrud|Assur|Ashur|Babylon|Uruk|Ur|Susa|Byblos|Tyre|Sidon|Damascus|Jerusalem|Samaria|Hamath|Dor|Ashkelon)(?:\s|\/|$)/i;
const references=new Set([...(LATER_WORLD28_DATA.referencePlaceIds||[]),...[...engine.places.values()].filter(p=>p.located&&referenceNames.test(p.name)).map(p=>p.id)]);
function referenceVisible(p,options={}){const enabled=options.enabled??world.enabled,names=options.names??(typeof $==='function'?$('labels')?.checked:true),datedOnly=options.datedOnly??(typeof $==='function'?$('datedSites')?.checked:false),span=options.span??(typeof current==='undefined'?52:current.span);return enabled!==false&&names!==false&&!datedOnly&&Number.isFinite(span)&&span<=75&&references.has(p?.id)}
let featureYear=null,joinedFeatures=new Set();
function hasJoinedFeature(id,y=typeof year==='undefined'?null:year){if(world.enabled===false||world.layers?.cities===false||!AncientWorldsLaterWorld28.playable(y))return false;if(y!==featureYear){featureYear=y;joinedFeatures=new Set(model.atYear(y).places.flatMap(p=>p.evidence.map(e=>e.featureId).filter(Boolean)))}return joinedFeatures.has(id)}
const normalize=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function searchPlaces(query='',options={}){const words=normalize(query).trim().split(/\s+/).filter(Boolean),regionId=options.regionId||'',limit=Math.max(1,Math.min(88,Number.isInteger(options.limit)?options.limit:88));return model.data.places.map(p=>model.getPlace(p.id)).filter(p=>(!regionId||p.region===regionId)&&words.every(w=>normalize([p.id,p.name,...p.aliases,p.description||''].join(' ')).includes(w))).slice(0,limit).map(p=>({...p,evidence:model.placeEvidence(p.id)}))}
window.laterWorld28={placeEvidence:(id,y=typeof year==='undefined'?null:year)=>model.placeEvidence(id,y),getPlace:id=>model.getPlace(id),searchPlaces,referenceVisible,hasJoinedFeature,hasFeatureSignal:hasJoinedFeature,get state(){const y=typeof year==='undefined'?null:year;return {schemaVersion:1,edition:28,year:y,timelineEntries:timelineCount,newPhases:model.data.cityPhases.length,newPlaces:model.data.places.length,referencePlaces:references.size,cachedYears:model.cacheSize,counts:world.model?.counts||{},countSemantics:world.model?.countSemantics||''}},model};
world.refresh();
})();

/* Hide only an obsolete generic locator notice when local dated evidence exists. */
(function(){
'use strict';
if(window.lateCenturies29Dossier||!window.laterWorld28)return;
const drawer=typeof $==='function'?$('drawer'):null;if(!drawer)return;
const generic='Geographic locator only; occupancy not assigned. Site activity must be independently matched to dated historical evidence.';
function refresh(){
 if(typeof drawerRecord==='undefined'||drawerRecord?.kind!=='place'||typeof year==='undefined')return;
 const id=drawerRecord.data?.id;if(!id||!drawer.querySelector('[data-later-world28]')||!window.laterWorld28.placeEvidence(id,year).some(e=>e.active))return;
 for(const p of drawer.querySelectorAll('p'))if(p.textContent.trim()===generic)p.remove();
}
const observer=typeof MutationObserver==='function'?new MutationObserver(refresh):null;
observer?.observe(drawer,{childList:true,subtree:true});refresh();
window.lateCenturies29Dossier={refresh};
window.addEventListener('pagehide',event=>{if(!event?.persisted)observer?.disconnect()});
})();

/* A geographic locator is not evidence that a city existed at every atlas date. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.AncientWorldsDates30=api})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const known=d=>!!d&&d.known===true&&Number.isInteger(d.startBce)&&Number.isInteger(d.endBce)&&d.startBce>=d.endBce&&d.endBce>0;
const includes=(d,y)=>known(d)&&y<=d.startBce&&y>=d.endBce;
function qualify(model,reviews=[]){
 const corrections=new Map(reviews.flatMap(r=>(r.evidenceInterpretations||[]).map(e=>[r.placeId+'/'+e.evidenceId,e])));
 if(!corrections.size)return model;
 return {...model,cities:model.cities.map(c=>{let changed=false;const evidence=c.evidence.map(e=>{const row=corrections.get(c.placeId+'/'+e.id);if(!row)return e;changed=true;return {...e,label:row.label,note:row.claim,claim:row.claim,temporalMeaning:row.temporalMeaning}});return changed?{...c,evidence,phaseLabel:evidence[0]?.label||c.phaseLabel}:c})};
}
function create(model,year){
 if(!Number.isInteger(year)||year<500||year>6000)throw new RangeError('Use an atlas year from6000 to500 BCE.');
 const active = new Map();
 for (const location of model?.year === year ? model.cities : []) {
  const matching = (location.evidence || []).filter(e => includes(e.dates, year));
  if (!matching.length) continue;
  let caption = 'Dated local evidence';
  if (matching.every(e => e.contextOnly || e.evidenceClass === 'archaeological-context')) {
   caption = 'Archaeological context';
  } else if (matching.every(e => e.evidenceClass === 'modelled-window')) {
   caption = 'Modelled date range';
  } else if (matching.every(e => e.evidenceClass === 'sample-window')) {
   caption = 'Dated sample or deposit';
  }
  active.set(location.placeId, caption);
 }
 const has=id=>active.has(id);
 return Object.freeze({year,has,
  visible(p,{original=false,datedOnly=true}={}){return !!p?.located&&(original||!datedOnly||has(p.id))},
  label(p){return has(p.id)?p.name:'Ref · '+p.name},
  subtitle(p,region=''){return !p.located?'Unplotted / unresolved'+(region?' · '+region:''):(has(p.id)?active.get(p.id)+' · '+year+' BCE':'Geographic reference · no entered local evidence at '+year+' BCE')+(region?' · '+region:'')},
  get count(){return active.size}
 });
}
return Object.freeze({known,includes,create,qualify});
});

/* Date-qualified discovery and concise reviewed chronology beside the map. */
(function(){
'use strict';
if(window.research30Dates||typeof LATER_WORLD28_DATA==='undefined'||typeof AncientWorldsDates30==='undefined'||!window.worldController)return;
let lastModel=null,lastYear=null,snapshot=null;
function state(){const model=window.worldController.model;if(model!==lastModel||year!==lastYear){lastModel=model;lastYear=year;snapshot=AncientWorldsDates30.create(model,year)}return snapshot}
const reviews=new Map((LATER_WORLD28_DATA.chronologyReviews30||[]).map(r=>[r.placeId,r]));
const engine=window.worldController.engine,retainedAtYear=engine.atYear;engine.atYear=function(){return AncientWorldsDates30.qualify(retainedAtYear.apply(this,arguments),[...reviews.values()])};
// The derived timeline label is corrected while original place records remain inspectable.
for(const review of reviews.values())for(const row of review.evidenceInterpretations||[])for(const entry of window.timelineIntegrator?.index?.entries||[])if(entry.refType==='place'&&entry.refId===review.placeId){for(const range of entry.ranges||[])if(range.roleLabel===row.originalLabel){range.roleLabel=row.label;range.note=row.temporalMeaning}entry.sourceIds=[...new Set([...(entry.sourceIds||[]),...(review.sourceIds||[])])]}
window.worldController.refresh();
const allPlaces=new Map([...D.places,...window.worldController.engine.places.values()].map(p=>[p.id,p]));
const byName=new Map();for(const p of allPlaces.values()){if(byName.has(p.name)&&byName.get(p.name)?.id!==p.id)byName.set(p.name,null);else byName.set(p.name,p)}
function searchStatus(){if(tab!=='Places')return;const s=state();for(const button of $('results').querySelectorAll('button.result')){const p=byName.get(button.querySelector('strong')?.textContent),caption=button.querySelector('span');if(p&&caption)caption.textContent=s.subtitle(p,regions.get(p.region)?.name||'')}}
const retainedResults=renderResults;renderResults=function(){const result=retainedResults.apply(this,arguments);searchStatus();return result};
for(const [id,event]of [['search','input'],['region','change'],['allDates','change']])$(id)?.addEventListener(event,searchStatus);
const note=document.createElement('div');note.id='research30DateMode';note.className='small muted';note.style.marginTop='5px';$('stage').querySelector('.corner')?.append(note);
function modeNote(){const original=window.worldController.enabled===false,text=original?'Geographic reference view · markers do not establish occupation.':$('datedSites').checked?'Places follow entered local evidence at the selected date.':'○ Reference locations may belong to other dates; their labels begin “Ref”.';if(note.textContent!==text)note.textContent=text}
function reviewText(review){if(!review)return '';const part=(review.dateNotes||[]).find(r=>AncientWorldsDates30.includes(r.dates,year));return part?.text||review.summary}
function chronology(){
 const selected=window.mapNotes27?.state?.selection;const id=selected?.kind==='place'?selected.id:selected?.kind==='city'?window.worldController.model.cities.find(c=>c.id===selected.id)?.placeId:null;
 const panel=$('mapNotes27'),review=reviews.get(id);let row=panel?.querySelector('[data-research30-chronology]');
 if(!review||!panel||!window.mapNotes27?.state?.open){row?.remove();return}
 if(!row){row=document.createElement('p');row.dataset.research30Chronology='true';row.className='mn27-companion';const anchor=panel.querySelector('.mn27-year'),status=panel.querySelector('.mn27-status');if(anchor?.after)anchor.after(row);else(status?.parentElement||panel).append(row)}
 const text=reviewText(review);if(row.textContent!==text)row.textContent=text;
 if(review.evidenceInterpretations?.length){const status=panel.querySelector('.mn27-status'),text=(state().has(id)?'Dated local evidence at ':'Geographic reference at ')+year+' BCE · see the reviewed role chronology.';if(status&&status.textContent!==text)status.textContent=text}
}
function fullChronology(){
 const box=$('drawer'),id=typeof drawerRecord!=='undefined'&&drawerRecord?.kind==='place'?drawerRecord.data.id:null,review=reviews.get(id);let row=box?.querySelector('[data-research30-full]');
 if(!box||!review||box.classList.contains('hidden')){row?.remove();return}
 for(const correction of review.evidenceInterpretations||[])for(const p of box.querySelectorAll('p'))if(p.textContent.startsWith(correction.originalLabel+' · '))p.textContent=correction.label+p.textContent.slice(correction.originalLabel.length);
 if(row?.dataset.placeId===id){const p=row.querySelector('p'),text=reviewText(review);if(p&&p.textContent!==text)p.textContent=text;return}
 row?.remove();row=document.createElement('section');row.dataset.research30Full='true';row.dataset.placeId=id;row.className='mn27-details';const h=document.createElement('h3');h.textContent='Chronology review';const p=document.createElement('p');p.textContent=reviewText(review);row.append(h,p);
 for(const sourceId of review.sourceIds||[]){const source=window.worldController.engine.sources.get(sourceId);if(!source||!/^https?:\/\//.test(source.url||''))continue;const a=document.createElement('a');a.textContent=source.title;a.href=source.url;a.target='_blank';a.rel='noopener noreferrer';a.className='source';row.append(a)}
 const heading=box.querySelector('h1,h2');if(heading)heading.after(row);else box.append(row);
}
const retainedSetYear=setYear;setYear=function(){const result=retainedSetYear.apply(this,arguments);searchStatus();modeNote();chronology();fullChronology();return result};atlasTest.setYear=setYear;
const checkbox=$('datedSites');if(checkbox){checkbox.checked=true;checkbox.addEventListener('change',()=>{modeNote();invalidate()})}
const observer=new MutationObserver(()=>{chronology();fullChronology()});for(const id of ['mapNotes27','drawer'])if($(id))observer.observe($(id),{childList:true,subtree:true});
window.research30Dates={state,syncMode:modeNote,review:id=>reviews.get(id)||null,refresh(){searchStatus();modeNote();chronology();fullChronology();invalidate()}};
searchStatus();modeNote();chronology();fullChronology();invalidate();
window.addEventListener('pagehide',event=>{if(!event?.persisted)observer.disconnect()});
})();

/* Keep the complete drawing chain; qualify only undated English locator labels. */
(function(){
'use strict';
if(typeof drawMap!=='function'||!window.research30Dates||window.research30DatesMap)return;
window.research30DatesMap=true;const retained=drawMap;
let priorModel=null,priorYear=null,referenceNames=new Set();
function references(){
 const model=window.worldController.model;
 if(model!==priorModel||year!==priorYear){
  priorModel=model;priorYear=year;const state=window.research30Dates.state(),groups=new Map();
  for(const p of window.worldController.engine.places.values()){if(!p.located)continue;if(!groups.has(p.name))groups.set(p.name,[]);groups.get(p.name).push(p.id)}
  referenceNames=new Set([...groups].filter(([,ids])=>ids.every(id=>!state.has(id))).map(([name])=>name));
 }
 return referenceNames;
}
drawMap=function(){
 window.research30Dates.syncMode();
 if(window.worldController?.enabled===false||$('datedSites').checked)return retained.apply(this,arguments);
 const names=references(),qualify=text=>typeof text==='string'&&names.has(text)?'Ref · '+text:text;
 const measure=ctx.measureText,fill=ctx.fillText;
 ctx.measureText=function(text,...args){return measure.call(this,qualify(text),...args)};
 ctx.fillText=function(text,...args){return fill.call(this,qualify(text),...args)};
 try{return retained.apply(this,arguments)}finally{ctx.measureText=measure;ctx.fillText=fill}
};
})();

/* Source-bound derived readings. Original records and date alternatives remain intact. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.AncientWorldsEvidence31=api})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const unique=a=>[...new Set((a||[]).filter(Boolean))],copy=v=>JSON.parse(JSON.stringify(v));
const known=d=>!!d&&d.known===true&&Number.isInteger(d.startBce)&&Number.isInteger(d.endBce)&&d.startBce>=d.endBce&&d.endBce>0;
const includes=(d,y)=>known(d)&&Number.isInteger(y)&&d.startBce>=y&&y>=d.endBce;
const datesEqual=(a,b)=>!!a&&!!b&&a.startBce===b.startBce&&a.endBce===b.endBce;
const reviewForPlace=(id,packet)=>(packet?.evidenceReviews31||[]).find(r=>r.placeId===id)||null;
function correctionFor(evidence,placeId,packet){
 const review=reviewForPlace(placeId,packet);if(!review)return null;
 const correction=(review.evidenceCorrections||[]).find(c=>(!evidence.id||evidence.id===c.evidenceId)&&((evidence.label===c.originalLabel&&datesEqual(evidence.dates,c.originalDates))||(evidence.label===c.label&&datesEqual(evidence.dates,c.dates||c.originalDates))));
 return correction?{review,correction}:null;
}
function qualifyEvidence(evidence,{placeId,year}={},packet){
 if(!evidence)return evidence;
 const match=correctionFor(evidence,placeId,packet);if(!match)return evidence;
 const {review,correction:c}=match,dates=c.dates||evidence.dates;
 if(Number.isInteger(year)&&known(dates)&&!includes(dates,year))return null;
 return {...evidence,label:c.label,dates:copy(dates),claim:c.claim,note:c.claim,limits:c.limits,temporalMeaning:c.temporalMeaning,dateMeaning:c.dateMeaning,sourceIds:unique([...(evidence.sourceIds||[]),...(c.sourceIds||[])]),reviewId31:review.id,...(review.dateAlternatives?{dateAlternatives31:copy(review.dateAlternatives)}:{})};
}
function qualify(model,packet){
 if(!model||!Array.isArray(model.cities))return model;
 const cities=[];
 for(const city of model.cities){
  const evidence=(city.evidence||[]).map(e=>qualifyEvidence(e,{placeId:city.placeId,year:model.year},packet)).filter(Boolean);
  if(!evidence.length)continue;
  const changed=evidence.length!==city.evidence.length||evidence.some((e,i)=>e!==city.evidence[i]);
  if(!changed){cities.push(city);continue}
  const kinds=unique(evidence.map(e=>e.kind||city.kind)),kind=kinds.includes('port')?'port':kinds.includes('royal-center')?'royal-center':kinds.includes('city')?'city':kinds[0]||city.kind;
  cities.push({...city,evidence,phaseLabel:evidence[0].label||city.phaseLabel,sourceIds:unique(evidence.flatMap(e=>e.sourceIds||[])),kind,kinds,status:evidence.some(e=>e.status==='dated')?'dated':evidence.some(e=>e.status==='window')?'window':city.status});
 }
 return {...model,cities,counts:{...model.counts,cities:cities.length,datedPlaces:cities.length,placeEvidence:cities.reduce((n,c)=>n+c.evidence.length,0),productionPlaces:cities.filter(c=>c.kind==='production'||c.kinds?.includes('production')).length},countLabel:'evidence locations',countSemantics:'Distinct located subjects with a matching source claim or explicit study reference; not a census of ancient cities, population, complete occupation or certainty.'};
}
function qualifyTimeline(entries,packet){
 return (entries||[]).map(entry=>{
  if(entry.refType==='regional-zone'){
   const reading=(packet?.regionalReadings31||[]).find(r=>r.zoneId===entry.refId);if(!reading)return entry;
   const correction=reading.derivedPhraseCorrection,fields={};
   if(correction)for(const key of ['detail','note','dateSemantics'])if(typeof entry[key]==='string'&&entry[key].includes(correction.from))fields[key]=entry[key].replace(correction.from,correction.to);
   return {...entry,...fields,sourceIds:unique([...(entry.sourceIds||[]),...(reading.sourceIds||[])]),sourceReading31:{id:reading.id,summary:reading.summary,detail:reading.detail,dateMeaning:reading.dateMeaning,sourceIds:[...reading.sourceIds],...(reading.documentaryWindow?{documentaryWindow:copy(reading.documentaryWindow)}:{})}};
  }
  const placeId=entry.refType==='place'?entry.refId:entry.placeId,review=reviewForPlace(placeId,packet);if(!review)return entry;
  const evidenceId=entry.refType==='place'?'place/'+placeId:entry.refType==='city-phase'?'city-phase/'+entry.refId:null;if(!evidenceId)return entry;
  let changed=false,sources=entry.sourceIds||[],phaseCorrection=null;
  const ranges=(entry.ranges||[]).map(range=>{
   const evidence={id:evidenceId,label:range.roleLabel||entry.label,dates:range,sourceIds:range.sourceIds||entry.sourceIds||[]},next=qualifyEvidence(evidence,{placeId},packet);if(next===evidence)return range;
   changed=true;sources=unique([...sources,...next.sourceIds]);phaseCorrection=next;
   return {...range,...next.dates,roleLabel:next.label,note:next.temporalMeaning,sourceIds:next.sourceIds,dateMeaning31:next.dateMeaning,reviewId31:next.reviewId31};
  });
  return changed?{...entry,ranges,sourceIds:sources,...(entry.refType==='city-phase'?{label:phaseCorrection.label,detail:phaseCorrection.claim,note:phaseCorrection.limits,dateSemantics:phaseCorrection.temporalMeaning}:{})}:entry;
 });
}
function changeYears(packet){return unique((packet?.evidenceReviews31||[]).flatMap(r=>(r.evidenceCorrections||[]).filter(c=>known(c.dates)).flatMap(c=>[c.dates.startBce,c.dates.endBce,c.dates.endBce-1]))).filter(y=>y>=500&&y<=3200).sort((a,b)=>b-a)}
function semantics(evidence,packet){
 const row=(packet?.evidenceSemantics31||[]).find(r=>r.evidenceId===evidence?.id),d=evidence?.dates;
 const dateLabel=known(d)?(d.label||((d.startBce===d.endBce?d.startBce:d.startBce+'–'+d.endBce)+' BCE')):'Date not assigned';
 if(row)return {...copy(row),dateLabel,certainty:null};
 const explicit=evidence?.evidenceClass;
 const fallback=explicit==='reign-context'?{caption:'Reign context',dateMeaning:'source-attributed-reign-context',continuity:'A source-indexed reign context does not establish continuous construction or officeholding.'}:explicit==='documentary-archive-window'?{caption:'Archive evidence window',dateMeaning:'documentary-archive-context',continuity:'The surviving archive is a sample, not an annual census or unchanged activity every year.'}:explicit==='event'?{caption:'Event date or date window',dateMeaning:'event-date-or-uncertainty-window',continuity:'A date window may express uncertainty about a discrete event, rather than its duration.'}:{caption:'Source evidence window',dateMeaning:'entered-source-window',continuity:'Matching this source window does not by itself establish a complete city lifespan or identical activity every year.'};
 return {...fallback,dateLabel,certainty:null};
}
return Object.freeze({known,includes,reviewForPlace,qualifyEvidence,qualify,qualifyTimeline,changeYears,semantics});
});

/* A continuous map-side reading, with source windows kept distinct from city lives. */
(function(){
'use strict';
if(window.evidence31?.state?.edition===31||typeof LATER_WORLD28_DATA==='undefined'||typeof AncientWorldsEvidence31==='undefined'||!window.worldController?.engine)return;
const Core=AncientWorldsEvidence31,packet=LATER_WORLD28_DATA,world=window.worldController,engine=world.engine;
const oldAtYear=engine.atYear;engine.atYear=function(){return Core.qualify(oldAtYear.apply(this,arguments),packet)};
const index=window.timelineIntegrator?.index;if(index?.entries){const entries=Core.qualifyTimeline(index.entries,packet);index.entries.splice(0,index.entries.length,...entries)}
const bounds=Core.changeYears(packet);for(const list of [engine.changeYears,typeof changes==='undefined'?null:changes])if(Array.isArray(list))list.splice(0,list.length,...[...new Set([...list,...bounds])].sort((a,b)=>b-a));
world.refresh();
const style=document.createElement('style');style.id='evidence31ReadingStyle';style.textContent=`
.mn27{background:linear-gradient(145deg,#243c37fa,#142c32fc);border-color:#81917c;box-shadow:0 14px 40px #06131555}
.mn27 .mn27-body>p{font-size:max(1rem,16px);line-height:1.72;margin:.8rem 0}
.mn27 .mn27-kicker{font-size:max(.75rem,12px);letter-spacing:.1em}.mn27 .mn27-year,.mn27 .mn27-status,.mn27 .mn27-companion,.mn27 .mn27-region,.mn27 .mn27-caution{font-size:max(.875rem,14px)!important;line-height:1.6}
.mn27 .mn27-body>.e31-type{font-size:max(.875rem,14px);line-height:1.55;color:#c7d4c1;margin:.25rem 0 .9rem;letter-spacing:.015em}
.mn27 .e31-reading{color:#c6d7c7;padding-top:.7rem;border-top:1px solid #71867555}.mn27 .mn27-actions button,.mn27 .mn27-link{font-size:max(.875rem,14px);min-height:36px}.mn27 .mn27-related h3{font-size:max(.75rem,12px)}
.e31-details{padding:1rem 0;border-top:1px solid #71867555}.e31-details h3{font-family:Georgia,serif;font-size:max(1.35rem,22px);line-height:1.3;color:#e6d8b3;margin:.25rem 0 .7rem}.e31-details p{font-size:max(1rem,16px);line-height:1.75;margin:.65rem 0}.e31-details .e31-source-context{font-size:max(.875rem,14px);color:#b8ccbd}.e31-details a{font-size:max(.875rem,14px);line-height:1.65;overflow-wrap:anywhere}
.e31-sources{margin:.8rem 0 1rem;border-top:1px solid #71867555;padding-top:.8rem}.e31-sources summary{font-size:max(.875rem,14px);line-height:1.6;color:#d7c79e;cursor:pointer}.e31-source-note{margin:.9rem 0}.e31-source-note a,.e31-source-note p{font-size:max(.875rem,14px)!important;line-height:1.65;overflow-wrap:anywhere}.e31-source-note p{color:#b8ccbd;margin:.3rem 0 .8rem}
.mn27>.e31-docked-actions{flex:0 0 auto;margin:0;padding:8px 16px;gap:6px 10px;background:#172e2bf5;border-top:1px solid #71867577}.mn27 .e31-browse{display:block;margin-top:10px}
@media(max-width:760px){.mn27 h2{font-size:max(1.5rem,24px)}.mn27 .mn27-body>p{font-size:max(1rem,16px)}.mn27 .mn27-body>.e31-type{font-size:max(.875rem,14px)}.mn27 .e31-reading{display:block}.mn27 .mn27-companion{display:block}}
@media(prefers-reduced-motion:reduce){.mn27{animation:none;transition:none}}
`;document.head.append(style);
const reviews=new Map((packet.evidenceReviews31||[]).map(r=>[r.placeId,r]));
const readings=packet.regionalReadings31||[];
const preferredBriefEvidence = new Set(packet.preferredBriefEvidence37 || []);
const text=(node,value)=>{if(node&&node.textContent!==value)node.textContent=value};
const active=(id)=>world.model?.year===year?(world.model.cities||[]).find(c=>c.placeId===id)?.evidence||[]:[];
const source=id=>engine.sources.get(id);
function noteAt(review){return(review?.dateNotes||[]).find(n=>Core.includes(n.dates,year))?.text||review?.summary||''}
function placeId(selection){return selection?.kind==='place'?selection.id:selection?.kind==='city'?world.model?.cities.find(c=>c.id===selection.id)?.placeId:null}
function zoneHorizon(reading){const zones=typeof REGIONAL_CONTEXT_DATA==='undefined'?[]:REGIONAL_CONTEXT_DATA.zones||[];return zones.find(z=>z.id===reading.zoneId)?.dates}
function contextualReadings(id,{all=false}={}){return readings.filter(r=>(r.placeIds||[]).includes(id)&&(all||Core.includes(zoneHorizon(r),year)&&(!Core.known(r.documentaryWindow)||year<=r.documentaryWindow.startBce)))}
const numericDate=d=>Core.known(d)?(d.startBce===d.endBce?d.startBce:d.startBce+'–'+d.endBce)+' BCE':'Date unassigned';
function readingCaption(r){return r.documentaryWindow?'Source account · composed '+numericDate(r.documentaryWindow)+' · ':r.dateMeaning==='relative-source-account'?'Relative source account · ':'Source reading · '}
function setOwnedLine(parent,selector,value,className,after){let row=parent.querySelector(selector);if(!value){row?.remove();return null}if(!row){row=document.createElement('p');row.dataset[selector.slice(6,-1).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]='true';row.className=className;if(after)after.after(row);else parent.append(row)}text(row,value);return row}
function dockActions(panel,body){const fresh=body.querySelector('.mn27-actions');if(!fresh||fresh.classList.contains('e31-docked-actions'))return;for(const old of panel.querySelectorAll('.e31-docked-actions'))old.remove();const browse=[...fresh.querySelectorAll('button')].find(b=>b.textContent==='Browse the landscape');if(browse){browse.classList.add('e31-browse');body.append(browse)}fresh.classList.add('e31-docked-actions');panel.append(fresh)}
function brief(){
 const panel=$('mapNotes27'),selection=window.mapNotes27?.state?.selection,id=placeId(selection);
 if(!panel)return;
 if(!id||!window.mapNotes27?.state?.open){for(const selector of ['[data-evidence31-type]','[data-evidence31-context]','.e31-docked-actions'])panel.querySelector(selector)?.remove();return}
 const rows=active(id),review=reviews.get(id),yearLine=panel.querySelector('.mn27-year'),body=panel.querySelector('.mn27-body')||panel;
 dockActions(panel,body);
 const preferred = rows.find(row => preferredBriefEvidence.has(row.id));
 const ordered = preferred ? [preferred, ...rows.filter(row => row !== preferred)] : rows;
 const captions=[...new Set(ordered.map(e=>Core.semantics(e,packet).caption).filter(Boolean))];
 const caption=rows.length?(captions.length?captions.slice(0,2).join(' · '):'Dated source evidence'):'Geographic reference · no matching entered local record';
 const type=setOwnedLine(body,'[data-evidence31-type]',caption,'e31-type',yearLine);
 const narrative=[...body.querySelectorAll('p')].find(p=>!p.className&&!p.dataset.evidence31Type&&!p.dataset.evidence31Context);
 if(review || preferred){
  const claim=ordered.find(e=>e.claim||e.note),copy=claim?(claim.claim||claim.note):noteAt(review);text(narrative,copy||review?.summary||'');
  const status=panel.querySelector('.mn27-status');text(status,rows.length?'Source evidence includes '+year+' BCE · '+[...new Set(ordered.map(e=>e.label))].slice(0,2).join(' · '):'No reviewed local window matches '+year+' BCE. This does not establish abandonment.');
 }
 const contextual=contextualReadings(id)[0],reviewNote=review?(rows.length?(rows.find(e=>e.reviewId31)?.limits||noteAt(review)):noteAt(review)):'';
 const semanticNote=ordered.map(e=>({e,meaning:Core.semantics(e,packet)})).find(row=>(packet.evidenceSemantics31||[]).some(s=>s.evidenceId===row.e.id))?.meaning.continuity||'';
 const companion=contextual?readingCaption(contextual)+contextual.summary:reviewNote&&reviewNote!==narrative?.textContent?reviewNote:semanticNote;
 setOwnedLine(body,'[data-evidence31-context]',companion,'e31-reading',narrative||type);
 for(const b of panel.querySelectorAll('button')){if(b.textContent==='Full evidence & sources →')text(b,'Full evidence & sources');if(b.textContent==='Full catalogue & sources →')text(b,'Full catalogue & sources')}
}
function links(parent,ids){for(const id of [...new Set(ids||[])]){const s=source(id);if(!s||!/^https?:\/\//.test(s.url||''))continue;const a=document.createElement('a');a.textContent=s.title||id;a.href=s.url;a.target='_blank';a.rel='noopener noreferrer';a.className='source';parent.append(a)}}
function section(parent,title,paragraphs,sourceIds){const row=document.createElement('section');row.className='e31-details';const h=document.createElement('h3');h.textContent=title;row.append(h);for(const value of paragraphs.filter(Boolean)){const p=document.createElement('p');p.textContent=value;row.append(p)}links(row,sourceIds);parent.append(row);return row}
function sourceNotes(parent,ids){const list=[...new Set(ids||[])].filter(id=>source(id));if(!list.length)return;const details=document.createElement('details');details.className='e31-sources';details.dataset.evidence31Sources='true';const summary=document.createElement('summary');summary.textContent='Sources & reading limits';details.append(summary);for(const id of list){const s=source(id),row=document.createElement('div');row.className='e31-source-note';links(row,[id]);if(s.access){const p=document.createElement('p');p.textContent=s.access;row.append(p)}details.append(row)}parent.append(details)}
let fullKey='';
function full(){
 const drawer=$('drawer'),record=typeof drawerRecord==='undefined'?null:drawerRecord;
 if(!drawer||record?.kind!=='place'||drawer.classList.contains('hidden')){fullKey='';drawer?.querySelector('[data-evidence31-full]')?.remove();return}
 const id=record.data.id,review=reviews.get(id),local=contextualReadings(id,{all:true}),semanticRows=active(id).filter(e=>(packet.evidenceSemantics31||[]).some(s=>s.evidenceId===e.id)).map(e=>Core.semantics(e,packet));
 for(const correction of review?.evidenceCorrections||[]){
  for(const p of drawer.querySelectorAll('p'))if(p.textContent.startsWith(correction.originalLabel+' · ')){
   const raw=(record.data.evidence||[]).find(e=>e.label===correction.originalLabel),qualified=raw?Core.qualifyEvidence({...raw,id:correction.evidenceId},{placeId:id},packet):null;
   if(qualified)text(p,qualified.label+' · '+(qualified.dates?.label||Core.semantics(qualified,packet).dateLabel||span(qualified.dates)));
  }
 }
 const key=id+'/'+year;let owned=drawer.querySelector('[data-evidence31-full]');if(key===fullKey&&owned)return;fullKey=key;owned?.remove();
 if(!review&&!local.length&&!semanticRows.length)return;
 owned=document.createElement('div');owned.dataset.evidence31Full='true';const heading=drawer.querySelector('h1,h2');if(heading)heading.after(owned);else drawer.append(owned);
 if(semanticRows.length)section(owned,'What this date represents',[...new Set(semanticRows.map(s=>s.caption+' · '+s.dateLabel+'. '+s.continuity))],[]);
 if(review)section(owned,'Reading this place through time',[noteAt(review),...(review.heldNotes||[])],[]);
 for(const r of local){const context=r.documentaryWindow?'Documentary witness · '+numericDate(r.documentaryWindow)+'. This dates the source, not the duration of political control.':r.dateMeaning==='relative-source-account'?'Relative source account · no new calendar window is assigned.':'';section(owned,'Connections & local government',[r.summary,r.detail,context],[])}
 sourceNotes(owned,[...semanticRows.flatMap(s=>s.sourceIds||[]),...(review?.sourceIds||[]),...local.flatMap(r=>r.sourceIds||[])]);
}
function regionalDetails(){
 const box=$('modal');if(!box||$('modalShade')?.classList.contains('hidden'))return;
 for(const card of box.querySelectorAll('.aw-zone-card')){
  const heading=card.querySelector('h3'),zones=typeof REGIONAL_CONTEXT_DATA==='undefined'?[]:REGIONAL_CONTEXT_DATA.zones||[],zone=zones.find(z=>z.label===heading?.textContent),reading=readings.find(r=>r.zoneId===zone?.id);if(!reading||card.querySelector('[data-evidence31-zone]'))continue;
  const row=section(card,'A closer source reading',[reading.summary,reading.detail,reading.documentaryWindow?'Composed '+numericDate(reading.documentaryWindow)+'. This dates the witness, not the duration of provincial or tributary government.':''],reading.sourceIds);row.dataset.evidence31Zone='true';
  for(const p of card.querySelectorAll('p'))if(p.textContent.includes('year 33 Mari submission'))text(p,p.textContent.replace('year 33 Mari submission','year 33 royal claim of authority over Mari'));
 }
}
let disposed=false;
function refresh(){if(disposed)return;brief();full();regionalDetails()}
const observer=typeof MutationObserver==='function'?new MutationObserver(refresh):null;for(const id of ['mapNotes27','drawer','modal'])if($(id))observer?.observe($(id),{childList:true,subtree:true});
const oldSetYear=setYear;setYear=function(){const result=oldSetYear.apply(this,arguments);refresh();return result};if(typeof atlasTest==='object')atlasTest.setYear=setYear;
window.evidence31={refresh,review:id=>reviews.get(id)||null,activeEvidence:active,contextualReadings,get state(){return {edition:31,year,reviews:reviews.size,sourceReadings:readings.length,sourceWindowMeaning:'Entered evidence, not total settlement or continuous occupation.'}}};
refresh();window.research30Dates?.refresh();invalidate();
window.addEventListener('pagehide',event=>{if(event?.persisted)return;disposed=true;observer?.disconnect()});
})();

/* Keep the shared map chain and read only reviewed, current-year evidence. */
(function(){
'use strict';
if(typeof drawMap!=='function'||window.evidence31Map)return;
const valid=d=>!!d&&d.known===true&&Number.isInteger(d.startBce)&&Number.isInteger(d.endBce)&&d.startBce>=d.endBce&&d.endBce>0;
const includes=d=>valid(d)&&year<=d.startBce&&year>=d.endBce;
function live(){const world=window.worldController;return world&&world.enabled!==false&&world.model?.year===year?world:null}
function date(place){
 const world=live();if(!world)return undefined;
 return !!place&&(world.model.cities||[]).some(c=>c.placeId===place.id&&(c.evidence||[]).some(e=>includes(e.dates)));
}
function inView(){
 const world=live();if(!world||world.layers?.cities===false||!(cw>0&&ch>0)||typeof project!=='function')return false;
 return (world.model.cities||[]).some(c=>{
  if(!Number.isFinite(c.lon)||!Number.isFinite(c.lat)||!(c.evidence||[]).some(e=>includes(e.dates)))return false;
  const p=project(c.lon,c.lat),x=Array.isArray(p)?p[0]:p?.x,y=Array.isArray(p)?p[1]:p?.y;
  return Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&y>=0&&x<=cw&&y<=ch;
 });
}
window.evidence31Date=date;window.evidence31InView=inView;
const retained=drawMap;
drawMap=function(){
 const result=retained.apply(this,arguments);
 if(window.worldController&&window.worldController.enabled!==false&&window.originalLanguages25?.enabled)window.ecologyTest?.drawLocators?.();
 return result;
};
window.evidence31Map=Object.freeze({date,inView});
})();

(()=>{const style=document.createElement('style');style.textContent="body.atlas39 .religion38,.religion38 {\n flex:none;padding:8px clamp(12px,2vw,28px) 10px;\n color:#e5ddc5;border-bottom:1px solid #75664a;\n background:linear-gradient(110deg,#203d38,#162e32 66%,#182e33);\n}\n.r38-tools,.r38-filters,.r40-browse,.r40-title,.r40-date-buttons,.r38-actions {\n display:flex;align-items:center;gap:8px;min-width:0;\n}\n.r40-title {flex-wrap:wrap;gap:2px 11px}\n.r40-title h2 {margin:0;font:24px/1.15 Georgia,serif;color:#f1dfb6;white-space:nowrap}\n.r38-date,.r40-count {font-size:11px;color:#d4caab;font-variant-numeric:tabular-nums;white-space:nowrap}\n.r38-filters {margin-left:auto}\n.r38-filters :is(input,select) {height:32px;min-width:0;padding:4px 7px;border-color:#557063;background:#142f31;color:#edf0e0;font-size:12px}\n.r38-filters input::placeholder {color:#b5c5b8}\n.r40-close {width:32px;flex:none;padding:4px;font-size:16px;min-height:32px}\n.r40-browse {margin-top:7px;justify-content:space-between}\n.r40-topics {display:flex;gap:3px;min-width:0;overflow-x:auto;scrollbar-width:thin;padding:2px}\n.r40-topics button {flex:none;padding:4px 8px;border:0;border-bottom:2px solid transparent;border-radius:2px;color:#d5ddce;background:transparent;font-size:11px;white-space:nowrap}\n.r40-topics button[aria-pressed=true] {border-bottom-color:#e2bf80;color:#f7e2b0;background:#6e67512c}\n.r40-date-buttons {gap:4px}\n.r40-date-buttons button {width:28px;height:28px;padding:0;font:20px/1 Georgia,serif}\n.r40-date-buttons button:disabled {opacity:.4;cursor:default}\n.r38-records {display:flex;align-items:stretch;gap:7px;overflow:auto;scrollbar-width:thin;scroll-snap-type:x proximity;padding:5px 2px;margin-inline:-2px}\nbody.atlas39 .r38-records {max-height:none}\n.r38-records .r38-entry {\n --card-accent:#bfab7d;\n flex:0 0 219px;scroll-snap-align:start;display:grid;grid-template-rows:auto 1fr auto;\n gap:4px;align-items:start;padding:8px 9px;\n text-align:left;border:1px solid #647466;border-left:2px solid var(--card-accent);\n background:linear-gradient(110deg,#253e3b,#1e3539);border-radius:5px;\n}\n.r38-entry[data-theme=\"Burials & remembrance\"] {--card-accent:#cead97}\n.r38-entry[data-theme=\"Texts & dedications\"] {--card-accent:#9fc0c9}\n.r38-entry[data-theme=\"Objects & symbols\"] {--card-accent:#a7c5a6}\n.r38-records .r38-entry:hover,.r38-entry[aria-current=true] {background:#355048;border-color:var(--card-accent)}\n.r40-kind {color:var(--card-accent);font-size:10px;line-height:1.3}\n.r38-entry strong {font:16px/1.2 Georgia,serif;color:#fbedd2}\n.r38-entry small {font-size:10px;line-height:1.35;color:#d2ddcf}\n.r38-entry:focus-visible,.r40-topics button:focus-visible {outline-offset:-1px}\n.r38-empty {margin:5px 0;color:#d6e1d4}\n.r40-reading {color:#e3e7d9}\n.aw-presentation16 .modal:has(.r40-reading) h2 {font-family:Georgia,serif;color:#f1deb5;line-height:1.15;margin-bottom:8px}\n.aw-presentation16 .modal .r40-context {color:#bacfbc;font-size:11px;letter-spacing:.045em;margin:0}\n.aw-presentation16 .modal .r40-date {color:#eccea0;margin:5px 0 12px;font-size:13px}\n.aw-presentation16 .modal .r40-claim {font:19px/1.52 Georgia,serif;color:#f5e8d0;margin:0 0 15px}\n.r38-actions {flex-wrap:wrap;margin:0 0 13px}\n.r38-actions button {font-size:11px;padding:7px}\n.r40-reading-section {padding:10px 0;border-top:1px solid #526458}\n.r40-reading-section h3,.r40-reading-section summary {margin:0;color:#e8cfa2;font:17px/1.35 Georgia,serif;cursor:inherit}\n.r40-reading-section summary {cursor:pointer}\n.r40-reading-section p {margin:6px 0 0;color:#cad8ca}\n.r40-source {padding:8px 1px;border-bottom:1px solid #344f48}\n.r40-source a {color:#a9d8d3;text-underline-offset:2px}\n.aw-presentation16 .r40-source p {font-size:11px;line-height:1.55}\n.r40-related {font-size:12px;margin-top:5px}\n@media (max-width:780px) {\n .r38-tools {display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px}\n .r38-filters {grid-row:2;grid-column:1/-1;margin:0;display:grid;grid-template-columns:1.3fr 1fr;gap:4px}\n .r38-filters input {grid-column:1/-1}\n .r40-close {grid-row:1;grid-column:2}\n .r40-title h2 {font-size:20px}\n .r40-count {display:none}\n .r38-records .r38-entry {flex-basis:174px;padding:6px 8px}\n .r38-entry strong {font-size:15px}\n}\n@media (max-width:780px) {\n body.atlas39 .religion38 {padding:5px 9px 6px}\n .r38-filters :is(input,select) {height:29px}\n .r40-browse {margin-top:3px}\n .r38-records .r38-entry {height:86px;grid-template-rows:13px minmax(0,1fr) 14px;gap:3px}\n .r40-kind,.r38-entry small {white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}\n .r38-entry strong {display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}\n}\n@media (max-width:360px) and (max-height:700px) {\n .r40-title h2 {font-size:18px}\n .r40-close {min-height:27px}\n .r38-filters :is(input,select) {height:26px}\n .r40-date-buttons button {height:25px}\n .r38-records {padding-block:3px}\n .r38-records .r38-entry {height:74px;gap:2px;padding-block:4px}\n}\n";document.head.append(style)})();
/* The religion catalogue shares the atlas date and links dated evidence to place notes. */
(() => {
'use strict';
if (typeof LATER_WORLD28_DATA === 'undefined' || !window.laterWorld28) return;
const records = LATER_WORLD28_DATA.religion38;
const byId = new Map(records.map(record => [record.id, record]));
const groups = [...new Set(records.map(record => record.group))].sort();
const themes = {
 'Burials & remembrance': ['CAT-E','JERICHO','MEHR','VARNA','STONE','LIANG','GIZA'],
 'Sacred places': ['GOBEKLI','ERIDU','ARSLAN','URUK','CARAL','GIRSU','KARNAK','ATEN','BARKAL','ZANBIL','CARAM','ARAD','BABYLON','OLYMPIA','DELPHI','CHAVIN'],
 'Texts & dedications': ['UR','BAAL','JERUSALEM','CYRUS','VEDA','AVESTA','LUMBINI','BISOTUN','JAIN'],
 'Objects & symbols': ['YIN']
};
const themeOf = record => record.theme || Object.keys(themes).find(theme => themes[theme].includes(record.id.slice(4)));
const normalized = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('ħ','h').replace(/[ʿ’‘']/g,'');
const matchesYear = (record, at) => record.dates.known && record.dates.startBce >= at && record.dates.endBce <= at;
const inAtlas = record => record.dates.known && record.dates.endBce <= 6000 && record.dates.startBce >= 500;
const bounds = record => [Math.min(6000,record.dates.startBce), Math.max(500,record.dates.endBce)];
const dateStops = rows => [...new Set(rows.filter(inAtlas).flatMap(bounds))].sort((a,b)=>b-a);
const launch = btn(document.querySelector('header .nav'), 'Religion & ritual', toggle);
launch.id = 'religionAtlasOpen';
launch.setAttribute('aria-expanded','false');
launch.setAttribute('aria-controls','religionAtlas38');
const bar = el('section','religion38 hidden');
bar.id = 'religionAtlas38';
bar.setAttribute('aria-labelledby','ritual40Heading');
const top = el('div','r38-tools');
const title = el('div','r40-title');
const heading = el('h2','','Religion & ritual');
heading.id = 'ritual40Heading';
const date = el('span','r38-date');
title.append(heading,date);
const filters = el('div','r38-filters');
const query = el('input');
query.type = 'search';
query.placeholder = 'Find a site, deity or practice';
query.setAttribute('aria-label','Search religious evidence');
query.addEventListener('input',()=>refresh(true));
function select(label, options) {
 const field = el('select');
 field.setAttribute('aria-label',label);
 for (const [value,text] of options) {
  const option = el('option','',text);
  option.value = value;
  field.append(option);
 }
 field.onchange = () => refresh(true);
 return field;
}
const group = select('Tradition or region',[['','All regions & traditions'],...groups.map(name=>[name,name])]);
const scope = select('Evidence dates',[['now','At this date'],['all','All dates'],['context','Undated & outside atlas']]);
filters.append(query,group,scope);
const close = btn(top,'×',toggle,'r40-close');
close.setAttribute('aria-label','Close religion bar');
top.prepend(title,filters);
const browse = el('div','r40-browse');
const topics = el('div','r40-topics');
topics.setAttribute('aria-label','Types of religious evidence');
let topic = '';
for (const name of ['',...Object.keys(themes)]) {
 const chip = btn(topics,name || 'All evidence',()=>{
  topic = name;
  for (const b of topics.children) b.setAttribute('aria-pressed',String(b===chip));
  refresh(true);
 });
 chip.setAttribute('aria-pressed',String(!name));
}
const dates = el('div','r40-date-buttons');
const count = el('span','r40-count');
count.setAttribute('aria-live','polite');
const previous = btn(dates,'‹',()=>step(true));
previous.setAttribute('aria-label','Earlier matching evidence');
previous.title = 'Earlier matching evidence';
const next = btn(dates,'›',()=>step(false));
next.setAttribute('aria-label','Later matching evidence');
next.title = 'Later matching evidence';
dates.prepend(count);
browse.append(topics,dates);
const list = el('div','r38-records');
list.setAttribute('aria-label','Religious evidence records');
bar.append(top,browse,list);
document.querySelector('body > header').after(bar);
let lastKey = '';
let stops = [];
let previewed = '';

function refresh(resetScroll = false) {
 if (bar.classList.contains('hidden')) return;
 const key = [year,group.value,scope.value,query.value,topic].join('|');
 if (lastKey === key) return;
 lastKey = key;
 date.textContent = year + ' BCE';
 const term = normalized(query.value.trim());
 const eligible = records.filter(record =>
  (!group.value || group.value === record.group) &&
  (!topic || topic === themeOf(record)) &&
  (!term || normalized([record.title,record.group,record.kind,record.claim].join(' ')).includes(term))
 );
 const visible = eligible.filter(record => scope.value === 'all' ||
  (scope.value === 'now' ? matchesYear(record,year) : !inAtlas(record))
 ).sort((a,b)=>(b.dates.startBce || 0)-(a.dates.startBce || 0) || a.title.localeCompare(b.title));
 stops = scope.value === 'context' ? [] : dateStops(eligible);
 previous.disabled = !stops.some(at=>at>year);
 next.disabled = !stops.some(at=>at<year);
 count.textContent = visible.length + (visible.length === 1 ? ' record' : ' records');
 const focused = document.activeElement?.dataset.religionRecord;
 const scroll = list.scrollLeft;
 list.replaceChildren();
 for (const record of visible) {
  const entry = btn(list,'',()=>openRecord(record.id),'r38-entry');
  entry.dataset.religionRecord = record.id;
  entry.dataset.theme = themeOf(record);
  entry.setAttribute('aria-current',String(previewed === record.id));
  entry.append(el('span','r40-kind',record.kind),el('strong','',record.title),el('small','',record.dates.label));
 }
 if (!visible.length) {
  list.append(el('p','r38-empty','No matching evidence for this selection.'));
  if (scope.value !== 'all') btn(list,'Browse all dates',()=>{scope.value='all';refresh(true)});
  else btn(list,'Clear filters',()=>{
   query.value='';group.value='';topics.firstElementChild.click();
  });
 }
 list.scrollLeft = resetScroll ? 0 : scroll;
 if (focused) (Array.from(list.children).find(card=>card.dataset.religionRecord === focused)||scope).focus({preventScroll:true});
}

function toggle() {
 const open = !bar.classList.toggle('hidden');
 launch.setAttribute('aria-expanded',String(open));
 launch.classList.toggle('active',open);
 if (open) {
  mode(false);
  lastKey = '';
  refresh();
  scope.focus();
 } else launch.focus();
 invalidate();
}

function step(older) {
 const at = older ? stops.filter(value=>value>year).at(-1) : stops.find(value=>value<year);
 if (at !== undefined) setYear(at);
}

function openRecord(id) {
 const record = byId.get(id);
 if (!record) return;
 previewed = id;
 for (const card of list.querySelectorAll('[data-religion-record]')) card.setAttribute('aria-current',String(card.dataset.religionRecord===id));
 window.worldController.pauseJourney();
 const place = record.placeId && window.worldController.engine.places.get(record.placeId);
 const box = modal(record.title,{dock:'right'});
 const body = el('div','r40-reading');
 box.append(body);
 p(body,[record.group,record.kind].join(' · '),'r40-context');
 p(body,record.dates.label,'r40-date');
 p(body,record.claim,'r40-claim');

 const actions = el('div','r38-actions');
 if (inAtlas(record) && !matchesYear(record,year)) {
  const [start,end] = bounds(record);
  const at = year > start ? start : end;
  btn(actions,'Go to '+at+' BCE',()=>{
   setYear(at);
   openRecord(id);
  });
 }
 if (place?.located) btn(actions, 'Locate ' + place.name,()=>{
  window.evidenceDialogGuard.close();
  openPlace(place,true);
 });
 if (record.regionId || inAtlas(record)) btn(actions,'Religion timeline',()=>{
  window.evidenceDialogGuard.close();
  window.timelineIntegrator.open({regionId:record.regionId||'',sector:'religion'});
 });
 if (actions.childElementCount) body.append(actions);

 const caveat = el('section','r40-reading-section');
 caveat.append(el('h3','','Interpreting the evidence'));
 p(caveat,record.limits);
 body.append(caveat);

 const related = record.placeId && records.filter(other=>other.placeId===record.placeId&&other.id!==id);
 if (related?.length) {
  const more = el('section','r40-reading-section');
  more.append(el('h3','','More from this site'));
  for (const other of related) btn(more,other.title,()=>openRecord(other.id),'r40-related');
  body.append(more);
 }

 const references = el('details','r40-reading-section r40-sources');
 references.append(el('summary','',record.sourceIds.length===1?'1 source':record.sourceIds.length+' sources'));
 for (const sourceId of record.sourceIds) {
  const entry = sources.get(sourceId);
  if (!entry) continue;
  const row = el('article','r40-source');
  const link = el('a','',entry.title+' ↗');
  if (/^https?:\/\//.test(entry.url)) {
   link.href = entry.url;
   link.target = '_blank';
   link.rel = 'noopener noreferrer';
  }
  row.append(link);
  const note = entry.locator || entry.note;
  if (note) p(row,note);
  references.append(row);
 }
 body.append(references);
}

const timeline = window.timelineIntegrator.index;
for (const record of records) {
 const region = record.regionId || '';
 timeline.entries.push({
  id:'religion38/'+record.id,sector:'religion',kind:record.kind,label:record.title,
  detail:record.claim,note:record.limits,refType:'religion38',refId:record.id,
  placeId:record.placeId,regionIds:region?[region]:[],sourceIds:record.sourceIds,
  ranges:[{...record.dates,regionId:region,roleLabel:record.dates.label,sourceIds:record.sourceIds}],
  supplemental:true
 });
}
const availableYears = [...new Set([...changes,...dateStops(records)])].sort((a,b)=>b-a);
changes.splice(0,changes.length,...availableYears);
const previousYear = setYear;
setYear = function (value) {
 const result = previousYear(value);
 refresh();
 return result;
};
atlasTest.setYear = setYear;
window.religionAtlas = {openRecord};
})();

(()=>{const style=document.createElement('style');style.textContent="body.atlas39 {\n  --atlas-surface:#112829; --atlas-edge:#465852; --atlas-paper:#f4e8ca;\n  --atlas-gold:#e2c388; --atlas-muted:#b4c6bb;\n}\n.atlas39 > header {\n  position:relative; z-index:16; min-height:64px; padding:10px clamp(16px,2vw,36px);\n  flex-wrap:nowrap; background:linear-gradient(100deg,#122c2d,#0c2125 80%);\n  border-bottom:1px solid #576557;\n}\n.atlas39 .a39-mast {position:relative;padding-left:42px;flex:none}\n.atlas39 .a39-mast:before {\n  content:\"\";position:absolute;left:2px;top:50%;width:27px;height:27px;\n  transform:translateY(-50%) rotate(45deg);border:1px solid #bba16e;\n  box-shadow:inset 0 0 0 4px #152e2e,inset 0 0 0 5px #7d876d;\n}\n.atlas39 .a39-mast:after {\n  content:\"\";position:absolute;left:12px;top:50%;width:8px;height:23px;\n  background:linear-gradient(90deg,#ccac74 50%,#8d987b 50%);\n  clip-path:polygon(50% 0,100% 50%,50% 100%,0 50%);transform:translateY(-50%) rotate(24deg);\n}\n.atlas39 .a39-mast .brand {font:400 clamp(23px,2.1vw,33px)/1.08 Georgia,serif;letter-spacing:.012em;color:var(--atlas-paper)}\n.atlas39 .a39-mast .eyebrow {font:10px/1.5 system-ui;letter-spacing:.13em;color:#c0c7b2}\n.atlas39 > header .nav {flex-wrap:nowrap;gap:4px;align-items:center}\n.atlas39 > header .nav > button {white-space:nowrap;border:1px solid transparent;border-radius:5px;background:transparent;padding:7px 10px;min-height:36px;font:500 13px/1.2 system-ui;color:#dae1d1}\n.atlas39 > header .nav > button:hover,.atlas39 > header .nav > button[aria-expanded=true] {background:#23403c;color:#fff1ce}\n.atlas39 > header .nav > button.active {background:#293e36;border-color:#61705a;color:#f4d99f}\n.atlas39 :is(#atlasLibrary39,#atlasTime39):after {content:\"\";display:inline-block;width:.4em;height:.4em;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg);margin-left:8px}\n.atlas39 > header .nav #atlasLibrary39 {border-color:#6e765f;color:#ead8ad;padding-inline:13px}\n.atlas39 main {position:relative;min-height:0}\n.atlas39 main > aside {width:clamp(235px,20vw,302px);min-width:0;flex-shrink:0;gap:8px;padding:17px 15px 0;background:linear-gradient(165deg,#172f2d,#0f2328 70%)}\n.atlas39 main > aside > .eyebrow {font:24px/1.15 Georgia,serif;letter-spacing:0;text-transform:none;color:var(--atlas-paper);margin:0 0 3px}\n.atlas39 main > aside > :is(#search,#region) {height:34px;min-height:34px;padding:5px 9px;border-radius:5px}\n.atlas39 main > aside > label {display:flex;align-items:center;gap:7px;font-size:11px;line-height:1.45}\n.atlas39 main > aside input[type=checkbox] {width:15px;min-height:0;height:15px;margin:0;flex:none}\n.atlas39 main > aside > .tabs {display:grid;grid-template-columns:repeat(4,1fr);gap:0;border-bottom:1px solid #43564e}\n.atlas39 main > aside > .tabs button {font-size:11px;padding:6px 1px;min-height:32px;background:none;border:0;border-radius:0;border-bottom:2px solid transparent}\n.atlas39 main > aside > .tabs button.active {border-bottom-color:var(--atlas-gold);color:var(--atlas-gold)}\n.atlas39 #resultCount {font-size:11px;color:var(--atlas-muted)}\n.atlas39 #results {min-height:0;padding-bottom:12px}\n.atlas39 #results .result {margin:0;padding:10px 7px;border:0;border-top:1px solid #3e504c;border-radius:0;background:transparent}\n.atlas39 #results .result:hover,.atlas39 #results .result:focus-visible {background:#213937}\n.atlas39 #results .result strong {font:18px/1.23 Georgia,serif;margin-bottom:3px}\n.atlas39 #results .result span {font-size:11px}\n.atlas39 .maptools,.atlas39 .stage.mn27-open .maptools {z-index:4;top:12px;left:12px;right:auto;max-width:calc(100% - 24px);flex-wrap:nowrap;overflow:visible;padding:3px;gap:2px;border:1px solid #687465;border-radius:8px;background:#10282bef;box-shadow:0 2px 10px #05141836}\n.atlas39 .maptools > button {min-height:34px;white-space:nowrap;padding:6px 11px;font:500 12px/1.2 system-ui;color:#f0e8d3;background:transparent;border:1px solid transparent;border-radius:4px}\n.atlas39 .maptools > button:hover,.atlas39 .maptools > button[aria-expanded=true] {background:#30463d;color:#ffe6b4;border-color:#61725f}\n.atlas39 .maptools :is(#zoomIn,#zoomOut) {width:36px;padding:3px;font:20px/1 system-ui}\n.atlas39 .maptools #zoomOut {border-left-color:#657363;border-radius:0}\n.atlas39 :is(.a39-index,.a39-index-close) {display:none}\n.atlas39 .a39-panel[hidden] {display:none!important}\n.atlas39 .a39-panel {\n  position:absolute;z-index:17;box-sizing:border-box;width:min(328px,calc(100% - 24px));overflow:auto;\n  overscroll-behavior:contain;scrollbar-width:thin;padding:5px 13px 10px;\n  border:1px solid #71806a;border-radius:9px;background:#11292b;\n  box-shadow:0 10px 35px #04131a66;color:var(--atlas-paper);text-align:left;\n}\n.atlas39 .stage > .a39-panel {left:12px;top:58px;max-height:calc(100% - 68px)}\n.atlas39 #atlasLibrary39Panel {right:14px;top:calc(100% + 4px);max-height:65dvh}\n.atlas39 #atlasTime39Panel {bottom:calc(100% + 4px);left:12px;max-height:55dvh}\n.atlas39 .a39-group {padding:9px 0 10px;border-bottom:1px solid #3f5550}\n.atlas39 .a39-group:last-child {border:0;padding-bottom:2px}\n.atlas39 .a39-group h3 {margin:0 0 6px;font:17px/1.3 Georgia,serif;color:#e6d4ac}\n.atlas39 .a39-options {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}\n.atlas39 .a39-panel .a39-options :is(button,a,label) {\n  display:flex!important;align-items:center;gap:6px;min-height:33px;margin:0;padding:5px 8px;\n  font:12px/1.35 system-ui;white-space:normal;overflow-wrap:anywhere;text-align:left;\n  background:#1a3536;color:#e2e5d5;border:1px solid #38534e;border-radius:4px;text-decoration:none;\n}\n.atlas39 .a39-panel .a39-options :is(button,a,label):hover {background:#28433e;border-color:#77856f}\n.atlas39 .a39-options input[type=checkbox] {min-height:0;width:14px;height:14px;flex:none;margin:0;accent-color:#c7af77}\n.atlas39 #atlasKey39Panel :is(.corner,.detail-hud) {position:static;display:block;max-width:none;width:auto;padding:9px 0;margin:0;max-height:none;overflow:visible;background:transparent;border:0}\n.atlas39 #atlasKey39Panel .corner .small,.atlas39 #atlasKey39Panel .detail-hud {font-size:12px;line-height:1.55;color:#c7d4c9}\n.atlas39 #atlasKey39Panel .detail-hud {border-top:1px solid #455951}\n.atlas39 :is(#curvaturePopover,#researchFocusPopover,#atlasFinishPanel) {top:60px!important;max-height:calc(100% - 70px);overflow:auto}\n.atlas39 footer.timeline {position:relative;z-index:6;min-height:0;height:auto;background:#102527;border-top:1px solid #627160;padding:8px clamp(12px,2vw,30px) 9px}\n.atlas39 .timecontrols {align-items:center;flex-wrap:nowrap;gap:5px}\n.atlas39 #yearText {font:clamp(23px,2vw,30px)/1.2 Georgia,serif;color:#f0d6a5;white-space:nowrap;min-width:5.25em;margin:0 7px 0 0}\n.atlas39 .timecontrols > button {min-height:32px;padding:4px 10px;background:#1c3334;border-color:#465c54;color:#e5e6d5}\n.atlas39 .timecontrols :is(#earlier,#later) {font:22px/1 Georgia,serif;min-width:33px}\n.atlas39 .timecontrols #atlasTime39 {margin-left:auto}\n.atlas39 .timeline .range {display:block;width:100%;margin:5px 0 0;accent-color:#ccae78}\n.atlas39 .timelabels {margin:0;color:#c1cbb9;font-size:10px}\n.atlas39 .a39-options .tour {display:grid;grid-column:1/-1;grid-template-columns:repeat(2,1fr);gap:4px;margin:0}\n.atlas39 .a39-options .a39-exact {grid-column:1/-1;justify-content:space-between}\n.atlas39 .a39-exact input {width:6em;background:#0c2329;color:#eeddb9}\n.atlas39 .religion38 {padding:6px 16px;background:#1d3333}\n.atlas39 .r38-entry {border-radius:4px;border-color:#5e6d5f}\n.atlas39 .a39-panel :focus-visible {outline-offset:-2px}\n.atlas39.aw-atlas-showcase .maptools>.a39-trigger {display:inline-block!important}\n.atlas39.aw-atlas-showcase > header .nav > :not(#atlasPresentation) {display:none!important}\n.atlas39.aw-atlas-showcase .a39-index {display:none!important}\n@media(max-width:760px) {\n .atlas39 > header {min-height:52px;padding:7px 10px;gap:4px}\n .atlas39 .a39-mast {padding-left:0}\n .atlas39 .a39-mast:before,.atlas39 .a39-mast:after {display:none}\n .atlas39 .a39-mast .brand {font-size:21px}\n .atlas39 .a39-mast .eyebrow {font-size:8px;letter-spacing:.06em}\n .atlas39 > header .nav {gap:2px}\n .atlas39 > header .nav > button {display:inline-block!important;font-size:11px;padding:5px 6px;min-height:36px}\n .atlas39 > header .nav #atlasLibrary39 {padding-inline:7px}\n .atlas39 main > aside {display:none;position:absolute;inset:0 auto 0 0;width:min(320px,90%);z-index:15;box-shadow:4px 4px 24px #00131555}\n .atlas39.a39-index-open main > aside,.atlas39 main > aside.aw-landscape-editor-open {display:flex}\n .atlas39 .maptools .a39-index,.atlas39.a39-index-open .a39-index-close {display:block}\n .atlas39 .a39-index-close {position:absolute;right:10px;top:12px;font-size:11px;min-height:30px}\n .atlas39 .maptools,.atlas39 .stage.mn27-open .maptools {top:8px;left:8px;max-width:calc(100% - 16px);gap:0}\n .atlas39 .maptools > button {padding:4px 7px;min-height:37px;font-size:11px}\n .atlas39 .maptools :is(#zoomIn,#zoomOut) {width:31px}\n .atlas39 #atlasKey39Panel .corner>.eyebrow {display:block}\n .atlas39 footer.timeline {padding:6px 8px}\n .atlas39 .timecontrols {gap:3px}\n .atlas39 .timecontrols > button {min-height:34px;padding:4px 6px;font-size:11px}\n .atlas39 #yearText {font-size:21px;min-width:0;margin-right:3px}\n .atlas39 .religion38 {padding:5px 9px}\n .atlas39 .r38-records {max-height:66px}\n}\n@media(max-width:420px) {\n .atlas39 .a39-mast .eyebrow {font-size:8px;letter-spacing:.025em}\n .atlas39 > header {padding-inline:8px}\n .atlas39 .a39-mast .brand {font-size:20px}\n}\n@media(max-width:360px) {\n .atlas39 > header {align-items:flex-start;flex-direction:column;gap:3px}\n .atlas39 > header .nav {width:100%;justify-content:flex-start}\n .atlas39 .a39-mast {display:flex;align-items:baseline;gap:8px}\n .atlas39 .a39-mast .eyebrow {margin:0}\n .atlas39 .timecontrols :is(#earlier,#later) {min-width:26px}\n}\n";document.head.append(style)})();
/* Atlas navigation and disclosures share the original controls and their state. */
(() => {
  'use strict';
  // Shared links to the dedicated guided player retain its camera and sharing toolbar.
  if (window.onlineExplorer?.active) return;
  const body = document.body;
  const get = id => document.getElementById(id);
  const nav = document.querySelector('body > header .nav');
  const stage = get('stage');
  const tools = stage.querySelector('.maptools');
  const sidebar = document.querySelector('main > aside');
  const time = document.querySelector('.timecontrols');
  const compact = matchMedia('(max-width: 760px)');
  const compactNav = matchMedia('(max-width: 960px)');
  let active = null;
  let returnTarget = null;
  function make(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  }
  function control(id) {
    const node = get(id);
    return node?.matches('input[type=checkbox]') ? node.closest('label') : node;
  }
  function closeMenu(focus = false) {
    if (!active) return;
    const {button, panel} = active;
    active = null;
    panel.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (focus) button.focus({preventScroll:true});
  }
  function menu(id, name, bar, host) {
    const button = make('button', 'a39-trigger', name);
    button.id = id;
    button.type = 'button';
    const panel = make('section', 'a39-panel');
    panel.id = id + 'Panel';
    panel.setAttribute('aria-label', name);
    panel.hidden = true;
    button.setAttribute('aria-controls', panel.id);
    button.setAttribute('aria-expanded', 'false');
    bar.append(button);
    host.append(panel);
    const pair = {button,panel};
    function alignMenu() {
      if (panel.hidden || host !== stage) return;
      const frame = stage.getBoundingClientRect(), trigger = button.getBoundingClientRect();
      const edge = compact.matches ? 8 : 12;
      panel.style.left = Math.max(edge, Math.min(trigger.left - frame.left - 4, frame.width - panel.offsetWidth - edge)) + 'px';
    }
    if (host === stage) window.addEventListener('resize',alignMenu);
    button.addEventListener('click', () => {
      const open = active !== pair;
      closeMenu();
      if (!open) return;
      if (compact.matches) setIndex(false);
      panel.hidden = false;
      active = pair;
      alignMenu();
      button.setAttribute('aria-expanded', 'true');
    });
    panel.addEventListener('click', event => {
      if (!event.target.closest('button,a[href]')) return;
      returnTarget = button;
      closeMenu();
      if (document.activeElement === body) button.focus({preventScroll:true});
    });
    return pair;
  }
  function group(panel, title, items) {
    const block = make('section', 'a39-group');
    block.append(make('h3', '', title));
    const list = make('div', 'a39-options');
    for (const item of items) {
      const node = typeof item === 'string' ? control(item) : item;
      if (node) list.append(node);
    }
    block.append(list);
    panel.append(block);
    return list;
  }

  nav.setAttribute('aria-label', 'Atlas navigation');
  const imprint = document.querySelector('body > header .brand');
  imprint.textContent = 'Ancient Worlds';
  imprint.parentElement.classList.add('a39-mast');
  imprint.parentElement.querySelector('.eyebrow').textContent = 'Historical atlas · 6000–500 BCE';

  const library = menu('atlasLibrary39', 'Atlas library', nav, nav);
  const studies = group(library.panel, 'Explore', ['earliestFoundation','livingMode','ecologyMode']);
  group(library.panel, 'Research & presentation', ['about',nav.querySelector('.unity-explorer-link'),'atlasPresentation']);
  function navOrder() {
    for (const id of ['mapMode','dynastyMode','timelineIntegrator','religionAtlasOpen']) {
      if (compactNav.matches && id !== 'religionAtlasOpen') studies.append(get(id));
      else nav.insertBefore(get(id), library.button);
    }
    const presentation = get('atlasPresentation');
    if (body.classList.contains('aw-atlas-showcase')) nav.append(presentation);
    else library.panel.lastElementChild.lastElementChild.append(presentation);
  }

  sidebar.id = 'atlasIndex39';
  sidebar.setAttribute('aria-label', 'Atlas index');
  sidebar.querySelector(':scope > .eyebrow').textContent = 'Atlas index';
  const index = make('button','a39-index','Index');
  index.type = 'button';
  index.setAttribute('aria-controls', sidebar.id);
  const dismiss = make('button','a39-index-close','Close index');
  dismiss.type = 'button';
  sidebar.insertBefore(dismiss, get('search'));
  function setIndex(open, focus = false) {
    body.classList.toggle('a39-index-open', open);
    index.setAttribute('aria-expanded', String(open));
    if (focus) (open ? get('search') : index).focus({preventScroll:true});
  }
  index.onclick = () => { closeMenu(); setIndex(!body.classList.contains('a39-index-open'), true); };
  dismiss.onclick = () => setIndex(false, true);
  get('results').addEventListener('click', event => {
    if (compact.matches && event.target.closest('button')) setIndex(false);
  });
  tools.prepend(index);
  const layerMenu = menu('atlasLayers39','Layers',tools,stage);
  group(layerMenu.panel, 'Names & evidence', ['labels','datedSites','originalLanguages25','languageSources25']);
  group(layerMenu.panel, 'People & exchange', ['regionalZones','interregionalConnections','population24Control']);
  group(layerMenu.panel, 'Land & water', ['rivers','ecologyPins','hydroRoadsControl','landformsControl','physicalEconomy26Control']);
  const view = menu('atlasView39','Map view',tools,stage);
  group(view.panel, 'Extent', ['core','wide']);
  group(view.panel, 'Terrain & appearance', ['liveTerrain','terrain3D','curvatureControl','atlasFinish','researchFocusControl']);
  group(view.panel, 'Edit & inspect', ['landscapeEdit','detailSettings']);
  const key = menu('atlasKey39','Map key',tools,stage);
  key.panel.append(stage.querySelector('.corner'),stage.querySelector('.detail-hud'));
  tools.append(get('zoomOut'),get('zoomIn'));
  get('core').textContent = 'Study region';
  get('wide').textContent = 'Wider world';
  get('search').type = 'search';
  get('search').placeholder = 'Search the atlas';
  get('earlier').textContent = '‹';
  get('later').textContent = '›';
  for (const [id,name] of [['earlier','Earlier snapshot'],['later','Later snapshot'],['first','First snapshot']]) {
    get(id).setAttribute('aria-label',name);
    get(id).title = name;
  }
  get('first').textContent = 'Start · 6000 BCE';
  const calendar = menu('atlasTime39','Date tools',time,document.querySelector('footer.timeline'));
  const yearLabel = make('label','a39-exact','Go to year (BCE)');
  yearLabel.append(get('yearInput'));
  group(calendar.panel, 'Exact date', [yearLabel,'first','change']);
  group(calendar.panel, 'Jump to a chapter', [time.querySelector('.tour')]);
  group(calendar.panel, 'Playback', ['reduce']);
  time.prepend(get('yearText'), get('earlier'), get('play'), get('later'));
  function syncWidth() {
    closeMenu();
    navOrder();
    setIndex(false);
  }
  compactNav.addEventListener('change', () => { closeMenu(); navOrder(); });
  compact.addEventListener('change',syncWidth);
  syncWidth();
  let showcase = body.classList.contains('aw-atlas-showcase');
  new MutationObserver(() => {
    const next = body.classList.contains('aw-atlas-showcase');
    if (next !== showcase) { showcase = next; closeMenu(); navOrder(); }
  }).observe(body,{attributes:true,attributeFilter:['class']});
  document.addEventListener('pointerdown',event => {
    if (active && !active.panel.contains(event.target) && !active.button.contains(event.target)) closeMenu();
    if (compact.matches && body.classList.contains('a39-index-open') && !sidebar.contains(event.target) && !index.contains(event.target)) setIndex(false);
  },true);
  window.addEventListener('keydown',event => {
    if (event.key !== 'Escape') return;
    if (active) closeMenu(true);
    else if (compact.matches && body.classList.contains('a39-index-open') && !sidebar.classList.contains('aw-landscape-editor-open')) setIndex(false,true);
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  },true);
  // Tab moves into a disclosure even when its panel lives beside the map.
  document.addEventListener('keydown',event => {
    if (event.key !== 'Tab' || !active) return;
    const nodes = [...active.panel.querySelectorAll('button,a[href],input,select,summary')].filter(n=>!n.disabled && n.getClientRects().length);
    if (event.target === active.button && !event.shiftKey && nodes.length) {
      event.preventDefault(); nodes[0].focus();
    } else if ((event.shiftKey && event.target === nodes[0]) || (!event.shiftKey && event.target === nodes.at(-1))) {
      closeMenu(true);
      if (event.shiftKey) event.preventDefault();
    }
  });
  document.addEventListener('focusin',event => {
    if (active && !active.panel.contains(event.target) && event.target !== active.button) closeMenu();
  });
  document.addEventListener('keyup',event => {
    if (event.key === 'Escape' && document.activeElement === body && returnTarget?.offsetWidth) returnTarget.focus();
  });
  body.classList.add('atlas39');
})();

(()=>{const style=document.createElement('style');style.textContent="/* Atlas41. Ink, pale limestone, and aged brass, shared across map and reading surfaces. */\nbody.atlas41 {\n --ink41:#0c2226;--leaf41:#193833;--paper41:#f6ead1;--brass41:#e1bd7c;--grey41:#bbccc4;\n --rule41:#adc0ac35;--line41:#809a9063;--panel41:linear-gradient(139deg,#193735,#0f282e 80%);\n --edge41:clamp(16px,2vw,32px);--aw-muted:#c1d0c9;--atlas-muted:#c5d2c9;\n font-feature-settings:normal;color-scheme:dark;height:100%;height:100dvh;\n}\n.atlas41 :where(button,a,select,input,summary){touch-action:manipulation}\n.atlas41 :where(input[type=checkbox],input[type=range]){accent-color:var(--brass41)}\n.atlas41 :is(input,select){min-width:0}\n.atlas41 input::placeholder{color:#abbaaf;opacity:1}\n.atlas41 :is(.a41-stack,.mn27-body,.r38-records,.r40-topics,.a39-panel,.ti-body,.dy-body,.aw-ch-body,.ec-body,.modal,.drawer){\n scrollbar-width:thin;scrollbar-color:#81988750 transparent;overscroll-behavior:contain\n}\n.atlas41 :is(.a41-stack,.mn27-body,.r38-records,.r40-topics,.a39-panel,.ti-body,.dy-body,.aw-ch-body,.ec-body,.modal,.drawer):hover {scrollbar-color:#89a29795 transparent}\n.atlas41 :is(.a41-stack,.ti-body,.dy-body,.aw-ch-body,.ec-body,.mn27,.modal,.drawer,.r38-entry) {overflow-wrap:anywhere}\n.atlas41 :is(.a41-stack,.ti-tabs,.dy-tabs,.aw-ch-tabs,.maptools,.a39-panel,.r38-records,.r40-topics) :focus-visible{outline-offset:-2px}\n.atlas41 :is(.a41-search,.a41-links,.a39-mast) svg {display:block;fill:none;stroke:currentColor;stroke-width:1.55;stroke-linecap:round;stroke-linejoin:round;flex:none;width:18px;height:18px}\n.atlas41 > header {\n background:linear-gradient(114deg,#163531,#102b2d 44%,#0c2227 90%);padding:12px var(--edge41);\n min-height:68px;border-bottom:1px solid #9a946b99;box-shadow:0 2px 9px #041a1d2b\n}\n.atlas41 .a39-mast {padding-left:53px}\n.atlas41 .a39-mast:before,.atlas41 .a39-mast:after{content:none}\n.atlas41 .a39-mast .a41-compass{position:absolute;left:-2px;top:50%;transform:translateY(-50%);width:44px;height:44px;stroke-width:.65;color:var(--brass41)}\n.atlas41 .a39-mast .brand {font:clamp(25px,2vw,32px)/1.11 Georgia,serif;letter-spacing:.015em}\n.atlas41 .a39-mast .eyebrow {font:500 10px/1.4 system-ui;letter-spacing:.105em;color:#c5cdb8;margin-top:4px}\n.atlas41 > header .nav {gap:clamp(3px,.55vw,10px)}\n.atlas41 > header .nav > button {font:500 13px/1.3 system-ui;min-height:38px;padding:7px 11px;color:#dde5d9;background:none;border:1px solid transparent;border-radius:6px}\n.atlas41 > header .nav > button.active {border-color:transparent;background:#c6b07815;color:#f7daa2;box-shadow:inset 0 -2px #c4aa71}\n.atlas41 > header .nav > button:is(:hover,[aria-expanded=true]) {background:#30493e;color:#ffedc8}\n.atlas41 > header .nav > #atlasLibrary39 {border-color:#b29d6f99;margin-left:6px}\n.atlas41 .a39-trigger[aria-expanded=true]::after {transform:translateY(1px) rotate(225deg)}\n.atlas41 #atlasIndex39 {\n width:clamp(254px,21.25vw,318px);padding:19px 17px 0;gap:10px;\n background:linear-gradient(155deg,#153130,#0f272a 48%,#0c2227);border-right-color:#82907a91\n}\n.atlas41 #atlasIndex39>.eyebrow{font-size:25px;display:flex;align-items:center;gap:12px}\n.atlas41 #atlasIndex39>.eyebrow:after,.atlas41 .a41-links h3:after{content:\"\";height:1px;flex:1;background:linear-gradient(90deg,#c3a7797a,#c3a7790d)}\n.atlas41 .a41-search{position:relative;flex:none}\n.atlas41 .a41-search svg{position:absolute;top:50%;transform:translateY(-50%);left:11px;pointer-events:none;color:#c5d1bc;width:16px;height:16px}\n.atlas41 #atlasIndex39 :is(#search,#region){height:37px;min-height:37px;background:#0b2327cc;border:1px solid #607a7299;padding:6px 10px;border-radius:6px;width:100%;font:13px/1.4 system-ui;color:#f4ead4}\n.atlas41 #atlasIndex39 #search{padding-left:35px}\n.atlas41 #atlasIndex39>label{font-size:12px;line-height:1.45;color:#c1cec4;cursor:pointer}\n.atlas41 #atlasIndex39 #tabs{grid-template-columns:1fr 1fr 1fr 1.25fr;border-color:var(--rule41)}\n.atlas41 #atlasIndex39 #tabs button{font-size:12px;min-height:35px;color:#c7d4ca;padding:4px 2px}\n.atlas41 #atlasIndex39 #tabs button.active{color:#f8dca0;background:linear-gradient(0deg,#dab7750c,transparent)}\n.atlas41 #atlasIndex39 #tabs button:hover{background:#b8ccad10}\n.atlas41 #resultCount{font-variant-numeric:tabular-nums;font-size:12px;letter-spacing:.015em;color:#b4c9c0}\n.atlas41 .a41-stack{flex:1;overflow-y:auto;min-height:0;margin:0 -8px;padding:0 8px 15px}\n.atlas41 #results{overflow:visible;padding:0}\n.atlas41 #results button.result{padding:12px 13px 12px 3px;position:relative;border-color:var(--rule41)}\n.atlas41 #results button.result:after{content:'\u203a';font:19px Georgia,serif;color:#a2b6a4;position:absolute;right:3px;top:12px}\n.atlas41 #results button.result strong{font:19px/1.24 Georgia,serif;color:var(--paper41)}\n.atlas41 #results button.result span{font-size:12px;line-height:1.48;color:#c0cec4}\n.atlas41 .a41-links {margin-top:21px}\n.atlas41 .a41-links h3{display:flex;align-items:center;gap:10px;font:600 10.5px/1.5 system-ui;text-transform:uppercase;letter-spacing:.115em;color:#e0c18a;margin:0 0 9px}\n.atlas41 .a41-links button:not([hidden]){display:flex;align-items:center;gap:10px;width:100%;padding:8px 3px;border:0;border-bottom:1px solid #9cb5a823;border-radius:0;background:none;font-size:12px;text-align:left;color:#dce5d9;min-height:40px}\n.atlas41 .a41-links button:hover,.atlas41 .a41-links button:focus-visible{color:#ffe4ad;background:#adc3a30c}\n.atlas41 .a41-links svg{color:#d2b883}\n.atlas41 .a41-links [data-sector=cities] svg{color:#a2c6cc}\n.atlas41 .a41-links [data-sector=ecology] svg{color:#aaca99}\n.atlas41 .a41-links strong{margin-left:auto;color:#e7d7b2;font:17px/1.2 Georgia,serif;font-variant-numeric:tabular-nums}\n.atlas41 .a41-links svg.a41-arrow{width:11px;color:#b0c3b6}\n.atlas41 .stage .maptools,.atlas41 .stage.mn27-open .maptools{\n background:linear-gradient(120deg,#132f2ef7,#0d252af7);box-shadow:0 3px 14px #041c2238;border-color:#bcba977a;gap:3px;padding:4px\n}\n.atlas41 .maptools>button{font-size:13px;min-height:36px}\n.atlas41 .maptools :is(#zoomOut,#zoomIn){font:20px/1 Georgia,serif}\n.atlas41 .a39-panel {box-shadow:0 12px 36px #03131559;border-color:#99aa8f99;background:var(--panel41);padding:7px 14px 13px}\n.atlas41 .stage>.a39-panel{top:64px;max-height:calc(100% - 74px)}\n.atlas41 #atlasTime39Panel{left:auto;right:var(--edge41);bottom:calc(100% + 6px);max-height:calc(100dvh - 118px)}\n.atlas41 #atlasLibrary39Panel{right:var(--edge41);max-height:calc(100dvh - 98px)}\n.atlas41 .a39-group h3{font-size:18px;margin:0 0 8px}\n.atlas41 .a39-options{gap:6px}\n.atlas41 .a39-panel .a39-options :is(button,a,label){min-height:37px;border:1px solid #a7bca834;background:#97b29d0c;border-radius:5px;font-size:12.5px;cursor:pointer}\n.atlas41 .a39-panel .a39-options :is(button,a,label):hover{background:#315247}\n.atlas41 .a39-panel .a39-options label:has(input:checked){background:#96b68b18;color:#f3ddae;border-color:#a6bc8255}\n.atlas41 .a39-options input[type=checkbox]{width:16px;height:16px}\n.atlas41 #atlasKey39Panel .corner .small,.atlas41 #atlasKey39Panel .detail-hud{font-size:13px;line-height:1.58}\n.atlas41 .stage #medallion{min-width:0;max-width:min(270px,36%);left:50%;transform:translateX(-50%);bottom:17px;border:1px solid #c7af7b99;box-shadow:0 4px 19px #04141a36;border-radius:8px;background:var(--panel41);padding:8px 16px;font-size:18px;line-height:1.18}\n.atlas41 .stage #medallion .symbol{font-size:17px}\n.atlas41 .stage #medallion small{font:11px/1.35 system-ui;letter-spacing:.015em;color:#c8d6cb;margin-top:3px}\n.atlas41 .stage :is(#worldLayers,#worldChronicleLaunch){border-radius:6px;min-height:36px;bottom:16px;border-color:#9fa890a6;color:#f5e4c2;font:14px/1.2 Georgia,serif}\n.atlas41 .stage #worldLayers small{font-size:10.5px}\n.atlas41 .stage .coords{bottom:56px;max-width:29%;border-radius:3px;line-height:1.45}\n.atlas41 .stage .mn27,.atlas41 .drawer,.atlas41 .modal{background:var(--panel41);border-color:#afbc9e87;border-top-color:#d6bd86bf;box-shadow:0 14px 44px #03141755}\n.atlas41 .mn27 header{padding-top:17px}\n.atlas41 .mn27 .mn27-kicker,.atlas41 .modal>.eyebrow,.atlas41 .drawer>.eyebrow{font:500 11px/1.48 system-ui;letter-spacing:.1em;color:#e2c388}\n.atlas41 :is(.mn27-body,.drawer,.modal,.r40-reading) :is(p,li){line-height:1.63;font-size:14px;text-wrap:pretty}\n.atlas41 :is(.mn27-body,.modal,.drawer) a{color:#a7d9d6;text-decoration-thickness:1px;text-underline-offset:3px}\n.atlas41 .mn27 .mn27-year{color:#b9cbbf;font-size:12px;margin:4px 0 10px}\n.atlas41 .mn27 .mn27-status{color:#f1d399}\n.atlas41 :is(.mn27-body,.modal,.drawer) :is(button,.source){font-size:13px;line-height:1.45;white-space:normal;max-width:100%;text-align:left}\n.atlas41 :is(.modal,.drawer) button.close,.atlas41 .mn27 .mn27-close{font-size:21px;line-height:1;text-align:center;min-width:33px;min-height:33px;border-radius:50%;background-color:#0c23289c}\n.atlas41 .modal h2,.atlas41 .drawer h1{margin:10px 0 13px;font:clamp(25px,2.2vw,34px)/1.16 Georgia,serif;text-wrap:balance}\n.atlas41 .modal :is(.r40-context,.r40-date){font-size:13px;line-height:1.45}\n.atlas41 .modal .r40-claim{font:19px/1.48 Georgia,serif;color:#f6ebd3}\n.atlas41 .r40-reading-section{border-top-color:var(--line41);padding:12px 0}\n.atlas41 .modal .r38-actions button:first-child{background:#345044;color:#fae6b7;border-color:#979766}\n.atlas41 .modal .r40-reading-section :is(h3,summary){font:19px/1.34 Georgia,serif;color:#f4d59b}\n.atlas41 .modal .r40-source p{font-size:12.5px;color:#c2d3ca}\n.atlas41 .modal .r40-source a{font-size:14px}\n.atlas41 .r40-source:last-child{border-bottom:0}\n.atlas41 .modal .r40-sources{padding-bottom:0}\n.atlas41 .modal :is(.r40-related,.r38-actions button){padding:8px 10px}\n.atlas41 .r38-filters input{width:clamp(200px,17vw,300px)}\n.atlas41 .r38-filters select{width:clamp(156px,15vw,238px)}\n.atlas41 .r38-filters :is(input,select){height:35px;font:13px system-ui;background:#0d292b}\n.atlas41 .r40-topics button{font-size:12px;min-height:32px;padding:5px 9px}\n.atlas41 .r40-date-buttons button{flex:none;width:33px;height:32px}\n.atlas41 .r38-records{gap:8px;margin-top:3px;padding-bottom:4px}\n.atlas41 .r38-records .r38-entry{flex:0 0 clamp(222px,18.5vw,278px);background:linear-gradient(118deg,#25433d,#1b3737);border-color:#84998573;border-left:2px solid var(--card-accent);padding:9px 11px;gap:5px}\n.atlas41 .r38-records .r38-entry:is([aria-current=true],:hover,:focus-visible){background:#344f45;border-color:var(--card-accent)}\n.atlas41 .r38-entry strong{font-size:17px;line-height:1.18;text-wrap:pretty}\n.atlas41 .r38-entry small,.atlas41 .r40-kind{font:11px/1.34 system-ui}\n.atlas41 .r40-kind{color:color-mix(in srgb,var(--card-accent),white 18%)}\n.atlas41 .r38-date,.atlas41 .r40-count{font-size:12px}\n.atlas41 footer.timeline {padding:9px var(--edge41) 8px;background:linear-gradient(115deg,#132f2f,#0b2126);border-color:#aeab868f}\n.atlas41 .timecontrols {gap:6px}\n.atlas41 #yearText {line-height:1.1;min-width:5.05em;letter-spacing:-.015em;color:#f7dcaa;font-variant-numeric:tabular-nums}\n.atlas41 .timecontrols>button {font-size:13px;min-height:35px;border-color:#71877b85;border-radius:6px;white-space:nowrap}\n.atlas41 .timecontrols>button:is(:hover,[aria-expanded=true]){background:#2c4b43;color:#f5dfb2}\n.atlas41 .timecontrols #play {min-width:124px;color:#f9dda3;background:#3d4936;border-color:#a3906299}\n.atlas41 #play:before{content:\"\";display:inline-block;vertical-align:middle;border:5px solid transparent;border-left:8px solid currentColor;margin:-2px 3px 0 1px}\n.atlas41 #play[data-playing=true]:before{border:solid currentColor;border-width:0 3px;width:3px;height:11px;margin-right:8px}\n.atlas41 #yearSlider{appearance:none;-webkit-appearance:none;cursor:pointer;height:23px;margin:2px 0 0;border:none;border-radius:0;outline-offset:1px;\n background:linear-gradient(to right,#dfbe83 0 var(--a41-progress),#526c68 var(--a41-progress) 100%) center / 100% 3px no-repeat}\n.atlas41 #yearSlider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:14px;height:14px;border-radius:50%;background:#f3d698;border:2px solid #172f2c;box-shadow:0 0 0 1px #d2b67a}\n.atlas41 #yearSlider::-moz-range-thumb{width:11px;height:11px;border-radius:50%;background:#f3d698;border:2px solid #172f2c;box-shadow:0 0 0 1px #d2b67a}\n.atlas41 .timelabels {position:relative;height:14px;margin:0 7px;font:11px/1.2 system-ui;letter-spacing:.025em;color:#c7d3c9;font-variant-numeric:tabular-nums}\n.atlas41 .timelabels span{position:absolute;transform:translateX(-50%);white-space:nowrap}\n.atlas41 .timelabels span:first-child{transform:translateX(-7px)}\n.atlas41 .timelabels span:last-child{transform:translateX(calc(-100% + 7px))}\n.atlas41 .timelabels span:not(:first-child,:last-child):before{content:\"\";position:absolute;top:-7px;left:50%;width:1px;height:4px;background:#95a99c88}\n/* Readers share a quiet masthead, a single scrolling body, and compact date controls. */\n.atlas41 .a41-chapters{display:none}\n.atlas41 :is(.ti-panel,.dy-panel,.aw-chronicle,.ec-box){background:#0c2126;border-color:#899c877d;border-radius:13px;box-shadow:0 0 0 100vmax #041315aa,0 20px 60px #0005;overscroll-behavior:contain}\n.atlas41 :is(.ti-head,.dy-head,.aw-ch-head,.ec-head){padding:17px var(--edge41) 15px;background:linear-gradient(117deg,#1d3e37,#10292d 73%);border-bottom:1px solid var(--rule41)}\n.atlas41 :is(.ti-head,.dy-head,.aw-ch-head,.ec-head) h2{font:clamp(27px,2.25vw,36px)/1.15 Georgia,serif;margin:4px 0 0;letter-spacing:-.018em;color:var(--paper41);text-wrap:balance}\n.atlas41 :is(.ti-head,.dy-head,.aw-ch-head,.ec-head) .eyebrow{font:500 10.5px/1.5 system-ui;letter-spacing:.16em;color:var(--brass41)}\n.atlas41 .dy-subtitle{margin:4px 0 0}\n.atlas41 :is(.ti-controls,.dy-controls,.aw-ch-controls){padding:11px var(--edge41);gap:8px 10px;background:#10292d}\n.atlas41 :is(.ti-controls,.dy-controls,.aw-ch-controls) :is(button,input,select){color:#eee8d7;min-height:36px;font-size:13px;padding:7px 10px}\n.atlas41 :is(.ti-controls,.dy-controls,.aw-ch-controls) :is(input,select){background:#0b2227;border-color:#7e978e80}\n.atlas41 :is(.ti-controls,.dy-controls,.aw-ch-controls) input[type=checkbox]{min-height:0;width:16px;height:16px}\n.atlas41 :is(.ti-controls,.dy-controls,.aw-ch-controls) button:hover{background:#2d4946}\n.atlas41 :is(.ti-controls,.dy-controls,.aw-ch-controls) label{display:flex;align-items:center;gap:6px}\n.atlas41 .ti-controls #tiCounts{display:none}\n.atlas41 .ti-scope{padding:7px var(--edge41) 0}\n.atlas41 :is(.ti-tabs,.dy-tabs,.aw-ch-tabs){padding:6px var(--edge41) 0;border-bottom:1px solid var(--rule41)}\n.atlas41 :is(.ti-tabs,.dy-tabs,.aw-ch-tabs)>button{font-size:13px;padding:9px 12px;min-height:39px}\n.atlas41 :is(.ti-tabs,.dy-tabs,.aw-ch-tabs)>button:hover{background:#819f8814}\n.atlas41 :is(.ti-body,.dy-body,.aw-ch-body,.ec-body){padding:19px var(--edge41) 26px;min-width:0}\n.atlas41 :is(.ti-foot,.dy-foot,.aw-ch-foot,.ec-foot){padding:9px var(--edge41);background:#102a2d;color:#b7cbc3;line-height:1.5}\n.atlas41 .ti-overview {border:0;border-left:2px solid #d6b373;border-radius:0 7px 7px 0;background:linear-gradient(107deg,#24413899,#10282e);padding:13px 20px;margin-bottom:12px}\n.atlas41 .ti-overview h3{font-size:25px;margin:3px 0}\n.atlas41 .ti-overview p{margin:0}\n.atlas41 .ti-overview-metric strong{font-size:33px;color:#efcf91;font-variant-numeric:tabular-nums}\n.atlas41 .ti-card-label,.atlas41 .dy-card .eyebrow{font:500 11px/1.5 system-ui;letter-spacing:.09em;color:#d8bf88}\n.atlas41 .ti-body>.ti-note,.atlas41 .dy-body>:is(.dy-intro,.dy-stats){font-size:13px;line-height:1.6;margin:0 0 10px;max-width:90ch}\n.atlas41 .dy-body>.dy-stats:first-child{color:#acbfb7;font-size:12px}\n.atlas41 .a41-method{font-size:12px;line-height:1.6;margin:0 0 6px}\n.atlas41 .a41-method summary{color:#c4d6b9;width:fit-content;padding:2px 0}\n.atlas41 .a41-method p{margin:5px 0}\n.atlas41 .ti-mode{background:none;border:0;border-top:1px solid var(--rule41);border-bottom:1px solid var(--rule41);margin-bottom:15px;border-radius:0;padding:9px 0;color:#dfdcbb}\n.atlas41 .ti-mode label{cursor:pointer;line-height:1.5}\n.atlas41 .ti-mode input{margin:0;width:16px;height:16px;flex:none}\n.atlas41 :is(.ti-card,.dy-card,.aw-ch-card,.ec-card){padding:19px 21px;background:linear-gradient(135deg,#173237,#10292e);border-color:#819b8a52;box-shadow:none;border-radius:9px;max-width:100%}\n.atlas41 :is(.ti-card,.dy-card,.aw-ch-card,.ec-card) :is(h3,h4){color:var(--paper41);text-wrap:balance;line-height:1.2}\n.atlas41 :is(.ti-card,.dy-card,.aw-ch-card,.ec-card) p{font-size:14px;line-height:1.62;margin-block:8px;color:#c9d6cd}\n.atlas41 :is(.ti-card,.dy-card,.aw-ch-card,.ec-card) :is(a,button,details,small){max-width:100%;line-height:1.55}\n.atlas41 .aw-info{padding:12px 14px;border:0;border-top:1px solid #7a998947;border-bottom:1px solid #7a998947;border-radius:0;background:#09212555}\n.atlas41 .dy-role{background:#41583e26;border-left-color:#b8ba88}\n.atlas41 .ec-card.water{border-top-color:var(--aw-water)}\n.atlas41 .ec-card:not(.water){border-top-color:var(--aw-sage)}\n.atlas41 .aw-ch-hero {padding:18px 22px;gap:20px;margin-bottom:18px}\n.atlas41 .aw-ch-hero strong{font-size:clamp(36px,4vw,56px)}\n.atlas41 .aw-ch-counts{padding-block:13px}\n.atlas41 .aw-ch-count dd{font-size:29px}\n.atlas41 .ec-body h3{font-size:29px}\n.atlas41 .ec-timebar{margin:15px 0;padding:10px 15px}\n@media(prefers-reduced-motion:no-preference){\n @keyframes a41-in{from{opacity:.3;transform:translateY(3px)}to{opacity:1;transform:translateY(0)}}\n .atlas41:not(.reduced,.aw-reduce-motion) :is(.a39-panel,.a41-links,.r40-reading):not([hidden]){animation:a41-in .145s cubic-bezier(.23,.65,.33,1)}\n}\n@media(prefers-reduced-motion:reduce){.atlas41 *,.atlas41 *:before,.atlas41 *:after{transition:none!important;animation:none!important;scroll-behavior:auto!important}}\n.atlas41:is(.reduced,.aw-reduce-motion) *{animation:none!important;transition:none!important;scroll-behavior:auto!important}\n@media(max-width:1100px) {\n .atlas41 > header .nav {gap:2px}\n .atlas41 > header .nav > button{padding-inline:8px;font-size:12px}\n .atlas41 #atlasIndex39{padding-inline:13px}\n .atlas41 .a41-links button:not([hidden]){gap:7px}\n .atlas41 .stage #medallion{bottom:68px;max-width:44%;padding:7px 11px}\n .atlas41 .r38-filters :is(input,select){width:auto;flex:1}\n .atlas41 .r38-filters{flex:1;max-width:620px}\n .atlas41 .r38-filters input {flex:1.25}\n .atlas41 .r38-tools {gap:12px}\n .atlas41 .r38-records .r38-entry{flex-basis:211px}\n .atlas41 .r40-title h2{font-size:21px}\n}\n@media(min-width:761px) and (max-width:910px){\n .atlas41 .r40-title{display:block}\n .atlas41 .r38-filters{max-width:calc(100% - 229px)}\n .atlas41 .r38-filters :is(input,select){width:0}\n .atlas41 .stage #medallion{max-width:55%;left:58%}\n}\n@media(max-width:780px){\n .atlas41 .r38-tools{gap:5px}\n .atlas41 .r38-filters{max-width:none;width:100%;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:5px}\n .atlas41 .r38-filters :is(input,select){width:100%;height:32px;font-size:12px}\n .atlas41 .r40-title{display:flex}\n .atlas41 .r40-title h2{font-size:20px}\n .atlas41 .r38-records .r38-entry{flex-basis:min(72vw,212px);padding:7px 9px;height:90px;gap:3px;grid-template-rows:14px minmax(0,1fr) 15px}\n .atlas41 .r38-entry strong{font-size:15.5px;line-height:1.16}\n .atlas41 .r40-topics button{font-size:11.5px;min-height:30px}\n .atlas41 .r38-records,.atlas41 .r40-topics{scrollbar-width:none}\n .atlas41 .r38-records::-webkit-scrollbar,.atlas41 .r40-topics::-webkit-scrollbar{display:none}\n .atlas41 .r38-records{margin-top:0;gap:6px;padding-block:4px 2px}\n .atlas41 .r40-date-buttons button{width:32px;height:31px}\n .atlas41 .r40-date-buttons{gap:3px}\n .atlas41 .r40-browse{gap:5px}\n}\n@media(max-width:760px){\n .atlas41{--edge41:12px}\n body.atlas41{--edge41:12px}\n .atlas41 > header{padding:7px 10px;min-height:55px}\n .atlas41 .a39-mast{padding:0}\n .atlas41 .a39-mast .a41-compass{display:none}\n .atlas41 .a39-mast .brand{font-size:21px}\n .atlas41 .a39-mast .eyebrow{font-size:8px;letter-spacing:.02em;margin-top:2px}\n .atlas41 > header .nav>button,.atlas41 > header .nav>#atlasLibrary39{font-size:11.5px;margin:0;padding:5px 7px;min-height:36px}\n .atlas41 #atlasIndex39{width:min(342px,94vw);padding:14px 15px 0;gap:8px}\n .atlas41 #atlasIndex39>.eyebrow:after{display:none}\n .atlas41 #atlasIndex39>.eyebrow{margin-bottom:5px}\n .atlas41 #atlasIndex39 .a39-index-close{min-height:33px;padding:6px 10px;font-size:12px;top:11px}\n .atlas41 .stage .maptools,.atlas41 .stage.mn27-open .maptools{gap:1px;padding:3px;overflow:visible}\n .atlas41 .maptools>button{font-size:12px;min-height:37px;padding:5px 7px}\n .atlas41 .maptools :is(#zoomIn,#zoomOut){width:34px}\n .atlas41 .stage>.a39-panel{top:58px;max-height:calc(100% - 65px)}\n .atlas41 .stage #medallion{left:auto;right:12px;transform:none;bottom:58px;max-width:calc(100% - 142px);font-size:16px;padding:7px 9px;overflow-wrap:anywhere}\n .atlas41 .stage #medallion .symbol{font-size:15px;margin-right:6px}\n .atlas41 .stage #medallion small{font-size:10.5px;margin-top:2px}\n .atlas41 .stage :is(#worldLayers,#worldChronicleLaunch){font-size:13px;min-height:35px;bottom:11px;max-width:51%}\n .atlas41 .stage #worldLayers{right:12px}\n .atlas41 .stage #worldChronicleLaunch{left:12px}\n .atlas41 .stage #worldLayers small{display:none}\n .atlas41 footer.timeline{padding:6px 10px 7px}\n .atlas41 .timecontrols{gap:4px}\n .atlas41 .timecontrols>button{font-size:12px;min-height:36px;padding:4px 8px}\n .atlas41 #yearText{font-size:21px;min-width:0;margin-right:3px}\n .atlas41 .timecontrols #play{min-width:36px;padding:6px;font-size:0}\n .atlas41 #play:before{margin:-1px -5px 0 2px;border-left-width:10px;border-top-width:6px;border-bottom-width:6px}\n .atlas41 #play[data-playing=true]:before{margin:0;width:4px;height:12px}\n .atlas41 #yearSlider{height:24px;margin:0}\n .atlas41 .timelabels{font-size:10px;height:12px}\n .atlas41 .timelabels :is([data-year=\"5000\"],[data-year=\"3000\"],[data-year=\"1000\"]){display:none}\n .atlas41 .mn27 .mn27-body p,.atlas41 .drawer p{font-size:13.5px}\n .atlas41 .stage #mapNotes27{max-height:min(44dvh,336px)}\n .atlas41 .mn27 header {padding:12px 16px 0}\n .atlas41 .mn27 h2{font-size:23px;margin-top:5px}\n .atlas41 .modal .r40-claim{font-size:18px}\n .atlas41 #modalShade .modal:not(.terrain-modal){width:calc(100vw - 24px);max-width:calc(100vw - 24px);max-height:calc(100dvh - 28px);padding:20px}\n .atlas41 :is(.ti-panel,.dy-panel,.aw-chronicle,.ec-box){inset:0;border:0;border-radius:0}\n .atlas41 :is(.ti-head,.dy-head,.aw-ch-head,.ec-head){gap:8px;align-items:center;padding:12px 14px}\n .atlas41 :is(.ti-head,.dy-head,.aw-ch-head,.ec-head) h2{font-size:22px;line-height:1.15;margin:0}\n .atlas41 :is(.ti-head,.dy-head,.aw-ch-head,.ec-head) :is(.eyebrow,.dy-subtitle){display:none}\n .atlas41 :is(.ti-head,.dy-head,.aw-ch-head,.ec-head)>button{font-size:12px;min-height:35px;min-width:0;white-space:nowrap;padding:6px 9px;flex:none;max-width:none}\n .atlas41 :is(.ti-controls,.dy-controls,.aw-ch-controls){gap:6px;padding:10px 14px}\n .atlas41 :is(.ti-controls,.dy-controls,.aw-ch-controls) :is(input,select,button){font-size:12px;min-height:35px;padding:6px 8px}\n .atlas41 :is(.ti-controls,.dy-controls,.aw-ch-controls) input[type=number]{width:72px}\n .atlas41 .ti-controls #tiRegion{flex:1;max-width:100%;min-width:0}\n .atlas41 .ti-controls label[for=tiRegion]{flex:none}\n .atlas41 .ti-scope{padding:6px 14px 0;font-size:11.5px;line-height:1.42}\n .atlas41 .dy-controls :is(select,input[type=search]){flex:1 1 42%;min-width:0;max-width:100%}\n .atlas41 :is(.ti-tabs,.dy-tabs,.aw-ch-tabs){display:none}\n .atlas41 .a41-chapters{display:block;flex:none;margin:9px 14px 0;width:calc(100% - 28px);height:39px;min-width:0;font:500 13px/1.4 system-ui;background:#233e37;border:1px solid #a29b7480;color:#f6dba4;padding:5px 9px}\n .atlas41 :is(.ti-body,.dy-body,.aw-ch-body,.ec-body){padding:13px 14px 19px}\n .atlas41 :is(.ti-foot,.dy-foot,.aw-ch-foot,.ec-foot){padding:7px 14px;font-size:11.5px;line-height:1.45}\n .atlas41 .ti-overview{padding:10px 13px;gap:8px;margin-bottom:10px;flex-direction:column;align-items:flex-start}\n .atlas41 .ti-overview h3{font-size:22px}\n .atlas41 .ti-overview-metrics{gap:18px}\n .atlas41 .ti-overview-metric{display:flex;align-items:baseline;gap:6px}\n .atlas41 .ti-overview-metric strong{font-size:22px}\n .atlas41 .ti-overview-metric span{font-size:11.5px}\n .atlas41 .ti-body>.ti-note,.atlas41 .dy-body>:is(.dy-intro,.dy-stats){font-size:12.5px;line-height:1.55;margin-bottom:7px}\n .atlas41 :is(.ti-card,.dy-card,.aw-ch-card,.ec-card){padding:15px 16px}\n .atlas41 :is(.ti-card,.dy-card,.aw-ch-card) h3{font-size:22px;margin:5px 0 10px}\n .atlas41 .aw-ch-hero{padding:13px 16px;gap:8px}\n .atlas41 .aw-ch-hero strong{font-size:36px}\n .atlas41 .aw-ch-controls label:first-child{width:100%}\n .atlas41 .aw-ch-controls label select{flex:1;max-width:100%;min-width:0}\n .atlas41 .aw-ch-counts{gap:11px 0}\n .atlas41 .aw-ch-count dt{font-size:11px}\n .atlas41 .aw-ch-count dd{font-size:25px}\n .atlas41 .aw-info-heading{flex-direction:row;flex-wrap:wrap}\n}\n@media(max-width:405px){\n .atlas41 > header{padding-inline:8px}\n .atlas41 .a39-mast .brand{font-size:19px}\n .atlas41 .a39-mast .eyebrow{font-size:7.5px;letter-spacing:.01em}\n .atlas41 > header .nav>button,.atlas41 > header .nav>#atlasLibrary39{font-size:11px;padding-inline:5px}\n .atlas41 .maptools>button{padding-inline:6px}\n .atlas41 .timecontrols :is(#earlier,#later){min-width:30px;padding:4px 6px}\n .atlas41 .timecontrols>button{font-size:11.5px}\n .atlas41 .r40-title h2{font-size:19px}\n}\n@media(max-width:360px){\n .atlas41 > header {align-items:flex-start;gap:4px;padding-block:5px}\n .atlas41 .a39-mast .brand{font-size:18px}\n .atlas41 > header .nav {gap:6px}\n .atlas41 > header .nav>button,.atlas41 > header .nav>#atlasLibrary39{min-height:32px;padding-inline:8px}\n .atlas41 .maptools>button{font-size:11.5px;padding-inline:5px}\n .atlas41 .stage .maptools :is(#zoomIn,#zoomOut){width:31px}\n .atlas41 #yearText{font-size:19px}\n .atlas41 .timecontrols{gap:3px}\n .atlas41 .timecontrols>button{padding:4px 6px}\n .atlas41 .stage #worldLayers{padding-inline:6px!important}\n .atlas41 .r38-filters :is(input,select){height:28px}\n .atlas41 .r38-records .r38-entry{height:78px;gap:2px;padding-block:4px}\n .atlas41 .r40-topics button{min-height:28px}\n .atlas41 #atlasIndex39{gap:6px}\n .atlas41 .ti-overview-metrics{gap:10px}\n .atlas41 .ti-overview-metric span{font-size:11px}\n}\n@media(max-height:610px) {\n .atlas41 #atlasIndex39:not(.aw-landscape-editor-open){overflow-y:auto}\n .atlas41 #atlasIndex39 .a41-stack{flex:1 0 auto;overflow:visible}\n .atlas41 :is(.ti-panel,.dy-panel,.aw-chronicle,.ec-box){overflow:auto;display:block}\n .atlas41 :is(.ti-head,.dy-head,.aw-ch-head,.ec-head){position:sticky;top:0;z-index:2;padding-block:8px}\n .atlas41 :is(.ti-body,.dy-body,.aw-ch-body,.ec-body,.ec-main){overflow:visible;display:block;height:auto}\n .atlas41 :is(.ti-panel,.dy-panel,.aw-chronicle,.ec-box).hidden{display:none}\n .atlas41 .stage #mapNotes27{max-height:calc(100dvh - 155px);overflow:auto}\n .atlas41 #mapNotes27 .mn27-body{flex-shrink:0;overflow:visible}\n body.atlas41 #religionAtlas38{max-height:43dvh;overflow-y:auto}\n .atlas41 footer.timeline{padding-block:3px}\n .atlas41 .stage #medallion{bottom:52px}\n}\n@media(max-height:480px) {\n .atlas41 > header {padding-block:4px;min-height:43px}\n .atlas41 .a39-mast .eyebrow,.atlas41 .timelabels{display:none}\n .atlas41 .a39-mast .brand{font-size:20px}\n .atlas41 .a39-mast .a41-compass{width:34px;height:34px}\n .atlas41 .timecontrols>button {min-height:30px}\n .atlas41 #yearSlider{height:19px}\n body.atlas41 #religionAtlas38{max-height:40dvh}\n .atlas41 .stage .a39-panel{position:fixed;top:52px;max-height:calc(100dvh - 62px);z-index:18}\n .atlas41 .stage .maptools{top:5px}\n}\n/* Keep the two date arrows, the cartographic scale and the exact-year controls clear. */\n.atlas41 .r40-date-buttons {flex:none}\n.atlas41 .stage .coords{bottom:90px;pointer-events:none}\n.atlas41 #worldLayerPanel{top:65px;bottom:68px;max-height:calc(100% - 80px);background:var(--panel41);scrollbar-width:thin}\n.atlas41 #worldLayerPanel :is(label,p,button:not(.close)){font-size:13px}\n.atlas41 #worldLayerPanel h2{margin-top:5px}\n.atlas41 .a41-links [hidden]{display:none!important}\n.atlas41 .r38-tools .r38-filters select{max-width:100%}\n.atlas41 .stage .maptools>button,.atlas41 .a39-options>*{line-height:1.25}\n.atlas41 #atlasIndex39{min-height:0}\n.atlas41 #atlasIndex39.a41-short:not(.aw-landscape-editor-open){overflow-y:auto}\n.atlas41 #atlasIndex39.a41-short .a41-stack{flex:none;overflow:visible}\n@media(max-width:760px){\n .atlas41 #worldLayerPanel{top:58px;bottom:53px;max-height:calc(100% - 64px)}\n .atlas41 .ti-controls {display:grid;grid-template-columns:auto 1fr auto 1fr 1fr;align-items:center}\n .atlas41 .ti-controls label[for=tiYear]{display:none}\n .atlas41 .ti-controls #tiYear{grid-column:1;grid-row:1}\n .atlas41 .ti-controls button:nth-of-type(1){grid-column:3;grid-row:1}\n .atlas41 .ti-controls button:nth-of-type(2){grid-column:4;grid-row:1}\n .atlas41 .ti-controls button:nth-of-type(3){grid-column:5;grid-row:1}\n .atlas41 .ti-controls label[for=tiRegion]{grid-column:1;grid-row:2}\n .atlas41 .ti-controls #tiRegion{grid-column:2/-1;grid-row:2;width:100%}\n .atlas41 .ti-controls button:nth-of-type(n+2){font-size:0;min-width:34px;padding:5px}\n .atlas41 .ti-controls button:nth-of-type(2):before{content:'\u2039 Earlier';font-size:12px}\n .atlas41 .ti-controls button:nth-of-type(3):before{content:'Later \u203a';font-size:12px}\n .atlas41 .ti-controls button:nth-of-type(1){padding-inline:9px}\n .atlas41 .ti-controls label[for=tiRegion]{padding-left:1px}\n .atlas41 .ti-controls #tiYear{width:68px}\n .atlas41 .r40-topics{flex:1 1 auto}\n .atlas41 .r40-topics:after{content:\"\";min-width:6px}\n}\n@media(max-width:360px){\n .atlas41 .ti-controls{gap:5px;padding:9px 10px}\n .atlas41 .ti-controls button:nth-of-type(1){padding-inline:6px}\n .atlas41 .ti-controls button:nth-of-type(2):before{content:'\u2039';font:21px/1 Georgia,serif}\n .atlas41 .ti-controls button:nth-of-type(3):before{content:'\u203a';font:21px/1 Georgia,serif}\n .atlas41 .stage #medallion{font-size:15px}\n}\n@media(max-height:480px){\n .atlas41 #worldLayerPanel{position:fixed;inset:52px 10px 10px auto;max-height:none;z-index:20}\n .atlas41 .stage .coords{display:none}\n .atlas41 #atlasIndex39:not(.aw-landscape-editor-open){container-type:normal}\n}\n/* The study date and north indicator have independent space. Keep every study control available. */\n.atlas41 #livingWorld .lw-head{height:auto;min-height:66px;background:linear-gradient(110deg,#173832,#0c2329);gap:16px;padding:12px var(--edge41)}\n.atlas41 #livingWorld .lw-title{font:26px/1.15 Georgia,serif;letter-spacing:.025em;color:var(--paper41)}\n.atlas41 .lw-head .lw-back{font-size:13px;flex:none;min-height:36px}\n.atlas41 #livingWorld .lw-sidebar{background:var(--panel41);scrollbar-color:#69847a transparent;scrollbar-width:thin}\n.atlas41 .lw-sidebar :is(.eyebrow,.lw-badge){font-size:11px}\n.atlas41 .lw-sidebar :is(.lw-note,.fd-note,.lw-help,.lw-chip,.lw-layergrid){font-size:12px;line-height:1.55}\n.atlas41 #livingWorld .lw-copy{font-size:13px;line-height:1.62;color:#cfdbd2}\n.atlas41 #livingWorld .lw-select{font-size:14px;min-height:37px;margin-block:6px;background:#102829;border-color:#76958699}\n.atlas41 .lw-sidebar h3{font-size:20px;color:#e1c388}\n.atlas41 .lw-sidebar h2{margin:6px 0 5px}\n.atlas41 .lw-sidebar .fd-timeline{background:#99ac8010;border-color:#90ad885c;padding:12px}\n.atlas41 #lwViewport .lw-topbar{display:flex;flex-wrap:nowrap;overflow-x:auto;pointer-events:auto;max-width:100%;scrollbar-width:thin;scrollbar-color:#67898182 transparent}\n.atlas41 #lwViewport .lw-topbar button{white-space:nowrap;flex:none;background:#102826f0;padding:7px 10px;min-height:34px;font-size:12px}\n.atlas41 #lwViewport .lw-north{top:66px;right:15px;border-radius:5px}\n.atlas41 #lwViewport #fdCurrent{top:66px;right:65px;max-width:calc(100% - 82px);border-radius:5px 0 0 5px;font-size:12px}\n.atlas41 #lwViewport #fdCurrent small{font-size:11px}\n.atlas41 #livingWorld .lw-footer{color:#bfcec1;background:#0b2124;font-size:11px}\n.atlas41 #livingWorld .lw-scale{overflow:hidden}\n.atlas41 #livingWorld #lwScaleBar{max-width:100%}\n@media(max-width:760px){\n .atlas41 #livingWorld .lw-head{min-height:50px;gap:8px;padding:7px 12px}\n .atlas41 #livingWorld .lw-title{font-size:19px;white-space:nowrap}\n .atlas41 #livingWorld .lw-head :is(small,.lw-badge){display:none}\n .atlas41 .lw-head .lw-back{padding:7px 9px;font-size:12px}\n .atlas41 #lwViewport .lw-topbar{top:9px;left:9px;right:9px}\n .atlas41 #lwViewport #fdCurrent{top:54px;right:53px;max-width:calc(100% - 63px);padding:6px 9px;font-size:11px}\n .atlas41 #lwViewport #fdCurrent small{font-size:10px}\n .atlas41 #lwViewport .lw-north{top:54px;right:9px;width:38px;height:47px;font-size:15px}\n .atlas41 #livingWorld .lw-footer{height:auto;padding:6px 12px;line-height:1.5}\n .atlas41 #livingWorld .lw-scale{font-size:10px;max-width:68%;padding:7px 9px}\n .atlas41 #livingWorld .lw-layergrid{grid-template-columns:repeat(auto-fit,minmax(112px,1fr))}\n}\n@media(max-width:640px) and (min-height:481px){\n .atlas41 #livingWorld .lw-main{flex-direction:column}\n .atlas41 #livingWorld .lw-sidebar{flex:0 0 34%;width:100%;min-width:0;min-height:0;border:0;border-bottom:1px solid var(--line41);padding:12px 15px}\n .atlas41 #livingWorld .lw-sidebar h2{display:inline-block;margin:0 12px 6px 0;font-size:24px}\n .atlas41 #livingWorld .lw-studydate{display:inline-block;font-size:18px}\n .atlas41 #livingWorld .lw-viewport{min-height:0}\n}\n@media(max-height:540px) and (min-width:490px){\n body.atlas41 #religionAtlas38{position:fixed;z-index:13;right:9px;top:calc(var(--a41-header,62px) + 6px);max-height:calc(100dvh - var(--a41-header,62px) - 13px);width:clamp(310px,43vw,405px);border:1px solid #97a28699;border-radius:9px;box-shadow:0 8px 24px #08202666;padding:6px 10px 10px;overscroll-behavior:contain}\n .atlas41 #religionAtlas38 .r38-tools{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px}\n .atlas41 #religionAtlas38 .r38-filters{display:grid;width:100%;max-width:100%;grid-template-columns:1fr 1fr;grid-area:2/1/3/3;gap:5px}\n .atlas41 #religionAtlas38 .r38-filters :is(input,select){width:100%;min-width:0;height:30px;font-size:12px}\n .atlas41 #religionAtlas38 .r38-filters input{grid-column:1/-1}\n .atlas41 #religionAtlas38 .r40-count{display:none}\n .atlas41 #religionAtlas38 .r40-title h2{font-size:19px}\n .atlas41 #religionAtlas38 .r38-entry{flex-basis:217px}\n .atlas41 #religionAtlas38 .r38-records{padding:4px 0}\n .atlas41 #livingWorld .lw-head{min-height:42px;padding-block:5px}\n .atlas41 #livingWorld .lw-footer{display:none}\n}\n";document.head.append(style)})();
/* Shared reading layout. All counts come from the same scoped date query as the timeline. */
(() => {
  'use strict';
  if (!document.body.classList.contains('atlas39')) return;
  const get = id => document.getElementById(id);
  const make = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  };
  const svg = (path, cls='') => {
    const ns = 'http://www.w3.org/2000/svg';
    const icon = document.createElementNS(ns, 'svg');
    icon.setAttribute('viewBox','0 0 24 24');
    icon.setAttribute('aria-hidden','true');
    icon.setAttribute('class',cls);
    const line = document.createElementNS(ns,'path');
    line.setAttribute('d',path);
    icon.append(line);
    return icon;
  };
  const icons = {
    dynasties:'M4 18h16M5 15 3 6l6 4 3-7 3 7 6-4-2 9ZM7 21h10',
    kingdoms:'M3 20h18M5 17h14M6 15V9m4 6V9m4 6V9m4 6V9M2 7l10-4 10 4Z',
    cities:'M3 20V10h4v10m1-10V5h2v2h4V5h2v5m1 10V10h4v10ZM10 20v-5a2 2 0 0 1 4 0v5M4 13h2m12 0h2',
    ecology:'M4 21 16 9M7 18C2 5 15 7 21 3c0 12-6 17-14 15ZM11 14l-.4-4M11 14l5 .2',
    religion:'M12 2l2.7 7.3L22 12l-7.3 2.7L12 22l-2.7-7.3L2 12l7.3-2.7ZM5 5l1 1m12 0 1-1m0 14-1-1M6 18l-1 1'
  };
  const emblem = svg('M12 1v3m0 16v3M1 12h3m16 0h3M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M12 3a9 9 0 1 0 .01 0ZM12 5l1.7 5.3L19 12l-5.3 1.7L12 19l-1.7-5.3L5 12l5.3-1.7ZM12 5v14M5 12h14','a41-compass');
  document.querySelector('.a39-mast').prepend(emblem);
  const fields = get('search');
  const lens = make('div','a41-search');
  fields.before(lens);
  lens.append(svg('M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6'),fields);
  get('allDates').nextSibling.textContent = ' Include all dates and undated records';
  const resultList = get('results');
  const stack = make('div','a41-stack');
  resultList.before(stack);
  const connections = make('section','a41-links');
  const label = make('h3','');
  connections.append(label);
  stack.append(resultList,connections);
  const topics = [
    ['kingdoms','Kingdoms & periods'],['cities','Cities & connections'],
    ['ecology','Ecology'],['religion','Religion & ritual'],['dynasties','Dynasties & relationships']
  ];
  const choices = topics.map(([id,name]) => {
    const b = make('button','');
    b.type = 'button';
    b.dataset.sector = id;
    const total = make('strong','');
    b.append(svg(icons[id]),make('span','',name),total,svg('M8 5l7 7-7 7','a41-arrow'));
    b.onclick = () => {
      const trigger = document.querySelector('.a39-index');
      if (trigger?.getAttribute('aria-expanded') === 'true') trigger.click();
      window.timelineIntegrator.open({sector:id,regionId:get('region').value});
      const undated = document.querySelector('.ti-mode input[type=checkbox]');
      if (undated?.checked) undated.click();
      get('tiBody').scrollTop = 0;
    };
    connections.append(b);
    return {id,name,b,total};
  });
  const slider = get('yearSlider');
  const time = document.querySelector('footer.timeline');
  const tabs = get('tabs');
  let lastKey = '', lastScope = '', pending = 0;
  const searchHints = {People:'Find a person or dynasty',Places:'Find a place',Events:'Find an event',Exchange:'Find a route or good'};
  function sync() {
    pending = 0;
    const year = window.mapView.year;
    const region = get('region').value;
    const topic = tabs.querySelector('.active')?.textContent || 'People';
    const all = get('allDates').checked;
    const query = fields.value.trim();
    const scope = [region,topic,all,query].join('|');
    if (scope !== lastScope) stack.scrollTop = 0;
    lastScope = scope;
    fields.placeholder = searchHints[topic] || 'Search the atlas';
    for (const b of tabs.children) b.setAttribute('aria-pressed', String(b.classList.contains('active')));
    slider.style.setProperty('--a41-progress',(100 * slider.value / slider.max)+'%');
    slider.setAttribute('aria-valuetext',year+' BCE');
    const n = resultList.querySelectorAll('button.result').length;
    const counter = get('resultCount');
    const caption = n + (n===1?' record':' records') + '  ·  ' + (all?'All dates':topic==='Places'&&year<=3200?'Place index':year+' BCE');
    if (counter.textContent !== caption) counter.textContent = caption;
    const hidden = !!query || all || n>5 || !window.timelineIntegrator || !window.AncientWorldsTimeline;
    connections.hidden = hidden;
    if (hidden) return;
    const key = [year,region].join('|');
    if (lastKey === key) return;
    const view = window.AncientWorldsTimeline.atYear(window.timelineIntegrator.index,year,region);
    lastKey = key;
    label.textContent = 'Evidence at '+year+' BCE';
    let visible = 0;
    for (const {id,b,name,total} of choices) {
      const count = view.counts[id];
      b.hidden = !count;
      if (!count) continue;
      visible++;
      total.textContent = count;
      b.setAttribute('aria-label',name+' · '+count+(count===1?' dated record':' dated records')+' at '+year+' BCE. Open shared timeline');
    }
    label.hidden = !visible;
  }
  // A results refresh also follows every date, region or tab change. No polling during map gestures.
  new MutationObserver(() => { if (!pending) pending = requestAnimationFrame(sync); }).observe(resultList,{childList:true});
  sync();

  // Short, accurately spaced scale labels. The thumb remains a native range input.
  const scale = time.querySelector('.timelabels');
  scale.replaceChildren();
  scale.setAttribute('aria-hidden','true');
  for (const y of [6000,5000,4000,3000,2000,1000,500]) {
    const mark = make('span','',y+(y===6000 || y===500?' BCE':''));
    mark.dataset.year = y;
    mark.style.left = (6000-y)/55+'%';
    scale.append(mark);
  }
  const play = get('play');
  const reflect = () => {
    play.dataset.playing = String(!/^play/i.test(play.textContent));
    play.setAttribute('aria-label',play.textContent);
  };
  new MutationObserver(reflect).observe(play,{childList:true,characterData:true,subtree:true});
  reflect();
  const ritualSearch = document.querySelector('.r38-filters input');
  if (ritualSearch) ritualSearch.placeholder = 'Search sites and practices';
  const list = document.querySelector('.r38-records');
  if (list) {
    list.setAttribute('role','region');
    list.addEventListener('keydown',e=>{
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(e.key) || !e.target.matches('.r38-entry')) return;
      const target = e.key==='Home' ? list.firstElementChild : e.key==='End' ? list.lastElementChild :
        e.key==='ArrowLeft' ? e.target.previousElementSibling : e.target.nextElementSibling;
      if (!target) return;
      e.preventDefault();
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'nearest',inline:'nearest'});
    });
  }
  // Make every chapter reachable at narrow widths without horizontal swiping.
  for (const menu of document.querySelectorAll('.ti-tabs,.dy-tabs,.aw-ch-tabs')) {
    const choice = make('select','a41-chapters');
    choice.setAttribute('aria-label',menu.getAttribute('aria-label') || 'Chapter');
    menu.after(choice);
    const update = () => {
      const buttons = Array.from(menu.querySelectorAll('button'));
      const labels = buttons.map(b=>b.textContent);
      if (choice.options.length !== labels.length || labels.some((t,i)=>t!==choice.options[i].text)) {
        choice.replaceChildren(...labels.map((t,i)=>new Option(t,String(i))));
      }
      const active = buttons.findIndex(b=>b.classList.contains('active')||b.getAttribute('aria-pressed')==='true');
      choice.selectedIndex = Math.max(0,active);
    };
    update();
    new MutationObserver(update).observe(menu,{childList:true,subtree:true,attributes:true,attributeFilter:['class','aria-pressed']});
    choice.onchange = () => {
      const b = menu.querySelectorAll('button')[choice.selectedIndex];
      if (!b) return;
      b.click();
      if (choice.offsetWidth) choice.focus({preventScroll:true});
    };
  }
  for (const b of document.querySelectorAll('.ti-controls button')) b.setAttribute('aria-label',b.textContent);
  const dynSearch = document.querySelector('.dy-controls input[type=search]');
  if (dynSearch) dynSearch.placeholder = 'Find a dynasty or person';
  const tiBody = get('tiBody');
  function context() {
    const note = tiBody.querySelector(':scope > .ti-overview + .ti-note + .ti-section-note');
    if (!note || !tiBody.querySelector('.ti-mode')) return;
    const details = make('details','a41-method');
    details.append(make('summary','','How to read the counts'));
    note.before(details);
    details.append(note);
  }
  new MutationObserver(context).observe(tiBody,{childList:true});
  context();
  // Allow a short index to scroll from its first filter through its final result.
  const sidebar = get('atlasIndex39');
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(([entry]) => sidebar.classList.toggle('a41-short',entry.contentRect.height < 325)).observe(sidebar);
  }
  const mast = document.querySelector('body > header');
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => document.body.style.setProperty('--a41-header',mast.offsetHeight+'px')).observe(mast);
  }
  const short = matchMedia('(max-height:540px) and (min-width:490px)');
  const shutRitual = () => {
    if (short.matches && get('religionAtlasOpen')?.getAttribute('aria-expanded')==='true') {
      const active = document.activeElement;
      get('religionAtlasOpen').click();
      if (active?.isConnected && !get('religionAtlas38').contains(active)) active.focus({preventScroll:true});
    }
  };
  // A landscape phone uses a floating reading shelf. Dismiss it when returning to the map.
  get('stage').addEventListener('pointerdown',shutRitual,true);
  get('modal').addEventListener('click',e=>{
    if (e.target.closest('.r38-actions button') && e.target.textContent.startsWith('Locate')) shutRitual();
  });
  document.querySelector('.lw-title').textContent='Ancient Worlds';
  document.body.classList.add('atlas41');
})();
