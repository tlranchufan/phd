'use strict';
const $=id=>document.getElementById(id), canvas=$('canvas'), ctx=canvas.getContext('2d');
const W=1880,H=878,G=18,P=(W-G)/2,TOP=101,MAXH=H-TOP;
const empty=()=>({image:null,name:'',temp:'',lines:[],revision:0,status:''});
let panels=[empty(),empty()], history=[], rects=[], drawing=null, enabled=true;
const limit=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
function cropFraction(){return limit(Number($('crop').value)||0,0,50)/100}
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
  const crop=cropFraction();ctx.fillStyle='#fff';ctx.fillRect(0,0,W,H);ctx.fillStyle='#111';ctx.textBaseline='top';ctx.textAlign='left';ctx.font='bold 40px Arial';
  ctx.fillText(formatSampleName($('sample').value.trim()),0,6,W);
  rects=[];
  panels.forEach((p,i)=>{
    const x=i*(P+G),r=geometry(p.image,i,crop);rects.push(r);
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
['sample','crop'].forEach(id=>$(id).addEventListener('input',render));
async function load(i,file){
  if(!file)return;
  const previous=panels[i],p=empty();panels[i]=p;history=history.filter(x=>x!==previous);drawing=null;
  p.name=file.name;p.status='Loading image…';sync();
  const url=URL.createObjectURL(file);
  try{const im=new Image();im.src=url;await im.decode();if(!panels.includes(p))return;p.image=im;p.status='';sync();if($('autoOCR').checked)detect(p)}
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
      const im=p.image,w=im.naturalWidth,h=im.naturalHeight,y=Math.floor(h*.92),cw=Math.floor(w*.65),ch=h-y;
      const part=document.createElement('canvas');part.width=cw*2;part.height=ch*2;
      const pc=part.getContext('2d');pc.filter='grayscale(1) contrast(1.7)';pc.drawImage(im,0,y,cw,ch,0,0,part.width,part.height);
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