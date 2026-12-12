// ==UserScript==
// @name         Teams UNAD - Exportador de conversaciones
// @namespace    https://github.com/JuanBiomedico/Moodle-Forum-Toolkit
// @version      0.3.0
// @description  Exportacion por fechas, recorrido hasta el inicio, panel contraible, JSON CSV y HTML imprimible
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
if(window.__unadTeamsExporterV3)return;window.__unadTeamsExporterV3=true;
const SEL='[data-tid="chat-pane-message"]',wait=ms=>new Promise(r=>setTimeout(r,ms));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let key='',data={},running=false,paused=false,stop=false,runInfo='',status,header,body,startDate,endDate,collapse;
const title=()=>document.querySelector('[data-tid="chat-header"]')?.innerText?.trim()||document.title;
const keyFor=()=> 'teams-unad-v2:'+location.pathname+':'+title().slice(0,100);
function notice(s){if(status)status.textContent=s;}
function load(){const k=keyFor();if(k!==key){key=k;data=GM_getValue(key,{})||{};notice(Object.keys(data).length+' mensajes guardados en esta conversacion');}}
function save(){GM_setValue(key,data);}
function isoFromId(id){const n=Number(String(id).match(/message-body-(\d{13})/)?.[1]);if(!n||n<1500000000000||n>2200000000000)return '';return new Date(n).toISOString();}
function findMeta(el){
 const root=el.closest('[data-tid="chat-pane-message"]')||el;
 const near=root.parentElement;
 const timeEl=root.querySelector('time[datetime], [datetime]')||near?.querySelector('time[datetime]');
 const time=timeEl?.getAttribute('datetime')||'';
 const selectors=['[data-tid*="sender-name"]','[data-tid*="author"]','[data-tid*="sender"]','[data-tid*="display-name"]'];
 let author='';
 for(const s of selectors){const v=root.querySelector(s)?.textContent?.trim();if(v&&v.length<110){author=v;break;}}
 return {author,time};
}
function capture(){
 load();let added=0;
 document.querySelectorAll(SEL).forEach(el=>{
 const text=(el.innerText||'').trim();if(!text)return;
 const id=el.getAttribute('data-message-id')||el.id||'text-'+text.slice(0,300);
 const meta=findMeta(el),prev=data[id]||{};
 if(!data[id])added++;
 data[id]={id,text,author:meta.author||prev.author||'',time:meta.time||prev.time||'',estimatedTime:isoFromId(id)||prev.estimatedTime||''};
 });
 if(added)save();return added;
}
function scroller(){const el=document.querySelector(SEL);for(let p=el?.parentElement;p;p=p.parentElement){const st=getComputedStyle(p);if(p.scrollHeight>p.clientHeight+50&&/auto|scroll/.test(st.overflowY))return p;}return null;}
function dateOf(m){return (m.time||m.estimatedTime||'').slice(0,10);}
function ordered(){return Object.values(data).sort((a,b)=>(a.time||a.estimatedTime||'').localeCompare(b.time||b.estimatedTime||''));}
function filtered(){const a=startDate.value,b=endDate.value;return ordered().filter(m=>{const d=dateOf(m);return (!a&&!b)||(!!d&&(!a||d>=a)&&(!b||d<=b));});}
function file(name,contents,type){const u=URL.createObjectURL(new Blob([contents],{type}));const a=document.createElement('a');a.href=u;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),3000);}
function exportData(kind){
 capture();const arr=filtered(),all=Object.keys(data).length,base='Teams_UNAD_'+new Date().toISOString().slice(0,10);
 if(!arr.length){notice('No hay mensajes en ese rango; revise fechas y recorrido');return;}
 if(kind==='json')file(base+'.json',JSON.stringify({conversation:title(),range:{from:startDate.value,to:endDate.value},extractionStatus:runInfo,messages:arr},null,2),'application/json;charset=utf-8');
 if(kind==='csv'){const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';file(base+'.csv',['id,author,time,estimatedTime,text',...arr.map(m=>[m.id,m.author,m.time,m.estimatedTime,m.text].map(q).join(','))].join('\r\n'),'text/csv;charset=utf-8');}
 if(kind==='html'){
 const html='<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Teams UNAD - Evidencias</title><style>body{font:14px Arial,sans-serif;color:#252525;max-width:850px;margin:28px auto}h1{font-size:20px}article{border:1px solid #ddd;border-radius:9px;margin:12px 0;padding:14px;break-inside:avoid}.meta{font-weight:bold;color:#55468a;margin-bottom:7px}.msg{white-space:pre-wrap;line-height:1.4;overflow-wrap:anywhere}small,.note{color:#777;font-size:11px}@page{size:A4;margin:16mm}@media print{body{margin:0}article{break-inside:avoid}}</style></head><body><h1>Registro de conversacion de Teams - UNAD</h1><p>'+esc(title())+'</p><p class="note">Mensajes incluidos: '+arr.length+' de '+all+' guardados. Rango: '+esc(startDate.value||'sin limite')+' a '+esc(endDate.value||'sin limite')+'. Estado: '+esc(runInfo||'No se ha completado recorrido en esta sesion')+'. Documento reconstruido, no exportacion oficial de Microsoft Teams. Las fechas marcadas como estimadas provienen del identificador del mensaje y requieren verificacion.</p>'+arr.map(m=>'<article><div class="meta">'+esc(m.author||'Remitente no identificado')+' · '+esc(m.time||((m.estimatedTime||'').replace('T',' ').slice(0,16)+' (estimada)')||'Fecha no disponible')+'</div><div class="msg">'+esc(m.text)+'</div><small>'+esc(m.id)+'</small></article>').join('')+'</body></html>';
 file(base+'.html',html,'text/html;charset=utf-8');
 }
 notice(arr.length+' mensajes exportados de '+all+' guardados. Para PDF: abrir HTML, Ctrl+P.');
}
async function scan(){
 if(running){paused=!paused;notice(paused?'Recorrido pausado':'Recorrido reanudado');return;}
 load();const initialKey=key;running=true;paused=false;stop=false;runInfo='En proceso';let sc=scroller();
 if(!sc){running=false;notice('No se encontro el area desplazable del chat');return;}
 // Comenzar en el extremo mas reciente y recorrer hacia el inicio.
 sc.scrollTop=sc.scrollHeight;await wait(800);capture();
 let stable=0,steps=0,prevTop=null,prevHeight=null;
 while(!stop&&steps<1200){
  while(paused&&!stop)await wait(250);if(stop)break;
  if(keyFor()!==initialKey){runInfo='Interrumpido: cambio de conversacion';break;}
  sc=scroller()||sc;const before=sc.scrollTop,height=sc.scrollHeight;
  sc.scrollTop=Math.max(0,before-Math.max(350,sc.clientHeight*.8));
  await wait(1050);const added=capture();steps++;
  const atTop=sc.scrollTop<=3;
  const unmoved=Math.abs(sc.scrollTop-before)<3;
  if(atTop&&unmoved&&added===0&&Math.abs(sc.scrollHeight-height)<5)stable++;else stable=0;
  notice('Hacia el inicio: '+steps+' pasos · '+Object.keys(data).length+' mensajes · extremo estable '+stable+'/6');
  if(stable>=6){runInfo='Inicio alcanzado (6 comprobaciones estables)';break;}
  prevTop=sc.scrollTop;prevHeight=sc.scrollHeight;
 }
 if(stop)runInfo='Detenido por usuario (posiblemente incompleto)';
 else if(steps>=1200)runInfo='Limite de seguridad alcanzado (verificar integridad)';
 else if(runInfo==='En proceso')runInfo='Recorrido finalizado sin confirmacion de extremo';
 save();running=false;paused=false;notice(runInfo+' · '+Object.keys(data).length+' mensajes guardados');
}
function btn(parent,label,fn){const b=document.createElement('button');b.textContent=label;b.style.cssText='border:1px solid #aaa;border-radius:6px;background:#fff;color:#222;padding:7px;cursor:pointer;font:12px Arial';b.onclick=fn;parent.append(b);return b;}
function init(){
 if(document.getElementById('unad-teams-exporter-panel'))return;
 const p=document.createElement('div');p.id='unad-teams-exporter-panel';p.style.cssText='position:fixed;bottom:0;right:14px;z-index:2147483646;width:320px;max-width:calc(100vw - 30px);background:#f6f5fc;color:#222;border:1px solid #bbb;border-radius:12px 12px 0 0;box-shadow:0 0 16px #0003;font:12px Arial';
 header=document.createElement('div');header.style.cssText='padding:9px 12px;display:flex;justify-content:space-between;align-items:center;cursor:pointer;font-weight:bold';header.textContent='Teams UNAD · Exportador v0.3';
 const toggle=document.createElement('button');toggle.textContent='−';toggle.style.cssText='border:0;background:transparent;font-size:21px;cursor:pointer';header.append(toggle);p.append(header);
 body=document.createElement('div');body.style.cssText='padding:0 12px 12px';p.append(body);
 status=document.createElement('p');status.style.cssText='font-size:11px;line-height:1.35';body.append(status);
 const row=document.createElement('div');row.style.cssText='display:flex;flex-wrap:wrap;gap:5px';body.append(row);
 btn(row,'Iniciar / Pausar',scan);btn(row,'Detener',()=>{stop=true;paused=false;notice('Deteniendo...');});btn(row,'Capturar visibles',()=>{capture();notice(Object.keys(data).length+' mensajes guardados');});
 const dates=document.createElement('div');dates.style.cssText='display:flex;gap:8px;margin:9px 0';body.append(dates);
 for(const [label,isStart] of [['Desde',true],['Hasta',false]]){const wrap=document.createElement('label');wrap.textContent=label+' ';const inp=document.createElement('input');inp.type='date';inp.style.cssText='max-width:126px;font-size:11px';wrap.append(inp);dates.append(wrap);if(isStart)startDate=inp;else endDate=inp;}
 const ex=document.createElement('div');ex.style.cssText='display:flex;gap:5px';body.append(ex);btn(ex,'JSON',()=>exportData('json'));btn(ex,'CSV',()=>exportData('csv'));btn(ex,'HTML → PDF',()=>exportData('html'));
 const tip=document.createElement('p');tip.style.cssText='font-size:10px;color:#555;margin-bottom:0';tip.textContent='HTML → PDF: abra el archivo y pulse Ctrl+P. Fechas por ID son estimadas.';body.append(tip);
 let collapsed=GM_getValue('teams-unad-collapsed',false);
 function render(){body.style.display=collapsed?'none':'block';toggle.textContent=collapsed?'+':'−';}
 header.onclick=()=>{collapsed=!collapsed;GM_setValue('teams-unad-collapsed',collapsed);render();};render();document.body.append(p);load();setInterval(()=>{if(!running)load();},2500);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
