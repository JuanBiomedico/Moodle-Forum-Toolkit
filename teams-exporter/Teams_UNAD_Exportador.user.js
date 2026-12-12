// ==UserScript==
// @name         Teams UNAD - Exportador de conversaciones
// @namespace    https://github.com/JuanBiomedico/Moodle-Forum-Toolkit
// @version      0.4.1
// @description  Modo seguro: activacion manual por conversacion, sin observadores globales.
// @match        https://teams.microsoft.com/*
// @match        https://teams.cloud.microsoft/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/JuanBiomedico/Moodle-Forum-Toolkit/main/teams-exporter/Teams_UNAD_Exportador.user.js
// @downloadURL  https://raw.githubusercontent.com/JuanBiomedico/Moodle-Forum-Toolkit/main/teams-exporter/Teams_UNAD_Exportador.user.js
// ==/UserScript==
(function(){
'use strict';
if(window.__unadTeamsExporterV4)return;window.__unadTeamsExporterV4=true;
const SEL='[data-tid="chat-pane-message"]',sleep=ms=>new Promise(r=>setTimeout(r,ms)),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let key='',items={},active=false,paused=false,stop=false,observer=null,runState='Sin recorrido',status,metrics,from,to,root,content;
const conversation=()=>document.querySelector('[data-tid="chat-header"]')?.innerText?.trim()||document.title;
const conversationKey=()=> 'teams-unad-v2:'+location.pathname+':'+conversation().slice(0,100);
function say(s){if(status)status.textContent=s;}
function count(){return Object.keys(items).length;}
function save(){GM_setValue(key,items);}
function load(){const k=conversationKey();if(k!==key){key=k;items=GM_getValue(key,{})||{};runState='Sin recorrido en esta sesion';say('Conversacion seleccionada: '+conversation());updateMetrics();}}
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
function capture(){
 if(!key)return 0;
 let added=0,changed=false;
 document.querySelectorAll(SEL).forEach(el=>{
  const text=(el.innerText||'').trim();if(!text)return;
  const id=el.getAttribute('data-message-id')||el.id||'text-'+text.slice(0,250);
  const prior=items[id]||{},meta=extractMeta(el);
  if(!items[id])added++;
  const next={id,text,author:meta.author||prior.author||'',time:meta.time||prior.time||'',estimatedTime:estimate(id)||prior.estimatedTime||''};
  if(!items[id]||next.text!==prior.text||next.author!==prior.author||next.time!==prior.time){items[id]=next;changed=true;}
 });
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
function candidates(){
 const el=document.querySelector(SEL);if(!el)return [];
 const arr=[];
 for(let p=el.parentElement;p;p=p.parentElement){
  const style=getComputedStyle(p),range=p.scrollHeight-p.clientHeight;
  if(range>80&&/auto|scroll|overlay/.test(style.overflowY))arr.push(p);
 }
 return arr.sort((a,b)=>(a.clientHeight||0)-(b.clientHeight||0));
}
function pane(){return candidates()[0]||null;}
function setupObserver(){ /* Deshabilitado deliberadamente: evita ciclos de mutacion de Teams. */ }
function filtered(){
 const a=from.value,b=to.value;
 return sortMessages().filter(m=>{const d=(m.time||m.estimatedTime||'').slice(0,10);return (!a&&!b)||(d&&(!a||d>=a)&&(!b||d<=b));});
}
function download(name,contents,type){
 const url=URL.createObjectURL(new Blob([contents],{type})),a=document.createElement('a');
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function exportAs(kind){
 if(!key){say('Seleccione primero el chat abierto');return;}capture();const arr=filtered();if(!arr.length){say('No hay mensajes en el rango seleccionado');return;}
 const base='Teams_UNAD_'+new Date().toISOString().slice(0,10);
 if(kind==='json')download(base+'.json',JSON.stringify({conversation:conversation(),status:runState,range:{from:from.value,to:to.value},messages:arr},null,2),'application/json;charset=utf-8');
 if(kind==='csv'){
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  download(base+'.csv',['id,author,time,estimatedTime,text',...arr.map(m=>[m.id,m.author,m.time,m.estimatedTime,m.text].map(q).join(','))].join('\r\n'),'text/csv;charset=utf-8');
 }
 if(kind==='html'){
  const cards=arr.map(m=>'<article><div class="meta">'+esc(m.author||'Remitente no identificado')+' · '+esc(m.time||((m.estimatedTime||'').replace('T',' ').slice(0,16)+' (estimada)'))+'</div><div class="msg">'+esc(m.text)+'</div><small>'+esc(m.id)+'</small></article>').join('');
  const html='<!doctype html><html lang="es"><meta charset="utf-8"><title>Evidencias Teams UNAD</title><style>body{font:14px Arial;max-width:850px;margin:30px auto;color:#252525}article{break-inside:avoid;border:1px solid #ddd;border-radius:10px;padding:13px;margin:12px 0}.meta{font-weight:bold;color:#51448a}.msg{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.45;margin:9px 0}small,.note{color:#777;font-size:11px}@page{size:A4;margin:16mm}@media print{body{margin:0}}</style><h2>Registro reconstruido de Teams – UNAD</h2><p>'+esc(conversation())+'</p><p class="note">Mensajes: '+arr.length+' de '+count()+'. Estado: '+esc(runState)+'. No es exportacion oficial. Las fechas por ID son estimadas y pueden no coincidir con la fecha de envio.</p>'+cards+'</html>';
  download(base+'.html',html,'text/html;charset=utf-8');
 }
 say(arr.length+' mensajes exportados; para PDF abra HTML y use Ctrl+P');
}
function press(parent,label,fn){const b=document.createElement('button');b.textContent=label;b.style.cssText='padding:6px 8px;border:1px solid #aaa;border-radius:6px;background:white;color:#222;cursor:pointer;font:12px Arial';b.onclick=fn;parent.append(b);return b;}
async function scan(){
 if(active){paused=!paused;say(paused?'Pausado':'Reanudado');return;}
 if(!key){say('Primero pulse Seleccionar chat abierto');return;}
 if(conversationKey()!==key){say('El chat cambio: seleccione el chat abierto nuevamente');return;}
 active=true;paused=false;stop=false;runState='En curso';const original=key;
 let sc=pane();if(!sc){active=false;say('No se identifico un contenedor desplazable. Use Capturar visibles y desplazamiento manual.');return;}
 capture();
 // Primero bajar hasta el extremo reciente; luego subir progresivamente.
 say('Buscando extremo reciente...');
 for(let i=0;i<20&&!stop;i++){
  sc=pane()||sc;const before=sc.scrollTop;
  sc.scrollTop=sc.scrollHeight;
  await sleep(650);capture();
  if(Math.abs(sc.scrollTop-before)<2&&i>=3)break;
 }
 let stagnant=0,steps=0,confirmed=false,lastOldest='';
 while(!stop&&steps<1500){
  while(paused&&!stop)await sleep(250);if(stop)break;
  if(conversationKey()!==original){runState='Interrumpido: cambio de chat';break;}
  sc=pane()||sc;
  const before=sc.scrollTop,beforeHeight=sc.scrollHeight,priorCount=count();
  // Avanzar en incrementos moderados para no saltar mensajes virtualizados.
  sc.scrollTop=Math.max(0,before-Math.max(180,sc.clientHeight*.45));
  await sleep(850);capture();steps++;
  const old=sortMessages()[0]?.id||'';
  const moved=Math.abs(sc.scrollTop-before)>2;
  const loaded=count()>priorCount||old!==lastOldest||Math.abs(sc.scrollHeight-beforeHeight)>4;
  lastOldest=old;
  if(!moved&&!loaded&&sc.scrollTop<5)stagnant++;else stagnant=0;
  say('Paso '+steps+' · '+count()+' mensajes · sin avance en extremo '+stagnant+'/20');
  if(stagnant>=20){confirmed=true;runState='Extremo superior aparentemente alcanzado; verificar contra historial';break;}
  if(steps%25===0)save();
 }
 if(stop)runState='Detenido por usuario; extraccion parcial posible';
 else if(steps>=1500)runState='Limite de recorrido alcanzado; extraccion parcial posible';
 else if(!confirmed&&runState==='En curso')runState='Recorrido terminado sin confirmar integridad';
 save();active=false;paused=false;say(runState+' · '+count()+' mensajes');
}
async function importJSON(file){
 try{
  const raw=JSON.parse(await file.text()),arr=Array.isArray(raw)?raw:raw.messages;
  if(!Array.isArray(arr))throw Error('Formato JSON no reconocido');
  if(!key){say('Primero seleccione el chat abierto');return;}let n=0;
  for(const m of arr){const id=m.id||m.messageId;if(!id||!m.text&&!m.texto)continue;
   const old=items[id]||{},text=m.text||m.texto;
   items[id]={id,text,author:m.author||old.author||'',time:m.time||old.time||'',estimatedTime:m.estimatedTime||estimate(id)||old.estimatedTime||''};
   if(!old.id)n++;
  }
  save();updateMetrics();say('Importados '+n+' mensajes nuevos; total '+count());
 }catch(e){say('Error al importar: '+e.message);}
}
function init(){
 if(document.getElementById('unad-teams-exporter-panel'))return;
 root=document.createElement('section');root.id='unad-teams-exporter-panel';root.style.cssText='position:fixed;bottom:0;right:12px;z-index:2147483646;width:345px;max-width:calc(100vw - 24px);border:1px solid #aaa;border-radius:10px 10px 0 0;background:#f6f5fc;color:#222;box-shadow:0 0 18px #0003;font:12px Arial';
 const bar=document.createElement('div');bar.style.cssText='display:flex;justify-content:space-between;align-items:center;padding:9px 12px;cursor:pointer;font-weight:bold';bar.textContent='Teams UNAD · Exportador v0.4.1';
 const togg=document.createElement('span');bar.append(togg);root.append(bar);
 content=document.createElement('div');content.style.cssText='padding:0 12px 12px';root.append(content);
 status=document.createElement('p');status.style.cssText='font-size:11px';content.append(status);
 metrics=document.createElement('p');metrics.style.cssText='font-size:11px;color:#555';content.append(metrics);
 const buttons=document.createElement('div');buttons.style.cssText='display:flex;flex-wrap:wrap;gap:5px';content.append(buttons);
 press(buttons,'Seleccionar chat abierto',()=>{if(active){say('Detenga el recorrido antes de cambiar de chat');return;}load();say('Seleccionado: '+conversation()+' · '+count()+' mensajes guardados');});press(buttons,'Iniciar / Pausar',scan);press(buttons,'Detener',()=>{stop=true;paused=false;say('Deteniendo...');});press(buttons,'Capturar visibles',()=>{if(!key||conversationKey()!==key){say('Seleccione primero el chat abierto');return;}capture();say('Captura visible realizada');});
 const dates=document.createElement('div');dates.style.cssText='display:flex;gap:5px;margin:10px 0';content.append(dates);
 for(const [label,start] of [['Desde',true],['Hasta',false]]){const l=document.createElement('label');l.textContent=label+' ';const d=document.createElement('input');d.type='date';d.style.cssText='width:118px;font-size:11px';l.append(d);dates.append(l);if(start)from=d;else to=d;}
 const exports=document.createElement('div');exports.style.cssText='display:flex;flex-wrap:wrap;gap:5px';content.append(exports);
 press(exports,'JSON',()=>exportAs('json'));press(exports,'CSV',()=>exportAs('csv'));press(exports,'HTML → PDF',()=>exportAs('html'));
 const fileInput=document.createElement('input');fileInput.type='file';fileInput.accept='.json,application/json';fileInput.style.display='none';fileInput.onchange=()=>{if(fileInput.files[0])importJSON(fileInput.files[0]);fileInput.value='';};content.append(fileInput);
 press(exports,'Importar JSON',()=>fileInput.click());
 press(exports,'Diagnostico',()=>{const c=candidates();say('Mensajes visibles '+document.querySelectorAll(SEL).length+' · contenedores '+c.length+' · scroll '+c.map(e=>Math.round(e.scrollTop)+'/'+Math.round(e.scrollHeight-e.clientHeight)).join('; '));});
 const tip=document.createElement('p');tip.style.cssText='font-size:10px;color:#555';tip.textContent='Captura pasiva al desplazarse manualmente. Fechas por ID son estimadas. HTML → abrir y Ctrl+P para PDF.';content.append(tip);
 let collapsed=GM_getValue('teams-unad-collapsed',false);
 function render(){content.style.display=collapsed?'none':'block';togg.textContent=collapsed?'＋':'－';}
 bar.onclick=()=>{collapsed=!collapsed;GM_setValue('teams-unad-collapsed',collapsed);render();};render();document.body.append(root);say('Inactivo. Abra un chat y pulse Seleccionar chat abierto.');
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>setTimeout(init,1500),{once:true});else setTimeout(init,1500);
})();