'use strict';
const $=id=>document.getElementById(id), canvas=$('canvas'), ctx=canvas.getContext('2d');
const W=1880,H=878,G=18,P=(W-G)/2,TOP=101,MAXH=H-TOP;
const empty=()=>({image:null,name:'',temp:'',lines:[],revision:0,status:'',footer:null,manualCrop:''});
let panels=[empty(),empty()], history=[], rects=[], drawing=null, enabled=true;
const limit=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
// Locate the original instrument's light-grey metadata strip, without assuming image size.
function footerBoundary(scores,edges,start,height){
  const n=scores.length,minRows=Math.max(8,Math.floor(height*.015)),tail=Math.max(3,Math.floor(height*.008));
  const sum=new Float64Array(n+1),edgeSum=new Float64Array(n+1);
  for(let i=0;i<n;i++){sum[i+1]=sum[i]+scores[i];edgeSum[i+1]=edgeSum[i]+edges[i]}
  const avg=(a,b)=>(sum[b]-sum[a])/(b-a);
  if(n<minRows+3||avg(Math.max(0,n-tail),n)<.85)return null;
  for(let i=3;i<n-minRows;i++){
    if(scores[i]<.85||avg(i-3,i)>.65||avg(i,n)<.55||(edgeSum[n]-edgeSum[i])/(n-i)<.75||avg(i,i+minRows)<.5)continue;
    // Text must interrupt the otherwise uniform grey strip.
    let textRows=0;for(let k=i;k<n;k++)if(scores[k]<.96)textRows++;
    if(textRows<3)continue;
    return start+i;
  }
  return null;
}
function findFooter(im){
  const h=im.naturalHeight,w=im.naturalWidth,start=Math.floor(h*.60),sw=Math.min(w,256),sh=h-start;
  const probe=document.createElement('canvas');probe.width=sw;probe.height=sh;
  const g=probe.getContext('2d',{willReadFrequently:true});g.drawImage(im,0,start,w,sh,0,0,sw,sh);
  const {data}=g.getImageData(0,0,sw,sh),scores=[],edges=[],edgeStart=Math.floor(sw*.9);
  for(let y=0;y<sh;y++){
    let count=0,edge=0;for(let x=0;x<sw;x++){
      const k=(y*sw+x)*4;
      if(Math.max(Math.abs(data[k]-211),Math.abs(data[k+1]-211),Math.abs(data[k+2]-211))<=12&&data[k+3]>=250){count++;if(x>=edgeStart)edge++}
    }
    scores.push(count/sw);edges.push(edge/(sw-edgeStart));
  }
  return footerBoundary(scores,edges,start,h);
}
function cropFraction(p){
  if(p.manualCrop!=='')return limit(Number(p.manualCrop)||0,0,50)/100;
  return p.image&&p.footer!==null?(p.image.naturalHeight-p.footer)/p.image.naturalHeight:0;
}
function updateCropInfo(){
  panels.forEach((p,i)=>{
    const input=$('crop'+i),info=$('cropInfo'+i);
    const auto=p.image&&p.footer!==null?100*(p.image.naturalHeight-p.footer)/p.image.naturalHeight:null;
    input.placeholder=auto===null?'Auto':auto.toFixed(2)+' (auto)';
    info.textContent=!p.image?'':p.manualCrop!==''?'Manual crop: '+(100*cropFraction(p)).toFixed(2)+'%':auto!==null?'Detected footer: '+auto.toFixed(2)+'%':'No footer detected — adjust manually if needed.';
  });
}

function geometry(im,i,crop){
  const x=i*(P+G), sourceW=im?.naturalWidth||P, sourceH=im?.naturalHeight||MAXH;
  const scale=Math.min(P/sourceW,MAXH/(sourceH*(1-crop)));
  const w=sourceW*scale,h=sourceH*(1-crop)*scale;
  return {x:x+(P-w)/2,y:TOP+(MAXH-h)/2,w,h,fullH:sourceH*scale};
}
function paint(line,r){
  ctx.save();ctx.beginPath();ctx.rect(r.x,r.y,r.w,r.h);ctx.clip();
  ctx.strokeStyle='#f00000';ctx.lineWidth=line.width;ctx.lineCap='round';ctx.beginPath();
  ctx.moveTo(r.x+line.x1*r.w,r.y+line.y1*r.fullH);ctx.lineTo(r.x+line.x2*r.w,r.y+line.y2*r.fullH);ctx.stroke();ctx.restore();
}
function temperatureLabel(t){return t.trim()?t.trim().replace(/^-/, '−')+' °C':''}
// Format explicit chemical formula tokens without altering run codes or concentration numbers.
const formulae=['NaCl','KCl','CaCl2','MgCl2','LiCl','NaF','KF','CaF2','LiF','NaBr','KBr','NaI','KI','Na2CO3','K2CO3','CaCO3','MgCO3','Li2CO3','NaHCO3','KHCO3','Na2SO4','K2SO4','CaSO4','MgSO4','Na3PO4','K3PO4','Ca3(PO4)2','Na2HPO4','NaH2PO4','H2O','CO2','SiO2','Al2O3','La2O3','Nd2O3','Yb2O3','Y2O3','NaOH','KOH','Ca(OH)2'];
const subscriptDigits='₀₁₂₃₄₅₆₇₈₉';
const formulaMap=new Map(formulae.map(f=>[f.toLowerCase(),f.replace(/\d/g,d=>subscriptDigits[Number(d)])]));
// All listed formulae contain only letters, digits and optional parentheses.
const alternatives=formulae.slice().sort((a,b)=>b.length-a.length).map(f=>Array.from(f,c=>c==='('||c===')'?'\\'+c:/\d/.test(c)?'['+c+subscriptDigits[Number(c)]+']':c).join(''));
const formulaPattern=new RegExp('(^|[^A-Za-z0-9₀-₉])('+alternatives.join('|')+')(?![A-Za-z0-9₀-₉])','gi');
function formatSampleName(text){
  return text.replace(formulaPattern,(_,prefix,formula)=>prefix+formulaMap.get(formula.toLowerCase().replace(/[₀-₉]/g,d=>String(subscriptDigits.indexOf(d)))));
}
function render(){
  ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.fillStyle='#111';ctx.textBaseline='top';ctx.textAlign='left';ctx.font='bold 40px Arial';
  ctx.fillText(formatSampleName($('sample').value.trim()),0,6,W);
  rects=[];
  panels.forEach((p,i)=>{
    const crop=cropFraction(p),x=i*(P+G),r=geometry(p.image,i,crop);rects.push(r);
    ctx.fillStyle='#111';ctx.textAlign='left';ctx.font='bold 34px Arial';ctx.fillText('AB'[i],x,61);
    ctx.textAlign='right';ctx.font='34px Arial';ctx.fillText(temperatureLabel(p.temp),x+P,61,P-60);ctx.textAlign='left';
    if(p.image){
      ctx.drawImage(p.image,0,0,p.image.naturalWidth,p.image.naturalHeight*(1-crop),r.x,r.y,r.w,r.h);
      p.lines.forEach(l=>paint(l,r));if(drawing?.panel===p)paint(drawing,r);
    }else{
      ctx.fillStyle='#eef1f4';ctx.fillRect(x,TOP,P,MAXH);ctx.fillStyle='#748090';ctx.font='34px Arial';ctx.textAlign='center';ctx.fillText('Drop image '+'AB'[i],x+P/2,TOP+MAXH/2-20);ctx.textAlign='left';
    }
  });
  $('copy').disabled=$('download').disabled=!panels.every(p=>p.image);
}
function sync(){
  panels.forEach((p,i)=>{$('drop'+i).querySelector('span').textContent=p.name||('Drop image '+'AB'[i]+' or browse');$('temp'+i).value=p.temp;$('ocr'+i).textContent=p.status;});
  panels.forEach((p,i)=>{$('crop'+i).value=p.manualCrop});updateCropInfo();
  render();
}
function point(e){const b=canvas.getBoundingClientRect();return {x:(e.clientX-b.left)*W/b.width,y:(e.clientY-b.top)*H/b.height}}
function rel(p,r){return {x:limit((p.x-r.x)/r.w,0,1),y:limit((p.y-r.y)/r.fullH,0,r.h/r.fullH)}}
canvas.addEventListener('pointerdown',e=>{
  if(!enabled||e.button!==0||drawing)return;const p=point(e),i=rects.findIndex((r,i)=>panels[i].image&&p.x>=r.x&&p.x<=r.x+r.w&&p.y>=r.y&&p.y<=r.y+r.h);
  if(i<0)return;const q=rel(p,rects[i]);drawing={panel:panels[i],x1:q.x,y1:q.y,x2:q.x,y2:q.y,width:limit(Number($('stroke').value)||3,1,20),pointer:e.pointerId};canvas.setPointerCapture(e.pointerId);render();
});
canvas.addEventListener('pointermove',e=>{if(!drawing||e.pointerId!==drawing.pointer)return;const i=panels.indexOf(drawing.panel);if(i<0)return;const q=rel(point(e),rects[i]);drawing.x2=q.x;drawing.y2=q.y;render()});
canvas.addEventListener('pointerup',e=>{if(!drawing||e.pointerId!==drawing.pointer)return;const {panel,pointer,...line}=drawing;if(Math.hypot(line.x1-line.x2,line.y1-line.y2)>.002){panel.lines.push(line);history.push(panel)}drawing=null;render()});
canvas.addEventListener('pointercancel',()=>{drawing=null;render()});
canvas.style.cursor='crosshair';
$('draw').onclick=()=>{enabled=!enabled;$('draw').classList.toggle('active',enabled);$('draw').setAttribute('aria-pressed',String(enabled));$('draw').textContent='Red line: '+(enabled?'on':'off');canvas.style.cursor=enabled?'crosshair':'default'};
$('undo').onclick=()=>{if(history.length)history.pop().lines.pop();render()};
$('clear').onclick=()=>{panels.forEach(p=>p.lines=[]);history=[];drawing=null;render()};
$('swap').onclick=()=>{drawing=null;panels.reverse();sync()};
$('reset').onclick=()=>{drawing=null;panels=[empty(),empty()];history=[];$('sample').value='';$('exportStatus').textContent='';sync()};
$('sample').addEventListener('input',render);
for(let i=0;i<2;i++)$('crop'+i).addEventListener('input',e=>{panels[i].manualCrop=e.target.value;updateCropInfo();render()});
$('resetCrop').onclick=()=>{panels.forEach(p=>p.manualCrop='');sync()};
async function load(i,file){
  if(!file)return;
  const previous=panels[i],p=empty();panels[i]=p;history=history.filter(x=>x!==previous);drawing=null;
  p.name=file.name;p.status='Loading image…';sync();
  const url=URL.createObjectURL(file);
  try{const im=new Image();im.src=url;await im.decode();if(!panels.includes(p))return;p.image=im;try{p.footer=findFooter(im)}catch(e){p.footer=null}p.status='';sync();if($('autoOCR').checked)detect(p)}
  catch(e){if(panels.includes(p)){p.status='Cannot read image — try PNG, JPEG or WebP';sync()}}
  finally{URL.revokeObjectURL(url)}
}
for(let i=0;i<2;i++){
  const drop=$('drop'+i),input=$('file'+i);
  input.onchange=()=>{load(i,input.files[0]);input.value=''};
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};
  drop.ondragleave=()=>drop.classList.remove('over');
  drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');load(i,e.dataTransfer.files[0])};
  $('temp'+i).oninput=e=>{panels[i].temp=e.target.value;panels[i].revision++;render()};
  $('detect'+i).onclick=()=>detect(panels[i]);
}
let engine,queue=Promise.resolve();
function getOCR(){
  if(!engine)engine=new Promise((resolve,reject)=>{
    const start=()=>window.Tesseract.createWorker('eng',1,{workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',langPath:'https://tessdata.projectnaptha.com/4.0.0'}).then(resolve,reject);
    if(window.Tesseract){start();return}
    const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';s.onload=start;s.onerror=()=>reject(new Error('OCR unavailable'));document.head.appendChild(s);
  }).catch(e=>{engine=null;throw e});return engine;
}
function parseTemperature(text){
  const m=text.replace(/[−–—]/g,'-').match(/\bTemp\s*[:=]?\s*([+-]?\s*\d+(?:[.,]\d+)?)\s*°?\s*C\b/i);
  return m?m[1].replace(/\s/g,'').replace(',','.').replace(/^-/,'−'):null;
}
function detect(p){
  if(!p.image){p.status='Load an image first';sync();return}
  const rev=++p.revision;p.status='Reading footer…';sync();
  queue=queue.catch(()=>{}).then(async()=>{
    if(!panels.includes(p)||p.revision!==rev)return;
    try{
      const im=p.image,w=im.naturalWidth,h=im.naturalHeight,y=p.footer!==null?p.footer:Math.floor(h*.75),ch=h-y;
      const scale=Math.min(3,Math.max(1,3000/w));
      const part=document.createElement('canvas');part.width=Math.round(w*scale);part.height=Math.round(ch*scale);
      const pc=part.getContext('2d');pc.filter='grayscale(1) contrast(1.7)';pc.drawImage(im,0,y,w,ch,0,0,part.width,part.height);
      const worker=await getOCR(),{data}=await worker.recognize(part);
      if(!panels.includes(p)||p.revision!==rev)return;
      const value=parseTemperature(data.text);
      if(value!==null){p.temp=value;p.status='Detected — verify against original'}
      else p.status='Not detected — enter manually';
      sync();
    }catch(e){if(panels.includes(p)&&p.revision===rev){p.status='OCR unavailable — enter manually';sync()}}
  });
}
// PNG physical resolution: 1880 pixels / 0.145 m; replace pHYs with calibrated dimensions.
function crc32(bytes){let c=0xffffffff;for(const b of bytes){c^=b;for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0)}return (c^0xffffffff)>>>0}
async function withPrintSize(blob){
  const a=new Uint8Array(await blob.arrayBuffer()),view=new DataView(a.buffer),parts=[a.slice(0,8)];
  const chunk=new Uint8Array(21),v=new DataView(chunk.buffer);v.setUint32(0,9);chunk.set([112,72,89,115],4);v.setUint32(8,12966);v.setUint32(12,12966);chunk[16]=1;v.setUint32(17,crc32(chunk.subarray(4,17)));
  for(let o=8;o+12<=a.length;){const len=view.getUint32(o),end=o+len+12,type=String.fromCharCode(...a.subarray(o+4,o+8));if(end>a.length)throw new Error('Invalid PNG');if(type!=='pHYs')parts.push(a.slice(o,end));if(type==='IHDR')parts.push(chunk);o=end}
  return new Blob(parts,{type:'image/png'});
}
function png(){render();return new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('PNG unavailable')),'image/png')).then(withPrintSize)}
$('download').onclick=async()=>{try{const blob=await png(),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=($('sample').value.trim().replace(/[^\p{L}\p{N}_.-]+/gu,'_')||'microthermometry')+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);$('exportStatus').textContent='PNG saved. Check width is 14.5 cm in Word.'}catch(e){$('exportStatus').textContent='PNG export failed.'}};
$('copy').onclick=async()=>{try{if(!navigator.clipboard||!window.ClipboardItem)throw new Error('Clipboard unavailable');await navigator.clipboard.write([new ClipboardItem({'image/png':png()})]);$('exportStatus').textContent='Copied. Paste into Word; check width is 14.5 cm.'}catch(e){$('exportStatus').textContent='Clipboard unavailable or blocked — use Save PNG.'}};
sync();

// Independent completed figure editor; never changes the two-panel builder.
(()=>{
  const c=$('completedCanvas');if(!c)return;
  const g=c.getContext('2d'),drop=$('completedDrop'),input=$('completedFile'),status=$('completedStatus');
  let image=null,name='',lines=[],draft=null,revision=0,printSize=null,editableTemps=false;
  const tempFields=[$('completedTempA'),$('completedTempB')];
  function pngChunks(bytes){
    if(bytes.length<8||[137,80,78,71,13,10,26,10].some((v,i)=>bytes[i]!==v))return [];
    const chunks=[],v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    for(let o=8;o+12<=bytes.length;){
      const len=v.getUint32(o),end=o+len+12;if(end>bytes.length)return [];
      const type=String.fromCharCode(...bytes.subarray(o+4,o+8));
      chunks.push({type,len,start:o,end});o=end;if(type==='IEND')break;
    }
    return chunks;
  }
  async function sourcePrintSize(file){
    const bytes=new Uint8Array(await file.arrayBuffer()),v=new DataView(bytes.buffer);
    const p=pngChunks(bytes).find(p=>p.type==='pHYs'&&p.len===9);
    if(!p)return null;
    const x=v.getUint32(p.start+8),y=v.getUint32(p.start+12);
    if(!x||!y||bytes[p.start+16]!==1||v.getUint32(p.start+17)!==crc32(bytes.subarray(p.start+4,p.start+17)))return null;
    return bytes.slice(p.start,p.end);
  }
  function physicalChunk(width){
    const p=new Uint8Array(21),v=new DataView(p.buffer),ppm=Math.round(width/.145);
    v.setUint32(0,9);p.set([112,72,89,115],4);v.setUint32(8,ppm);v.setUint32(12,ppm);p[16]=1;v.setUint32(17,crc32(p.subarray(4,17)));return p;
  }
  async function preservePrintSize(blob,p){
    const a=new Uint8Array(await blob.arrayBuffer()),chunks=pngChunks(a);
    if(!chunks.length)throw Error('Invalid PNG');
    const parts=[a.slice(0,8)];
    for(const ch of chunks){if(ch.type!=='pHYs')parts.push(a.slice(ch.start,ch.end));if(ch.type==='IHDR')parts.push(p);}
    return new Blob(parts,{type:'image/png'});
  }
  function paint(l){
    g.strokeStyle='#f00000';g.lineWidth=l.width;g.lineCap='round';g.beginPath();g.moveTo(l.x1,l.y1);g.lineTo(l.x2,l.y2);g.stroke();
  }
  // Only edit the white temperature-label band of a Studio-layout export.
  function correctionLayout(width,height){
    const scale=width/W;
    if(!Number.isFinite(scale)||scale<=0||Math.abs(height-H*scale)>Math.max(2,height*.003))return null;
    return {scale,panels:[0,1].map(i=>({left:i*(P+G)+60,right:i*(P+G)+P,top:56,bottom:TOP,y:61}))};
  }
  function hasStudioHeader(){
    const layout=correctionLayout(c.width,c.height);if(!layout)return false;
    // Require the original white header, not a micrograph or a different figure layout.
    const s=layout.scale;
    try{
      const band=g.getImageData(0,Math.round(56*s),c.width,Math.max(1,Math.floor(44*s))).data;
      let white=0,opaque=0;
      for(let i=0;i<band.length;i+=4){if(band[i+3]>=250){opaque++;if(Math.min(band[i],band[i+1],band[i+2])>=245)white++}}
      return opaque>=band.length/4*.99&&white>=opaque*.85;
    }catch(e){return false}
  }
  function correctedTemperature(value){
    const t=value.trim().replace(/[−–—]/g,'-').replace(/\s*°\s*C\s*$/i,'').trim();
    if(!t)return {valid:true,text:''};
    if(!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(t))return {valid:false,text:''};
    return {valid:true,text:temperatureLabel(t)};
  }
  function paintTemperatureCorrections(){
    if(!editableTemps)return;
    const layout=correctionLayout(c.width,c.height);if(!layout)return;
    g.save();g.scale(layout.scale,layout.scale);
    tempFields.forEach((field,i)=>{
      const value=correctedTemperature(field.value),r=layout.panels[i];
      if(!value.valid||!value.text)return;
      // Leave the sample name, A/B identifiers, scale bars and micrographs untouched.
      g.save();g.beginPath();g.rect(r.left,r.top,r.right-r.left,r.bottom-r.top);g.clip();
      g.fillStyle='#fff';g.fillRect(r.left,r.top,r.right-r.left,r.bottom-r.top);
      g.fillStyle='#111';g.textBaseline='top';g.textAlign='right';g.font='34px Arial';
      g.fillText(value.text,r.right,r.y,r.right-r.left);g.restore();
    });g.restore();
  }
  function updateTemperatureControls(){
    const invalid=editableTemps&&tempFields.some(field=>!correctedTemperature(field.value).valid);
    $('completedTemps').disabled=!editableTemps;
    $('completedTempStatus').textContent=!image?'':!editableTemps?'Temperature correction is available for Studio-layout figures with a white header.':invalid?'Enter a valid temperature in °C, or leave blank to keep the original.':'Blank fields keep the original label. Verify corrections against your original measurement.';
    $('completedCopy').disabled=$('completedSave').disabled=!image||invalid;
  }
  tempFields.forEach(field=>field.addEventListener('input',()=>{renderEdit();updateTemperatureControls()}));
  $('completedTempReset').onclick=()=>{tempFields.forEach(field=>field.value='');renderEdit();updateTemperatureControls()};
  function renderEdit(){
    if(!image)return;g.clearRect(0,0,c.width,c.height);g.drawImage(image,0,0);
    paintTemperatureCorrections();lines.forEach(paint);if(draft)paint(draft);
    $('completedUndo').disabled=$('completedClear').disabled=!lines.length;
  }
  function pos(e){
    const r=c.getBoundingClientRect(),sx=r.width/c.offsetWidth,sy=r.height/c.offsetHeight;
    const x=(e.clientX-r.left-c.clientLeft*sx)*c.width/(c.clientWidth*sx);
    const y=(e.clientY-r.top-c.clientTop*sy)*c.height/(c.clientHeight*sy);
    return {x:limit(x,0,c.width),y:limit(y,0,c.height)};
  }
  c.addEventListener('pointerdown',e=>{
    if(!image||draft||e.button!==0)return;const p=pos(e);
    draft={x1:p.x,y1:p.y,x2:p.x,y2:p.y,width:limit(Number($('completedStroke').value)||3,1,20),pointer:e.pointerId};
    c.setPointerCapture(e.pointerId);renderEdit();
  });
  c.addEventListener('pointermove',e=>{
    if(!draft||e.pointerId!==draft.pointer)return;const p=pos(e);draft.x2=p.x;draft.y2=p.y;renderEdit();
  });
  c.addEventListener('pointerup',e=>{
    if(!draft||e.pointerId!==draft.pointer)return;const p=pos(e);draft.x2=p.x;draft.y2=p.y;
    if(Math.hypot(draft.x2-draft.x1,draft.y2-draft.y1)>1)lines.push(draft);draft=null;renderEdit();
  });
  c.addEventListener('pointercancel',()=>{draft=null;renderEdit()});
  c.addEventListener('lostpointercapture',()=>{if(draft){draft=null;renderEdit()}});
  $('completedUndo').onclick=()=>{lines.pop();draft=null;renderEdit()};
  $('completedClear').onclick=()=>{lines=[];draft=null;renderEdit()};
  async function loadCompleted(file){
    if(!file)return;const rev=++revision;status.textContent='Loading image…';
    $('completedCopy').disabled=$('completedSave').disabled=true;
    const url=URL.createObjectURL(file);
    try{
      const im=new Image();im.src=url;await im.decode();
      const p=await sourcePrintSize(file).catch(()=>null);if(rev!==revision)return;
      image=im;name=file.name;lines=[];draft=null;printSize=p;
      c.width=im.naturalWidth;c.height=im.naturalHeight;c.hidden=false;
      drop.querySelector('span').textContent=name;
      tempFields.forEach(field=>field.value='');
      g.clearRect(0,0,c.width,c.height);g.drawImage(image,0,0);
      editableTemps=hasStudioHeader();
      renderEdit();updateTemperatureControls();status.textContent='Drag to add red lines.';
    }catch(e){if(rev===revision)status.textContent='Cannot read image — try PNG, JPEG or WebP.'}
    finally{URL.revokeObjectURL(url);if(rev===revision)updateTemperatureControls()}
  }
  input.onchange=()=>{loadCompleted(input.files[0]);input.value=''};
  drop.ondragover=e=>{e.preventDefault();drop.classList.add('over')};
  drop.ondragleave=()=>drop.classList.remove('over');
  drop.ondrop=e=>{e.preventDefault();drop.classList.remove('over');loadCompleted(e.dataTransfer.files[0])};
  function editedPng(){
    // Export committed lines only; native pixel dimensions and source PNG resolution.
    const pending=draft;draft=null;renderEdit();const p=printSize||physicalChunk(c.width);
    const blob=new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('PNG unavailable')),'image/png'));
    draft=pending;renderEdit();return blob.then(b=>preservePrintSize(b,p));
  }
  $('completedSave').onclick=async()=>{
    const filename=(name.replace(/\.[^.]+$/,'')||'microthermometry')+'_edited.png';
    try{const b=await editedPng(),url=URL.createObjectURL(b),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);status.textContent='Edited PNG saved.'}
    catch(e){status.textContent='PNG export failed.'}
  };
  $('completedCopy').onclick=async()=>{
    try{if(!navigator.clipboard||!window.ClipboardItem)throw Error('Clipboard unavailable');await navigator.clipboard.write([new ClipboardItem({'image/png':editedPng()})]);status.textContent='Copied. Paste into Word.'}
    catch(e){status.textContent='Clipboard unavailable or blocked — use Save PNG.'}
  };
})();
