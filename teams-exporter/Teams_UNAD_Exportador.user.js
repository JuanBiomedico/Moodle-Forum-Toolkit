// ==UserScript==
// @name         Teams UNAD - Exportador de conversaciones
// @namespace    https://github.com/JuanBiomedico/Moodle-Forum-Toolkit
// @version      0.5.2
// @description  Exportacion consolidada de lote en JSON, CSV, HTML y PDF, con diagnostico de cobertura.
// @match        https://teams.microsoft.com/*
// @match        https://teams.cloud.microsoft/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// @noframes
// @updateURL    https://raw.githubusercontent.com/JuanBiomedico/Moodle-Forum-Toolkit/main/teams-exporter/Teams_UNAD_Exportador.user.js
// @downloadURL  https://raw.githubusercontent.com/JuanBiomedico/Moodle-Forum-Toolkit/main/teams-exporter/Teams_UNAD_Exportador.user.js
// ==/UserScript==
(function(){
'use strict';
if(window.top!==window.self)return;
const SEL='[data-tid="chat-pane-message"]',sleep=ms=>new Promise(r=>setTimeout(r,ms)),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let key='',items=Object.create(null),active=false,paused=false,stop=false,runState='Sin recorrido',status,metrics,from,to,root,content,directionInput,selection=null;
const HEADER='[data-tid="chat-header"],[data-tid="chat-pane-header"],[data-tid="conversation-header"]';
const TITLE='[data-tid="chat-header-title"],[data-tid="chat-header-name"],[data-tid="chat-title"],[data-tid="conversation-title"]';
const LIST='[data-tid="chat-pane-message-list"],[data-tid="message-list"],[data-tid="chat-pane-messages"],[role="log"]';
const NAV='[data-tid*="chat-list"],[data-tid*="chat-item"],[data-tid*="conversation-list"],[data-tid*="conversation-item"]';
const ARCHIVES='teams-unad-v3:archives';
const clean=v=>String(v||'').trim().replace(/\s+/g,' ');
const visible=e=>!!(e?.isConnected&&e.getClientRects().length&&!e.closest('[hidden],[aria-hidden="true"]')&&getComputedStyle(e).visibility!=='hidden');
const rendered=(q,scope=document)=>Array.from(scope.querySelectorAll(q)).filter(visible);
const validThread=id=>/^19:[^/\s]+@(?:thread\.[\w.-]+|unq\.gbl\.spaces)$/i.test(id);
function routeId(value=location.href){
 if(!value)return '';
 try{
  const u=new URL(value,location.href);if(u.origin!==location.origin)return '';
  const m=u.pathname.match(/\/l\/chat\/([^/]+)/i);
  const id=m?decodeURIComponent(m[1]):u.searchParams.get('threadId')||u.searchParams.get('chatId')||'';
  return validThread(id)?id:'';
 }catch{return '';}
}
function navIdentity(){
 const found=new Set();
 for(const e of rendered('[aria-selected="true"],[aria-current="true"],[aria-current="page"],[data-is-selected="true"]')){
  const row=e.closest('[data-tid*="chat-item"],[data-tid*="conversation-item"],[data-thread-id],[data-chat-id],[role="treeitem"],[role="listitem"],a[href]');
  if(!row||(!row.closest(NAV)&&!row.matches('[data-thread-id],[data-chat-id],[data-tid*="chat-item"],[data-tid*="conversation-item"]')&&!routeId(row.getAttribute('href')||'')))continue;
  found.add(row);
 }
 const rows=[...found].filter(e=>![...found].some(other=>other!==e&&e.contains(other)));
 if(rows.length!==1)return {node:null,id:'',ambiguous:rows.length>1};
 const node=rows[0],raw=node.getAttribute('data-thread-id')||node.getAttribute('data-chat-id')||'';
 return {node,id:validThread(raw)?raw:routeId(node.getAttribute('href')||''),ambiguous:false};
}
function identity(){
 const titles=new Set();
 for(const h of rendered(HEADER)){
  const t=rendered(TITLE+',h1,h2,[role="heading"]',h)[0];
  const value=clean(t?.innerText||h.innerText?.split('\n').find(x=>x.trim()));
  if(value)titles.add(value);
 }
 if(!titles.size)for(const t of rendered(TITLE)){const v=clean(t.innerText);if(v)titles.add(v);}
 const nav=navIdentity(),route=routeId();
 return {route,navId:nav.id,navNode:nav.node,title:titles.size===1?[...titles][0]:'',ambiguous:titles.size>1||nav.ambiguous||!!(route&&nav.id&&route!==nav.id),path:location.pathname,host:location.host};
}
function messageRoot(el){
 let semantic=null;
 for(let p=el.parentElement;p&&p!==document.body&&p!==document.documentElement;p=p.parentElement){
  if(!semantic&&p.matches(LIST))semantic=p;
  if(p.clientHeight>=80&&/^(auto|scroll|overlay)$/.test(getComputedStyle(p).overflowY)&&(p.scrollHeight>p.clientHeight+2||p.matches(LIST)))return p;
 }
 return semantic;
}
function inspectPanes(){
 const messages=rendered(SEL),groups=new Map();let unresolved=0;
 for(const el of messages){const p=messageRoot(el);if(!p){unresolved++;continue;}groups.set(p,(groups.get(p)||0)+1);}
 return {messages,groups,unresolved};
}
const anchorSet=p=>new Set(rendered(SEL,p).map(e=>e.getAttribute('data-message-id')||e.id).filter(Boolean));
function sameIdentity(a,b){
 return !a.ambiguous&&a.host===b.host&&a.path===b.path&&a.route===b.route&&a.navId===b.navId&&a.title===b.title;
}
function conversation(){return selection?.label||'';}
function assertIdentity(){
 if(!selection||!key)throw Error('Seleccione primero el chat abierto.');
 const now=identity();
 if(!sameIdentity(now,selection.identity))throw Error('Cambio de chat o identidad no verificable. Seleccione de nuevo.');
 if(!visible(selection.pane))throw Error('Teams reemplazo u oculto el panel. Seleccione de nuevo.');
 if(!selection.strong&&now.navNode!==selection.identity.navNode)throw Error('Cambio de elemento de navegacion. Seleccione de nuevo.');
}
const overlaps=(a,b)=>[...a].some(id=>b.has(id));
const sameAnchors=(a,b)=>a.size===b.size&&[...a].every(id=>b.has(id));
function assertSelected(requireOverlap=false){
 assertIdentity();
 const p=inspectPanes();
 if(p.groups.size!==1||p.unresolved||!p.groups.has(selection.pane))throw Error('Panel de mensajes cambio o es ambiguo. Seleccione de nuevo.');
 const anchors=anchorSet(selection.pane);
 if((requireOverlap||!selection.strong)&&!overlaps(anchors,selection.anchors))throw Error('Sin continuidad de IDs. Seleccione de nuevo y recupere el guardado local si corresponde.');
 return anchors;
}
function chooseConversation(expected=null){
 if(active){say('Detenga el recorrido antes de cambiar de chat');return false;}
 const info=identity(),p=inspectPanes();
 if(info.ambiguous||p.groups.size!==1||p.unresolved||!p.messages.length){say('Seleccion no segura: encabezado/panel ambiguo o chat sin mensajes. Use Diagnostico.');return;}
 const pane=[...p.groups.keys()][0],anchors=anchorSet(pane),stable=info.route||info.navId;
 if(!info.title&&!stable){say('No se encontro encabezado o ID de chat verificable. Use Diagnostico.');return;}
 if(!stable&&!anchors.size){say('Sin IDs de mensajes para verificar continuidad. Use Diagnostico.');return;}
 if(expected&&!matchesTarget(info,expected))return false;
 const label=info.title||(expected?expected.label:clean(window.prompt('Nombre de conversacion (etiqueta local):','')));if(!label)return false;
 if(!expected&&!window.confirm('Seleccionar: '+label+'\n'+p.messages.length+' mensajes renderizados.\n'+(stable?'ID de hilo detectado.':'Sin ID de hilo: captura con solapamiento obligatorio; no cambie de chat durante el recorrido.')))return false;
 const now=identity(),check=inspectPanes();
 if(expected&&!matchesTarget(now,expected))return false;
 if(!sameIdentity(now,info)||check.groups.size!==1||check.unresolved||!check.groups.has(pane)||(!stable&&(info.navNode!==now.navNode||![...anchorSet(pane)].some(id=>anchors.has(id))))){say('El chat cambio durante la seleccion. Intente de nuevo.');return;}
 const newKey='teams-unad-v3:'+info.host+':'+(stable?encodeURIComponent(stable):'manual:'+Date.now()+':'+Math.random().toString(36).slice(2));
 const next=Object.assign(Object.create(null),GM_getValue(newKey,{})||{});
 const oldTitle=document.querySelector('[data-tid="chat-header"]')?.innerText?.trim()||document.title;
 const legacyKey='teams-unad-v2:'+info.path+':'+oldTitle.slice(0,100);
 const index=GM_getValue(ARCHIVES,{})||{};
 index[newKey]={label,host:info.host,strong:!!stable,updated:new Date().toISOString()};GM_setValue(ARCHIVES,index);
 selection={identity:now,pane,anchors:anchorSet(pane),strong:!!stable,label,legacyKey};key=newKey;items=next;
 runState='Seleccionado; integridad no verificada';updateMetrics();
 say('Seleccionado: '+label+' · '+count()+' guardados · '+(stable?'ID de hilo':'identidad local por continuidad'));
 return true;
}
function restoreSaved(){
 if(active)throw Error('Detenga el recorrido antes de recuperar datos.');
 assertSelected();
 const choices=[],index=GM_getValue(ARCHIVES,{})||{},legacy=GM_getValue(selection.legacyKey,null);
 if(legacy&&Object.keys(legacy).length)choices.push({key:selection.legacyKey,label:'Guardado v0.4.1 (identidad antigua)'});
 for(const [k,v] of Object.entries(index))if(k!==key&&v.host===selection.identity.host&&v.label===selection.label&&!v.strong)choices.push({key:k,label:v.label+' · '+v.updated+' (manual)'});
 if(!choices.length){say('No hay guardados anteriores coincidentes. Puede importar JSON.');return;}
 const c=window.prompt('Verifique que corresponde al MISMO chat:\n'+choices.map((v,i)=>(i+1)+'. '+v.label).join('\n'),'1');
 if(c===null)return;const option=choices[Number(c)-1];if(!option)throw Error('Opcion invalida.');
 if(!window.confirm('Confirma que pertenece a '+selection.label+'?'))return;
 assertSelected();const n=mergeMessages(Object.values(GM_getValue(option.key,{})||{}));save();updateMetrics();say('Recuperados '+n+' nuevos; original conservado.');
}
function diagnostic(){
 const info=identity(),p=inspectPanes(),groups=[...p.groups].map(([e,n])=>({tag:e.tagName,tid:e.getAttribute('data-tid')||'',role:e.getAttribute('role')||'',messages:n,top:Math.round(e.scrollTop),height:e.clientHeight,scrollHeight:e.scrollHeight,overflow:getComputedStyle(e).overflowY}));
 const d={version:'0.5.2',rendered:p.messages.length,unresolved:p.unresolved,groups,headerDetected:!!info.title,routeIdDetected:!!info.route,navIdDetected:!!info.navId,navSelected:!!info.navNode,ambiguous:info.ambiguous,selected:!!selection,strong:!!selection?.strong,anchorCount:selection?.anchors.size||0};
 console.info('[Teams UNAD] Diagnostico estructural',d);
 say('Diagnostico: '+d.rendered+' mensajes · '+groups.length+' panel(es) · '+p.unresolved+' sin panel · encabezado '+(d.headerDetected?'si':'no')+' · ID '+(d.routeIdDetected||d.navIdDetected?'si':'no')+' · F12 > Consola');
}
function say(s){if(status)status.textContent=s;}
function count(){return Object.keys(items).length;}
function save(){GM_setValue(key,items);}
function estimate(id){const match=String(id).match(/message-body-(\d{13})/);if(!match)return '';const n=Number(match[1]);return n>1500000000000&&n<2200000000000?new Date(n).toISOString():'';}
function extractMeta(el){
 let author='',time='';
 for(const node of [el,el.parentElement,el.parentElement?.parentElement]){
  if(!node)continue;
  const t=node.querySelector('time[datetime], [data-tid="message-timestamp"][datetime]');
  if(t?.getAttribute('datetime'))time=t.getAttribute('datetime');
  for(const sel of ['[data-tid="message-author-name"]','[data-tid*="sender-name"]','[data-tid*="author-name"]','[data-tid*="display-name"]']){
   const name=node.querySelector(sel)?.textContent?.trim();
   if(name&&name.length<110){author=name;break;}
  }
  if(author&&time)break;
 }
 return {author,time};
}
function capture(requireOverlap=false){
 const anchors=assertSelected(requireOverlap);
 let added=0,changed=false;
 rendered(SEL,selection.pane).forEach(el=>{
  const text=(el.innerText||'').trim();if(!text)return;
  const id=el.getAttribute('data-message-id')||el.id||'text-'+text.slice(0,250);
  const prior=items[id]||{},meta=extractMeta(el);
  if(!items[id])added++;
  const next={id,text,author:meta.author||prior.author||'',time:meta.time||prior.time||'',estimatedTime:estimate(id)||prior.estimatedTime||''};
  if(!items[id]||next.text!==prior.text||next.author!==prior.author||next.time!==prior.time){items[id]=next;changed=true;}
 });
 selection.anchors=anchors;
 if(changed)save();
 updateMetrics();return added;
}
function sortMessages(){return Object.values(items).sort((a,b)=>(a.time||a.estimatedTime||'').localeCompare(b.time||b.estimatedTime||''));}
function updateMetrics(){
 if(!metrics)return;
 const a=sortMessages(),first=a[0],last=a[a.length-1];
 const date=m=>m?(m.time||m.estimatedTime||'sin fecha').slice(0,16).replace('T',' '):'—';
 metrics.textContent=count()+' mensajes · primero '+date(first)+' · ultimo '+date(last);
}
function pane(){
 assertSelected();const e=selection.pane;
 return e.scrollHeight>e.clientHeight+2&&/^(auto|scroll|overlay)$/.test(getComputedStyle(e).overflowY)?e:null;
}
function filtered(){
 const a=from.value,b=to.value;
 return sortMessages().filter(m=>{const d=(m.time||m.estimatedTime||'').slice(0,10);return (!a&&!b)||(d&&(!a||d>=a)&&(!b||d<=b));});
}
function download(name,contents,type){
 const url=URL.createObjectURL(new Blob([contents],{type})),a=document.createElement('a');
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
// PDF 1.4 local: fuentes PDF estándar, texto WinAnsi seleccionable,
// y líneas rasterizadas localmente cuando contienen caracteres fuera de WinAnsi.
const PDF_CP1252='€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ';
function pdfHex(value){
 let out='';
 for(const ch of String(value)){
  let n=ch.codePointAt(0);
  if(n<32||(n>=127&&n<160)||n>255){
   const p=PDF_CP1252.indexOf(ch);
   if(p<0||ch==='\u0000')return null;
   n=128+p;
  }
  out+=n.toString(16).padStart(2,'0');
 }
 return '<'+out+'>';
}
function makeLocalPDF(messages,label,state,total,sections=null){
 const W=595.28,H=841.89,M=42,R=42,B=52,MAX=W-M-R-8;
 const enc=new TextEncoder(),ascii=v=>enc.encode(v),objects=[null],pages=[];
 const reserve=()=>{objects.push(null);return objects.length-1;};
 const put=(id,v)=>{objects[id]=typeof v==='string'?[ascii(v)]:v;};
 const stream=(id,dict,bytes)=>put(id,[ascii('<< '+dict+' /Length '+bytes.length+' >>\nstream\n'),bytes,ascii('\nendstream')]);
 const catalog=reserve(),tree=reserve(),regular=reserve(),bold=reserve();
 put(regular,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
 put(bold,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('No se pudo inicializar el generador PDF');
 const font=(size,strong)=> (strong?'bold ':'')+size+'px Arial, sans-serif';
 const measure=(t,size,strong)=>{ctx.font=font(size,strong);return ctx.measureText(t).width;};
 function wrap(value,size,strong,width=MAX){
  const lines=[];
  for(const raw of String(value??'').replace(/\r\n?/g,'\n').replace(/\t/g,'    ').split('\n')){
   let line='';
   // Palabras largas (p.ej. enlaces) se parten por punto de código.
   for(const token of raw.match(/\s+|\S+/gu)||[]){
    if(measure(line+token,size,strong)<=width){line+=token;continue;}
    if(line.trim()){lines.push(line.trimEnd());line='';}
    if(!token.trim())continue;
    for(const ch of token){
     if(line&&measure(line+ch,size,strong)>width){lines.push(line);line='';}
     line+=ch;
    }
   }
   lines.push(line.trimEnd());
  }
  return lines;
 }
 let commands=[],images=[],y=0,pageLabel=label;
 const fmt=n=>Number(n.toFixed(2)).toString();
 function draw(t,x,baseline,size,strong=false,color='0.15 0.15 0.15'){
  if(!t)return;
  const hex=pdfHex(t);
  if(hex!==null){
   commands.push(color+' rg BT /'+(strong?'F2':'F1')+' '+size+' Tf 1 0 0 1 '+fmt(x)+' '+fmt(H-baseline)+' Tm '+hex+' Tj ET');
   return;
  }
  // Renderizar únicamente esta línea con fuentes del navegador (p.ej. emojis).
  // El HTML y JSON conservan íntegramente el texto Unicode.
  const scale=3,width=Math.min(W-x-R,Math.max(1,measure(t,size,strong)+4)),height=size*1.6;
  canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
  ctx.setTransform(scale,0,0,scale,0,0);ctx.fillStyle='#ffffff';ctx.fillRect(0,0,width,height);
  ctx.font=font(size,strong);ctx.textBaseline='alphabetic';ctx.fillStyle='rgb('+color.split(' ').map(v=>Math.round(Number(v)*255)).join(',')+')';
  ctx.fillText(t,0,size*1.12);
  const b64=canvas.toDataURL('image/jpeg',0.94).split(',')[1];
  const binary=atob(b64),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0)),id=reserve(),name='Im'+(images.length+1);
  stream(id,'/Type /XObject /Subtype /Image /Width '+canvas.width+' /Height '+canvas.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',bytes);
  images.push({id,name});
  commands.push('q '+fmt(width)+' 0 0 '+fmt(height)+' '+fmt(x)+' '+fmt(H-baseline+size*1.12-height)+' cm /'+name+' Do Q');
 }
 function startPage(){
  commands=[];images=[];y=46;
  draw('Registro reconstruido de Teams - UNAD',M,y,13,true,'0.30 0.25 0.48');y+=19;
  for(const l of wrap(pageLabel,10,true)){draw(l,M,y,10,true);y+=14;}
  commands.push('0.8 0.8 0.8 RG 0.6 w '+M+' '+fmt(H-y)+' m '+fmt(W-R)+' '+fmt(H-y)+' l S');y+=19;
 }
 function finishPage(){
  draw('Reconstrucción documental - No es una exportación oficial',M,H-27,8,false,'0.4 0.4 0.4');
  draw('Página '+(pages.length+1),W-R-53,H-27,8,false,'0.4 0.4 0.4');
  const content=reserve(),page=reserve();
  stream(content,'',ascii(commands.join('\n')));
  const xobjects=images.length?' /XObject << '+images.map(i=>'/'+i.name+' '+i.id+' 0 R').join(' ')+' >>':'';
  put(page,'<< /Type /Page /Parent '+tree+' 0 R /MediaBox [0 0 '+W+' '+H+'] /Resources << /Font << /F1 '+regular+' 0 R /F2 '+bold+' 0 R >>'+xobjects+' >> /Contents '+content+' 0 R >>');
  pages.push(page);
 }
 function ensure(height){if(y+height>H-B){finishPage();startPage();}}
 function paragraph(value,size,strong=false,color='0.15 0.15 0.15'){
  for(const l of wrap(value,size,strong)){ensure(size*1.55);draw(l,M,y,size,strong,color);y+=size*1.45;}
 }
 startPage();
 paragraph('Mensajes: '+messages.length+' de '+total+'. Estado: '+state,9,false,'0.4 0.4 0.4');
 paragraph('Las fechas derivadas de identificadores son estimadas. Horas según el registro almacenado. El HTML/JSON conserva el texto original.',9,false,'0.4 0.4 0.4');y+=10;
 function drawMessages(records){
 for(const [i,m] of records.entries()){
  const date=m.time|| (m.estimatedTime?m.estimatedTime+' (estimada)':'Sin fecha');
  const meta=(i+1)+'. '+(m.author||'Remitente no identificado')+' · '+date;
  // Mantener al menos encabezado y primera línea juntos. Los mensajes largos pueden paginarse.
  const metaLines=wrap(meta,10,true);
  ensure(metaLines.length*14.5+32);
  paragraph(meta,10,true,'0.30 0.25 0.48');
  paragraph(m.text,10.5);
  paragraph(String(m.id||''),8,false,'0.4 0.4 0.4');
  y+=10;
 }
 }
 if(sections){
  for(const [i,c] of sections.entries()){
   finishPage();pageLabel=(i+1)+'. '+c.name;startPage();
   paragraph('Estado: '+c.status+' · '+c.messages.length+' mensajes exportados de '+c.storedCount+' almacenados.',10,true);
   if(c.detail)paragraph(c.detail,9,false,'0.4 0.4 0.4');
   if(!c.messages.length)paragraph('No hay mensajes disponibles para este capítulo en el rango seleccionado.',10);
   drawMessages(c.messages);
  }
 }else drawMessages(messages);
 finishPage();
 put(tree,'<< /Type /Pages /Count '+pages.length+' /Kids ['+pages.map(p=>p+' 0 R').join(' ')+'] >>');
 put(catalog,'<< /Type /Catalog /Pages '+tree+' 0 R >>');
 const chunks=[ascii('%PDF-1.4\n'),Uint8Array.from([37,226,227,207,211,10])],offsets=[0];
 let length=chunks.reduce((n,a)=>n+a.length,0);
 function append(v){const bytes=typeof v==='string'?ascii(v):v;chunks.push(bytes);length+=bytes.length;}
 for(let id=1;id<objects.length;id++){
  if(!objects[id])throw Error('Objeto PDF incompleto');
  offsets.push(length);append(id+' 0 obj\n');for(const part of objects[id])append(part);append('\nendobj\n');
 }
 const xref=length;
 append('xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+objects.length+' /Root '+catalog+' 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
 return new Blob(chunks,{type:'application/pdf'});
}
function exportAs(kind){
 if(!key){say('Seleccione primero el chat abierto');return;}const arr=filtered();if(!arr.length){say('No hay mensajes en el rango seleccionado');return;}
 const base='Teams_UNAD_'+new Date().toISOString().slice(0,10);
 if(kind==='json')download(base+'.json',JSON.stringify({conversation:conversation(),status:runState,range:{from:from.value,to:to.value},messages:arr},null,2),'application/json;charset=utf-8');
 if(kind==='csv'){
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  download(base+'.csv',['id,author,time,estimatedTime,text',...arr.map(m=>[m.id,m.author,m.time,m.estimatedTime,m.text].map(q).join(','))].join('\r\n'),'text/csv;charset=utf-8');
 }
 if(kind==='pdf')download(base+'.pdf',makeLocalPDF(arr,conversation(),runState,count()),'application/pdf');
 if(kind==='html'){
  const cards=arr.map(m=>'<article><div class="meta">'+esc(m.author||'Remitente no identificado')+' · '+esc(m.time||((m.estimatedTime||'').replace('T',' ').slice(0,16)+' (estimada)'))+'</div><div class="msg">'+esc(m.text)+'</div><small>'+esc(m.id)+'</small></article>').join('');
  const html='<!doctype html><html lang="es"><meta charset="utf-8"><title>Evidencias Teams UNAD</title><style>body{font:14px Arial;max-width:850px;margin:30px auto;color:#252525}article{break-inside:avoid;border:1px solid #ddd;border-radius:10px;padding:13px;margin:12px 0}.meta{font-weight:bold;color:#51448a}.msg{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.45;margin:9px 0}small,.note{color:#777;font-size:11px}@page{size:A4;margin:16mm}@media print{body{margin:0}}</style><h2>Registro reconstruido de Teams – UNAD</h2><p>'+esc(conversation())+'</p><p class="note">Mensajes: '+arr.length+' de '+count()+'. Estado: '+esc(runState)+'. No es exportacion oficial. Las fechas por ID son estimadas y pueden no coincidir con la fecha de envio.</p>'+cards+'</html>';
  download(base+'.html',html,'text/html;charset=utf-8');
 }
 say(arr.length+' mensajes exportados en '+kind.toUpperCase());
}
function press(parent,label,fn){const b=document.createElement('button');b.textContent=label;b.style.cssText='padding:6px 8px;border:1px solid #aaa;border-radius:6px;background:white;color:#222;cursor:pointer;font:12px Arial';b.type='button';b.onclick=()=>{try{Promise.resolve(fn()).catch(e=>say('Error: '+e.message));}catch(e){say(e.message);}};parent.append(b);return b;}
// Paso deliberadamente menor que media pantalla; permite solapamiento incluso en vistas pequeñas.
const stepSize=h=>Math.max(1,Math.floor(h*.30));
const edgeDistance=(e,d)=>d<0?Math.max(0,e.scrollTop):Math.max(0,e.scrollHeight-e.clientHeight-e.scrollTop);
async function scan(){
 if(active){paused=!paused;say(paused?'Pausado':'Reanudado');return;}
 assertSelected(true);
 const sc=pane();
 if(!sc){capture(true);runState='Sin contenedor desplazable; solo mensajes renderizados, integridad no confirmada';say(runState);return;}
 const direction=directionInput.value==='older'?-1:1;
 const label=direction<0?'hacia antiguos':'hacia recientes';
 active=true;paused=false;stop=false;directionInput.disabled=true;runState='En curso '+label;
 async function ready(){
  while((paused||batchRunning&&batchPaused)&&!stop&&!batchStop)await sleep(200);
  if(stop||batchRunning&&batchStop){stop=true;return false;}
  assertIdentity();return true;
 }
 // Esperar a que Teams renderice; dos muestras coincidentes de IDs y geometría.
 // La falta de solapamiento nunca autoriza guardar un bloque nuevo.
 async function settle(){
  let previous=null;
  for(let i=0;i<20;i++){
   await sleep(i===0?750:300);
   if(!await ready())return null;
   let anchors;
   try{anchors=assertSelected(true);}catch(e){
    assertIdentity();previous=null;continue;
   }
   const current={anchors,top:sc.scrollTop,height:sc.scrollHeight};
   if(previous&&sameAnchors(previous.anchors,anchors)&&Math.abs(previous.top-current.top)<2&&Math.abs(previous.height-current.height)<4)return current;
   previous=current;
  }
  throw Error('No se pudo verificar continuidad o estabilizacion del bloque. No se guardaron mensajes de ese bloque.');
 }
 // En el extremo no se vuelve a ordenar el mismo desplazamiento.
 // Se esperan tres muestras consecutivas sin IDs nuevos ni cambios de geometría.
 async function waitAtEdge(){
  let quiet=0,previous=assertSelected(true),height=sc.scrollHeight,top=sc.scrollTop;
  for(let i=0;i<12;i++){
   say('Comprobando extremo '+(direction<0?'superior':'inferior')+' · '+count()+' mensajes · estable '+quiet+'/3');
   await sleep(800);
   if(!await ready())return 'stop';
   const anchors=assertSelected(true),added=capture(true);
   if(edgeDistance(sc,direction)>4)return 'continue';
   const busy=sc.matches('[aria-busy="true"]')||rendered('[aria-busy="true"],[role="progressbar"]',sc).length>0;
   const stable=!added&&!busy&&sameAnchors(previous,anchors)&&Math.abs(sc.scrollHeight-height)<4&&Math.abs(sc.scrollTop-top)<2;
   quiet=stable?quiet+1:0;
   if(quiet>=3)return 'stable';
   previous=anchors;height=sc.scrollHeight;top=sc.scrollTop;
  }
  return 'uncertain';
 }
 let steps=0,stagnant=0;
 try{
  capture(true);say('Captura inicial: '+count()+' mensajes · '+label);
  while(!stop&&steps<3000){
   if(!await ready())break;
   if(edgeDistance(sc,direction)<=4){
    const result=await waitAtEdge();
    if(result==='stop')break;
    if(result==='continue'){stagnant=0;continue;}
    runState=result==='stable'
     ?'Recorrido finalizado: extremo '+(direction<0?'superior':'inferior')+' estable, sin mensajes adicionales; integridad no confirmada'
     :'Recorrido detenido: carga o extremo inestable; extraccion posiblemente parcial';
    break;
   }
   assertSelected(true);
   const before=sc.scrollTop,height=sc.scrollHeight,priorCount=count();
   const delta=stepSize(sc.clientHeight)*direction;
   sc.scrollTop=Math.max(0,Math.min(Math.max(0,sc.scrollHeight-sc.clientHeight),before+delta));
   const settled=await settle();if(!settled||stop)break;
   if(!await ready())break;
   const added=capture(true);steps++;
   const moved=Math.abs(sc.scrollTop-before)>2;
   const geometryChanged=Math.abs(sc.scrollHeight-height)>4;
   // Cambios de renderizado por sí solos no demuestran avance.
   stagnant=(!moved&&!geometryChanged&&count()===priorCount)?stagnant+1:0;
   say('Paso '+steps+' · '+label+' · '+count()+' mensajes · +'+added+' nuevos'+(stagnant?' · sin avance '+stagnant+'/3':''));
   if(stagnant>=3&&edgeDistance(sc,direction)>4){runState='Desplazamiento bloqueado fuera del extremo; extraccion parcial';break;}
   if(steps%25===0)save();
  }
  if(stop)runState='Detenido por usuario; extraccion parcial posible';
  else if(steps>=3000)runState='Limite de recorrido alcanzado; extraccion parcial posible';
  else if(runState.startsWith('En curso'))runState='Recorrido terminado sin confirmar integridad';
 }catch(e){runState='Interrumpido: '+e.message+' Extraccion parcial posible.';}
 finally{
  active=false;paused=false;directionInput.disabled=false;
  try{save();say(runState+' · '+count()+' mensajes');}catch(e){say('Error al guardar: '+e.message+' · exporte los datos en memoria');}
 }
}
function mergeMessages(arr){
 let n=0;
 for(const m of arr){
  if(!m||typeof m!=='object')continue;
  const id=String(m.id||m.messageId||''),text=m.text||m.texto;
  if(!id||typeof text!=='string'||!text.trim())continue;
  const old=items[id]||{};
  items[id]={id,text,author:m.author||old.author||'',time:m.time||old.time||'',estimatedTime:m.estimatedTime||estimate(id)||old.estimatedTime||''};
  if(!old.id)n++;
 }
 return n;
}
async function importJSON(file){
 try{
  if(active||batchRunning)throw Error('Detenga el recorrido antes de importar.');
  assertSelected();const original=selection;
  const raw=JSON.parse(await file.text()),arr=Array.isArray(raw)?raw:raw?.messages;
  if(!Array.isArray(arr))throw Error('Formato JSON no reconocido');
  if(active||selection!==original)throw Error('La seleccion cambio durante la importacion');
  assertSelected();
  if(!window.confirm('Importar '+arr.length+' registros de '+(raw.conversation||file.name)+' a '+conversation()+'? Verifique que corresponden al mismo chat.'))return;
  assertSelected();const n=mergeMessages(arr);save();updateMetrics();say('Importados '+n+' mensajes nuevos; total '+count());
 }catch(e){say('Error al importar: '+e.message);}
}
// Mapeo experimental, activado únicamente por el usuario. No abre chats ni lee mensajes.
const MAP_ROW='[data-tid*="chat-list-item"],[data-tid*="chat-item"],[data-tid*="conversation-item"],[data-tid*="chatListItem"],[data-thread-id],[data-chat-id],[role="treeitem"],[role="listitem"],[role="option"],a[href*="/l/chat/"]';
const MAP_LIST='[data-tid*="chat-list"],[data-tid*="chatList"],[data-tid*="conversation-list"],[data-tid*="chat-sidebar"],[data-tid*="chat-pane-list"],[data-tid*="chat-rail"],[role="tree"],[role="listbox"]';
const MAP_NAME='[data-tid*="chat-name"],[data-tid*="chat-title"],[data-tid*="chat-list-item-name"],[data-tid*="display-name"],[data-tid*="conversation-name"],[data-tid*="conversation-title"],[data-tid*="chatName"],[data-tid*="chatTitle"]';
const mapEntries=new Map(),mapChosen=new Set();
let mapPanel,mapSearch,mapType,mapList,mapSummary,mapNote,mapWalking=false,mapCancel=false;
let batchRunning=false,batchPaused=false,batchStop=false,batchStatus,batchResults=[];
const MAP_STORE='teams-unad-v051-map:'+location.host,BATCH_STORE='teams-unad-v051-results:'+location.host;
const fold=v=>clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function isNavLabel(v){
 return /^(chat|chats|copilot|favoritos|favorites|borradores|drafts|guardado|saved|vistas rápidas|quick views|no leído|unread|chats de reuniones|meeting chats|canales|channels|equipos|teams|archivados|archived|ver más|see more|mostrar más|show more|nuevo chat|new chat|aplicaciones|apps|actividad|activity)$/i.test(clean(v));
}
function chatKind(row){
 const raw=fold([row.getAttribute('data-chat-type'),row.getAttribute('data-conversation-type'),row.getAttribute('aria-label'),row.getAttribute('data-tid')].filter(Boolean).join(' '));
 if(/group.?chat|chat grupal|conversacion grupal|groupconversation|(^|\s)group(\s|$)/.test(raw))return 'Grupal';
 if(/one.?to.?one|oneonone|chat individual|chat privado|(^|\s)individual(\s|$)|(^|\s)personal(\s|$)/.test(raw))return 'Individual';
 if(/meeting.?chat|chat de reunion/.test(raw))return 'Reunión';
 return 'Sin clasificar';
}
function rowThread(row){
 const vals=[row.getAttribute('data-thread-id'),row.getAttribute('data-chat-id'),row.getAttribute('data-conversation-id')];
 for(const e of row.querySelectorAll('[data-thread-id],[data-chat-id],[data-conversation-id]'))vals.push(e.getAttribute('data-thread-id'),e.getAttribute('data-chat-id'),e.getAttribute('data-conversation-id'));
 const ids=new Set(vals.filter(v=>v&&validThread(v)));
 for(const a of [row,...row.querySelectorAll('a[href]')]){const id=routeId(a.getAttribute('href')||'');if(id)ids.add(id);}
 return ids.size===1?[...ids][0]:'';
}
function rowName(row){
 // Evitar copiar el mensaje de vista previa o la hora como nombre.
 for(const e of row.querySelectorAll(MAP_NAME)){
  const n=clean(e.innerText||e.textContent);if(n&&n.length<=180&&!isNavLabel(n))return n;
 }
 const lines=String(row.innerText||'').split('\n').map(clean).filter(Boolean);
 const name=lines.find(n=>!isNavLabel(n)&&!/^\d{1,2}[:/]\d{2}(?:[:/]\d{2,4})?(?:\s*[ap]\.?\s*m\.?)?$/i.test(n)&&!/^(usted|you|tú):/i.test(n));
 if(name&&name.length<=180)return name;
 // Algunos chats compactos solo exponen una etiqueta accesible.
 const title=clean(row.getAttribute('title'));
 return title&&title.length<=180&&!isNavLabel(title)?title:'';
}
function mapDescriptor(row){
 const r=row.getBoundingClientRect();
 if(!visible(row)||r.width<55||r.height<15||r.height>220||r.left>innerWidth*.65||row.querySelector(SEL)||row.closest(HEADER))return null;
 const tid=String(row.getAttribute('data-tid')||'');
 const explicit=/chat.?list.?item|chat.?item|conversation.?item/i.test(tid)||!!rowThread(row);
 const scope=row.closest(MAP_LIST);
 if(!explicit&&!scope)return null;
 if(!explicit&&row.getAttribute('aria-expanded')!==null)return null;
 if(!explicit&&row.querySelector('[role="treeitem"],[role="listitem"],[role="option"]'))return null;
 const label=rowName(row);
 if(!label||isNavLabel(label))return null;
 const thread=rowThread(row),type=chatKind(row);
 // Etiqueta local provisional: no se usa para abrir ni vincular chats automáticamente.
 return {label,thread,type,tid,weak:!thread};
}
function mapSnapshot(){
 const list=[];
 for(const row of rendered(MAP_ROW)){
  const d=mapDescriptor(row);if(d)list.push({row,...d});
 }
 // Evitar contar tanto el envoltorio como la fila interior.
 return list.filter(a=>!list.some(b=>a!==b&&a.row.contains(b.row)&&(
  (a.thread&&a.thread===b.thread)||fold(a.label)===fold(b.label))));
}
function localMapKey(d){return d.thread?'id:'+d.thread:'label:'+fold(d.label);}
function mergeMap(snapshot){
 // Sin ID, nombres idénticos se agrupan como coincidencia provisional y se advierte.
 // No se considera una identidad válida para captura ni se fusionan archivos de mensajes.
 const counts=new Map();let added=0;
 for(const d of snapshot){
  const k=localMapKey(d);counts.set(k,(counts.get(k)||0)+1);
  const old=mapEntries.get(k);
  if(!old){mapEntries.set(k,{label:d.label,thread:d.thread,type:d.type,weak:d.weak,occurrences:1});added++;}
  else if(old.type==='Sin clasificar'&&d.type!=='Sin clasificar')old.type=d.type;
 }
 for(const [k,n] of counts){const d=mapEntries.get(k);d.occurrences=Math.max(d.occurrences,n);}
 return added;
}
function mapFiltered(){
 const q=fold(mapSearch?.value||''),type=mapType?.value||'all';
 return [...mapEntries.entries()].filter(([,d])=>(!q||fold(d.label).includes(q))&&(type==='all'||d.type===type)).sort((a,b)=>a[1].label.localeCompare(b[1].label,'es'));
}
function updateMapUI(){
 if(!mapList)return;
 mapList.replaceChildren();
 const entries=mapFiltered();
 for(const [k,d] of entries){
  const l=document.createElement('label');l.style.cssText='display:flex;align-items:flex-start;gap:7px;padding:7px 3px;border-bottom:1px solid #ddd;cursor:pointer';
  const c=document.createElement('input');c.type='checkbox';c.checked=mapChosen.has(k);c.style.margin='2px 0 0';
  c.disabled=batchRunning;c.onchange=()=>{if(c.checked)mapChosen.add(k);else mapChosen.delete(k);persistMap();updateMapSummary();};
  const txt=document.createElement('div');txt.style.cssText='min-width:0;overflow-wrap:anywhere';
  const title=document.createElement('strong');title.textContent=d.label;txt.append(title);
  const meta=document.createElement('div');meta.style.cssText='color:#555;font-size:10px;margin-top:3px';
  meta.textContent=d.type+' · '+(d.weak?'Nombre provisional':'ID de hilo')+(d.weak&&d.occurrences>1?' · '+d.occurrences+' filas homónimas; revisar':'');
  txt.append(meta);l.append(c,txt);mapList.append(l);
 }
 if(!entries.length){const p=document.createElement('p');p.textContent='No hay coincidencias. Abra la vista Chat de Teams y pulse Añadir visibles.';mapList.append(p);}
 updateMapSummary();
}
function updateMapSummary(){if(mapSummary)mapSummary.textContent=mapEntries.size+' entradas mapeadas · '+mapFiltered().length+' mostradas · '+mapChosen.size+' seleccionadas';}
function persistMap(){GM_setValue(MAP_STORE,{entries:[...mapEntries.values()],selected:[...mapChosen]});}
function restoreMap(){
 if(mapEntries.size)return;
 const data=GM_getValue(MAP_STORE,null);
 if(!data||!Array.isArray(data.entries))return;
 for(const d of data.entries)if(d&&typeof d.label==='string'&&d.label.trim())mapEntries.set(localMapKey(d),d);
 for(const k of data.selected||[])if(mapEntries.has(k))mapChosen.add(k);
 updateMapUI();
}
async function importMap(file){
 if(batchRunning||mapWalking||active)throw Error('Detenga el proceso activo.');
 const data=JSON.parse(await file.text());if(!Array.isArray(data.chats))throw Error('Seleccione un JSON de listado de chats, no de mensajes.');
 const rows=data.chats.filter(d=>d&&typeof d.name==='string'&&d.name.trim()).map(d=>({label:clean(d.name),thread:validThread(d.threadId||'')?d.threadId:'',type:['Individual','Grupal','Reunión'].includes(d.type)?d.type:'Sin clasificar',weak:!validThread(d.threadId||''),occurrences:d.possibleHomonyms?2:1}));
 for(const d of rows){const k=localMapKey(d),old=mapEntries.get(k);if(!old)mapEntries.set(k,d);else old.occurrences=Math.max(old.occurrences||1,d.occurrences);mapChosen.add(k);}
 persistMap();updateMapUI();mapNote.textContent=rows.length+' entradas importadas y seleccionadas.';
}
// Exactitud conservadora: no se aceptan prefijos truncados ni coincidencias parciales.
const equalLabel=(a,b)=>clean(a).toLocaleLowerCase('es')===clean(b).toLocaleLowerCase('es');
function matchesTarget(info,d){
 if(!info||info.ambiguous)return false;
 const id=info.route||info.navId;
 if(d.thread)return id===d.thread;
 return !!info.title&&equalLabel(info.title,d.label);
}
function matchingRows(rows,d){
 return rows.filter(r=>d.thread?r.thread===d.thread:equalLabel(r.label,d.label));
}
async function batchReady(){
 while(batchPaused&&!batchStop)await sleep(200);
 return !batchStop;
}
function batchSay(v){if(batchStatus)batchStatus.textContent=v;}
async function locateTarget(d){
 let rows=mapSnapshot(),match=matchingRows(rows,d);
 if(match.length>1)throw Error('Varias filas coinciden; requiere selección manual.');
 if(match.length===1)return match[0].row;
 const sc=mapScroller(rows);
 if(!sc)throw Error('No se encontró la conversación en la lista visible.');
 sc.scrollTop=0;await sleep(500);
 for(let i=0;i<150;i++){
  if(!await batchReady())return null;
  if(!visible(sc))throw Error('El panel lateral cambió.');
  rows=mapSnapshot().filter(r=>sc.contains(r.row));match=matchingRows(rows,d);
  if(match.length>1)throw Error('Varias filas coinciden; requiere selección manual.');
  if(match.length===1)return match[0].row;
  const before=sc.scrollTop,height=sc.scrollHeight;
  if(height-sc.clientHeight-before<=4)break;
  sc.scrollTop=Math.min(height-sc.clientHeight,before+Math.max(1,Math.floor(sc.clientHeight*.65)));
  await sleep(450);
  if(Math.abs(sc.scrollTop-before)<2&&Math.abs(sc.scrollHeight-height)<4)break;
 }
 throw Error('No se encontró la conversación en el panel lateral; expanda sus secciones.');
}
async function openBatchTarget(d){
 if(d.weak&&d.occurrences>1)throw Error('Nombre homónimo; requiere selección manual.');
 const old=identity(),oldP=inspectPanes(),oldIds=new Set(oldP.messages.map(e=>e.getAttribute('data-message-id')||e.id).filter(Boolean));
 if(matchesTarget(old,d)&&oldP.groups.size===1&&!oldP.unresolved&&oldIds.size){
  // Si el nombre es provisional, exigir también una fila inequívoca en el listado.
  if(d.thread||matchingRows(mapSnapshot(),d).length===1)return;
 }
 const row=await locateTarget(d);if(!row||!await batchReady())throw Error('Detenido');
 if(!visible(row)||!matchingRows(mapSnapshot(),d).some(r=>r.row===row))throw Error('La fila cambió antes de abrirse.');
 row.scrollIntoView({block:'nearest',inline:'nearest'});await sleep(180);
 if(!await batchReady())throw Error('Detenido');
 if(!visible(row)||!matchingRows(mapSnapshot(),d).some(r=>r.row===row))throw Error('La fila se virtualizó antes de abrirse.');
 row.click();
 let previous=null;
 for(let i=0;i<24;i++){
  await sleep(500);if(!await batchReady())throw Error('Detenido');
  const info=identity(),p=inspectPanes();
  if(!matchesTarget(info,d)||p.groups.size!==1||p.unresolved||!p.messages.length){previous=null;continue;}
  const pane=[...p.groups.keys()][0],ids=anchorSet(pane);
  if(!ids.size){previous=null;continue;}
  // No aceptar un encabezado nuevo con mensajes que todavía pertenecen al chat anterior.
  if(!matchesTarget(old,d)&&overlaps(oldIds,ids)){previous=null;continue;}
  if(previous&&previous.pane===pane&&sameAnchors(previous.ids,ids))return;
  previous={pane,ids};
 }
 throw Error('No se verificó el encabezado y los mensajes del chat abierto.');
}
function recordBatch(result){
 batchResults.push(result);GM_setValue(BATCH_STORE,batchResults);
}
async function runBatch(){
 if(active||mapWalking||batchRunning){batchSay('Detenga el proceso activo.');return;}
 const targets=[...mapChosen].map(k=>mapEntries.get(k)).filter(Boolean);
 if(!targets.length){batchSay('Seleccione conversaciones en el mapa.');return;}
 if(!window.confirm('Extraer '+targets.length+' chats seleccionados, uno por uno. Teams cambiará de conversación. Los nombres provisionales se verifican contra el encabezado; los ambiguos se omiten. No navegue durante el proceso. ¿Continuar?'))return;
 persistMap();
 const prior=GM_getValue(BATCH_STORE,[]);
 if(prior.length&&!window.confirm('Ya hay resultados de un lote anterior. Se conservará una copia de su índice. ¿Iniciar un lote nuevo?'))return;
 if(prior.length)GM_setValue(BATCH_STORE+':previous:'+Date.now(),{results:prior,targets:GM_getValue(BATCH_STORE+':targets',null)});
 GM_setValue(BATCH_STORE+':targets',targets.map(d=>({name:d.label,threadId:d.thread||null})));
 batchResults=[];GM_setValue(BATCH_STORE,[]);
 batchRunning=true;batchPaused=false;batchStop=false;stop=false;
 updateMapUI();
 const originalDirection=directionInput.value;
 try{
  for(let i=0;i<targets.length;i++){
   if(!await batchReady())break;
   const d=targets[i];batchSay((i+1)+'/'+targets.length+' · Abriendo '+d.label);
   let archive='',result={name:d.label,threadId:d.thread||null,status:'omitido',count:0,archive:'',detail:''};
   try{
    await openBatchTarget(d);
    if(!await batchReady())break;
    if(!chooseConversation(d))throw Error('No se pudo confirmar la selección.');
    archive=key;
    // Recuperar archivos locales anteriores solo si los IDs actuales se solapan.
    // No vincular archivos por nombre únicamente.
    const idx=GM_getValue(ARCHIVES,{})||{};
    for(const [k,v] of Object.entries(idx)){
     if(k===key||v.host!==selection.identity.host||!equalLabel(v.label,selection.label))continue;
     const saved=GM_getValue(k,{})||{};
     if([...selection.anchors].some(id=>Object.prototype.hasOwnProperty.call(saved,id)))mergeMessages(Object.values(saved));
    }
    capture(true);save();
    const sc=pane(),directions=!sc?[]:edgeDistance(sc,1)<=4?['older']:edgeDistance(sc,-1)<=4?['newer']:['older','newer'];
    let detail=[],ok=true;
    for(const dir of directions){
     if(!await batchReady()){ok=false;break;}
     directionInput.value=dir;batchSay((i+1)+'/'+targets.length+' · '+d.label+' · '+(dir==='older'?'hacia antiguos':'hacia recientes'));
     await scan();detail.push(runState);
     if(!runState.startsWith('Recorrido finalizado:')){ok=false;break;}
    }
    if(!directions.length)detail.push('Solo mensajes renderizados; sin contenedor desplazable.');
    result={...result,archive,count:count(),status:batchStop?'detenido':ok?'recorrido finalizado (integridad no confirmada)':'parcial',detail:detail.join(' | ')};
   }catch(e){result={...result,archive,count:archive?count():0,status:batchStop?'detenido':archive?'parcial':'omitido',detail:e.message};}
   recordBatch(result);
   batchSay((i+1)+'/'+targets.length+' · '+result.status+' · '+result.count+' mensajes · '+d.label);
   // Ante una pérdida de identidad durante la captura, no abrir otro chat automáticamente.
   if(batchStop||result.detail.includes('Cambio de chat')||result.detail.includes('elemento de navegacion'))break;
  }
 }finally{
  directionInput.value=originalDirection;batchRunning=false;batchPaused=false;batchStop=false;stop=false;
  updateMapUI();batchSay('Cola detenida/finalizada: '+batchResults.length+' de '+targets.length+' procesados. Registros guardados localmente.');
 }
}
// Reutiliza el índice v0.5.1; no selecciona chats ni modifica el historial.
function buildBatchReport(results,targets,readArchive,a,b,targetSource){
 const range={from:a,to:b};
 const chats=results.map(r=>{
  const saved=r.archive?readArchive(r.archive):null;
  const records=Object.values(saved||{}).filter(m=>m&&typeof m==='object');
  const messages=records.filter(m=>{const d=(m.time||m.estimatedTime||'').slice(0,10);return (!a&&!b)||(d&&(!a||d>=a)&&(!b||d<=b));}).sort((x,y)=>(x.time||x.estimatedTime||'').localeCompare(y.time||y.estimatedTime||''));
  const {archive,...meta}=r;
  return {...meta,storedCount:records.length,exportedCount:messages.length,messages,storageWarning:!!archive&&!saved?'Archivo local no encontrado':''};
 });
 const match=(r,t)=>t.threadId?r.threadId===t.threadId:equalLabel(r.name,t.name);
 const pending=targets.filter(t=>!results.some(r=>match(r,t)));
 const stats={targetCount:targets.length,processed:results.length,withMessages:chats.filter(c=>c.storedCount>0).length,withoutMessages:chats.filter(c=>!c.storedCount).length,omitted:chats.filter(c=>c.status==='omitido').length,partial:chats.filter(c=>c.status==='parcial'||c.status==='detenido').length,pending:pending.length,storedMessages:chats.reduce((n,c)=>n+c.storedCount,0),exportedMessages:chats.reduce((n,c)=>n+c.exportedCount,0)};
 return {version:'0.5.2',createdAt:new Date().toISOString(),range,targetSource,stats,pending,chats};
}
function readBatchReport(){
 const results=GM_getValue(BATCH_STORE,[])||[];
 const exact=GM_getValue(BATCH_STORE+':targets',null);
 const map=GM_getValue(MAP_STORE,null);
 const selected=new Set(map?.selected||[]);
 const inferred=(map?.entries||[]).filter(d=>selected.has(localMapKey(d))).map(d=>({name:d.label,threadId:d.thread||null}));
 const targets=Array.isArray(exact)?exact:inferred;
 return buildBatchReport(results,targets,k=>GM_getValue(k,null),from.value,to.value,Array.isArray(exact)?'Selección al iniciar el lote':'Selección guardada v0.5.1 (referencia aproximada; puede haber cambiado)');
}
function batchReportText(report){
 const x=report.stats;
 return x.processed+' chats registrados · '+x.withMessages+' con mensajes · '+x.omitted+' omitidos · '+x.partial+' parciales/detenidos · '+x.pending+' sin registro respecto a selección · '+x.storedMessages+' mensajes guardados · '+x.exportedMessages+' en rango';
}
function batchHTML(report){
 const sections=report.chats.map((c,i)=>{
  const cards=c.messages.map(m=>'<article><div class="meta">'+esc(m.author||'Remitente no identificado')+' · '+esc(m.time||(m.estimatedTime?m.estimatedTime+' (estimada)':'Sin fecha'))+'</div><div class="msg">'+esc(m.text)+'</div><small>'+esc(m.id)+'</small></article>').join('');
  return '<section class="chat" id="chat-'+i+'"><h2>'+ (i+1)+'. '+esc(c.name)+'</h2><p class="note">'+esc(c.status)+' · '+c.exportedCount+' de '+c.storedCount+' mensajes almacenados. '+esc(c.detail||'')+' '+esc(c.storageWarning)+'</p>'+(cards||'<p>Sin mensajes en el rango seleccionado.</p>')+'</section>';
 }).join('');
 const index=report.chats.map((c,i)=>'<tr><td><a href="#chat-'+i+'">'+esc(c.name)+'</a></td><td>'+esc(c.status)+'</td><td>'+c.storedCount+'</td><td>'+c.exportedCount+'</td></tr>').join('');
 const missing=report.pending.map(c=>'<li>'+esc(c.name)+'</li>').join('');
 return '<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Teams UNAD - Lote consolidado</title><style>body{font:14px Arial;max-width:900px;margin:30px auto;color:#252525}article{break-inside:avoid;border:1px solid #ddd;border-radius:10px;padding:13px;margin:12px 0}.meta{font-weight:bold;color:#51448a}.msg{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.45;margin:9px 0}small,.note{color:#555;font-size:11px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:6px;text-align:left}h2{color:#51448a}.chat{break-before:page;border-top:1px solid #ddd;padding-top:8px}@page{size:A4;margin:16mm}@media print{body{margin:0}thead{display:table-header-group}}</style></head><body><h1>Registro reconstruido de Teams – UNAD</h1><p>'+esc(batchReportText(report))+'</p><p class="note">'+esc(report.targetSource)+'. Rango: '+esc(report.range.from||'sin inicio')+' a '+esc(report.range.to||'sin fin')+'. No es exportación oficial; integridad no confirmada. Fechas por ID estimadas. Los chats sin mensajes y omitidos se indican expresamente.</p><h2>Índice de conversaciones registradas</h2><table><thead><tr><th>Chat</th><th>Estado</th><th>Guardados</th><th>Exportados</th></tr></thead><tbody>'+index+'</tbody></table><h2>Conversaciones sin registro respecto a selección</h2>'+(missing?'<ul>'+missing+'</ul>':'<p>Ninguna identificada con la selección disponible.</p>')+sections+'</body></html>';
}
function showBatchReport(){
 const report=readBatchReport();
 batchSay(batchReportText(report)+' · '+report.targetSource);
}
function exportBatch(kind='json'){
 const report=readBatchReport();
 if(!report.chats.length){const msg='No hay resultados registrados de un lote. No reinicie sin revisar el almacenamiento.';batchSay(msg);say(msg);return;}
 const base='Teams_UNAD_Lote_'+new Date().toISOString().slice(0,10);
 if(kind==='json')download(base+'.json',JSON.stringify(report,null,2),'application/json;charset=utf-8');
 if(kind==='html')download(base+'.html',batchHTML(report),'text/html;charset=utf-8');
 if(kind==='csv'){
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const rows=['chat,status,id,author,time,estimatedTime,text'];
  for(const c of report.chats){
   if(!c.messages.length)rows.push([c.name,c.status,'','','','',''].map(q).join(','));
   else for(const m of c.messages)rows.push([c.name,c.status,m.id,m.author,m.time,m.estimatedTime,m.text].map(q).join(','));
  }
  for(const p of report.pending)rows.push([p.name,'sin registro respecto a selección','','','','',''].map(q).join(','));
  download(base+'.csv',rows.join('\r\n'),'text/csv;charset=utf-8');
 }
 if(kind==='pdf'){
  const summary=batchReportText(report)+'. '+report.targetSource+'. Rango: '+(report.range.from||'sin inicio')+' a '+(report.range.to||'sin fin')+'.';
  const sections=report.chats.map(c=>({...c,detail:[c.detail,c.storageWarning].filter(Boolean).join(' · ')}));
  if(report.pending.length)sections.push({name:'Conversaciones sin registro respecto a selección',status:'Pendientes o no identificadas',storedCount:0,messages:[],detail:report.pending.map(c=>c.name).join('\n')});
  // No duplicar en memoria los mensajes; los capítulos aportan sus propios registros.
  download(base+'.pdf',makeLocalPDF({length:report.stats.exportedMessages},'Lote consolidado',summary,report.stats.storedMessages,sections),'application/pdf');
 }
 batchSay(kind.toUpperCase()+' del lote generado: '+batchReportText(report));say(kind.toUpperCase()+' del lote: '+batchReportText(report));
}

function mapVisible(){
 if(active||mapWalking||batchRunning){say('Detenga el recorrido activo antes de mapear.');return;}
 const snap=mapSnapshot(),added=mergeMap(snap);
 persistMap();updateMapUI();
 mapNote.textContent='Añadidas '+added+' entradas; '+snap.length+' filas detectadas. Desplácese en la lista de Teams y pulse Añadir visibles para ampliar.';
 const signature={rows:snap.length,selectors:[...new Set(snap.map(d=>d.tid||d.row.getAttribute('role')||d.row.tagName))],strong:snap.filter(d=>!d.weak).length};
 console.info('[Teams UNAD] Mapeo estructural',signature);
}
function mapScroller(snapshot){
 if(!snapshot.length)return null;
 const candidates=new Map();
 for(const {row} of snapshot){
  for(let p=row.parentElement;p&&p!==document.body&&p!==document.documentElement;p=p.parentElement){
   const r=p.getBoundingClientRect();
   if(r.height>=100&&r.width<=innerWidth*.65&&r.left<innerWidth*.45&&p.scrollHeight>p.clientHeight+4&&/^(auto|scroll|overlay)$/.test(getComputedStyle(p).overflowY)&&!p.querySelector(SEL)){
    candidates.set(p,(candidates.get(p)||0)+1);
   }
  }
 }
 // Exigir un único ancestro que cubra todas las filas mapeadas.
 const full=[...candidates].filter(([,n])=>n===snapshot.length).map(([p])=>p);
 return full.length===1?full[0]:null;
}
async function walkMap(){
 if(active||mapWalking||batchRunning){say('Detenga el recorrido activo antes de mapear.');return;}
 const snap=mapSnapshot(),sc=mapScroller(snap);
 mergeMap(snap);updateMapUI();
 if(!sc){mapNote.textContent='No se identificó un único panel lateral desplazable. Use Añadir visibles mientras se desplaza manualmente.';return;}
 mapWalking=true;mapCancel=false;
 const start=sc.scrollTop;
 let reason='Límite de seguridad alcanzado; listado posiblemente parcial',quiet=0,empty=0,steps=0;
 try{
  sc.scrollTop=0;await sleep(650);
  while(!mapCancel&&steps<150){
   if(!visible(sc)||active){reason='Panel lateral cambiado; mapeo parcial';break;}
   const rows=mapSnapshot().filter(d=>sc.contains(d.row)),added=mergeMap(rows);
   updateMapUI();steps++;
   if(!rows.length)empty++;else empty=0;
   if(empty>=3){reason='No se detectan filas; mapeo parcial';break;}
   const before=sc.scrollTop,height=sc.scrollHeight,edge=height-sc.clientHeight-before<=4;
   mapNote.textContent='Mapeando lista · paso '+steps+' · '+mapEntries.size+' entradas';
   if(edge){
    await sleep(750);
    if(mapCancel)break;
    const more=mergeMap(mapSnapshot().filter(d=>sc.contains(d.row)));updateMapUI();
    if(!added&&!more&&Math.abs(sc.scrollHeight-height)<4&&sc.scrollHeight-sc.clientHeight-sc.scrollTop<=4)quiet++;else quiet=0;
    if(quiet>=3){reason='Extremo lateral estable; no garantiza chats ocultos o archivados';break;}
   }else{
    quiet=0;
    sc.scrollTop=Math.min(height-sc.clientHeight,before+Math.max(1,Math.floor(sc.clientHeight*.55)));
    await sleep(550);
    if(Math.abs(sc.scrollTop-before)<2&&Math.abs(sc.scrollHeight-height)<4){reason='Desplazamiento lateral bloqueado; mapeo parcial';break;}
   }
  }
  if(mapCancel)reason='Mapeo detenido por el usuario';
 }catch(e){reason='Mapeo interrumpido: '+e.message;}
 finally{
  if(visible(sc))sc.scrollTop=start;
  mapWalking=false;persistMap();mapNote.textContent=reason+' · '+mapEntries.size+' entradas';updateMapUI();
 }
}
function saveMapSelection(){
 const chats=[...mapChosen].map(k=>mapEntries.get(k)).filter(Boolean).map(d=>({name:d.label,type:d.type,threadId:d.thread||null,identity:d.weak?'provisional':'thread',possibleHomonyms:d.weak&&d.occurrences>1}));
 if(!chats.length){mapNote.textContent='Seleccione al menos una entrada.';return;}
 download('Teams_UNAD_Seleccion_chats_'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify({version:'0.5.0',createdAt:new Date().toISOString(),note:'Listado local de conversaciones seleccionadas; no contiene mensajes. Nombres sin ID son provisionales.',chats},null,2),'application/json;charset=utf-8');
 mapNote.textContent=chats.length+' entradas seleccionadas exportadas (sin mensajes).';
}
function buildMapPanel(parent){
 mapPanel=document.createElement('section');mapPanel.style.cssText='display:none;border:1px solid #c8c4db;border-radius:8px;padding:8px;margin:8px 0;background:#fff;color:#222';
 const title=document.createElement('strong');title.textContent='Mapa de conversaciones (experimental)';mapPanel.append(title);
 const controls=document.createElement('div');controls.style.cssText='display:flex;flex-wrap:wrap;gap:5px;margin:8px 0';mapPanel.append(controls);
 press(controls,'Añadir visibles',mapVisible);press(controls,'Recorrer lista lateral',walkMap);
 press(controls,'Detener mapeo',()=>{mapCancel=true;});
 mapSearch=document.createElement('input');mapSearch.type='search';mapSearch.placeholder='Buscar conversación…';mapSearch.style.cssText='box-sizing:border-box;width:100%;padding:6px;margin-bottom:5px;color:#222;background:#fff;border:1px solid #aaa;border-radius:5px';mapSearch.oninput=updateMapUI;mapPanel.append(mapSearch);
 mapType=document.createElement('select');mapType.style.cssText='box-sizing:border-box;width:100%;padding:5px;background:white;color:#222';
 for(const v of ['all','Grupal','Individual','Reunión','Sin clasificar']){const o=document.createElement('option');o.value=v;o.textContent=v==='all'?'Todos los tipos':v;mapType.append(o);}
 mapType.onchange=updateMapUI;mapPanel.append(mapType);
 const selectControls=document.createElement('div');selectControls.style.cssText='display:flex;flex-wrap:wrap;gap:5px;margin:6px 0';
 press(selectControls,'Seleccionar mostrados',()=>{if(batchRunning)return;for(const [k] of mapFiltered())mapChosen.add(k);persistMap();updateMapUI();});
 press(selectControls,'Quitar selección',()=>{if(batchRunning)return;mapChosen.clear();persistMap();updateMapUI();});
 press(selectControls,'Limpiar mapa',()=>{if(mapWalking||batchRunning)return;if(window.confirm('¿Limpiar solo el listado de chats? Los mensajes guardados no se eliminan.')){mapEntries.clear();mapChosen.clear();persistMap();updateMapUI();}});
 mapPanel.append(selectControls);
 mapSummary=document.createElement('p');mapSummary.style.cssText='font-size:11px;font-weight:bold;margin:6px 0';mapPanel.append(mapSummary);
 mapList=document.createElement('div');mapList.style.cssText='max-height:210px;overflow:auto;overscroll-behavior:contain;border:1px solid #ddd;padding:2px 5px';mapPanel.append(mapList);
 const actions=document.createElement('div');actions.style.cssText='display:flex;gap:5px;flex-wrap:wrap;margin-top:7px';mapPanel.append(actions);
 press(actions,'Guardar selección JSON',()=>{persistMap();saveMapSelection();});
 const mapFile=document.createElement('input');mapFile.type='file';mapFile.accept='.json,application/json';mapFile.style.display='none';mapFile.onchange=()=>{const file=mapFile.files[0];if(file)importMap(file).catch(e=>{mapNote.textContent=e.message;});mapFile.value='';};actions.append(mapFile);
 press(actions,'Importar selección JSON',()=>mapFile.click());
 const batchBox=document.createElement('div');batchBox.style.cssText='border-top:1px solid #ccc;margin-top:8px;padding-top:8px;display:flex;flex-wrap:wrap;gap:5px';
 const begin=press(batchBox,'Iniciar extracción masiva',runBatch);begin.style.background='#51448a';begin.style.color='white';
 press(batchBox,'Pausar / Reanudar lote',()=>{if(batchRunning){batchPaused=!batchPaused;batchSay(batchPaused?'Lote pausado':'Lote reanudado');}});
 press(batchBox,'Detener lote',()=>{if(batchRunning){batchStop=true;stop=true;paused=false;batchPaused=false;batchSay('Deteniendo lote…');}});
 press(batchBox,'Ver resumen del lote',showBatchReport);
 press(batchBox,'Exportar lote JSON',()=>exportBatch('json'));
 press(batchBox,'Exportar lote HTML',()=>exportBatch('html'));
 press(batchBox,'Exportar lote PDF',()=>exportBatch('pdf'));
 press(batchBox,'Exportar lote CSV',()=>exportBatch('csv'));
 mapPanel.append(batchBox);
 batchStatus=document.createElement('p');batchStatus.style.cssText='font-size:11px;font-weight:bold;overflow-wrap:anywhere';batchStatus.textContent='Seleccione chats y pulse Iniciar extracción masiva.';mapPanel.append(batchStatus);
 press(actions,'Cerrar mapa',()=>{if(batchRunning){batchSay('Detenga el lote antes de cerrar el mapa.');return;}mapCancel=true;persistMap();mapPanel.style.display='none';});
 mapNote=document.createElement('p');mapNote.style.cssText='color:#555;font-size:10px;line-height:1.4';mapNote.textContent='Los nombres sin ID son provisionales. Los grupos cerrados deben expandirse manualmente. El lote verifica cada encabezado y guarda por separado; no garantiza integridad.';mapPanel.append(mapNote);
 parent.append(mapPanel);updateMapUI();
}
function init(){
 if(document.getElementById('unad-teams-exporter-panel'))return;
 root=document.createElement('section');root.id='unad-teams-exporter-panel';root.style.cssText='position:fixed;bottom:0;right:12px;z-index:2147483646;width:345px;max-width:calc(100vw - 24px);max-height:95vh;overflow:auto;border:1px solid #aaa;border-radius:10px 10px 0 0;background:#f6f5fc;color:#222;box-shadow:0 0 18px #0003;font:12px Arial';
 const shadow=root.attachShadow({mode:'closed'});
 const bar=document.createElement('div');bar.style.cssText='display:flex;justify-content:space-between;align-items:center;padding:9px 12px;cursor:pointer;font-weight:bold';bar.textContent='Teams UNAD · Exportador v0.5.2';
 const togg=document.createElement('span');bar.append(togg);shadow.append(bar);
 content=document.createElement('div');content.style.cssText='padding:0 12px 12px';shadow.append(content);
 status=document.createElement('p');status.style.cssText='font-size:11px';content.append(status);
 metrics=document.createElement('p');metrics.style.cssText='font-size:11px;color:#555';content.append(metrics);
 const buttons=document.createElement('div');buttons.style.cssText='display:flex;flex-wrap:wrap;gap:5px';content.append(buttons);
 const dirLabel=document.createElement('label');dirLabel.style.cssText='display:block;margin:6px 0 8px';
 dirLabel.textContent='Recorrido desde posicion actual: ';
 directionInput=document.createElement('select');directionInput.style.cssText='width:100%;margin-top:4px;padding:5px;background:white;color:#222;font:12px Arial';
 for(const [value,label] of [['newer','Hacia mensajes recientes (bajar)'],['older','Hacia mensajes antiguos (subir)']]){
  const option=document.createElement('option');option.value=value;option.textContent=label;directionInput.append(option);
 }
 dirLabel.append(directionInput);content.insertBefore(dirLabel,buttons);
 press(buttons,'Mapear chats',()=>{if(active||batchRunning){say('Detenga la extracción antes de mapear');return;}mapPanel.style.display='block';restoreMap();mapVisible();});
 press(buttons,'Seleccionar chat abierto',()=>{if(mapWalking||batchRunning){say('Detenga el proceso activo antes de seleccionar');return;}chooseConversation();});
 press(buttons,'Iniciar / Pausar / Reanudar',()=>{if(mapWalking||batchRunning){say('Use los controles del lote o detenga el mapeo');return;}return scan();});
 press(buttons,'Detener',()=>{if(batchRunning){batchStop=true;stop=true;paused=false;batchPaused=false;batchSay('Deteniendo lote…');return;}if(!active){say('No hay recorrido activo');return;}stop=true;paused=false;say('Deteniendo...');});
 press(buttons,'Capturar visibles',()=>{if(active||batchRunning){say('Detenga el recorrido antes de la captura manual');return;}const n=capture();say('Captura visible: '+n+' nuevos · '+count()+' guardados');});
 press(buttons,'Recuperar guardado',()=>{if(batchRunning)return;restoreSaved();});
 buildMapPanel(content);
 const quick=document.createElement('div');quick.style.cssText='display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;border-top:1px solid #ccc;padding-top:8px';
 press(quick,'Ver lote guardado',()=>{mapPanel.style.display='block';showBatchReport();say(batchReportText(readBatchReport()));});
 press(quick,'HTML lote',()=>exportBatch('html'));press(quick,'PDF lote',()=>exportBatch('pdf'));press(quick,'JSON lote',()=>exportBatch('json'));
 content.insertBefore(quick,mapPanel);
 const dates=document.createElement('div');dates.style.cssText='display:flex;gap:5px;margin:10px 0';content.append(dates);
 for(const [label,start] of [['Desde',true],['Hasta',false]]){const l=document.createElement('label');l.textContent=label+' ';const d=document.createElement('input');d.type='date';d.style.cssText='width:118px;font-size:11px';l.append(d);dates.append(l);if(start)from=d;else to=d;}
 const exports=document.createElement('div');exports.style.cssText='display:flex;flex-wrap:wrap;gap:5px';content.append(exports);
 press(exports,'JSON',()=>exportAs('json'));press(exports,'CSV',()=>exportAs('csv'));press(exports,'HTML individual',()=>exportAs('html'));press(exports,'PDF individual',()=>exportAs('pdf'));
 const fileInput=document.createElement('input');fileInput.type='file';fileInput.accept='.json,application/json';fileInput.style.display='none';fileInput.onchange=()=>{if(fileInput.files[0])importJSON(fileInput.files[0]);fileInput.value='';};content.append(fileInput);
 press(exports,'Importar JSON',()=>fileInput.click());
 press(exports,'Diagnostico',diagnostic);
 const tip=document.createElement('p');tip.style.cssText='font-size:10px;color:#555';tip.textContent='HTML/PDF individual exporta solo el chat seleccionado. HTML/PDF lote usa el índice guardado de todas las conversaciones procesadas. No requiere repetir el recorrido.';content.append(tip);
 let collapsed=GM_getValue('teams-unad-v042-collapsed',true);
 function render(){content.style.display=collapsed?'none':'block';togg.textContent=collapsed?'＋':'－';}
 bar.onclick=()=>{collapsed=!collapsed;GM_setValue('teams-unad-v042-collapsed',collapsed);render();};render();document.body.append(root);say('Inactivo. Abra un chat y pulse Seleccionar chat abierto.');updateMetrics();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(init,1500),{once:true});else setTimeout(init,1500);
})();