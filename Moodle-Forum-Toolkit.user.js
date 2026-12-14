// ==UserScript==
// @name         Moodle Forum Toolkit - Gestor y Consolidador de Foros
// @namespace    moodle-forum-toolkit
// @version      1.18.23
// @description  Herramientas docentes para foros, correo interno y apoyo a la calificación en Moodle, siempre bajo acción explícita del tutor.
// @author       Juan Pablo Moreno Ortiz
// @license      MIT
// @homepageURL  https://github.com/JuanBiomedico/Moodle-Forum-Toolkit
// @supportURL   https://github.com/JuanBiomedico/Moodle-Forum-Toolkit/issues
// @downloadURL  https://raw.githubusercontent.com/JuanBiomedico/Moodle-Forum-Toolkit/development/Moodle-Forum-Toolkit.user.js
// @updateURL  https://raw.githubusercontent.com/JuanBiomedico/Moodle-Forum-Toolkit/development/Moodle-Forum-Toolkit.user.js
// @match        *://*/mod/forum/view.php*
// @match        *://*/mod/forum/post.php*
// @match        *://*/*/mod/forum/view.php*
// @match        *://*/*/mod/forum/post.php*
// @match        *://*/course/view.php*
// @match        *://*/*/course/view.php*
// @match        *://*/mod/assign/view.php*
// @match        *://*/*/mod/assign/view.php*
// @match        *://*/local/mail/view.php*
// @match        *://*/*/local/mail/view.php*
// @match        *://*/user/index.php*
// @match        *://*/*/user/index.php*
// @match        https://aurea2.unad.edu.co/c2/saiacompanaest.php*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      docs.google.com
// @connect      *.googleusercontent.com
// @connect      drive.usercontent.google.com
// ==/UserScript==

/*
 * Moodle Forum Toolkit
 * Autor: Juan Pablo Moreno Ortiz
 * Licencia: MIT
 *
 * Herramienta independiente y no oficial. No está afiliada ni respaldada
 * por Moodle Pty Ltd ni por una institución educativa específica.
 *
 * Si esta herramienta resulta útil, las donaciones voluntarias son
 * bienvenidas a la Llave: @moreno3666
 */

(function () {
'use strict';

if (window.frameElement?.dataset?.mftUploader === '1') return;

const VERSION = '1.18.23';
const PAGE = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
const AUTHOR = 'Juan Pablo Moreno Ortiz';
const DONATION_KEY = '@moreno3666';
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const RESPONSE_LIMIT = 48 * HOUR;
const REQUEST_PAUSE = 220;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(['image/png','image/jpeg','image/gif','image/webp']);

const K = {
  quickText: 'mft_quick_reply_text',
  migrated: 'mft_shared_registry_migrated_v1',
  pendingReply: 'mft_pending_reply',
  classrooms: 'mft_configured_forums',
  massDraft: 'mft_mass_draft',
  massSecurity: 'mft_mass_security',
  mailCampaignPrefix: 'mft_mail_campaign_',
  campaignPrefix: 'mft_campaign_',
  mailParticipants: 'mft_mail_participants_v1',
  pendingParticipantMail: 'mft_pending_participant_mail_v1'
};

const COLOR = {
  blue: '#0d6efd', green: '#198754', purple: '#6f42c1',
  orange: '#fd7e14', red: '#dc3545', gray: '#6c757d'
};

const DEFAULT_MASS_MESSAGE = `Estimados estudiantes:\n\nReciban un cordial saludo. Comparto este mensaje de apoyo para orientar el desarrollo de las actividades del curso.\n\n- Revise cuidadosamente la guía de aprendizaje.\n- Participe oportunamente en el foro.\n- Comparta sus avances para recibir retroalimentación.\n- Evite dejar las actividades para el último momento.\n\nMuchos éxitos en el desarrollo de sus actividades.`;

/* ========================= Utilities ========================= */

const sleep = ms => new Promise(r => setTimeout(r, ms));
const clean = v => String(v ?? '').replace(/\u00a0/g,' ').replace(/[ \t]+/g,' ').replace(/\n\s*\n\s*\n+/g,'\n\n').trim();
const norm = v => clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
const normName = v => clean(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9 ]+/g,' ').replace(/\s+/g,' ').trim();
const esc = v => String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');
const absoluteUrl = (href, base=location.href) => { try { return href ? new URL(href, base).href : ''; } catch { return ''; } };
const forumId = (url=location.href) => { try { return new URL(url, location.href).searchParams.get('id') || ''; } catch { return ''; } };
const userId = href => { try { return new URL(href, location.origin).searchParams.get('id') || ''; } catch { return ''; } };
const docFromHtml = html => new DOMParser().parseFromString(html, 'text/html');

const LEGACY_OWNER_KEY='mft_legacy_owner_v1';
const SHARED_REGISTRY_OWNER_KEY='mft_shared_registry_owner_v2';

function currentUserScope(){
  let id=clean(PAGE.M?.cfg?.userid||window.M?.cfg?.userid||'');
  if(!/^\d+$/.test(id)){
    for(const a of document.querySelectorAll('[data-region="usermenu"] a[href*="/user/"],.usermenu a[href*="/user/"],.logininfo a[href*="/user/"]')){
      const candidate=userId(a.getAttribute('href'));
      if(/^\d+$/.test(candidate)){id=candidate;break;}
    }
  }
  if(/^\d+$/.test(id))return 'moodle_'+id;
  const label=clean(
    document.querySelector('[data-region="usermenu"] .usertext,.usermenu .usertext,.logininfo')?.textContent||''
  );
  return label?'account_'+hash(normName(label)):'session_default';
}

function scopedStorageKey(key){return String(key)+'__'+currentUserScope();}

function mayClaimLegacyStorage(){
  const scope=currentUserScope();
  const owner=localStorage.getItem(LEGACY_OWNER_KEY);
  if(owner)return owner===scope;
  localStorage.setItem(LEGACY_OWNER_KEY,scope);
  return true;
}

function userGet(key){
  const scoped=scopedStorageKey(key);
  const direct=localStorage.getItem(scoped);
  if(direct!==null)return direct;
  if(mayClaimLegacyStorage()){
    const legacy=localStorage.getItem(key);
    if(legacy!==null){
      localStorage.setItem(scoped,legacy);
      return legacy;
    }
  }
  return null;
}

function userSet(key,value){localStorage.setItem(scopedStorageKey(key),String(value));}
function userRemove(key){localStorage.removeItem(scopedStorageKey(key));}


function hash(str) {
  let h = 2166136261;
  for (let i=0;i<str.length;i++) {
    h ^= str.charCodeAt(i);
    h += (h<<1)+(h<<4)+(h<<7)+(h<<8)+(h<<24);
  }
  return (h>>>0).toString(16);
}

function titleCaseWord(v) {
  v = clean(v);
  return v ? v[0].toUpperCase()+v.slice(1).toLowerCase() : '';
}

function firstTwoNames(name) {
  const p = clean(name).split(/\s+/).filter(Boolean);
  if (!p.length) return 'estudiante';
  return p.slice(0,2).map(titleCaseWord).join(' ');
}

function button(text, color=null) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.style.cssText = `border:1px solid ${color||'#999'};background:${color||'white'};color:${color?'white':'#222'};padding:6px 10px;border-radius:5px;cursor:pointer;font-size:12px;`;
  return b;
}

function linkButton(text, href, color=COLOR.blue) {
  const a = document.createElement('a');
  a.textContent = text; a.href = href; a.target = '_blank'; a.rel='noopener noreferrer';
  a.style.cssText = `display:inline-block;padding:5px 8px;background:${color};color:white;text-decoration:none;border-radius:4px;font-size:12px;white-space:nowrap;`;
  return a;
}

async function fetchPage(url, options={}) {
  const response = await fetch(url, {credentials:'same-origin', cache:'no-store', ...options});
  const html = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return {response, html, doc: docFromHtml(html), finalUrl: response.url};
}

/* ========================= Moodle internal mail ========================= */

const INTERNAL_MAIL = {
  supported:null,
  unread:null,
  latest:[],
  lastCheck:0,
  error:'',
  checking:false
};

function moodleRoot(){
  const cfg=clean(PAGE.M?.cfg?.wwwroot||window.M?.cfg?.wwwroot||'');
  if(cfg){
    try{
      const u=new URL(cfg,location.href);
      if(u.origin===location.origin)return u.href.replace(/\/$/,'');
    }catch{}
  }
  const marker=location.pathname.search(/\/(?:course|mod|local)\//i);
  const base=marker>=0?location.pathname.slice(0,marker):'';
  return location.origin+base.replace(/\/$/,'');
}

function moodleSesskey(doc=document){
  return clean(PAGE.M?.cfg?.sesskey||window.M?.cfg?.sesskey||doc?.querySelector?.('input[name="sesskey"]')?.value||'');
}

let INTERNAL_MAIL_BASE='';

function mailBaseFromDocument(doc=document,baseUrl=location.href){
  for(const a of doc?.querySelectorAll?.('a[href*="/local/mail/"],a[href*="/local/mail"]')||[]){
    try{
      const u=new URL(a.getAttribute('href'),baseUrl);
      if(u.origin!==location.origin)continue;
      const marker=u.pathname.toLowerCase().indexOf('/local/mail');
      if(marker<0)continue;
      return u.origin+u.pathname.slice(0,marker).replace(/\/$/,'')+'/local/mail';
    }catch{}
  }
  return '';
}

function mailBaseCandidates(doc=document,baseUrl=location.href){
  const values=[
    INTERNAL_MAIL_BASE,
    mailBaseFromDocument(doc,baseUrl),
    moodleRoot()+'/local/mail',
    location.origin+'/local/mail'
  ].filter(Boolean);
  return [...new Set(values.map(x=>String(x).replace(/\/$/,'')))];
}

function mailEndpoint(file='view.php',params={},base=INTERNAL_MAIL_BASE||mailBaseFromDocument(document)||moodleRoot()+'/local/mail'){
  const url=new URL(String(base).replace(/\/$/,'')+'/'+file);
  for(const [key,value] of Object.entries(params)){
    if(value!==undefined&&value!==null&&String(value)!=='')url.searchParams.set(key,String(value));
  }
  return url.href;
}

async function ensureInternalMailBase(force=false){
  if(INTERNAL_MAIL_BASE&&!force)return INTERNAL_MAIL_BASE;
  const attempted=[];
  for(const base of mailBaseCandidates()){
    const url=mailEndpoint('view.php',{t:'inbox'},base);
    attempted.push(url);
    try{
      const response=await fetch(url,{credentials:'same-origin',cache:'no-store',redirect:'follow'});
      if(response.ok){
        const html=await response.text(),doc=docFromHtml(html),finalUrl=response.url||url;
        if(/\/local\/mail\//i.test(new URL(finalUrl).pathname)||doc.querySelector('#local_mail_main_form,.mail_list,.mail_item,[class*="mail_"]')){
          const detected=mailBaseFromDocument(doc,finalUrl);
          INTERNAL_MAIL_BASE=detected||base;
          return INTERNAL_MAIL_BASE;
        }
      }
    }catch{}
  }
  throw new Error('No se encontró la ruta activa del correo interno de Moodle. Rutas probadas: '+attempted.join(' | '));
}

function courseIdFromDocument(doc){
  if(!doc)return '';
  const bodyClass=String(doc.body?.className||'');
  const bodyMatch=bodyClass.match(/(?:^|\s)course-(\d+)(?:\s|$)/i);
  if(bodyMatch&&bodyMatch[1]!=='1')return bodyMatch[1];

  for(const attr of ['data-courseid','data-course-id']){
    const node=doc.querySelector?.(`[${attr}]`);
    const id=String(node?.getAttribute?.(attr)||'');
    if(/^\d+$/.test(id)&&id!=='1')return id;
  }

  const breadcrumbSelectors=[
    'nav[aria-label*="breadcrumb" i] a[href*="/course/view.php?id="]',
    '.breadcrumb a[href*="/course/view.php?id="]',
    '[data-region="page-header"] a[href*="/course/view.php?id="]'
  ];
  for(const selector of breadcrumbSelectors){
    const links=[...doc.querySelectorAll?.(selector)||[]];
    for(let i=links.length-1;i>=0;i--){
      try{
        const id=new URL(links[i].getAttribute('href'),location.href).searchParams.get('id');
        if(/^\d+$/.test(id||'')&&id!=='1')return id;
      }catch{}
    }
  }

  const html=doc.documentElement?.innerHTML||'';
  const explicit=html.match(/(?:courseId|courseid)["'\s:=]+(\d{2,})/i);
  if(explicit?.[1]&&explicit[1]!=='1')return explicit[1];

  const ids=[];
  for(const a of doc.querySelectorAll?.('a[href*="/course/view.php?id="]')||[]){
    try{
      const id=new URL(a.getAttribute('href'),location.href).searchParams.get('id');
      if(/^\d+$/.test(id||'')&&id!=='1')ids.push(id);
    }catch{}
  }
  const unique=[...new Set(ids)];
  return unique.length===1?unique[0]:'';
}

function internalMailInboxUrl(){return mailEndpoint('view.php',{t:'inbox'});}

function parseInternalMailInbox(doc){
  const unreadNodes=[...doc.querySelectorAll('.mail_item.mail_unread')];
  let exact=null;
  for(const a of doc.querySelectorAll('a[href*="/local/mail/view.php"]')){
    try{
      const u=new URL(a.getAttribute('href'),location.href);
      if(u.searchParams.get('t')!=='inbox'||u.searchParams.has('c'))continue;
      const match=clean(a.textContent).match(/\((\d+)\)\s*$/);
      if(match){exact=Number(match[1]);break;}
    }catch{}
  }
  const latest=unreadNodes.slice(0,5).map(node=>{
    const link=node.querySelector('a.mail_link,a[href*="/local/mail/view.php"]');
    return {
      subject:clean(node.querySelector('.mail_summary')?.textContent||link?.textContent||'Mensaje sin asunto'),
      from:clean(node.querySelector('.mail_users')?.textContent||''),
      date:clean(node.querySelector('.mail_date')?.textContent||''),
      url:absoluteUrl(link?.getAttribute('href')||'',location.href)
    };
  });
  return {unread:Number.isFinite(exact)?exact:unreadNodes.length,latest};
}

function renderInternalMailStatus(){
  const title=document.getElementById('mft-panel-title');
  const count=Number.isFinite(INTERNAL_MAIL.unread)?INTERNAL_MAIL.unread:null;
  if(title)title.textContent=`Moodle Forum Toolkit v${VERSION}${count>0?` · ✉ ${count}`:''}`;
  const status=document.getElementById('mft-mail-status'),list=document.getElementById('mft-mail-latest');
  if(!status)return;
  if(INTERNAL_MAIL.checking){status.textContent='Correo interno: comprobando...';status.style.color='#555';}
  else if(INTERNAL_MAIL.supported===false){status.textContent='Correo interno: no disponible o sesión no válida.';status.style.color=COLOR.red;}
  else if(count===null){status.textContent='Correo interno: sin comprobar.';status.style.color='#555';}
  else if(count>0){status.textContent=`Correo interno: ${count} no leído${count===1?'':'s'}.`;status.style.color=COLOR.red;}
  else{status.textContent='Correo interno: sin mensajes no leídos.';status.style.color=COLOR.green;}
  if(list){
    list.innerHTML='';
    for(const item of INTERNAL_MAIL.latest){
      const row=document.createElement('div'),a=document.createElement('a'),meta=document.createElement('small');
      a.href=item.url||internalMailInboxUrl();a.target='_blank';a.rel='noopener noreferrer';a.textContent=item.subject||'Abrir mensaje';a.style.cssText='font-weight:600;text-decoration:none;';
      meta.textContent=[item.from,item.date].filter(Boolean).join(' · ');meta.style.cssText='display:block;color:#666;margin-top:2px;';
      row.style.cssText='padding:5px 0;border-top:1px solid #eee;';row.append(a,meta);list.appendChild(row);
    }
    list.style.display=INTERNAL_MAIL.latest.length?'block':'none';
  }
}

async function checkInternalMail({silent=false}={}){
  if(INTERNAL_MAIL.checking)return INTERNAL_MAIL;
  INTERNAL_MAIL.checking=true;renderInternalMailStatus();
  try{
    await ensureInternalMailBase();
    const page=await fetchPage(internalMailInboxUrl());
    const path=new URL(page.finalUrl).pathname;
    const valid=/\/local\/mail\/view\.php$/i.test(path)&&!!page.doc.querySelector('#local_mail_main_form,.mail_list,.mail_item,[class*="mail_"]');
    if(!valid)throw new Error('Moodle no devolvió la bandeja del correo interno.');
    const parsed=parseInternalMailInbox(page.doc);
    INTERNAL_MAIL.supported=true;INTERNAL_MAIL.unread=parsed.unread;INTERNAL_MAIL.latest=parsed.latest;INTERNAL_MAIL.error='';INTERNAL_MAIL.lastCheck=Date.now();
  }catch(error){
    INTERNAL_MAIL.supported=false;INTERNAL_MAIL.error=error.message;INTERNAL_MAIL.latest=[];
  }finally{
    INTERNAL_MAIL.checking=false;renderInternalMailStatus();
  }
  return INTERNAL_MAIL;
}


function mailMessageSignature(sender,content){
  const body=norm(content).replace(/https?:\/\/\S+/g,' ').replace(/[^a-z0-9áéíóúüñ ]+/gi,' ').replace(/\s+/g,' ').trim();
  return `${normName(sender)}|${body.slice(0,320)}`;
}

function parseMailboxList(doc,courseId,courseName){
  const items=[];
  for(const node of doc.querySelectorAll('.mail_list .mail_item,.mail_item')){
    const link=node.querySelector('a.mail_link,a[href*="/local/mail/view.php"]');
    if(!link)continue;
    const url=absoluteUrl(link.getAttribute('href'),location.href);
    let id='';
    try{id=new URL(url).searchParams.get('m')||'';}catch{}
    if(!/^\d+$/.test(id))continue;
    items.push({
      id,courseId:String(courseId),courseName,
      subject:clean(node.querySelector('.mail_summary')?.textContent||'Sin asunto'),
      parties:clean(node.querySelector('.mail_users')?.textContent||''),
      date:clean(node.querySelector('.mail_date')?.textContent||''),
      unread:node.classList.contains('mail_unread'),
      url
    });
  }
  return [...new Map(items.map(x=>[x.id,x])).values()];
}

function parseMailDetail(doc,base,tutor){
  const sender=clean(doc.querySelector('.mail_view .user_from,.user_from')?.textContent||'');
  const contentNode=doc.querySelector('.mail_view .mail_content,.mail_content:not(.mail_references .mail_content)');
  const content=clean(contentNode?.textContent||'');
  const subject=clean(doc.querySelector('.mail_subject h3,.mail_subject')?.textContent||base.subject||'Sin asunto');
  const headers=[...doc.querySelectorAll('.mail_references .mail_header')];
  const contents=[...doc.querySelectorAll('.mail_references .mail_content')];
  const references=contents.map((node,i)=>({
    sender:clean(headers[i]?.querySelector('.user_from')?.textContent||''),
    content:clean(node.textContent||'')
  })).filter(x=>x.content||x.sender);
  const attachments=[...doc.querySelectorAll('.mail_attachments a[href]')].map(a=>({
    name:clean(a.textContent)||'Adjunto',url:absoluteUrl(a.getAttribute('href'),base.url)
  })).filter((x,i,a)=>x.url&&a.findIndex(y=>y.url===x.url)===i);
  const isTutor=!!sender&&normName(sender)===normName(tutor.name);
  return {...base,sender,content,subject,references,attachments,direction:isTutor?'sent':'received'};
}

async function fetchCourseMailReview(course,tutor,onStatus=()=>{}){
  const page=await fetchPage(mailEndpoint('view.php',{t:'course',c:course.courseId}));
  const list=parseMailboxList(page.doc,course.courseId,course.name);
  const details=[];
  for(let i=0;i<list.length;i++){
    onStatus(`Correo ${course.name}: ${i+1}/${list.length}...`);
    try{
      const detail=await fetchPage(list[i].url);
      details.push(parseMailDetail(detail.doc,list[i],tutor));
    }catch(error){
      details.push({...list[i],sender:list[i].parties,content:'',references:[],attachments:[],direction:'received',error:error.message});
    }
    await sleep(80);
  }
  const sent=details.filter(x=>x.direction==='sent');
  const answeredRefs=new Set();
  for(const item of sent){
    for(const ref of item.references){
      const signature=mailMessageSignature(ref.sender,ref.content);
      if(signature!=='|')answeredRefs.add(signature);
    }
  }
  const received=details.filter(x=>x.direction==='received').map(item=>{
    const sig=mailMessageSignature(item.sender,item.content);
    return {...item,answered:answeredRefs.has(sig)};
  });
  return {courseId:String(course.courseId),name:course.name,received,sent,total:list.length};
}

async function fetchInternalMailReview(groups,onStatus=()=>{}){
  const map=new Map();
  for(const group of groups||[]){
    const courseId=String(group.courseId||'');
    if(!/^\d+$/.test(courseId))continue;
    if(!map.has(courseId))map.set(courseId,{courseId,name:group.classroomName||`Curso ${courseId}`});
  }
  if(!map.size){
    const id=currentCourseId();
    if(/^\d+$/.test(id||''))map.set(id,{courseId:id,name:detectForumName(document)||`Curso ${id}`});
  }
  const tutor=tutorIdentity(),result=[];
  for(const course of map.values()){
    try{result.push(await fetchCourseMailReview(course,tutor,onStatus));}
    catch(error){result.push({...course,received:[],sent:[],total:0,error:error.message});}
  }
  return result;
}

function renderMailReview(container,data){
  container.innerHTML='';
  if(!data?.length){
    const p=document.createElement('p');p.textContent='No se identificaron cursos para consultar el correo interno.';container.appendChild(p);return;
  }
  for(const course of data){
    const section=document.createElement('details');section.open=true;
    const summary=document.createElement('summary');
    const pending=course.received.filter(x=>!x.answered).length,answered=course.received.filter(x=>x.answered).length;
    summary.style.cssText='font-weight:bold;font-size:14px;padding:8px 0;';
    summary.textContent=`${course.name} — ${pending} pendiente(s) · ${answered} contestado(s)`;
    section.appendChild(summary);
    if(course.error){
      const err=document.createElement('div');err.textContent='Error: '+course.error;err.style.color=COLOR.red;section.appendChild(err);container.appendChild(section);continue;
    }
    const rows=[...course.received].sort((a,b)=>Number(a.answered)-Number(b.answered));
    if(!rows.length){
      const empty=document.createElement('p');empty.textContent='No se encontraron mensajes recibidos en la página de correo consultada.';section.appendChild(empty);
    }else{
      const table=document.createElement('table');table.style.cssText='width:100%;border-collapse:collapse;font-size:13px;margin-bottom:12px;';
      table.innerHTML='<thead><tr><th>Estado</th><th>De</th><th>Asunto</th><th>Fecha</th><th>Lectura</th><th>Acciones</th></tr></thead><tbody></tbody>';
      for(const th of table.querySelectorAll('th'))th.style.cssText='border:1px solid #ccc;padding:7px;background:#f5f5f5;text-align:left;';
      const tbody=table.querySelector('tbody');
      for(const mail of rows){
        const tr=document.createElement('tr');
        const values=[mail.answered?'✅ Contestado':'⚠ Pendiente',mail.sender||mail.parties||'—',mail.subject||'Sin asunto',mail.date||'—',mail.unread?'No leído':'Leído'];
        for(let i=0;i<6;i++){const td=document.createElement('td');td.style.cssText='border:1px solid #ddd;padding:7px;vertical-align:top;';if(i<5)td.textContent=values[i];tr.appendChild(td);}
        const actions=tr.children[5],open=linkButton('Abrir correo',mail.url,mail.answered?COLOR.gray:COLOR.blue);
        actions.appendChild(open);
        if(mail.attachments?.length){const details=document.createElement('details'),sum=document.createElement('summary');sum.textContent=`📎 ${mail.attachments.length}`;details.appendChild(sum);for(const att of mail.attachments){const a=document.createElement('a');a.href=att.url;a.target='_blank';a.rel='noopener';a.textContent=att.name;a.style.display='block';details.appendChild(a);}actions.appendChild(details);}
        tbody.appendChild(tr);
      }
      section.appendChild(table);
    }
    container.appendChild(section);
  }
}


/* ========================= Centralizador de correo (Local Mail 2.x) ========================= */

function mailCenterCourses(){
  const root=moodleRoot().replace(/\/$/,'');
  return readEnvironmentCourses().filter(x=>x.active&&x.url.startsWith(root+'/course/view.php?'));
}

async function mailCenterApi(method,args){
  const key=moodleSesskey();
  if(!key)throw new Error('No se encontró la sesión Moodle. Abra el correo nativo y vuelva a intentar.');
  const url=new URL(moodleRoot().replace(/\/$/,'')+'/lib/ajax/service.php');
  if(url.origin!==location.origin)throw new Error('La sesión corresponde a otra instalación de Moodle.');
  url.searchParams.set('sesskey',key);url.searchParams.set('info',method);
  const response=await fetch(url.href,{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json','Accept':'application/json'},
    body:JSON.stringify([{index:0,methodname:method,args}])});
  if(!response.ok)throw new Error('HTTP '+response.status+' · '+method);
  let result;
  try{result=await response.json();}catch{throw new Error('Moodle no devolvió JSON. Compruebe la sesión y la versión del correo.');}
  if(!Array.isArray(result)||!result[0]||result[0].error!==false)
    throw new Error(clean(result?.[0]?.exception?.message||result?.message||'Servicio no disponible: '+method));
  return result[0].data;
}

function mailCenterFlag(v){return v===true||v===1||v==='1';}

function mailCenterNormalize(raw,course,direction){
  if(!/^\d+$/.test(String(raw?.id||''))||String(raw?.course?.id)!==String(course.id))
    throw new Error('Moodle devolvió un mensaje sin identificación de aula verificable.');
  if(mailCenterFlag(raw.draft)||mailCenterFlag(raw.deleted))return null;
  return {id:String(raw.id),courseId:String(course.id),courseName:course.name,direction,
    sender:clean(raw.sender?.fullname||''),senderId:String(raw.sender?.id||''),
    recipients:Array.isArray(raw.recipients)?raw.recipients:[],
    subject:clean(raw.subject)||'(Sin asunto)',time:Number(raw.time)||0,
    date:clean(raw.fulltime||raw.shorttime||''),unread:mailCenterFlag(raw.unread),
    attachments:Number(raw.numattachments)||0,starred:mailCenterFlag(raw.starred),
    answer:'unknown'};
}

async function mailCenterMailbox(course,direction,api=mailCenterApi,onStatus=()=>{},cancelled=()=>false){
  const query={courseid:Number(course.id),roles:direction==='sent'?['from']:['to','cc','bcc'],draft:false,deleted:false};
  const expected=Number(await api('local_mail_count_messages',{query}));
  if(!Number.isSafeInteger(expected)||expected<0)throw new Error('El total de mensajes no es válido.');
  const result=new Map();let offset=0,complete=true;
  // Use the actual page length, not a fixed number of results in the UI.
  while(offset<expected){
    if(cancelled())throw new Error('Consulta cancelada.');
    onStatus(course.name+' · '+(direction==='sent'?'Enviados':'Recibidos')+' · '+offset+'/'+expected);
    const page=await api('local_mail_search_messages',{query,offset,limit:100});
    if(!Array.isArray(page))throw new Error('Formato de bandeja no compatible.');
    if(!page.length){complete=false;break;}
    let added=0;
    for(const raw of page){
      const item=mailCenterNormalize(raw,course,direction);
      if(item&&!result.has(item.id)){result.set(item.id,item);added++;}
    }
    if(!added){complete=false;break;}
    offset+=page.length;
  }
  // If the mailbox changed during pagination, never report an exact complete scan.
  const finalCount=Number(await api('local_mail_count_messages',{query}));
  complete=complete&&expected===finalCount&&result.size===expected;
  return {rows:[...result.values()],expected,complete};
}

function mailCenterNativeUrl(mail,tray=mail.direction==='sent'?'sent':'inbox'){
  return mailEndpoint('view.php',{t:tray,c:mail.courseId,m:mail.id});
}
function mailCenterText(html){
  const doc=docFromHtml(String(html||''));
  for(const e of doc.querySelectorAll('script,style,noscript'))e.remove();
  for(const e of doc.querySelectorAll('br'))e.replaceWith(doc.createTextNode('\n'));
  for(const e of doc.querySelectorAll('p,div,li,tr'))e.appendChild(doc.createTextNode('\n'));
  return clean(doc.body?.textContent||'');
}
async function mailCenterDetail(mail,api=mailCenterApi){
  const d=await api('local_mail_get_message',{messageid:Number(mail.id)});
  if(String(d?.id)!==mail.id||String(d?.course?.id)!==mail.courseId)throw new Error('El detalle no coincide con el mensaje y aula seleccionados.');
  return d;
}
function mailCenterLinked(sent,detail,inbox){
  const recipients=new Set((detail.recipients||[]).map(x=>String(x.id)));
  const refs=new Set((detail.references||[]).map(x=>String(x.id)));
  return inbox.filter(x=>x.courseId===sent.courseId&&refs.has(x.id)&&recipients.has(x.senderId)&&sent.time>=x.time);
}

async function mailCenterMarkRead(mail,api=mailCenterApi){
  if(mail?.direction!=='received'||!mail.unread) return false;
  const id=Number(mail.id);
  if(!Number.isSafeInteger(id)||id<=0||!/^\d+$/.test(String(mail.id)))throw new Error('ID de mensaje no válido.');
  await api('local_mail_set_unread',{messageid:id,unread:false});
  mail.unread=false;
  return true;
}

// Require explicit server state, not merely an absent or falsy draft field.
function mailCenterExplicitFalse(value){return value===false||value===0||value==='0';}
function mailCenterComparableText(value){return String(value??'').replace(/\s+/g,' ').trim();}
function mailCenterAssertReply(detail,original,expectedId,body,subject,isDraft,toText=mailCenterText){
  if(String(detail?.id)!==String(expectedId)||String(detail?.course?.id)!==original.courseId)
    throw new Error('El identificador o el aula de la respuesta no coinciden.');
  if(isDraft?!mailCenterFlag(detail.draft):!mailCenterExplicitFalse(detail.draft))
    throw new Error(isDraft?'El mensaje no es un borrador editable.':'Moodle no confirma que el borrador haya pasado a enviado.');
  if(!mailCenterExplicitFalse(detail.deleted))throw new Error('No se confirma que la respuesta esté fuera de la papelera.');
  if(!Array.isArray(detail.recipients)||detail.recipients.length!==1||String(detail.recipients[0].id)!==original.senderId||detail.recipients[0].type!=='to')
    throw new Error('El destinatario de la respuesta no coincide.');
  if(!Array.isArray(detail.references)||!detail.references.some(x=>String(x.id)===original.id))
    throw new Error('La respuesta no está vinculada al correo original.');
  if(!mailCenterComparableText(body)||mailCenterComparableText(toText(detail.content))!==mailCenterComparableText(body))
    throw new Error('El texto almacenado en Moodle no coincide con la respuesta redactada.');
  if(clean(detail.subject)!==subject)throw new Error('El asunto almacenado no coincide.');
}
async function mailCenterFindSent(original,id,api=mailCenterApi){
  const query={courseid:Number(original.courseId),roles:['from'],draft:false,deleted:false};
  // A newly sent message is normally at the top. Check subsequent pages too,
  // with a bounded search rather than assuming success from the draft flag.
  for(let offset=0;offset<500;){
    const page=await api('local_mail_search_messages',{query,offset,limit:100});
    if(!Array.isArray(page))throw new Error('La bandeja Enviados devolvió un formato inesperado.');
    const hit=page.find(x=>String(x.id)===String(id));
    if(hit){
      if(String(hit.course?.id)!==original.courseId||!mailCenterExplicitFalse(hit.draft)||!mailCenterExplicitFalse(hit.deleted))
        throw new Error('El registro encontrado en Enviados no tiene el estado esperado.');
      return hit;
    }
    if(!page.length)return null;
    offset+=page.length;
  }
  return null;
}
async function mailCenterConfirmSent(original,id,body,subject,api=mailCenterApi,toText=mailCenterText,pause=sleep){
  let lastError='No se encontró el identificador en Enviados.';
  for(let attempt=0;attempt<3;attempt++){
    if(attempt)await pause(600*attempt);
    try{
      const detail=await mailCenterDetail({...original,id:String(id)},api);
      mailCenterAssertReply(detail,original,id,body,subject,false,toText);
      const listed=await mailCenterFindSent(original,id,api);
      if(!listed)throw new Error('El mensaje aún no aparece en Enviados del aula.');
      if(String(listed.sender?.id)!==String(detail.sender?.id)||!/^\d+$/.test(String(detail.sender?.id||'')))
        throw new Error('No se pudo verificar el remitente en Enviados.');
      return detail;
    }catch(e){lastError=e.message;}
  }
  throw new Error(lastError);
}


/* ========================= Evidencias de correo: lectura y exportación local ========================= */
const MAIL_EVIDENCE_MIB=1024*1024;
const MAIL_EVIDENCE_TOTAL=256*MAIL_EVIDENCE_MIB;
const MAIL_EVIDENCE_TAGS=new Set('p div span br hr b strong i em u s strike del ins mark small sub sup h1 h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote pre code table thead tbody tfoot tr th td caption a img figure figcaption center'.split(' '));
const MAIL_EVIDENCE_DROP=new Set('script style iframe frame frameset object embed applet svg math template form input button select textarea link meta base audio video source picture canvas noscript'.split(' ').filter(x=>x!=='picture'));

function mailEvidenceUrl(raw,base,localOnly=false){
  try{
    const value=String(raw||'').trim();if(!value)return '';
    const u=new URL(value,base);
    if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return '';
    if(localOnly&&u.origin!==location.origin)return '';
    return u.href;
  }catch{return '';}
}
function mailEvidenceAuthorMatch(m,author,includeOwn){
  if(author==='all'||m.senderId===author)return true;
  return includeOwn&&m.direction==='sent'&&m.recipients.some(x=>String(x.id)===author);
}

function mailEvidencePeople(rows,ownId=''){
  const people=new Map();
  function add(id,name,m){
    id=String(id||'');if(!/^\d+$/.test(id)||id===ownId)return;
    if(!people.has(id))people.set(id,{id,name:clean(name)||'Usuario '+id,received:0,sent:0,courses:new Set()});
    const p=people.get(id);if(name)p.name=clean(name);p[m.direction]++;p.courses.add(m.courseName);
  }
  for(const m of rows){
    if(m.direction==='received')add(m.senderId,m.sender,m);
    else if(m.direction==='sent')for(const x of new Map(m.recipients.map(x=>[String(x.id||''),x])).values())add(x.id,x.fullname,m);
  }
  return [...people.values()].sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'})||a.id.localeCompare(b.id));
}
function mailEvidencePeopleRows(rows,selected,ownId='',sentPolicy='all'){
  if(!['all','any','strict'].includes(sentPolicy))throw Error('Política de enviados no válida.');
  const included=[],mixed=[],excludedSent=[],excludedReceived=[];
  for(const m of rows){
    if(m.direction==='received'){
      if(selected.has(m.senderId)&&m.senderId!==ownId)included.push(m);
      else excludedReceived.push(m);
    }else if(m.direction==='sent'){
      if(sentPolicy==='all'){included.push(m);continue;}
      const recipients=[...new Set(m.recipients.map(x=>String(x.id||'')).filter(id=>!ownId||id!==ownId))];
      if(!recipients.some(id=>selected.has(id))){excludedSent.push(m);continue;}
      if(sentPolicy==='strict'&&recipients.some(id=>!selected.has(id))){mixed.push(m);excludedSent.push(m);}
      else included.push(m);
    }
  }
  return {included,mixed,excludedSent,excludedReceived};
}
function mailEvidenceCandidateRows(result,mode){
  return result.included.filter(m=>mode==='sent'?m.direction==='sent':mode==='received'?m.direction==='received':true);
}

function mailEvidenceChoose(rows,keys,mode,links){
  const map=new Map(rows.map(m=>[m.courseId+':'+m.direction+':'+m.id,m]));
  const chosen=new Set();
  for(const key of keys){
    const m=map.get(key);if(!m)continue;
    if(mode==='sent'&&m.direction!=='sent')continue;
    if(['received','linked'].includes(mode)&&m.direction!=='received')continue;
    if(mode==='linked'&&!links.get(key)?.size)continue;
    chosen.add(key);
    if(mode==='linked'||mode==='all')for(const k of links.get(key)||[])if(map.has(k))chosen.add(k);
  }
  return [...chosen].map(k=>map.get(k)).sort((a,b)=>a.time-b.time||Number(a.id)-Number(b.id));
}
function mailEvidenceMime(bytes){
  if(bytes.length>=8&&[137,80,78,71,13,10,26,10].every((x,i)=>bytes[i]===x))return 'image/png';
  if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
  const str=(a,b)=>String.fromCharCode(...bytes.subarray(a,b));
  if(['GIF87a','GIF89a'].includes(str(0,6)))return 'image/gif';
  if(str(0,4)==='RIFF'&&str(8,12)==='WEBP')return 'image/webp';
  return '';
}
async function mailEvidenceReadResponse(response,limit){
  const size=Number(response.headers.get('content-length'));
  if(size>limit)throw Error('Supera el límite de tamaño.');
  if(!response.body?.getReader)throw Error('El navegador no permite descarga acotada.');
  const reader=response.body.getReader(),chunks=[];let total=0;
  try{
    for(;;){
      const {value,done}=await reader.read();if(done)break;
      total+=value.byteLength;
      if(total>limit)throw Error('Supera el límite de tamaño.');
      chunks.push(value);
    }
    return new Blob(chunks);
  }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
}
function mailEvidenceDataUrl(blob){
  return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('No se pudo codificar la imagen.'));reader.readAsDataURL(blob);});
}
async function mailEvidenceImage(raw,base,ctx){
  const remaining=Math.min(ctx.limit,MAIL_EVIDENCE_TOTAL-ctx.bytes);
  if(remaining<=0)throw Error('Presupuesto total de imágenes agotado.');
  let blob;
  const data=String(raw||'').match(/^data:image\/(?:png|jpeg|gif|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if(data){
    const encoded=data[1].replace(/\s/g,'');
    if(encoded.length>4*Math.ceil(remaining/3))throw Error('Imagen Base64 demasiado grande.');
    const decoded=atob(encoded);if(decoded.length>remaining)throw Error('Supera el límite de tamaño.');
    blob=new Blob([Uint8Array.from(decoded,c=>c.charCodeAt(0))]);
  }else{
    const href=mailEvidenceUrl(raw,base,true);
    if(!href)throw Error('Imagen externa o dirección no disponible.');
    const u=new URL(href);
    if(!/\/(?:pluginfile|draftfile|file|tokenpluginfile)\.php(?:\/|$)/i.test(u.pathname)&&!/\.(?:png|jpe?g|gif|webp)$/i.test(u.pathname))
      throw Error('La dirección no corresponde a un archivo de imagen reconocible.');
    const cached=ctx.cache.get(href);
    if(cached){
      if(cached.size>remaining)throw Error('Supera el presupuesto restante.');
      ctx.bytes+=cached.size;ctx.images++;return cached.data;
    }
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
    try{
      const response=await fetch(href,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
      if(!response.ok)throw Error('HTTP '+response.status);
      blob=await mailEvidenceReadResponse(response,remaining);
    }finally{clearTimeout(timer);}
  }
  if(!blob.size||blob.size>remaining)throw Error('Tamaño de imagen no válido.');
  const mime=mailEvidenceMime(new Uint8Array(await blob.slice(0,12).arrayBuffer()));
  if(!mime)throw Error('Formato no admitido o respuesta no es una imagen.');
  const encoded=await mailEvidenceDataUrl(blob.slice(0,blob.size,mime));
  if(!data)ctx.cache.set(mailEvidenceUrl(raw,base,true),{size:blob.size,data:encoded});
  ctx.bytes+=blob.size;ctx.images++;return encoded;
}
function mailEvidenceSources(node){
  const src=node.getAttribute('src')||'',lazy=node.getAttribute('data-src')||node.getAttribute('data-original')||'';
  const set=(node.getAttribute('srcset')||node.getAttribute('data-srcset')||'').split(',').map(x=>x.trim().match(/^(\S+)\s+(\d+(?:\.\d+)?)(w|x)$/)).filter(Boolean);
  set.sort((a,b)=>Number(b[2])*(b[3]==='x'?1000:1)-Number(a[2])*(a[3]==='x'?1000:1));
  const original=node.closest('a')?.getAttribute('href')||'';
  const linked=/\/(?:pluginfile|draftfile|file|tokenpluginfile)\.php(?:\/|\?|$)|\.(?:png|jpe?g|gif|webp)(?:[?#]|$)/i.test(original)?original:'';
  return [...new Set([linked,...set.map(x=>x[1]),lazy,src].filter(Boolean))];
}
async function mailEvidenceSafeHtml(html,base,ctx){
  const template=document.createElement('template');template.innerHTML=String(html||'');
  const out=document.createElement('div');
  const walk=async(node,parent)=>{
    if(!ctx.active())throw Error('Exportación cancelada.');
    if(node.nodeType===3){parent.appendChild(document.createTextNode(node.nodeValue));return;}
    if(node.nodeType!==1)return;
    const tag=node.localName.toLowerCase();
    if(MAIL_EVIDENCE_DROP.has(tag))return;
    if(tag==='img'){
      const sources=mailEvidenceSources(node);let problem='No se encontró una fuente.';
      for(const src of sources){
        try{
          const value=await mailEvidenceImage(src,base,ctx);
          const img=document.createElement('img');img.src=value;img.alt=node.getAttribute('alt')||'Imagen del mensaje';
          parent.appendChild(img);for(const source of sources)ctx.seen.add(mailEvidenceUrl(source,base,true)||source);return;
        }catch(e){problem=e.message;}
      }
      ctx.omitted++;
      const msg=document.createElement('span');msg.className='missing';msg.textContent='[Imagen no recuperada: '+problem+']';parent.appendChild(msg);
      const href=sources.map(x=>mailEvidenceUrl(x,base)).find(Boolean);
      if(href){const a=document.createElement('a');a.href=href;a.textContent=' Abrir imagen original';a.target='_blank';a.rel='noopener noreferrer';parent.appendChild(a);}
      return;
    }
    if(!MAIL_EVIDENCE_TAGS.has(tag)){for(const child of node.childNodes)await walk(child,parent);return;}
    const el=document.createElement(tag);
    if(tag==='a'){
      const href=mailEvidenceUrl(node.getAttribute('href'),base);
      if(href){el.href=href;el.target='_blank';el.rel='noopener noreferrer';}
    }
    for(const attr of ['colspan','rowspan','start']){
      const v=node.getAttribute(attr);if(v&&/^\d{1,3}$/.test(v))el.setAttribute(attr,v);
    }
    for(const prop of ['textAlign','fontWeight','fontStyle','textDecorationLine','color','backgroundColor']){
      const val=node.style?.[prop];if(val&&/^[#a-zA-Z0-9(),. %\-]+$/.test(val)&&!/[()]/.test(val.replace(/rgba?\([\d., %]+\)/g,'')))el.style[prop]=val;
    }
    parent.appendChild(el);for(const child of node.childNodes)await walk(child,el);
  };
  for(const child of template.content.childNodes)await walk(child,out);
  return out.innerHTML;
}
function mailEvidenceRecipients(list){return (list||[]).map(x=>clean(x.fullname||x.name||('ID '+x.id))+(x.type?' ('+x.type+')':'')).join('; ');}
async function mailEvidenceCard(m,d,ctx){
  const base=mailCenterNativeUrl(m);ctx.seen=new Set();
  let body=await mailEvidenceSafeHtml(d.content,base,ctx);
  if(!body.trim())body='<p>(Sin texto visible)</p>';
  let attachments='';
  for(const f of d.attachments||[]){
    if(!ctx.active())throw Error('Exportación cancelada.');
    const href=mailEvidenceUrl(f.fileurl||f.url,base);
    const name=clean(f.filename||f.name||'Adjunto');
    attachments+='<li>'+(href?'<a target="_blank" rel="noopener noreferrer" href="'+esc(href)+'">'+esc(name)+'</a>':esc(name)+' (enlace no disponible)')+'</li>';
    if(href&&(/\.(png|jpe?g|gif|webp)$/i.test(name)||ALLOWED_IMAGE_TYPES.has(String(f.mimetype||f.type||'').toLowerCase()))&&!ctx.seen.has(href)){
      try{const data=await mailEvidenceImage(href,base,ctx);attachments+='<li><img alt="'+esc(name)+'" src="'+esc(data)+'"></li>';}
      catch(e){ctx.omitted++;attachments+='<li class="missing">Imagen adjunta no recuperada: '+esc(e.message)+'</li>';}
    }
  }
  const refLabel=x=>'ID '+esc(x.id)+' · '+esc(x.sender?.fullname||'')+' · '+esc(x.subject||'')+' · '+esc(x.fulltime||x.shorttime||'');
  const refs=(d.references||[]).filter(x=>/^\d+$/.test(String(x.id))&&(!ctx.restrictRefs||ctx.targetIndex.has(m.courseId+':'+String(x.id)))).map(x=>{
    const target=ctx.targetIndex.get(m.courseId+':'+String(x.id));
    const label=refLabel(x);
    return '<li>'+(target?'<a href="#m-'+esc(target.courseId)+'-'+esc(target.direction)+'-'+esc(target.id)+'">'+label+'</a>':label)+'</li>';
  }).join('');
  const related=[...(ctx.links.get(ctx.rowKey(m))||[])].map(k=>ctx.targetByKey.get(k)).filter(Boolean)
    .map(x=>'<li><a href="#m-'+esc(x.courseId)+'-'+esc(x.direction)+'-'+esc(x.id)+'">'+esc(x.direction==='sent'?'Respuesta enviada':'Correo recibido')+' · ID '+esc(x.id)+' · '+esc(x.subject)+'</a></li>').join('');
  return '<article id="m-'+esc(m.courseId)+'-'+esc(m.direction)+'-'+esc(m.id)+'"><header><strong>'+esc(m.subject)+'</strong><div>'+esc(m.courseName)+' · '+(m.direction==='sent'?'Enviado':'Recibido')+' · ID '+esc(m.id)+'</div><div>Fecha: '+esc(m.date||'No disponible')+' · De: '+esc(d.sender?.fullname||m.sender)+'</div><div>Para: '+esc(mailEvidenceRecipients(d.recipients||m.recipients))+'</div><a target="_blank" rel="noopener noreferrer" href="'+esc(base)+'">Abrir en Moodle</a></header><section class="body">'+body+'</section>'+(attachments?'<section><strong>Adjuntos</strong><ul>'+attachments+'</ul></section>':'')+(refs?'<section><strong>Referencias de Moodle</strong><ul>'+refs+'</ul></section>':'')+(related?'<section><strong>Correos vinculados en esta exportación</strong><ul>'+related+'</ul></section>':'')+'</article>';
}
function mailEvidenceDocument(cards,summary,errors){
  return ['<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>Evidencias de correo Moodle</title><style>',
  '*{box-sizing:border-box}body{font:14px/1.5 Arial,sans-serif;color:#18202a;background:#eef2f6;margin:0;padding:20px}main{max-width:960px;margin:auto}h1{font-size:24px;margin:0 0 8px}article{background:white;border:1px solid #c5cdd6;border-radius:8px;margin:14px 0;padding:16px;overflow-wrap:anywhere}header{border-bottom:1px solid #c5cdd6;padding-bottom:10px;margin-bottom:12px;color:#344054}header strong{font-size:17px;color:#18202a}a{color:#145a91}img{max-width:100%;height:auto;display:block;margin:8px auto;break-inside:avoid}table{max-width:100%;border-collapse:collapse}td,th{padding:4px;border:1px solid #ccc}pre{white-space:pre-wrap}blockquote{border-left:3px solid #ccc;padding-left:12px}.missing{color:#8b352b}.summary{background:white;padding:14px;border-radius:8px}@page{size:A4;margin:12mm}@media print{body{background:white;padding:0}main{max-width:none}article{border-radius:0;margin:8px 0;box-shadow:none}header{break-inside:avoid}img{max-height:240mm;object-fit:contain}a{color:#333}}',
  '</style></head><body><main><div class="summary"><h1>Evidencias de correo Moodle</h1><div>'+esc(summary)+'</div>'+(errors.length?'<p class="missing">Advertencias:</p><ul>'+errors.map(e=>'<li>'+esc(e)+'</li>').join('')+'</ul>':'')+'</div>',...cards,'</main></body></html>'];
}
function mailEvidenceDownload(parts){
  const url=URL.createObjectURL(new Blob(parts,{type:'text/html;charset=utf-8'})),a=document.createElement('a');
  a.href=url;a.download='MFT-evidencias-correo-'+new Date().toISOString().slice(0,10)+'.html';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),120000);
}

function showMailCenter(){
  const previous=document.getElementById('mft-mail-center');
  if(previous){previous.style.display='flex';return;}
  const ov=document.createElement('div');ov.id='mft-mail-center';
  ov.style.cssText='position:fixed;inset:0;z-index:290000;background:#0007;display:flex;align-items:center;justify-content:center;padding:12px;font:13px Arial,sans-serif;';
  const box=document.createElement('div');box.style.cssText='width:min(1280px,97vw);height:94vh;background:#fff;color:#222;border-radius:9px;display:flex;flex-direction:column;overflow:hidden;padding:14px;box-sizing:border-box;';
  const head=document.createElement('div');head.style.cssText='display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
  const title=document.createElement('h2');title.textContent='Centralizador de correo Moodle';title.style.cssText='margin:0 auto 0 0;font-size:20px;';
  const refresh=button('Actualizar aulas',COLOR.blue),verify=button('Verificar respuestas',COLOR.purple),exportBtn=button('Exportar vista CSV',COLOR.gray),config=button('Configurar aulas',COLOR.gray),close=button('Cerrar',COLOR.gray);
  const native=linkButton('Correo nativo',internalMailInboxUrl(),COLOR.gray);
  head.append(title,close);
  const tabs=document.createElement('div');tabs.setAttribute('role','tablist');tabs.style.cssText='display:flex;gap:8px;border-bottom:1px solid #ddd;margin:10px 0;padding-bottom:8px;flex-wrap:wrap;';
  const mailTab=button('Gestión de correos',COLOR.blue),evidenceTab=button('Exportar evidencias',COLOR.gray),bccTab=button('Correo BCC',COLOR.gray);
  const managementPane=document.createElement('div'),evidencePane=document.createElement('div'),bccPane=document.createElement('div');
  for(const pane of [managementPane,evidencePane,bccPane]){pane.style.cssText='flex:1;min-height:0;flex-direction:column;overflow:hidden;';pane.setAttribute('role','tabpanel');}
  bccPane.style.overflow='auto';
  const tabItems=[[mailTab,managementPane],[evidenceTab,evidencePane],[bccTab,bccPane]];
  tabItems.forEach(([btn,pane],i)=>{btn.id='mft-mail-tab-'+i;pane.id='mft-mail-pane-'+i;btn.setAttribute('role','tab');btn.setAttribute('aria-controls',pane.id);pane.setAttribute('aria-labelledby',btn.id);tabs.appendChild(btn);});
  const mailTools=document.createElement('div');mailTools.style.cssText='display:flex;gap:8px;flex-wrap:wrap;align-items:center;';
  mailTools.append(refresh,verify,exportBtn,config,native);
  const note=document.createElement('div');note.style.cssText='margin:8px 0;color:#555;font-size:12px;';
  note.textContent='Se consultan las aulas activas sin modificar la lectura. Marque correos como leídos desde la lista, individualmente o por selección. El estado de respuesta se verifica por separado.';
  const counts=document.createElement('div');counts.style.cssText='padding:9px;background:#eef3f8;border:1px solid #d9e0e8;border-radius:5px;margin-bottom:8px;';
  const filters=document.createElement('div');filters.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;';
  const makeSelect=(entries)=>{const s=document.createElement('select');s.style.cssText='max-width:350px;padding:7px;border:1px solid #aaa;border-radius:4px;';for(const [v,l] of entries){const o=document.createElement('option');o.value=v;o.textContent=l;s.appendChild(o);}return s;};
  const courseFilter=makeSelect([['all','Todas las aulas']]);
  const folder=makeSelect([['received','Recibidos'],['sent','Enviados'],['all','Recibidos y enviados']]);
  const state=makeSelect([['all','Todos los estados'],['unread','No leídos'],['read','Leídos'],['answered','Con respuesta vinculada'],['pending','Sin respuesta localizada'],['unknown','Sin verificar'],['overdue','Sin respuesta · más de 48 h'],['attachments','Con adjuntos']]);
  const search=document.createElement('input');search.placeholder='Buscar remitente, asunto, destinatario…';search.style.cssText='flex:1;min-width:180px;padding:7px;';
  filters.append(courseFilter,folder,state,search);
  const selectionBar=document.createElement('div');selectionBar.style.cssText='display:flex;gap:7px;align-items:center;flex-wrap:wrap;padding:7px 0;margin-bottom:5px;border-bottom:1px solid #ddd;';
  const selectPage=button('Seleccionar no leídos de esta página',COLOR.gray),selectFiltered=button('Seleccionar no leídos filtrados',COLOR.gray),clearSelected=button('Limpiar selección'),markSelected=button('Marcar seleccionados como leídos',COLOR.green),selectionCount=document.createElement('span');
  selectionCount.style.cssText='font-size:12px;color:#555;';
  selectionBar.append(selectPage,selectFiltered,clearSelected,markSelected,selectionCount);
  const evInfo=document.createElement('p');evInfo.style.cssText='font-size:13px;color:#555;margin:4px 0 10px;';
  evInfo.textContent='Seleccione los autores de los correos recibidos. De forma predeterminada se conservan todos sus enviados del ámbito, incluso los dirigidos a personas excluidas. Puede restringir los enviados por separado. La selección se conserva al buscar o cambiar de aula.';
  const evFilters=document.createElement('div');evFilters.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:8px;';
  const evCourse=makeSelect([['all','Todas las aulas']]);
  const evSearch=document.createElement('input');evSearch.placeholder='Buscar nombre o ID Moodle…';evSearch.style.cssText='flex:1;min-width:180px;padding:7px;';
  const evSelectedOnly=document.createElement('input');evSelectedOnly.type='checkbox';
  const evSelectedLabel=document.createElement('label');evSelectedLabel.append(evSelectedOnly,document.createTextNode(' Solo seleccionados'));
  evFilters.append(evCourse,evSearch,evSelectedLabel);
  const evidenceBar=document.createElement('div');evidenceBar.style.cssText='display:flex;gap:7px;align-items:center;flex-wrap:wrap;padding:7px 0;margin-bottom:5px;border-bottom:1px solid #ddd;';
  const evAll=button('Seleccionar todos del ámbito',COLOR.blue),evFiltered=button('Seleccionar visibles',COLOR.gray),evClear=button('Quitar todos del ámbito',COLOR.gray),evCount=document.createElement('span');
  evidenceBar.append(evAll,evFiltered,evClear,evCount);
  const evList=document.createElement('div');evList.style.cssText='flex:1;min-height:100px;overflow:auto;border:1px solid #ddd;border-radius:5px;padding:4px 8px;';
  const evOptions=document.createElement('div');evOptions.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding-top:10px;';
  const evMode=makeSelect([['all','Recibidos y enviados + vínculos'],['sent','Solo enviados'],['received','Solo recibidos'],['linked','Recibidos con respuesta vinculada']]);
  const evLimit=makeSelect([['8','8 MiB / imagen'],['32','32 MiB / imagen'],['64','64 MiB / imagen']]);evLimit.value='32';
  const evSentPolicy=makeSelect([['all','Enviados: todos (sin filtro por autor)'],['any','Enviados: al menos un destinatario seleccionado'],['strict','Enviados: solo destinatarios seleccionados']]);
  const evSentLabel=document.createElement('label');evSentLabel.style.cssText='display:flex;align-items:center;gap:5px;flex-wrap:wrap;';
  evSentLabel.append(document.createTextNode('Alcance de enviados:'),evSentPolicy);
  evSentLabel.title='La selección de autores siempre filtra recibidos. Esta opción controla exclusivamente los propios enviados.';
  const evHtml=button('Descargar HTML',COLOR.blue),evPdf=button('Imprimir / PDF',COLOR.purple);
  evOptions.append(evMode,evSentLabel,evLimit,evHtml,evPdf);
  const evFoot=document.createElement('div');evFoot.style.cssText='font-size:12px;color:#555;margin:7px 0 0;';
  evFoot.textContent='Imágenes originales hasta el límite elegido y 256 MiB en conjunto. La exportación no modifica la lectura.';
  const status=document.createElement('div');status.style.cssText='font-size:12px;line-height:1.4;margin-bottom:8px;white-space:pre-line;';
  const list=document.createElement('div');list.style.cssText='flex:1;overflow:auto;border-top:1px solid #ddd;';
  const footer=document.createElement('div');footer.style.cssText='display:flex;gap:8px;align-items:center;padding-top:8px;';
  const prev=button('Anterior'),next=button('Siguiente'),pageLabel=document.createElement('span');footer.append(prev,pageLabel,next);
  managementPane.append(mailTools,note,counts,filters,selectionBar,list,footer);
  evidencePane.append(evInfo,evFilters,evidenceBar,evList,evOptions,evFoot);
  box.append(head,tabs,status,managementPane,evidencePane,bccPane);ov.appendChild(box);document.body.appendChild(ov);
  let rows=[],courses=[],pageIndex=0,visiblePageRows=[],loading=false,writing=false,disposed=false;
  const errors=[],completeSent=new Set(),detailCache=new Map(),drafts=new Map(),uncertain=new Map(),confirmedReplies=new Map(),expanded=new Set();
  const rowKey=m=>m.courseId+':'+m.direction+':'+m.id;
  const selectedRead=new Set(),selectedPeople=new Set();
  let currentTab=0,bccMounted=false;
  const ownId=(()=>{const scope=currentUserScope();return scope.startsWith('moodle_')?scope.slice(7):'';})();
  function selfId(){if(ownId)return ownId;const ids=[...new Set(rows.filter(m=>m.direction==='sent').map(m=>m.senderId).filter(id=>/^\d+$/.test(id)))];return ids.length===1?ids[0]:'';}
  function switchTab(index){
    if(writing)return;
    currentTab=index;
    for(let i=0;i<tabItems.length;i++){
      const [btn,pane]=tabItems[i];pane.style.display=i===index?'flex':'none';btn.setAttribute('aria-selected',String(i===index));
      btn.style.background=i===index?COLOR.blue:COLOR.gray;btn.style.color='#fff';
    }
    if(index===1)renderPeople();
    if(index===2&&!bccMounted){bccMounted=true;showMailConfig(bccPane);}
  }
  tabItems.forEach(([btn],i)=>btn.onclick=()=>switchTab(i));
  const active=()=>!disposed&&ov.isConnected;
  const setBusy=v=>{loading=v;refresh.disabled=v||writing;verify.disabled=v||writing;config.disabled=v||writing;
    for(const [btn] of tabItems)btn.disabled=writing;
    for(const el of [courseFilter,folder,state,search])el.disabled=writing;
    updateSelection();
  };
  const say=(msg,error=false)=>{status.style.color=error?COLOR.red:'#555';status.textContent=msg;};
  const answerText=m=>m.direction==='sent'?'Enviado':m.answer==='answered'?'Con respuesta vinculada':m.answer==='pending'?'Sin respuesta localizada':'Sin verificar';
  const filtered=()=>rows.filter(m=>{
    if(courseFilter.value!=='all'&&m.courseId!==courseFilter.value)return false;
    if(folder.value!=='all'&&m.direction!==folder.value)return false;
    const st=state.value;
    if(st==='unread'&&(!m.unread||m.direction!=='received'))return false;
    if(st==='read'&&(m.unread||m.direction!=='received'))return false;
    if(['answered','pending','unknown'].includes(st)&&(m.direction!=='received'||m.answer!==st))return false;
    if(st==='overdue'&&(m.direction!=='received'||m.answer!=='pending'||!m.time||Date.now()-m.time*1000<RESPONSE_LIMIT))return false;
    if(st==='attachments'&&!m.attachments)return false;
    return norm([m.sender,m.subject,m.courseName,...m.recipients.map(x=>x.fullname)].join(' ')).includes(norm(search.value));
  }).sort((a,b)=>b.time-a.time||Number(b.id)-Number(a.id));
  const renderCounts=()=>{
    const inbox=rows.filter(x=>x.direction==='received'),sent=rows.filter(x=>x.direction==='sent');
    counts.textContent=courses.length+' aula(s) · '+inbox.length+' recibidos · '+inbox.filter(x=>x.unread).length+' no leídos · '+sent.length+' enviados · '+inbox.filter(x=>x.answer==='answered').length+' con respuesta vinculada · '+inbox.filter(x=>x.answer==='pending').length+' sin respuesta localizada · '+inbox.filter(x=>x.answer==='unknown').length+' sin verificar';
  };
  const eligible=m=>m.direction==='received'&&m.unread;
  const selectedRows=()=>rows.filter(m=>eligible(m)&&selectedRead.has(rowKey(m)));
  function updateSelection(){
    const data=filtered(),count=selectedRows().length,busy=loading||writing;
    selectPage.disabled=busy||!visiblePageRows.some(eligible);
    selectFiltered.disabled=busy||!data.some(eligible);
    clearSelected.disabled=busy||!selectedRead.size;
    markSelected.disabled=busy||!count;
    selectionCount.textContent=count+' correo(s) seleccionado(s)';
    updatePeopleControls();
    for(const ck of list.querySelectorAll('[data-mft-mail-select]'))ck.disabled=busy;
    for(const btn of list.querySelectorAll('[data-mft-mail-read]'))btn.disabled=busy||btn.dataset.mftMailRead==='done';
  }
  async function markReadBatch(messages,confirmBatch=false){
    if(loading||writing)return;
    const targets=[...new Map(messages.filter(m=>rows.includes(m)&&eligible(m)).map(m=>[rowKey(m),m])).values()];
    if(!targets.length)return;
    if(confirmBatch&&!window.confirm('¿Marcar como leídos '+targets.length+' correos seleccionados de '+new Set(targets.map(m=>m.courseId)).size+' aula(s)? No se enviarán respuestas.'))return;
    writing=true;setBusy(loading);let done=0;const failures=[];
    try{
      for(let i=0;i<targets.length;i++){
        const m=targets[i];say('Marcando como leído '+(i+1)+'/'+targets.length+' · '+m.courseName);
        try{
          if(await mailCenterMarkRead(m)){done++;selectedRead.delete(rowKey(m));detailCache.delete(rowKey(m));renderCounts();}
        }catch(e){failures.push(m.courseName+' · '+m.subject+': '+e.message);}
      }
      say(done+' correo(s) marcado(s) como leído(s).'+(failures.length?' '+failures.length+' sin confirmar; puede actualizar y reintentar:\n'+failures.join('\n'):' El estado de respuesta no se modificó.'),!!failures.length);
    }finally{writing=false;setBusy(loading);if(active())render();}
  }
  selectPage.onclick=()=>{if(loading||writing)return;for(const m of visiblePageRows.filter(eligible))selectedRead.add(rowKey(m));syncVisibleSelection();updateSelection();};
  selectFiltered.onclick=()=>{if(loading||writing)return;for(const m of filtered().filter(eligible))selectedRead.add(rowKey(m));syncVisibleSelection();updateSelection();};
  clearSelected.onclick=()=>{if(loading||writing)return;selectedRead.clear();syncVisibleSelection();updateSelection();};
  function syncVisibleSelection(){
    for(const ck of list.querySelectorAll('[data-mft-mail-select]'))ck.checked=selectedRead.has(ck.dataset.mftMailSelect);
  }
  markSelected.onclick=()=>markReadBatch(selectedRows(),true);
  const evidenceRows=()=>rows.filter(m=>evCourse.value==='all'||m.courseId===evCourse.value);
  const scopedPeople=()=>mailEvidencePeople(evidenceRows(),selfId());
  const visiblePeople=people=>people.filter(p=>(!evSelectedOnly.checked||selectedPeople.has(p.id))&&norm(p.name+' '+p.id).includes(norm(evSearch.value)));
  function updatePeopleControls(){
    const people=scopedPeople(),visible=visiblePeople(people),scopeSelected=people.filter(p=>selectedPeople.has(p.id)),busy=loading||writing;
    const selected=new Set(scopeSelected.map(p=>p.id)),result=mailEvidencePeopleRows(evidenceRows(),selected,selfId(),evSentPolicy.value);
    const candidates=mailEvidenceCandidateRows(result,evMode.value),received=candidates.filter(m=>m.direction==='received').length,sent=candidates.length-received;
    const eligibleCount=evMode.value==='linked'&&(!received||!sent)?0:candidates.length;
    evCount.textContent=scopeSelected.length+'/'+people.length+' autor(es) seleccionado(s) · '+visible.length+' visible(s) · '+received+' recibido(s) + '+sent+' enviado(s) candidato(s)'+(evMode.value==='linked'?' (antes de verificar vínculos)':'')+(evMode.value!=='sent'?' · '+result.excludedReceived.length+' recibido(s) excluido(s)':'')+(evMode.value!=='received'&&result.excludedSent.length?' · '+result.excludedSent.length+' enviado(s) fuera del alcance':'');
    evAll.disabled=busy||!people.some(p=>!selectedPeople.has(p.id));evFiltered.disabled=busy||!visible.some(p=>!selectedPeople.has(p.id));evClear.disabled=busy||!scopeSelected.length;
    for(const el of [evCourse,evSearch,evSelectedOnly,evMode,evLimit])el.disabled=busy;
    evSentPolicy.disabled=busy||evMode.value==='received';
    evHtml.disabled=evPdf.disabled=busy||!eligibleCount;
    for(const ck of evList.querySelectorAll('[data-mft-person]')){ck.checked=selectedPeople.has(ck.dataset.mftPerson);ck.disabled=busy;}
  }
  function renderPeople(){
    const people=visiblePeople(scopedPeople()),fragment=document.createDocumentFragment();
    for(const p of people){
      const label=document.createElement('label');label.style.cssText='display:flex;align-items:center;gap:9px;flex-wrap:wrap;border-bottom:1px solid #eee;padding:8px 4px;cursor:pointer;';
      const ck=document.createElement('input');ck.type='checkbox';ck.dataset.mftPerson=p.id;ck.checked=selectedPeople.has(p.id);ck.disabled=loading||writing;
      const name=document.createElement('strong');name.textContent=p.name;
      const meta=document.createElement('span');meta.style.cssText='font-size:12px;color:#555;';meta.textContent='ID '+p.id+' · '+p.received+' recibidos · '+p.sent+' enviados · '+p.courses.size+' aula(s)';
      label.title=[...p.courses].join(' · ');
      ck.onchange=()=>{if(loading||writing){ck.checked=selectedPeople.has(p.id);return;}if(ck.checked)selectedPeople.add(p.id);else selectedPeople.delete(p.id);if(evSelectedOnly.checked)renderPeople();else updatePeopleControls();};
      label.append(ck,name,meta);fragment.appendChild(label);
    }
    if(!people.length){const p=document.createElement('p');p.textContent=loading?'Consultando aulas…':'No hay personas con los filtros actuales.';fragment.appendChild(p);}
    evList.replaceChildren(fragment);updatePeopleControls();
  }
  evAll.onclick=()=>{if(loading||writing)return;for(const p of scopedPeople())selectedPeople.add(p.id);renderPeople();};
  evFiltered.onclick=()=>{if(loading||writing)return;for(const p of visiblePeople(scopedPeople()))selectedPeople.add(p.id);renderPeople();};
  evClear.onclick=()=>{if(loading||writing)return;for(const p of scopedPeople())selectedPeople.delete(p.id);renderPeople();};
  evCourse.onchange=renderPeople;evSearch.oninput=renderPeople;evSelectedOnly.onchange=renderPeople;evMode.onchange=updatePeopleControls;evSentPolicy.onchange=updatePeopleControls;
  function refreshEvidenceCourses(){
    const old=evCourse.value;evCourse.replaceChildren();
    for(const [id,name] of [['all','Todas las aulas'],...courses.map(c=>[String(c.id),c.name])]){
      const opt=document.createElement('option');opt.value=id;opt.textContent=name;evCourse.appendChild(opt);
    }
    if([...evCourse.options].some(x=>x.value===old))evCourse.value=old;
  }
  const getDetail=async m=>{
    const key=rowKey(m);
    if(!detailCache.has(key))detailCache.set(key,await mailCenterDetail(m));
    return detailCache.get(key);
  };
  const addAttachments=(host,items)=>{
    for(const file of items||[]){
      let url;try{url=new URL(file.fileurl,location.href);}catch{continue;}
      if(url.origin!==location.origin||!['http:','https:'].includes(url.protocol))continue;
      const a=linkButton('Adjunto: '+(clean(file.filename)||'Archivo'),url.href,COLOR.gray);a.style.margin='3px';host.appendChild(a);
    }
  };
  async function fillDetail(m,host,updateRow=()=>{}){
    const key=rowKey(m);host.textContent='Cargando contenido sin marcar como leído…';
    try{
      const detail=await getDetail(m);
      if(!host.isConnected)return;
      host.textContent='';
      const content=document.createElement('div');content.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.5;padding:9px;background:#f4f6f8;border-radius:5px;';
      content.textContent=mailCenterText(detail.content)||'(Mensaje sin texto visible; consulte Moodle para imágenes y formato.)';host.appendChild(content);
      addAttachments(host,detail.attachments);
      if(detail.references?.length){
        const history=document.createElement('details'),sum=document.createElement('summary');sum.textContent='Historial referenciado ('+detail.references.length+')';history.appendChild(sum);
        // Some plugin versions return wrong reference body; display metadata and native links instead.
        for(const ref of detail.references){
          if(!/^\d+$/.test(String(ref.id)))continue;
          const p=document.createElement('div');p.style.cssText='margin:5px 0;';p.textContent=clean(ref.sender?.fullname)+' · '+clean(ref.subject)+' · '+clean(ref.fulltime||ref.shorttime)+' ';
          p.appendChild(linkButton('Abrir referencia',mailCenterNativeUrl({...m,id:String(ref.id)}),COLOR.gray));history.appendChild(p);
        }host.appendChild(history);
      }
      if(m.direction==='received'){
        const reply=document.createElement('textarea');reply.placeholder='Escribir respuesta al remitente…';reply.value=drafts.get(key)||'';reply.style.cssText='width:100%;box-sizing:border-box;min-height:90px;padding:8px;margin-top:8px;';
        reply.oninput=()=>drafts.set(key,reply.value);
        const send=button('Enviar respuesta al remitente',COLOR.green),read=button('Marcar como leído',COLOR.gray),msg=document.createElement('div');msg.style.cssText='font-size:12px;margin:5px 0;';
        read.disabled=!m.unread;
        read.dataset.mftMailRead=m.unread?'ready':'done';
        read.disabled=loading||writing||!m.unread;
        read.onclick=()=>markReadBatch([m]);
        send.disabled=uncertain.has(key);
        if(uncertain.has(key))msg.textContent=uncertain.get(key);
        if(confirmedReplies.has(key)){
          send.disabled=true;send.textContent='Respuesta enviada';msg.style.color=COLOR.green;
          msg.textContent='Respuesta confirmada en Enviados de Moodle. ID '+confirmedReplies.get(key).id+'. ';
          msg.appendChild(linkButton('Ver respuesta enviada',mailCenterNativeUrl(confirmedReplies.get(key),'sent'),COLOR.green));
        }
        send.onclick=async()=>{
          if(writing||loading||!clean(reply.value)||uncertain.has(key))return;
          if(!/^\d+$/.test(m.senderId)||String(detail.sender?.id)!==m.senderId){msg.textContent='No se pudo verificar el destinatario.';return;}
          if(!window.confirm('¿Enviar esta respuesta únicamente a '+m.sender+' en '+m.courseName+'?'))return;
          const body=reply.value.trim();
          writing=true;setBusy(loading);send.disabled=true;read.disabled=true;reply.disabled=true;
          let draftId='',sendStarted=false,confirmed=false,subject='';
          try{
            msg.textContent='Preparando borrador de respuesta…';
            const created=await mailCenterApi('local_mail_reply_message',{messageid:Number(m.id),all:false});
            draftId=String(created||'');if(!/^\d+$/.test(draftId))throw new Error('No se recibió el ID de borrador.');
            const draftMail={...m,id:draftId};
            const draft=await mailCenterDetail(draftMail);
            const to=(draft.recipients||[]).filter(x=>x.type==='to').map(x=>String(x.id));
            if(!mailCenterFlag(draft.draft)||to.length!==1||to[0]!==m.senderId||(draft.recipients||[]).length!==1||!(draft.references||[]).some(x=>String(x.id)===m.id))throw new Error('El borrador no coincide con el destinatario o mensaje original.');
            subject=clean(draft.subject)||('RE: '+m.subject);
            const form=await mailCenterApi('local_mail_get_message_form',{messageid:Number(draftId)});
            if(!Number.isSafeInteger(Number(form?.draftitemid))||Number(form.draftitemid)<=0)throw new Error('No se obtuvo el área de archivos del borrador.');
            await mailCenterApi('local_mail_update_message',{messageid:Number(draftId),data:{courseid:Number(m.courseId),to:[Number(m.senderId)],cc:[],bcc:[],subject,content:esc(body).replace(/\r?\n/g,'<br>'),format:1,draftitemid:Number(form.draftitemid)}});
            const updated=await mailCenterDetail(draftMail);
            mailCenterAssertReply(updated,m,draftId,body,subject,true);
            sendStarted=true;msg.textContent='Enviando y comprobando la bandeja Enviados…';
            let sendError='';
            try{await mailCenterApi('local_mail_send_message',{messageid:Number(draftId)});}
            catch(e){sendError=e.message;}
            // Even a network error during send may occur AFTER the server committed it.
            // Never retry the send automatically.
            let sent;
            try{sent=await mailCenterConfirmSent(m,draftId,body,subject);}
            catch(e){throw new Error((sendError?'Respuesta del servicio de envío: '+sendError+'. ':'')+e.message);}
            const sentRow=mailCenterNormalize(sent,{id:m.courseId,name:m.courseName},'sent');
            if(!sentRow)throw new Error('No se pudo incorporar el registro confirmado.');
            if(!rows.some(x=>rowKey(x)===rowKey(sentRow)))rows.push(sentRow);
            detailCache.set(rowKey(sentRow),sent);
            confirmedReplies.set(key,sentRow);
            m.answer='answered';drafts.delete(key);reply.value='';confirmed=true;
            uncertain.set(key,'Respuesta confirmada en Enviados. ID '+draftId+'.');
            let readWarning='';
            try{if(m.unread){await mailCenterMarkRead(m);selectedRead.delete(key);detailCache.delete(key);}}
            catch(e){readWarning=' No se pudo marcar el correo original como leído: '+e.message;}
            msg.style.color=readWarning?COLOR.orange:COLOR.green;
            msg.textContent='Respuesta enviada y confirmada en Enviados de Moodle. ID '+draftId+'.'+readWarning+' ';
            msg.appendChild(linkButton('Ver respuesta enviada',mailCenterNativeUrl(sentRow,'sent'),COLOR.green));
            send.disabled=true;
            send.textContent='Respuesta enviada';
            if(!m.unread)read.dataset.mftMailRead='done';
            read.disabled=!m.unread;
            // Update only this message and the counters. The current page is a
            // snapshot: a newly read/answered message remains until the tutor
            // changes filters, navigates pages or explicitly refreshes.
            updateRow();
            renderCounts();
          }catch(e){
            const warning=(sendStarted?'Envío no confirmado. No reenvíe sin comprobar Enviados. ':'No se completó la respuesta. ')+e.message;
            msg.textContent=warning;uncertain.set(key,warning);
            say(warning,true);
            if(draftId){
              msg.appendChild(linkButton('Revisar en Enviados',mailCenterNativeUrl({...m,id:draftId},'sent'),COLOR.gray));
              msg.appendChild(linkButton('Revisar en Borradores',mailCenterNativeUrl({...m,id:draftId},'drafts'),COLOR.gray));
            }
          }finally{
            writing=false;setBusy(loading);read.disabled=!m.unread;reply.disabled=false;
            if(confirmed)send.disabled=true;
          }
        };
        host.append(reply,send,read,msg);
      }
    }catch(e){if(host.isConnected)host.textContent='No se pudo consultar el contenido: '+e.message+'. Use Abrir en Moodle.';}
  }
  function render(){
    renderCounts();const data=filtered(),pages=Math.max(1,Math.ceil(data.length/50));pageIndex=Math.max(0,Math.min(pageIndex,pages-1));
    list.textContent='';pageLabel.textContent=(data.length?50*pageIndex+1:0)+'–'+Math.min(50*(pageIndex+1),data.length)+' de '+data.length+' · Página '+(pageIndex+1)+'/'+pages;
    prev.disabled=pageIndex===0;next.disabled=pageIndex>=pages-1;
    visiblePageRows=data.slice(pageIndex*50,pageIndex*50+50);
    for(const m of visiblePageRows){
      const key=rowKey(m),card=document.createElement('div');card.style.cssText='border-bottom:1px solid #ddd;padding:9px 4px;';
      const top=document.createElement('div');top.style.cssText='display:flex;gap:8px;align-items:center;flex-wrap:wrap;';
      const name=document.createElement('strong');name.textContent=(m.direction==='sent'?'Para: '+m.recipients.map(x=>x.fullname).filter(Boolean).join(', '):m.sender||'Remitente desconocido').slice(0,250);name.style.cssText='font-size:13px;overflow-wrap:anywhere;';
      const meta=document.createElement('span');meta.textContent=m.courseName+' · '+(m.date||'Sin fecha');meta.style.cssText='font-size:11px;color:#555;margin-left:auto;';
      let rowCheckbox=null,rowReadButton=null;
      if(eligible(m)){
        const ck=document.createElement('input');rowCheckbox=ck;ck.type='checkbox';ck.checked=selectedRead.has(key);ck.disabled=loading||writing;
        ck.dataset.mftMailSelect=key;ck.title='Seleccionar correo no leído';ck.setAttribute('aria-label','Seleccionar correo: '+m.subject);
        ck.onchange=()=>{if(loading||writing){ck.checked=selectedRead.has(key);return;}if(ck.checked)selectedRead.add(key);else selectedRead.delete(key);updateSelection();};
        top.appendChild(ck);
      }
      top.append(name,meta);
      const subject=document.createElement('div');subject.textContent=m.subject;subject.style.cssText='font-size:14px;margin:4px 0;font-weight:'+((m.unread&&m.direction==='received')?'bold':'normal')+';';
      const statusLine=document.createElement('div');statusLine.style.cssText='font-size:12px;margin-bottom:5px;color:'+(m.answer==='answered'?COLOR.green:m.answer==='pending'?COLOR.orange:'#555');
      const updateRow=()=>{
        statusLine.textContent=answerText(m)+(m.direction==='received'?' · '+(m.unread?'No leído':'Leído'):'')+(m.attachments?' · '+m.attachments+' adjunto(s)':'')+(m.direction==='received'&&m.time?' · '+shortDuration(Date.now()-m.time*1000):'');
        statusLine.style.color=m.answer==='answered'?COLOR.green:m.answer==='pending'?COLOR.orange:'#555';
        subject.style.fontWeight=m.unread&&m.direction==='received'?'bold':'normal';
        if(!eligible(m)){
          if(rowCheckbox){rowCheckbox.checked=false;rowCheckbox.remove();rowCheckbox=null;}
          if(rowReadButton){rowReadButton.remove();rowReadButton=null;}
        }
      };
      updateRow();
      const action=button(expanded.has(key)?'Ocultar mensaje':'Ver mensaje / responder',COLOR.blue),open=linkButton('Abrir en Moodle',mailCenterNativeUrl(m),COLOR.gray);
      const detailHost=document.createElement('div');detailHost.style.cssText='margin-top:8px;';
      action.onclick=()=>{if(writing)return;if(expanded.has(key)){expanded.delete(key);detailHost.textContent='';action.textContent='Ver mensaje / responder';}else{expanded.add(key);action.textContent='Ocultar mensaje';fillDetail(m,detailHost,updateRow);}};
      card.append(top,subject,statusLine,action);
      if(eligible(m)){
        const readNow=button('Marcar como leído',COLOR.green);rowReadButton=readNow;
        readNow.dataset.mftMailRead='ready';readNow.disabled=loading||writing;
        readNow.style.margin='0 5px';
        readNow.onclick=()=>markReadBatch([m]);
        card.appendChild(readNow);
      }
      if(confirmedReplies.has(key)){
        const sentReply=confirmedReplies.get(key);
        card.appendChild(linkButton('Ver respuesta enviada · ID '+sentReply.id,mailCenterNativeUrl(sentReply,'sent'),COLOR.green));
      }
      card.append(open,detailHost);list.appendChild(card);
      if(expanded.has(key))fillDetail(m,detailHost,updateRow);
    }
    if(!data.length){const p=document.createElement('p');p.textContent=loading?'Consultando…':'No hay mensajes para los filtros actuales.';list.appendChild(p);}
    updateSelection();if(currentTab===1)renderPeople();
  }
  async function load(){
    if(loading||writing)return;
    setBusy(true);rows=[];selectedRead.clear();errors.length=0;completeSent.clear();detailCache.clear();expanded.clear();pageIndex=0;
    // Retain uncertain send locks until the user reviews the native mailbox or reopens the module.
    courses=mailCenterCourses();courseFilter.textContent='';
    const all=document.createElement('option');all.value='all';all.textContent='Todas las aulas';courseFilter.appendChild(all);
    for(const c of courses){const o=document.createElement('option');o.value=c.id;o.textContent=c.name;courseFilter.appendChild(o);}
    refreshEvidenceCourses();render();
    if(!courses.length){say('No hay aulas activas de esta instalación. Use Configurar aulas.',true);setBusy(false);return;}
    try{
      for(const c of courses){
        for(const direction of ['received','sent']){
          if(!active())return;
          try{
            const result=await mailCenterMailbox(c,direction,mailCenterApi,say,()=>!active());
            if(!active())return;
            rows.push(...result.rows);
            if(direction==='received')for(const m of result.rows)if(confirmedReplies.has(rowKey(m)))m.answer='answered';
            if(direction==='sent'&&result.complete)completeSent.add(String(c.id));
            if(!result.complete)errors.push(c.name+' · '+direction+': consulta parcial ('+result.rows.length+'/'+result.expected+').');
          }catch(e){errors.push(c.name+' · '+direction+': '+e.message);}
          render();
        }
      }
      say('Consulta terminada. '+(errors.length?'Hay bandejas incompletas o errores:\n'+errors.join('\n'):'Seleccione Verificar respuestas para cruzar los enviados.') ,!!errors.length);
    }finally{setBusy(false);if(active())render();}
  }
  async function verifyReplies(){
    if(loading||writing)return;
    setBusy(true);const inbox=rows.filter(x=>x.direction==='received'),sent=rows.filter(x=>x.direction==='sent'),failed=new Set(),matched=new Set();
    for(const m of inbox)m.answer='unknown';
    try{
      for(let i=0;i<sent.length;i++){
        if(!active())return;
        const m=sent[i];say('Verificando referencias de enviados '+(i+1)+'/'+sent.length+' · '+m.courseName);
        try{const d=await getDetail(m);for(const x of mailCenterLinked(m,d,inbox))matched.add(rowKey(x));}
        catch(e){failed.add(m.courseId);}
      }
      for(const m of inbox)m.answer=confirmedReplies.has(rowKey(m))||matched.has(rowKey(m))?'answered':completeSent.has(m.courseId)&&!failed.has(m.courseId)?'pending':'unknown';
      say('Cruce finalizado. “Sin respuesta localizada” solo indica que no se encontró una referencia en los enviados consultados.'+(failed.size?' Algunas aulas tienen detalles no verificables.':''),!!failed.size);
    }finally{setBusy(false);if(active())render();}
  }
  refresh.onclick=load;verify.onclick=verifyReplies;
  for(const el of [courseFilter,folder,state,search])el.addEventListener(el===search?'input':'change',()=>{if(!writing){selectedRead.clear();pageIndex=0;render();}});
  prev.onclick=()=>{if(!writing){pageIndex--;render();}};next.onclick=()=>{if(!writing){pageIndex++;render();}};
  async function exportEvidence(format){
    if(loading||writing)return;
    const mode=evMode.value,limit=Number(evLimit.value)*MAIL_EVIDENCE_MIB;
    const selected=new Set(scopedPeople().filter(p=>selectedPeople.has(p.id)).map(p=>p.id));
    const result=mailEvidencePeopleRows(evidenceRows(),selected,selfId(),evSentPolicy.value),baseRows=mailEvidenceCandidateRows(result,mode);
    const received=baseRows.filter(m=>m.direction==='received').length,sent=baseRows.length-received;
    if(!baseRows.length||mode==='linked'&&(!received||!sent))return;
    const policy=evSentPolicy.selectedOptions[0].textContent;
    if(!window.confirm('¿Exportar evidencias de correo? '+received+' recibido(s) de autores seleccionados y '+sent+' enviado(s) candidato(s). '+(mode==='linked'?'Solo se conservarán los pares vinculados que se verifiquen. ':'')+(mode!=='received'?policy+'. ':'')+'El archivo puede contener datos personales, incluso nombres de destinatarios excluidos o texto citado; guárdelo en un lugar autorizado. No se marcarán mensajes como leídos.'))return;
    let printWindow=null;
    if(format==='pdf'){
      printWindow=window.open('about:blank','_blank');
      if(!printWindow){say('Permita la ventana emergente para imprimir o use Descargar HTML.',true);return;}
      printWindow.opener=null;printWindow.document.title='Preparando evidencias';printWindow.document.body.textContent='Preparando evidencias de correo Moodle…';
    }
    setBusy(true);
    const ctx={limit,bytes:0,images:0,omitted:0,cache:new Map(),seen:new Set(),active:()=>active()&&(!printWindow||!printWindow.closed)};
    const failures=errors.slice(),links=new Map(),cards=[];
    const link=(a,b)=>{if(!links.has(a))links.set(a,new Set());links.get(a).add(b);};
    try{
      const keys=baseRows.map(rowKey);
      if(mode==='all'||mode==='linked'){
        const courseIds=new Set(baseRows.map(m=>m.courseId));
        const inbox=baseRows.filter(m=>m.direction==='received'&&courseIds.has(m.courseId)),sent=baseRows.filter(m=>m.direction==='sent'&&courseIds.has(m.courseId));
        for(let i=0;i<sent.length;i++){
          if(!ctx.active())throw Error('Exportación cancelada.');
          const m=sent[i];say('Localizando respuestas vinculadas '+(i+1)+'/'+sent.length+' · '+m.courseName);
          try{const d=await getDetail(m);for(const x of mailCenterLinked(m,d,inbox)){link(rowKey(m),rowKey(x));link(rowKey(x),rowKey(m));}}
          catch(e){failures.push('No se pudieron verificar referencias del mensaje '+m.id+': '+e.message);}
        }
      }
      const targets=mailEvidenceChoose(baseRows,keys,mode,links);
      if(!targets.length)throw Error('No hay correos que coincidan con el alcance y modo de exportación.');
      ctx.targetIndex=new Map(targets.map(m=>[m.courseId+':'+m.id,m]));ctx.targetByKey=new Map(targets.map(m=>[rowKey(m),m]));ctx.links=links;ctx.rowKey=rowKey;ctx.restrictRefs=true;
      for(let i=0;i<targets.length;i++){
        if(!ctx.active())throw Error('Exportación cancelada.');
        const m=targets[i];say('Exportando '+(i+1)+'/'+targets.length+' · '+m.courseName+' · '+ctx.images+' imágenes · '+(ctx.bytes/MAIL_EVIDENCE_MIB).toFixed(1)+' MiB');
        try{const d=await getDetail(m);cards.push(await mailEvidenceCard(m,d,ctx));}
        catch(e){failures.push(m.courseName+' · ID '+m.id+' · '+m.subject+': '+e.message);}
      }
      if(!ctx.active())throw Error('Exportación cancelada.');
      if(!cards.length)throw Error('No se pudo recuperar el contenido de ningún correo.');
      const targetReceived=targets.filter(m=>m.direction==='received').length,targetSent=targets.length-targetReceived;
      const summary=new Date().toLocaleString('es-CO')+' · '+cards.length+'/'+targets.length+' correos (objetivo: '+targetReceived+' recibidos y '+targetSent+' enviados) · '+ctx.images+' imágenes incrustadas · '+ctx.omitted+' imágenes no recuperadas · '+(ctx.bytes/MAIL_EVIDENCE_MIB).toFixed(1)+' MiB de imágenes originales. Alcance: '+selected.size+' autor(es) seleccionado(s) · '+evCourse.selectedOptions[0].textContent+' · '+evMode.selectedOptions[0].textContent+(mode!=='received'?' · '+policy:'')+(mode!=='sent'?' · '+result.excludedReceived.length+' recibidos excluidos por autor':'')+(mode!=='received'&&result.excludedSent.length?' · '+result.excludedSent.length+' enviados fuera del alcance elegido':'')+'.';
      const parts=mailEvidenceDocument(cards,summary,failures);
      if(format==='html')mailEvidenceDownload(parts);
      else{
        printWindow.document.open();printWindow.document.write(parts.join(''));printWindow.document.close();
        await Promise.race([Promise.all([...printWindow.document.images].map(img=>img.decode?img.decode().catch(()=>{}):Promise.resolve())),sleep(15000)]);
        if(!printWindow.closed){printWindow.focus();printWindow.print();}
      }
      say(summary+(failures.length?' Advertencias: '+failures.length+'. Consulte el documento.':''),!!(failures.length||ctx.omitted));
    }catch(e){
      if(printWindow&&!printWindow.closed)printWindow.close();say('Exportación no completada: '+e.message,true);
    }finally{ctx.cache.clear();setBusy(false);if(active())render();}
  }
  evHtml.onclick=()=>exportEvidence('html');evPdf.onclick=()=>exportEvidence('pdf');
  exportBtn.onclick=()=>{
    const safe=v=>/^[\s]*[=+\-@]/.test(String(v??''))?"'"+v:v;
    downloadCsv('MFT-correo-'+new Date().toISOString().slice(0,10)+'.csv',['Aula','ID aula','ID mensaje','Dirección','Remitente','Asunto','Fecha','Lectura','Respuesta','Adjuntos','Enlace'],filtered().map(m=>[m.courseName,m.courseId,m.id,m.direction,m.sender,m.subject,m.date,m.unread?'No leído':'Leído',answerText(m),m.attachments,mailCenterNativeUrl(m)].map(safe)));
  };
  close.onclick=()=>{if(writing){say('Hay una operación en proceso.');return;}disposed=true;ov.remove();};
  config.onclick=()=>{if(!loading&&!writing){disposed=true;ov.remove();showEnvironmentConfig();}};
  switchTab(0);render();load();
}

/* ========================= Dates / 48 h ========================= */

const MONTHS_ES = {enero:0,febrero:1,marzo:2,abril:3,mayo:4,junio:5,julio:6,agosto:7,septiembre:8,setiembre:8,octubre:9,noviembre:10,diciembre:11};

function parseSpanishDate(text) {
  const t = String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const m = t.match(/(\d{1,2})\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+de\s+(\d{4})\s*,?\s*(\d{1,2}):(\d{2})/i);
  if (!m) return null;
  const ts = new Date(+m[3], MONTHS_ES[m[2]], +m[1], +m[4], +m[5], 0, 0).getTime();
  return Number.isFinite(ts) ? ts : null;
}

function extractDate(post) {
  const time = post.querySelector('time');
  const datetime = clean(time?.getAttribute('datetime')||'');
  const timeText = clean(time?.textContent||'');
  const authorText = clean(post.querySelector('.author')?.textContent||'');
  let ts = null;
  if (datetime) { const p = Date.parse(datetime); if (Number.isFinite(p)) ts=p; }
  if (ts===null && timeText) { const p=Date.parse(timeText); ts=Number.isFinite(p)?p:parseSpanishDate(timeText); }
  if (ts===null && authorText) ts=parseSpanishDate(authorText);
  return {raw: datetime||timeText||authorText, timestamp: ts};
}

function validTimestamp(value) { return value!==null && value!==undefined && value!=='' && Number.isFinite(Number(value)) && Number(value)>0; }

function formatDate(ts, fallback='') {
  if (!validTimestamp(ts)) return clean(fallback)||'Fecha no disponible';
  try {
    return new Intl.DateTimeFormat('es-CO',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(Number(ts))).replace(/\./g,'');
  } catch { return new Date(Number(ts)).toLocaleString(); }
}

function shortDuration(ms) {
  ms=Math.max(0,Number(ms)||0);
  const d=Math.floor(ms/DAY), h=Math.floor((ms%DAY)/HOUR), m=Math.floor((ms%HOUR)/60000);
  if (d>0) return `${d} d ${h} h`;
  if (h>0) return `${h} h ${m} min`;
  return `${m} min`;
}

function postAge(post) {
  return validTimestamp(post?.dateTimestamp) ? Math.max(0,Date.now()-Number(post.dateTimestamp)) : null;
}

function sla(post) {
  if (!post || post.role!=='Estudiante' || post.directAnswered) return null;
  const age=postAge(post);
  if (age===null) return {code:'unknown',icon:'⚪',color:COLOR.gray,text:'Pendiente · fecha no disponible',age:null};
  if (age>=RESPONSE_LIMIT) return {code:'overdue',icon:'🔴',color:COLOR.red,text:`Pendiente ${shortDuration(age)} · supera 48 h`,age};
  if (age>=DAY) return {code:'priority',icon:'🟠',color:COLOR.orange,text:`Pendiente ${shortDuration(age)} · quedan ${shortDuration(RESPONSE_LIMIT-age)}`,age};
  return {code:'recent',icon:'🟢',color:COLOR.green,text:`Pendiente ${shortDuration(age)} · quedan ${shortDuration(RESPONSE_LIMIT-age)}`,age};
}

function oldestPending(posts) {
  const pending=posts.filter(p=>p.role==='Estudiante'&&!p.directAnswered);
  const dated=pending.filter(p=>validTimestamp(p.dateTimestamp)).sort((a,b)=>Number(a.dateTimestamp)-Number(b.dateTimestamp));
  return dated[0]||pending[0]||null;
}


/* ========================= Shared cross-origin forum registry =========================
 * GM storage is shared across pages matched by this userscript in one browser.
 * For cross-computer portability use the existing JSON export/import.
 */
const SHARED_REGISTRY_KEY = 'mft_shared_forum_registry_v1';

function normalizePortableForumUrl(input) {
  let u;
  try {u=new URL(String(input||'').trim());}catch{throw new Error('Introduzca la URL completa del foro Moodle.');}
  if(u.username||u.password)throw new Error('No incluya usuario ni contraseña en la URL.');
  if(u.protocol!=='https:' && !(u.protocol==='http:'&&['localhost','127.0.0.1'].includes(u.hostname)))throw new Error('Use una URL HTTPS.');
  if(!/\/mod\/forum\/view\.php$/i.test(u.pathname))throw new Error('La URL debe ser la página del foro: mod/forum/view.php.');
  const id=u.searchParams.get('id');
  if(!/^\d+$/.test(id||''))throw new Error('La URL del foro debe incluir id= seguido de números.');
  const cleanUrl=new URL(u.origin+u.pathname);
  cleanUrl.searchParams.set('id',id);
  return cleanUrl.href;
}
function classroomUid(url){return 'forum_'+hash(url);}
function readSharedRegistry() {
  try{
    const stored=GM_getValue(SHARED_REGISTRY_KEY,{});
    return stored && typeof stored==='object' && !Array.isArray(stored)?stored:{};
  }catch(error){console.warn('MFT: no fue posible leer el registro compartido.',error);return {};}
}
function normalizeRegistryEntry(value,origin) {
  try{
    const url=normalizePortableForumUrl(value?.url||'');
    if(new URL(url).origin!==origin)return null;
    return {
      uid:classroomUid(url),
      name:clean(value?.name)||'Foro '+forumId(url),
      url,
      forumId:forumId(url),
      active:value?.active===true,
      courseId:String(value?.courseId||''),
      courseName:clean(value?.courseName||''),
      forumName:clean(value?.forumName||value?.name||'')
    };
  }catch{return null;}
}
function registryAccountKey(origin){return origin+'::'+currentUserScope();}

function readOriginRegistry(origin) {
  const store=readSharedRegistry(),accountKey=registryAccountKey(origin);
  let items=Array.isArray(store[accountKey])?store[accountKey]:null;

  if(!items && Array.isArray(store[origin])){
    let owner='';
    try{owner=String(GM_getValue(SHARED_REGISTRY_OWNER_KEY,'')||'');}catch{}
    const scope=currentUserScope();
    if(!owner){
      try{GM_setValue(SHARED_REGISTRY_OWNER_KEY,scope);}catch{}
      owner=scope;
    }
    if(owner===scope){
      items=store[origin];
      store[accountKey]=items;
      try{GM_setValue(SHARED_REGISTRY_KEY,store);}catch{}
    }
  }

  return Array.isArray(items)?items.map(v=>normalizeRegistryEntry(v,origin)).filter(Boolean):[];
}

function saveOriginRegistry(origin,items) {
  const seen=new Set(),cleanItems=[];
  for(const item of items||[]){
    const normalized=normalizeRegistryEntry(item,origin);
    if(!normalized||seen.has(normalized.url))continue;
    seen.add(normalized.url);cleanItems.push(normalized);
  }
  const store=readSharedRegistry();
  store[registryAccountKey(origin)]=cleanItems;
  GM_setValue(SHARED_REGISTRY_KEY,store);
  if(origin===location.origin){
    userSet(K.classrooms,JSON.stringify(cleanItems));
    userSet(K.migrated,'1');
  }
  updatePanelMeta();
}

function migrateLegacyForumsOnce() {
  if(userGet(K.migrated)==='1')return;
  let local=[];
  try{
    const read=JSON.parse(userGet(K.classrooms)||'[]');
    if(Array.isArray(read))local=read;
  }catch{}
  const shared=readOriginRegistry(location.origin),seen=new Set(shared.map(x=>x.url)),merged=[...shared];
  for(const entry of local){
    const item=normalizeRegistryEntry(entry,location.origin);
    if(item&&!seen.has(item.url)){seen.add(item.url);merged.push(item);}
  }
  saveOriginRegistry(location.origin,merged);
  userSet(K.migrated,'1');
}

function configuredClassrooms() {
  migrateLegacyForumsOnce();
  return readOriginRegistry(location.origin);
}
function saveClassrooms(list) {saveOriginRegistry(location.origin,list);}
function detectForumName(doc=document) {
  for (const s of ['.page-header-headings h1','#page-header h1','[data-region="page-header"] h1','h1']) {
    const t=clean(doc.querySelector(s)?.textContent||''); if (t) return t;
  }
  return clean(doc.title)||`Foro ${forumId()}`;
}

function activeClassrooms() { return configuredClassrooms().filter(x=>x.active); }

function groupSelector(doc) {
  return doc.querySelector('select[name="group"]') || [...doc.querySelectorAll('select')].find(s=>[...s.options].some(o=>/^\d+$/.test(String(o.value||''))&&String(o.value)!=='0') && [...s.options].some(o=>/grupo|group|\d{6}_\d+/i.test(clean(o.textContent)))) || null;
}

async function classroomUnits(classroom) {
  const page=await fetchPage(classroom.url), selector=groupSelector(page.doc), units=[];
  let courseId='';
  const courseLink=gradingCourseLink(page.doc,page.finalUrl);
  try{
    if(courseLink)courseId=new URL(courseLink.url,page.finalUrl).searchParams.get('id')||'';
  }catch{}
  if(!/^\d+$/.test(courseId||''))courseId=courseIdFromDocument(page.doc);
  if (selector) {
    for (const opt of [...selector.options]) {
      const id=String(opt.value||''), name=clean(opt.textContent);
      if (!/^\d+$/.test(id)||id==='0'||/todos|all participants/i.test(name)) continue;
      const u=new URL(classroom.url); u.searchParams.set('group',id);
      units.push({key:`${classroom.uid}::${id}`,classroomUid:classroom.uid,classroomName:classroom.name,forumId:classroom.forumId,courseId,id,name:name||`Grupo ${id}`,single:false,url:u.href});
    }
  }
  if (!units.length) units.push({key:`${classroom.uid}::single`,classroomUid:classroom.uid,classroomName:classroom.name,forumId:classroom.forumId,courseId,id:`single-${classroom.forumId}`,name:'Grupo único',single:true,url:classroom.url});
  return units;
}

async function allUnits(classrooms,onStatus=()=>{}) {
  const units=[], errors=[];
  for (let i=0;i<classrooms.length;i++) {
    try { onStatus(`Leyendo ${classrooms[i].name} (${i+1}/${classrooms.length})...`); units.push(...await classroomUnits(classrooms[i])); }
    catch(error){ errors.push({classroom:classrooms[i],error}); }
  }
  return {units,errors};
}

/* ========================= Tutor identity ========================= */

function tutorIdentity() {
  const cfg=PAGE.M?.cfg||window.M?.cfg||{};
  let name='';

  const cleanProfileName=value=>{
    let text=clean(value||'');
    if(!text)return '';
    text=text
      .replace(/^(?:men[uú]\s+de\s+usuario|user\s+menu)\s*[:\-–—]?\s*/i,'')
      .replace(/^(?:imagen\s+de|foto\s+de|avatar\s+de|picture\s+of|profile\s+picture\s+of)\s*/i,'')
      .replace(/\s*\((?:tutor(?:a)?|teacher|usuario|user)\)\s*$/i,'')
      .trim();
    if(!text||/^(?:tutor(?:\s*\(a\))?|teacher|usuario|user|perfil|profile)$/i.test(text))return '';
    return text;
  };

  const configNames=[
    cfg.fullname,
    cfg.userfullname,
    cfg.username_display,
    cfg.displayname
  ];
  for(const value of configNames){
    const candidate=cleanProfileName(value);
    if(candidate){name=candidate;break;}
  }

  if(!name){
    const selectors=[
      '[data-region="usermenu"] .usertext',
      '.usermenu .usertext',
      '[data-region="usermenu"] [data-region="user-menu-toggle"]',
      '.usermenu .userbutton',
      '.logininfo a'
    ];
    for(const selector of selectors){
      const e=document.querySelector(selector);
      if(!e)continue;
      const values=[
        e.textContent,
        e.getAttribute?.('aria-label'),
        e.getAttribute?.('title')
      ];
      for(const value of values){
        const candidate=cleanProfileName(value);
        if(candidate){name=candidate;break;}
      }
      if(name)break;
    }
  }

  if(!name){
    for(const img of document.querySelectorAll('[data-region="usermenu"] img,.usermenu img,[data-region="user-menu-toggle"] img')){
      for(const value of [img.getAttribute('alt'),img.getAttribute('title')]){
        const candidate=cleanProfileName(value);
        if(candidate){name=candidate;break;}
      }
      if(name)break;
    }
  }

  let id=String(cfg.userid||''),profile='';
  for (const a of document.querySelectorAll('[data-region="usermenu"] a[href*="/user/"],.usermenu a[href*="/user/"],.logininfo a[href*="/user/"]')) {
    const x=userId(a.getAttribute('href')); if (x){ id=x; profile=absoluteUrl(a.getAttribute('href')); break; }
  }
  return {name,id,profile};
}

function isTutor(author,tutor) {
  if (author.userId && tutor.id) return author.userId===tutor.id;
  const a=normName(author.name), t=normName(tutor.name); return !!a && !!t && a===t;
}

/* ========================= Forum parsing ========================= */

function discussionUrls(doc) {
  const m=new Map();
  for (const a of doc.querySelectorAll('a[href*="/mod/forum/discuss.php?d="]')) {
    try { const u=new URL(a.getAttribute('href'),location.origin), d=u.searchParams.get('d'); if(!d||m.has(d))continue; const c=new URL(u.origin+u.pathname); c.searchParams.set('d',d); m.set(d,c.href); } catch {}
  }
  return [...m.values()];
}

function postNodes(doc) {
  const selectors=['article[data-post-id]','[data-region="post"][data-post-id]','.forumpost[id^="p"]','.forumpost'];
  let nodes=[]; for (const s of selectors){nodes=[...doc.querySelectorAll(s)];if(nodes.length)break;}
  const seen=new Set(); return nodes.filter((p,i)=>{const id=getPostId(p,i);if(seen.has(id))return false;seen.add(id);return true;});
}

function getPostId(p,i=0) {
  const d=p.getAttribute('data-post-id'); if(d)return String(d);
  const m=(p.id||'').match(/p(\d+)/i)||(p.id||'').match(/(\d+)$/); return m?m[1]:(p.id||`post_${i}`);
}

function explicitParent(p) {
  for (const a of ['data-parent-id','data-parent','data-parent-post-id','data-parentpostid']) { const v=p.getAttribute(a); if(/^\d+$/.test(v||'')&&v!=='0')return v; }
  const links=[...p.querySelectorAll('a[href]')];
  const previous=links.find(a=>{const t=norm(a.textContent);return t.includes('mostrar mensaje anterior')||t.includes('show parent')||t==='mensaje anterior';});
  if (previous) {
    try { const u=new URL(previous.getAttribute('href'),location.origin), pa=u.searchParams.get('parent'); if(/^\d+$/.test(pa||'')&&pa!=='0')return pa; const m=u.hash.match(/#p(\d+)/i);if(m)return m[1]; } catch {}
  }
  for (const a of links) { const h=a.getAttribute('href')||''; if(!/[?&]parent=\d+/i.test(h))continue; try { const pa=new URL(h,location.origin).searchParams.get('parent');if(/^\d+$/.test(pa||'')&&pa!=='0')return pa;}catch{} }
  return '';
}

function indentLevel(p) { let n=0,e=p.parentElement; while(e&&e.tagName!=='BODY'){if(e.classList?.contains('indent'))n++;e=e.parentElement;} return n; }

function authorInfo(p) {
  const a=p.querySelector('.author a[href*="/user/"],a[href*="/user/view.php"],a[href*="/user/profile.php"]');
  if (a) { const h=a.getAttribute('href'); return {name:clean(a.textContent),profile:absoluteUrl(h),userId:userId(h)}; }
  const au=p.querySelector('.author'); return {name:clean(au?.textContent||'').replace(/,\s*(lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo).*$/i,'').trim(),profile:'',userId:''};
}

function postSubject(p) { return clean((p.querySelector('.subject')||p.querySelector('[data-region="post-subject"]'))?.textContent||''); }
function postContent(p) { for(const s of ['.post-content-container','.posting','[data-region="post-content"]','.post-content','.content']){const e=p.querySelector(s);if(e)return clean(e.innerText||e.textContent);} return ''; }

function postAttachments(p) {
  const m=new Map();
  for (const a of p.querySelectorAll('a[href*="/pluginfile.php/"]')) {
    const url=absoluteUrl(a.getAttribute('href')); if(!url||m.has(url))continue;
    let name=clean(a.textContent); if(!name){try{name=decodeURIComponent(new URL(url).pathname.split('/').pop()||'Archivo adjunto');}catch{name='Archivo adjunto';}}
    m.set(url,{name,url});
  }
  return [...m.values()];
}

function permanentLink(p,discussionUrl) {
  const a=[...p.querySelectorAll('a[href]')].find(x=>/enlace permanente|permalink/i.test(clean(x.textContent)));
  if(a){const h=absoluteUrl(a.getAttribute('href'),discussionUrl);if(h)return h;} return p.id?`${discussionUrl}#${p.id}`:discussionUrl;
}

function replyLink(p,discussionUrl) {
  const a=[...p.querySelectorAll('a[href]')].find(x=>/[?&]reply=\d+/i.test(x.getAttribute('href')||'')||['responder','reply'].some(k=>norm(x.textContent).includes(k)));
  return a?absoluteUrl(a.getAttribute('href'),discussionUrl):'';
}

function parseDiscussion(doc,unit,discussionUrl,tutor) {
  const nodes=postNodes(doc), out=[], stack=[];
  nodes.forEach((p,i)=>{
    const author=authorInfo(p), content=postContent(p); if(!author.name||!content)return;
    const id=getPostId(p,i), level=indentLevel(p), explicit=explicitParent(p), fallback=level>0&&stack[level-1]?stack[level-1].postId:'';
    let parent=explicit||fallback; if(parent===id)parent='';
    const dt=extractDate(p), attachments=postAttachments(p), role=isTutor(author,tutor)?'Tutor':'Estudiante';
    const row={classroomUid:unit.classroomUid,classroomName:unit.classroomName,forumId:unit.forumId,unitKey:unit.key,group:unit.name,groupId:unit.id,role,status:role==='Tutor'?'Intervención del tutor':'Respuesta de estudiante',author:author.name,authorId:author.userId,dateRaw:dt.raw,dateTimestamp:dt.timestamp,subject:postSubject(p),content,attachments,profile:author.profile,link:permanentLink(p,discussionUrl),replyUrl:replyLink(p,discussionUrl),discussionUrl,postId:id,parentPostId:parent,parentSource:explicit?'Moodle':(fallback?'Sangría':''),directAnswered:false,tutorInBranch:false};
    out.push(row); stack[level]=row; stack.length=level+1;
  });
  analyzeAnswers(out); return out;
}

function analyzeAnswers(posts) {
  const children=new Map();
  for(const p of posts){if(!p.parentPostId||p.parentPostId===p.postId)continue;if(!children.has(p.parentPostId))children.set(p.parentPostId,[]);children.get(p.parentPostId).push(p);}
  const tutorBelow=(id,seen=new Set())=>{if(seen.has(id))return false;seen.add(id);for(const h of children.get(id)||[]){if(h.role==='Tutor'||tutorBelow(h.postId,seen))return true;}return false;};
  for(const p of posts){if(p.role!=='Estudiante')continue;const hs=children.get(p.postId)||[];p.directAnswered=hs.some(h=>h.role==='Tutor');p.tutorInBranch=!p.directAnswered&&tutorBelow(p.postId);}
}

function findRootPost(doc) {
  const ps=postNodes(doc); if(!ps.length)return null; const ids=new Set(ps.map((p,i)=>String(getPostId(p,i))));
  return ps.find((p,i)=>{const id=String(getPostId(p,i)),pa=String(explicitParent(p)||'');return !pa||pa===id||!ids.has(pa);})||ps[0];
}

/* ========================= Attachments UI ========================= */

function attachmentAction(file) {
  const n=(file?.name||'').toLowerCase();
  if(/\.pdf$/.test(n))return ['📄','Abrir PDF'];
  if(/\.(png|jpe?g|gif|webp|svg)$/.test(n))return ['🖼️','Ver imagen'];
  if(/\.(docx?|odt|rtf)$/.test(n))return ['📘','Descargar Word'];
  if(/\.(xlsx?|xlsm|ods|csv)$/.test(n))return ['📊','Descargar Excel'];
  if(/\.(pptx?|odp)$/.test(n))return ['📽️','Descargar PowerPoint'];
  if(/\.(zip|rar|7z|tar|gz|tgz)$/.test(n))return ['📦','Descargar archivo'];
  return ['📎','Abrir archivo'];
}

function attachmentsUi(post) {
  if(!post.attachments?.length)return null;
  const d=document.createElement('details'),s=document.createElement('summary'),box=document.createElement('div');
  s.textContent=`📎 Adjuntos (${post.attachments.length})`; s.style.cssText='cursor:pointer;padding:5px 8px;border:1px solid #777;border-radius:4px;display:inline-block;font-size:12px;';
  box.style.cssText='margin-top:6px;padding:8px;border:1px solid #ccc;border-radius:6px;background:white;min-width:320px;';
  const total=post.attachments.length;
  for(let i=0;i<total;i++){
    const f=post.attachments[i];
    const row=document.createElement('div'),name=document.createElement('span'),actions=document.createElement('span'),a=document.createElement('a'),download=button('Descargar',COLOR.blue),[icon,label]=attachmentAction(f);
    row.style.cssText='display:flex;gap:8px;justify-content:space-between;align-items:center;padding:4px 0;';
    name.textContent=`${icon} ${f.name}`;name.style.cssText='min-width:0;overflow-wrap:anywhere;';
    actions.style.cssText='display:flex;gap:6px;align-items:center;flex:0 0 auto;';
    a.href=f.url;a.target='_blank';a.rel='noopener';a.textContent=label;a.style.cssText='font-size:12px;';
    download.style.cssText+='font-size:11px;padding:4px 7px;';
    download.onclick=async()=>{
      download.disabled=true;
      const previous=download.textContent;
      download.textContent='Descargando...';
      try{
        const filename=gradingRenamedAttachment(f,{
          group:post.group||'Grupo',
          userId:post.authorId||'',
          student:post.author||'Estudiante'
        },i,total);
        await downloadGradingAttachment(f,filename);
      }catch(error){
        alert('No fue posible descargar el adjunto del foro con el nombre normalizado: '+error.message);
      }finally{
        download.disabled=false;
        download.textContent=previous;
      }
    };
    actions.append(a,download);row.append(name,actions);box.appendChild(row);
  }
  d.append(s,box); return d;
}

/* ========================= Markdown + images ========================= */

function inlineMarkdown(text) {
  const src=String(text??''), rx=/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"']+)/g;
  const stylePart=t=>esc(t).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>').replace(/(^|[^*])\*([^*\n]+)\*/g,'$1<em>$2</em>');
  let out='',last=0,m;
  while((m=rx.exec(src))!==null){
    out+=stylePart(src.slice(last,m.index));
    if(m[1]){
      out+=`<a href="${esc(m[2])}" target="_blank" rel="noopener noreferrer">${stylePart(m[1])}</a>`;
    } else {
      const url=m[3].replace(/[.,;!?]+$/,'');
      const suffix=m[3].slice(url.length);
      out+=`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>${esc(suffix)}`;
    }
    last=rx.lastIndex;
  }
  return out+stylePart(src.slice(last));
}

function htmlClipboardToMarkdown(html){
  if(!html) return null;
  const dom=new DOMParser().parseFromString(html,'text/html');
  const anchors=[...dom.body.querySelectorAll('a[href]')].filter(a=>/^https?:\/\//i.test(a.href));
  if(!anchors.length) return null;
  const walk=node=>{
    if(node.nodeType===3)return node.nodeValue||'';
    if(node.nodeType!==1)return '';
    const tag=node.tagName.toLowerCase();
    if(['script','style','svg','meta','noscript'].includes(tag))return '';
    if(tag==='br')return '\n';
    const inner=[...node.childNodes].map(walk).join(''),trimmed=inner.trim();
    if(tag==='a'){
      const href=node.getAttribute('href')||'';
      let url='';
      try{const parsed=new URL(href,location.href);if(['http:','https:'].includes(parsed.protocol))url=parsed.href;}catch{}
      if(!url)return trimmed;
      const label=trimmed.replace(/[\r\n]+/g,' ').replace(/[\[\]]/g,'').trim()||url;
      return `[${label}](${url.replace(/\)/g,'%29')})`;
    }
    if(['strong','b'].includes(tag))return trimmed?`**${trimmed}**`:'';
    if(['em','i'].includes(tag))return trimmed?`*${trimmed}*`:'';
    if(tag==='li')return `- ${trimmed}\n`;
    if(/^h[1-6]$/.test(tag))return `\n${'#'.repeat(Math.min(3,Number(tag[1])))} ${trimmed}\n\n`;
    if(['p','div','section','article','blockquote'].includes(tag))return `${inner.trim()}\n\n`;
    if(['ul','ol'].includes(tag))return `${inner.trim()}\n\n`;
    return inner;
  };
  return walk(dom.body).replace(/\u00a0/g,' ').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}

function attachRichPaste(textarea){
  textarea.addEventListener('paste',event=>{
    const html=event.clipboardData?.getData('text/html')||'';
    const markdown=htmlClipboardToMarkdown(html);
    if(!markdown)return;
    event.preventDefault();
    const start=textarea.selectionStart??textarea.value.length,end=textarea.selectionEnd??start;
    textarea.value=textarea.value.slice(0,start)+markdown+textarea.value.slice(end);
    textarea.selectionStart=textarea.selectionEnd=start+markdown.length;
    textarea.dispatchEvent(new Event('input',{bubbles:true}));
  });
}

function imageToken(id){ return `[[MFTIMG:${id}]]`; }

function renderMessage(text,images=[],mode='preview') {
  const byId=new Map(images.map(x=>[x.id,x])), out=[]; let ul=false;
  const closeUl=()=>{if(ul){out.push('</ul>');ul=false;}};
  for(const raw of String(text||'').replace(/\r\n/g,'\n').split('\n')){
    const line=raw.trim(), token=line.match(/^\[\[MFTIMG:([^\]]+)\]\]$/);
    if(token){closeUl();const im=byId.get(token[1]);if(!im){out.push('<p><em>[Imagen no cargada en esta sesión]</em></p>');continue;}if(mode==='preview')out.push(`<figure style="margin:10px 0"><img src="${esc(im.objectUrl)}" alt="${esc(im.alt||im.file.name)}" style="max-width:100%;height:auto"><figcaption style="font-size:12px;color:#666">${esc(im.file.name)}</figcaption></figure>`);else out.push(`<span data-mft-image-id="${esc(im.id)}"></span>`);continue;}
    if(!line){closeUl();continue;}
    const li=line.match(/^[-*]\s+(.+)$/);if(li){if(!ul){out.push('<ul>');ul=true;}out.push(`<li>${inlineMarkdown(li[1])}</li>`);continue;}
    closeUl();const h3=line.match(/^###\s+(.+)$/),h2=line.match(/^##\s+(.+)$/),h1=line.match(/^#\s+(.+)$/);
    if(h3)out.push(`<h3>${inlineMarkdown(h3[1])}</h3>`);else if(h2)out.push(`<h2>${inlineMarkdown(h2[1])}</h2>`);else if(h1)out.push(`<h1>${inlineMarkdown(h1[1])}</h1>`);else out.push(`<p>${inlineMarkdown(line)}</p>`);
  }
  closeUl();return out.join('\n');
}

function fileToBase64(file) {
  return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||'').split(',')[1]||'');r.onerror=()=>reject(r.error||new Error('No fue posible leer la imagen.'));r.readAsDataURL(file);});
}

function createImageEditor(textarea,preview,initialImages=[],initialAttachments=[],options={}) {
  const allowImages=options.allowImages!==false;
  const allowAttachments=options.allowAttachments!==false;
  const images=[...initialImages],attachments=[...initialAttachments],root=document.createElement('div'),
    imageInput=document.createElement('input'),fileInput=document.createElement('input'),
    addImage=button('🖼 Añadir imagen',COLOR.purple),addFile=button('📎 Adjuntar archivo',COLOR.blue),
    imageList=document.createElement('div'),fileList=document.createElement('div'),actions=document.createElement('div');
  imageInput.type='file';imageInput.accept='image/png,image/jpeg,image/gif,image/webp';imageInput.multiple=true;imageInput.style.display='none';
  fileInput.type='file';fileInput.multiple=true;fileInput.style.display='none';
  root.style.cssText='margin-top:8px;padding:8px;border:1px solid #ddd;border-radius:6px;background:#fafafa;';
  actions.style.cssText='display:flex;gap:7px;flex-wrap:wrap;';
  imageList.style.cssText='margin-top:7px;display:flex;gap:7px;flex-wrap:wrap;';
  fileList.style.cssText='margin-top:7px;display:flex;gap:7px;flex-wrap:wrap;';
  if(allowImages)addImage.onclick=()=>imageInput.click();
  if(allowAttachments)addFile.onclick=()=>fileInput.click();
  const updatePreview=()=>{preview.innerHTML=renderMessage(textarea.value,images,'preview')||'<em>El mensaje está vacío.</em>';};
  function renderLists(){
    imageList.innerHTML='';fileList.innerHTML='';
    for(const im of images){
      const chip=document.createElement('div'),rm=button('×',COLOR.red);
      chip.style.cssText='display:flex;align-items:center;gap:5px;background:white;border:1px solid #ccc;border-radius:5px;padding:4px 6px;font-size:12px;';
      chip.append(document.createTextNode(`🖼 ${im.file.name}`),rm);
      rm.onclick=()=>{const idx=images.indexOf(im);if(idx>=0)images.splice(idx,1);textarea.value=textarea.value.replaceAll(imageToken(im.id),'');URL.revokeObjectURL(im.objectUrl);renderLists();updatePreview();};
      imageList.appendChild(chip);
    }
    for(const item of attachments){
      const chip=document.createElement('div'),rm=button('×',COLOR.red);
      chip.style.cssText='display:flex;align-items:center;gap:5px;background:white;border:1px solid #ccc;border-radius:5px;padding:4px 6px;font-size:12px;';
      chip.append(document.createTextNode(`📎 ${item.file.name}`),rm);
      rm.onclick=()=>{const idx=attachments.indexOf(item);if(idx>=0)attachments.splice(idx,1);renderLists();};
      fileList.appendChild(chip);
    }
  }
  imageInput.onchange=()=>{
    for(const file of [...(imageInput.files||[])]){
      if(!ALLOWED_IMAGE_TYPES.has(file.type)){alert(`Formato no admitido: ${file.name}`);continue;}
      if(file.size>MAX_IMAGE_BYTES){alert(`${file.name} supera el límite local de 8 MB.`);continue;}
      const id=`${hash(file.name+'|'+file.size+'|'+file.lastModified)}_${images.length}`,im={id,file,alt:file.name,objectUrl:URL.createObjectURL(file)};
      images.push(im);const token=`\n${imageToken(id)}\n`,start=textarea.selectionStart??textarea.value.length,end=textarea.selectionEnd??start;
      textarea.value=textarea.value.slice(0,start)+token+textarea.value.slice(end);textarea.selectionStart=textarea.selectionEnd=start+token.length;
    }
    imageInput.value='';renderLists();updatePreview();textarea.dispatchEvent(new Event('input',{bubbles:true}));
  };
  fileInput.onchange=()=>{
    for(const file of [...(fileInput.files||[])]){
      if(attachments.some(x=>x.file.name===file.name&&x.file.size===file.size&&x.file.lastModified===file.lastModified))continue;
      attachments.push({file});
    }
    fileInput.value='';renderLists();textarea.dispatchEvent(new Event('input',{bubbles:true}));
  };
  textarea.addEventListener('input',updatePreview);attachRichPaste(textarea);
  if(allowImages)actions.append(addImage,imageInput);
  if(allowAttachments)actions.append(addFile,fileInput);
  root.append(actions,imageList,fileList);renderLists();updatePreview();
  return {root,images,attachments,updatePreview,destroy:()=>images.forEach(im=>URL.revokeObjectURL(im.objectUrl))};
}

/* ========================= Native Moodle image upload ========================= */

function cloneFormData(form, win=window) {
  const source=new win.FormData(form), target=new FormData();
  for(const [k,v] of source.entries()) target.append(k,v);
  return target;
}

function messageField(form) {
  return form.querySelector('textarea[name="message[text]"]')||form.querySelector('textarea[name="message"]')||form.querySelector('textarea[name*="message"]')||form.querySelector('[name="message[text]"]');
}

function replyForm(doc) {
  const forms=[...doc.querySelectorAll('form')].filter(f=>messageField(f));
  return forms.find(f=>f.querySelector('[name="sesskey"]'))||forms[0]||null;
}

async function waitForTiny(win, form, timeout=15000) {
  const start=Date.now();
  while(Date.now()-start<timeout){
    const tinymce=win.tinymce||win.wrappedJSObject?.tinymce;
    if(tinymce?.editors?.length){const field=messageField(form);const editor=tinymce.editors.find(e=>e.targetElm===field||e.targetElm?.name===field?.name||e.id===field?.id)||tinymce.activeEditor;if(editor?.initialized!==false&&editor?.getBody())return editor;}
    await sleep(250);
  }
  return null;
}

function waitForElement(find,timeout=12000,interval=150){
  return new Promise((resolve,reject)=>{
    const start=Date.now();
    const tick=()=>{let value=null;try{value=find();}catch{}if(value)return resolve(value);if(Date.now()-start>=timeout)return reject(new Error('Moodle tardó demasiado en preparar el gestor de archivos.'));setTimeout(tick,interval);};
    tick();
  });
}

function visibleElement(elements){
  return [...elements].find(el=>{const r=el.getBoundingClientRect?.();return !r||(r.width>0&&r.height>0);})||[...elements][0]||null;
}

async function uploadOneNativeAttachment(win,doc,form,file,fieldName='attachments'){
  const hidden=form.querySelector(`[name="${fieldName}"]`);
  if(!hidden)throw new Error(`Moodle no mostró el área de ${fieldName==='attachments'?'archivos adjuntos':'archivos'}.`);
  const wrapper=hidden.closest('.form-group,.fitem,.mb-3,[data-fieldtype="filemanager"]')||hidden.parentElement;
  let manager=wrapper?.querySelector?.('[id^="filemanager-"]')||null;
  if(!manager){
    const managers=[...form.querySelectorAll('[id^="filemanager-"]')];
    manager=managers.find(x=>/adjunt|attachment/i.test(clean(x.closest('.form-group,.fitem,.mb-3')?.textContent||'')))||managers[0]||null;
  }
  if(!manager)throw new Error('No se encontró el gestor nativo de archivos adjuntos.');
  const add=manager.querySelector('.fp-btn-add a,.fp-btn-add button,.fp-btn-add');
  if(!add)throw new Error('El gestor de archivos no expone el botón Añadir.');
  add.click();
  const picker=await waitForElement(()=>visibleElement(doc.querySelectorAll('.file-picker,.moodle-dialogue')));
  let uploadRepo=[...picker.querySelectorAll('.fp-repo')].find(node=>/subir un archivo|upload a file/i.test(clean(node.querySelector('.fp-repo-name')?.textContent||node.textContent||'')));
  if(!uploadRepo){
    uploadRepo=[...doc.querySelectorAll('.fp-repo')].find(node=>/subir un archivo|upload a file/i.test(clean(node.querySelector('.fp-repo-name')?.textContent||node.textContent||'')));
  }
  if(!uploadRepo)throw new Error('No se encontró el repositorio “Subir un archivo” de Moodle.');
  uploadRepo.click();
  const fileInput=await waitForElement(()=>visibleElement(doc.querySelectorAll('.file-picker .fp-file input[type="file"],.moodle-dialogue .fp-file input[type="file"]')));
  let dt;
  try{dt=new win.DataTransfer();}catch{dt=new DataTransfer();}
  dt.items.add(file);fileInput.files=dt.files;fileInput.dispatchEvent(new win.Event('change',{bubbles:true}));
  const pickerRoot=fileInput.closest('.file-picker,.moodle-dialogue')||doc;
  const saveAs=pickerRoot.querySelector('.fp-saveas input');if(saveAs)saveAs.value=file.name;
  const uploadButton=pickerRoot.querySelector('.fp-upload-btn');
  if(!uploadButton)throw new Error('No se encontró el botón de carga del archivo.');
  uploadButton.click();
  await waitForElement(()=>clean(manager.textContent||'').includes(file.name),20000,250);
}

async function uploadNativeAttachments(win,doc,form,attachments=[],fieldName='attachments'){
  for(const item of attachments||[])await uploadOneNativeAttachment(win,doc,form,item.file||item,fieldName);
}

async function postUsingNativeEditor(url, html, images=[], attachments=[]) {
  if(!images.length&&!attachments.length) return postSimple(url,html);
  return new Promise((resolve,reject)=>{
    const frame=document.createElement('iframe'); frame.dataset.mftUploader='1'; frame.name='mft_image_frame_'+Date.now(); frame.style.cssText='position:fixed;left:-10000px;top:-10000px;width:1200px;height:900px;border:0;opacity:.01;pointer-events:none;';
    let finished=false; const cleanup=()=>{if(!finished){finished=true;frame.remove();}};
    const timer=setTimeout(()=>{cleanup();reject(new Error('Moodle tardó demasiado en inicializar el editor o cargar los archivos. No se publicó el mensaje.'));},120000);
    frame.onload=async()=>{
      if(finished||!frame.src||!frame.src.includes('/mod/forum/post.php'))return;
      try{
        const win=PAGE.frames?.[frame.name]||frame.contentWindow, doc=frame.contentDocument, form=replyForm(doc);
        if(!form)throw new Error('No se encontró el formulario de respuesta de Moodle. No se publicó el mensaje.');
        const messageInput=messageField(form);
        if(!messageInput?.name)throw new Error('No se encontró el campo del mensaje. No se publicó el mensaje.');

        if(images.length){
          const editor=await waitForTiny(win,form);
          if(!editor)throw new Error('No se detectó un editor compatible para insertar la imagen dentro del mensaje. No se publicó nada.');
          editor.setContent(html);

          const body=editor.getBody(),cache=editor.editorUpload?.blobCache;
          if(!cache)throw new Error('El editor de Moodle no expone el cargador necesario para insertar la imagen en línea. No se publicó nada.');

          for(let i=0;i<images.length;i++){
            const im=images[i],placeholder=body.querySelector(`[data-mft-image-id="${CSS.escape(im.id)}"]`);
            if(!placeholder)throw new Error('No se encontró la posición de la imagen '+im.file.name+' en el mensaje. No se publicó nada.');

            const base64=await fileToBase64(im.file);
            const blobInfo=cache.create(`mft_${Date.now()}_${i}`,im.file,base64);
            cache.add(blobInfo);

            const img=doc.createElement('img');
            img.src=blobInfo.blobUri();
            img.alt=im.alt||im.file.name;
            img.style.maxWidth='100%';
            img.style.height='auto';
            placeholder.replaceWith(img);
          }

          await finalizeTinyImageUploads(editor,messageInput,images,'mensaje del foro');
        }else{
          messageInput.value=html;
        }

        if(attachments.length)await uploadNativeAttachments(win,doc,form,attachments,'attachments');

        if(!messageInput.value)throw new Error('El editor no transfirió el contenido al formulario. No se publicó nada.');
        const action=form.getAttribute('action')?absoluteUrl(form.getAttribute('action'),frame.src):frame.src;
        const data=cloneFormData(form,win);
        const submit=[...form.querySelectorAll('input[type="submit"][name],button[type="submit"][name]')].find(b=>!/cancel|cancelar/i.test(clean(b.value||b.textContent)));
        if(submit?.name)data.set(submit.name,submit.value||clean(submit.textContent)||'Enviar');

        const response=await fetch(action,{method:'POST',credentials:'same-origin',body:data,redirect:'follow'});
        const text=await response.text();
        if(!response.ok)throw new Error(`Moodle devolvió HTTP ${response.status}. No se pudo confirmar la publicación.`);
        const resultDoc=docFromHtml(text);
        if(replyForm(resultDoc)&&/post\.php/i.test(response.url))throw new Error('Moodle regresó al formulario después del envío; la publicación no pudo confirmarse.');

        clearTimeout(timer);cleanup();resolve({ok:true,url:response.url});
      }catch(error){
        clearTimeout(timer);cleanup();reject(error);
      }
    };
    document.body.appendChild(frame);frame.src=url;
  });
}
async function postSimple(url,html) {
  const page=await fetchPage(url), form=replyForm(page.doc); if(!form)throw new Error('No se encontró el formulario de respuesta.');
  const data=new FormData(form), field=messageField(form); if(!field?.name)throw new Error('No se encontró el campo del mensaje.'); data.set(field.name,html);
  const format=form.querySelector('[name="message[format]"]')||form.querySelector('[name="messageformat"]');if(format)data.set(format.name,'1');
  const submit=[...form.querySelectorAll('input[type="submit"][name],button[type="submit"][name]')].find(b=>!/cancel|cancelar/i.test(clean(b.value||b.textContent)));if(submit?.name)data.set(submit.name,submit.value||clean(submit.textContent)||'Enviar');
  const action=form.getAttribute('action')?absoluteUrl(form.getAttribute('action'),page.finalUrl):page.finalUrl, res=await fetchPage(action,{method:'POST',body:data,redirect:'follow'});
  if(replyForm(res.doc)&&/post\.php/i.test(res.finalUrl))throw new Error('Moodle regresó al formulario; la publicación no pudo confirmarse.'); return {ok:true,url:res.finalUrl};
}

function postIdFromRedirect(url){
  try{
    const u=new URL(url,location.href),m=u.hash.match(/^#p(\d+)/i);
    if(m)return m[1];
    return u.searchParams.get('postid')||u.searchParams.get('post')||'';
  }catch{return '';}
}

function signatureWindows(html){
  const source=new DOMParser().parseFromString(`<div>${html}</div>`,'text/html').body.textContent||'';
  const words=norm(source).replace(/https?:\/\/\S+/g,' ').replace(/[^a-z0-9]+/g,' ').split(' ').filter(Boolean);
  if(!words.length)return [];
  const size=Math.min(7,Math.max(3,Math.floor(words.length/3)));
  const starts=[0,Math.max(0,Math.floor((words.length-size)/2)),Math.max(0,words.length-size)];
  return [...new Set(starts.map(i=>words.slice(i,i+size).join(' ')))].filter(Boolean);
}

function publishedTextMatch(post,html,mode='strict'){
  const expected=signatureWindows(html);
  if(!expected.length)return true;
  const actual=norm(postContent(post)).replace(/https?:\/\/\S+/g,' ').replace(/[^a-z0-9]+/g,' ').replace(/\s+/g,' ').trim();
  if(!actual)return false;
  const score=expected.filter(part=>` ${actual} `.includes(` ${part} `)).length;
  return score >= (mode==='strict'&&expected.length>1?2:1);
}

function postAttachmentMatch(post,attachments){
  if(!attachments?.length)return true;
  const names=new Set(postAttachments(post).map(x=>clean(x.name).toLowerCase()));
  return attachments.every(item=>names.has(clean((item.file||item).name).toLowerCase()));
}

function postImageMatch(post,images,mode='strict'){
  if(!images?.length)return true;
  const markup=post.innerHTML.toLowerCase(),elements=[...post.querySelectorAll('img')];
  return images.every(im=>{
    const name=im.file.name.toLowerCase();
    return markup.includes(name)||elements.some(e=>{
      let decoded='';try{decoded=decodeURIComponent(e.getAttribute('src')||'').toLowerCase();}catch{}
      return (e.getAttribute('alt')||'').toLowerCase()===name||decoded.includes(encodeURIComponent(name).toLowerCase())||decoded.includes(name);
    });
  })||(mode==='new'&&elements.length>=images.length);
}

function postedByTutor(post,tutor,expectedPostId=''){
  if(isTutor(authorInfo(post),tutor))return true;
  return !!expectedPostId&&String(getPostId(post))===String(expectedPostId);
}

async function verifyDirect(discussionUrl,tutor,parentId,html,images,attachments=[],priorIds=new Set(),submission=null){
  const expectedId=postIdFromRedirect(submission?.url);
  for(let attempt=0;attempt<6;attempt++){
    await sleep(attempt?1250:650);
    const page=await fetchPage(discussionUrl),nodes=postNodes(page.doc);
    for(let i=0;i<nodes.length;i++){
      const node=nodes[i],id=String(getPostId(node,i));
      if(String(explicitParent(node))!==String(parentId))continue;
      if(priorIds.has(id))continue;
      if(expectedId&&id!==String(expectedId))continue;
      if(!postedByTutor(node,tutor,expectedId))continue;
      if(!publishedTextMatch(node,html,expectedId?'new':'strict'))continue;
      if(!postImageMatch(node,images,'new')||!postAttachmentMatch(node,attachments))continue;
      const a=authorInfo(node),dt=extractDate(node);
      return {ok:true,post:{role:'Tutor',author:a.name||tutor.name,authorId:a.userId,dateRaw:dt.raw,dateTimestamp:dt.timestamp,subject:postSubject(node),content:postContent(node),attachments:postAttachments(node),profile:a.profile,link:permanentLink(node,discussionUrl),replyUrl:replyLink(node,discussionUrl),discussionUrl,postId:id,parentPostId:String(parentId),parentSource:'Moodle',directAnswered:false,tutorInBranch:false}};
    }
  }
  return {ok:false};
}

async function sendDirect(post,tutor,text,images,attachments=[]){
  const html=renderMessage(text,images,'publish').trim();
  if(!html)throw new Error('La respuesta está vacía.');
  const baseline=new Set(postNodes((await fetchPage(post.discussionUrl)).doc).map((p,i)=>String(getPostId(p,i))));
  const result=await postUsingNativeEditor(post.replyUrl,html,images,attachments);
  const verified=await verifyDirect(post.discussionUrl,tutor,post.postId,html,images,attachments,baseline,result);
  if(!verified.ok)throw new Error('Moodle recibió el envío, pero no se identificó con certeza la nueva respuesta directa. Revise Moodle antes de reintentar para evitar duplicados.');
  return verified.post;
}

/* ========================= Moodle internal mail sending ========================= */

function internalMailRoleOptions(doc){
  const select=doc.querySelector('#local_mail_recipients_roles,select[name="local_mail_recipients_roles"]');
  if(!select)return [];
  return [...select.options].map(o=>({id:String(o.value||''),name:clean(o.textContent)})).filter(x=>/^\d+$/.test(x.id)&&x.name);
}

function studentRoleIdFromCompose(doc){
  const options=internalMailRoleOptions(doc);
  const option=options.find(o=>/estudiante|student|aprendiz|learner|alumno/i.test(o.name));
  return option?Number(option.id):0;
}

function mailCampaign(text,subject,images=[],attachments=[]){
  const key=`${K.mailCampaignPrefix}${location.origin}_${hash(clean(subject)+'||'+clean(text)+'||'+assetSignature(images,attachments))}`;
  let record;
  try{record=JSON.parse(userGet(key)||'{"sent":{},"uncertain":{}}');}catch{record={sent:{},uncertain:{}};}
  record.sent=record.sent||{};record.uncertain=record.uncertain||{};
  return {key,record};
}

function mailTargetKey(target){return `course_${target.courseId}`;}

function internalMailDraftUrl(messageId){
  return mailEndpoint('view.php',{t:'drafts',m:messageId});
}

function internalMailClickableCandidates(doc){
  const nodes=[...doc.querySelectorAll('a,button,input[type="button"],input[type="submit"],[role="button"],[data-action]')],out=[];
  for(const el of nodes){
    const text=clean([
      el.textContent,
      el.value,
      el.getAttribute?.('title'),
      el.getAttribute?.('aria-label'),
      el.getAttribute?.('data-action'),
      el.id,
      el.className
    ].filter(Boolean).join(' '));
    if(!text)continue;
    if(/eliminar|borrar|descartar|delete|discard|trash|enviar|send/i.test(text))continue;
    let score=0;
    if(/nuevo mensaje|nuevo correo|redactar|compose|new message|write message/i.test(text))score+=500;
    if(/nuevo|nueva|redact|compose|write|crear/i.test(text))score+=220;
    if(/mensaje|correo|mail|message/i.test(text))score+=80;
    if(el.matches('button,[role="button"],input[type="button"],input[type="submit"]'))score+=30;
    if(score)out.push({el,text,score});
  }
  return out.sort((a,b)=>b.score-a.score);
}

function parseInternalMailRecipientCandidates(html){
  const doc=docFromHtml(`<div>${html||''}</div>`),map=new Map();
  const inputs=[...doc.querySelectorAll('input[name^="bcc["],input[name^="to["],input[name^="cc["]')];
  for(const input of inputs){
    const match=String(input.getAttribute('name')||'').match(/\[(\d+)\]/);
    const id=match?.[1]||'';
    if(!/^\d+$/.test(id))continue;
    const row=input.closest('.mail_form_recipient')||input.parentElement?.parentElement||input.parentElement;
    const roleNode=row?.querySelector?.('[data-role-recipient]');
    const roleId=String(roleNode?.getAttribute('data-role-recipient')||'');
    const finalId=/^\d+$/.test(roleId)?roleId:id;
    const name=clean(
      row?.querySelector?.('.mail_form_recipient_name')?.textContent||
      row?.querySelector?.('.fullname')?.textContent||
      row?.textContent||''
    ).replace(/\b(?:Para|CC|CCO|To|Bcc|Cc)\b/gi,' ').replace(/\s+/g,' ').trim()||('Usuario '+finalId);
    map.set(finalId,{id:finalId,name});
  }
  return {doc,candidates:[...map.values()]};
}

function internalMailAssignedRecipientIds(doc){
  const ids=new Set();
  for(const input of doc.querySelectorAll('input[name^="remove["]')){
    const match=String(input.getAttribute('name')||'').match(/\[(\d+)\]/);
    if(match)ids.add(match[1]);
  }
  return ids;
}

async function verifyInternalMailRecipients(messageId,expectedIds){
  const page=await fetchPage(internalMailDraftUrl(messageId));
  const actual=internalMailAssignedRecipientIds(page.doc);
  const expected=[...new Set((expectedIds||[]).map(String))];
  const missing=expected.filter(id=>!actual.has(id));
  return {ok:!missing.length,expected:expected.length,actual:actual.size,missing};
}

async function getInternalMailRecipientCandidates(messageId,groupId,roleId=0){
  const sesskey=moodleSesskey();
  const body=new URLSearchParams({
    msgs:String(messageId),sesskey,search:'',groupid:String(groupId||0),roleid:String(roleId||0),action:'getrecipients'
  });
  const response=await fetch(mailEndpoint('ajax.php'),{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body
  });
  if(!response.ok)throw new Error(`Correo interno: HTTP ${response.status} al consultar destinatarios.`);
  const data=await response.json();
  if(data.msgerror)throw new Error(data.msgerror);
  const parsed=parseInternalMailRecipientCandidates(data.html||'');
  if(!parsed.candidates.length&&clean(data.html)&&/demasiad|too many|toomany/i.test(clean(parsed.doc.body.textContent))){
    throw new Error('El correo interno devuelve demasiados destinatarios para seleccionarlos de una vez. Use grupos del curso.');
  }
  return parsed.candidates;
}

async function setInternalMailBcc(messageId,recipientIds){
  const unique=[...new Set((recipientIds||[]).map(String).filter(id=>/^\d+$/.test(id)))];
  if(!unique.length)throw new Error('No se encontraron destinatarios válidos para el correo interno.');
  const sesskey=moodleSesskey();
  if(!sesskey)throw new Error('No se encontró la clave de sesión de Moodle al asignar destinatarios.');
  const body=new URLSearchParams({
    msgs:String(messageId),sesskey,action:'updaterecipients',
    recipients:unique.join(','),roleids:unique.map(()=>2).join(',')
  });
  const response=await fetch(mailEndpoint('ajax.php'),{
    method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},body
  });
  if(!response.ok)throw new Error(`Correo interno: HTTP ${response.status} al asignar CCO.`);
  let data;
  try{data=await response.json();}catch{throw new Error('Correo interno: Moodle devolvió una respuesta no JSON al asignar CCO.');}
  if(data.msgerror)throw new Error('Correo interno: '+data.msgerror);
  const verified=await verifyInternalMailRecipients(messageId,unique);
  if(!verified.ok){
    throw new Error(`Correo interno: Moodle solo conservó ${verified.actual} destinatario(s) de ${verified.expected}; faltan ${verified.missing.length}. No se enviará el mensaje.`);
  }
  return {...data,verified};
}

async function finalizeTinyImageUploads(editor,field,images,contextLabel='mensaje'){
  const results=await editor.uploadImages();
  if(Array.isArray(results)){
    const rejected=results.filter(x=>x&&x.status===false);
    if(rejected.length)throw new Error(`Moodle rechazó ${rejected.length} imagen(es) del ${contextLabel}.`);
  }
  editor.save();
  const body=editor.getBody();
  const pendingBlob=[...body.querySelectorAll('img[src^="blob:"],img[src^="data:"]')];
  const pendingMarkers=body.querySelectorAll('[data-mft-image-id]').length;
  if(pendingBlob.length||pendingMarkers){
    throw new Error(`La carga de imágenes del ${contextLabel} no terminó correctamente (${pendingBlob.length} imagen(es) temporal(es), ${pendingMarkers} marcador(es) pendientes).`);
  }
  if(!clean(field?.value||''))throw new Error(`El editor no transfirió el contenido del ${contextLabel} al formulario.`);
  return results;
}

/* ========================= Campaigns ========================= */

function imageSignature(images){return (images||[]).map(x=>`${x.file.name}|${x.file.size}|${x.file.lastModified}`).join('||');}
function attachmentSignature(attachments){return (attachments||[]).map(x=>{const f=x.file||x;return `${f.name}|${f.size}|${f.lastModified}`;}).join('||');}
function assetSignature(images,attachments=[]){return imageSignature(images)+'##FILES##'+attachmentSignature(attachments);}
function campaignKey(text,images,attachments=[]){return `${K.campaignPrefix}${location.origin}_${hash(text+'||'+assetSignature(images,attachments))}`;}
function campaign(text,images,attachments=[]){try{return JSON.parse(userGet(campaignKey(text,images,attachments))||'{"sent":{}}');}catch{return{sent:{}};}}
function saveCampaign(text,images,attachments,r){userSet(campaignKey(text,images,attachments),JSON.stringify(r));}
function markUncertain(text,images,attachments,unit,details={}){
  const r=campaign(text,images,attachments);r.uncertain=r.uncertain||{};
  r.uncertain[unit.key]={classroomUid:unit.classroomUid,classroomName:unit.classroomName,group:unit.name,date:Date.now(),...details};
  saveCampaign(text,images,attachments,r);
}
function uncertainty(text,images,attachments,unit){return campaign(text,images,attachments).uncertain?.[unit.key]||null;}
function clearUncertain(text,images,attachments,unit){const r=campaign(text,images,attachments);if(r.uncertain)delete r.uncertain[unit.key];saveCampaign(text,images,attachments,r);}
function markSent(text,images,attachments,unit,extra={}){
  const r=campaign(text,images,attachments);r.sent=r.sent||{};r.uncertain=r.uncertain||{};
  r.sent[unit.key]={classroomUid:unit.classroomUid,classroomName:unit.classroomName,group:unit.name,date:Date.now(),...extra};
  delete r.uncertain[unit.key];saveCampaign(text,images,attachments,r);
}
function wasSent(text,images,attachments,unit){return !!campaign(text,images,attachments).sent?.[unit.key];}
function classroomTested(text,images,attachments,uid){return Object.values(campaign(text,images,attachments).sent||{}).some(x=>x.classroomUid===uid&&x.test===true);}
function anyTested(text,images,attachments){return Object.values(campaign(text,images,attachments).sent||{}).some(x=>x.test===true);}

async function existingMassPost(doc,tutor,html,images,attachments=[]){
  for(const post of postNodes(doc)){
    if(!isTutor(authorInfo(post),tutor))continue;
    if(publishedTextMatch(post,html,'strict')&&postImageMatch(post,images,'strict')&&postAttachmentMatch(post,attachments))return true;
  }
  return false;
}

async function verifyNewMassPost(discussionUrl,tutor,html,images,attachments,oldIds,submission){
  const expectedId=postIdFromRedirect(submission?.url);
  for(let attempt=0;attempt<6;attempt++){
    await sleep(attempt?1250:650);
    const nodes=postNodes((await fetchPage(discussionUrl)).doc);
    const newlyCreated=nodes.filter((p,i)=>!oldIds.has(String(getPostId(p,i))));
    const candidates=expectedId&&!oldIds.has(String(expectedId))?nodes.filter((p,i)=>String(getPostId(p,i))===String(expectedId)):newlyCreated;
    for(let i=0;i<candidates.length;i++){
      const post=candidates[i],id=getPostId(post);
      const authorMatches=isTutor(authorInfo(post),tutor);
      if(!authorMatches&&!(expectedId&&String(id)===String(expectedId)))continue;
      const confidence=expectedId&&String(id)===String(expectedId)?'new':'strict';
      if(!publishedTextMatch(post,html,confidence)||!postImageMatch(post,images,'new')||!postAttachmentMatch(post,attachments))continue;
      return {ok:true,postId:id};
    }
  }
  return {ok:false};
}

async function sendMassToUnit(unit,tutor,text,images,attachments=[],{test=false}={}){
  if(wasSent(text,images,attachments,unit)&&!test)return {ok:true,skipped:true,reason:'registro-local'};
  const groupPage=await fetchPage(unit.url),discussions=discussionUrls(groupPage.doc);
  if(!discussions.length)throw new Error('No se encontró discusión en el destino.');
  const durl=discussions[0],dpage=await fetchPage(durl),html=renderMessage(text,images,'publish').trim();
  if(await existingMassPost(dpage.doc,tutor,html,images,attachments)){
    markSent(text,images,attachments,unit,{test,url:durl,detected:true,method:'contenido'});
    return {ok:true,skipped:true,url:durl};
  }
  if(uncertainty(text,images,attachments,unit))throw new Error('Este destino tiene una publicación con verificación pendiente. Revísela en Moodle antes de autorizar otro envío.');
  const root=findRootPost(dpage.doc);
  if(!root)throw new Error('No se encontró el mensaje raíz.');
  let reply=replyLink(root,durl);
  if(!reply){const u=new URL('post.php',durl);u.searchParams.set('reply',getPostId(root,0));reply=u.href;}
  const baseline=new Set(postNodes(dpage.doc).map((p,i)=>String(getPostId(p,i))));
  let submission;
  try{submission=await postUsingNativeEditor(reply,html,images,attachments);}
  catch(error){
    markUncertain(text,images,attachments,unit,{url:durl,reason:'Error durante la publicación: '+error.message});
    throw new Error(`No se pudo confirmar el envío. ${error.message} Revise Moodle antes de reintentar.`);
  }
  const result=await verifyNewMassPost(durl,tutor,html,images,attachments,baseline,submission);
  if(!result.ok){
    markUncertain(text,images,attachments,unit,{url:durl,postId:postIdFromRedirect(submission?.url),reason:'No se localizó el nuevo mensaje después del POST.'});
    throw new Error('La publicación fue recibida, pero no se verificó. Se bloqueó el reintento automático; revise Moodle antes de continuar.');
  }
  markSent(text,images,attachments,unit,{test,url:durl,detected:true,postId:result.postId,method:'nuevo-post'});
  return {ok:true,skipped:false,url:durl};
}


/* ========================= Master forum message ========================= */

function postContentElement(post){
  for(const selector of ['.post-content-container','.posting','[data-region="post-content"]','.post-content','.content']){
    const el=post.querySelector(selector);
    if(el)return el;
  }
  return null;
}

function masterDiscussionId(url){
  try{return new URL(url,location.href).searchParams.get('d')||'';}catch{return '';}
}

function masterPostIdFromUrl(url){
  try{
    const u=new URL(url,location.href);
    const h=u.hash.match(/^#p(\d+)/i);
    return h?h[1]:(u.searchParams.get('p')||'');
  }catch{return '';}
}

function absolutizeMasterHtml(element,baseUrl){
  const clone=element.cloneNode(true);
  for(const bad of clone.querySelectorAll('script,style,form,button,input,select,textarea,[data-region="post-actions"]'))bad.remove();
  for(const el of clone.querySelectorAll('[src]')){
    const src=absoluteUrl(el.getAttribute('src'),baseUrl);
    if(src)el.setAttribute('src',src);
  }
  for(const el of clone.querySelectorAll('a[href]')){
    const href=absoluteUrl(el.getAttribute('href'),baseUrl);
    if(href)el.setAttribute('href',href);
    el.setAttribute('target','_blank');
    el.setAttribute('rel','noopener noreferrer');
  }
  return clone.innerHTML.trim();
}

function masterInlineImages(element,baseUrl){
  const result=[];
  for(const img of element.querySelectorAll('img[src]')){
    const src=absoluteUrl(img.getAttribute('src'),baseUrl);
    if(!src)continue;
    let name=clean(img.getAttribute('alt')||img.getAttribute('title')||'');
    if(!name){
      try{name=decodeURIComponent(new URL(src).pathname.split('/').pop()||'Imagen');}
      catch{name='Imagen';}
    }
    result.push({src,name,alt:clean(img.getAttribute('alt')||name)});
  }
  return result.filter((x,i,a)=>a.findIndex(y=>y.src===x.src)===i);
}

async function validateMasterImages(images,onStatus=()=>{}){
  for(let i=0;i<images.length;i++){
    const item=images[i];
    onStatus('Verificando imagen '+(i+1)+'/'+images.length+': '+item.name);
    const response=await fetch(item.src,{credentials:'same-origin',cache:'no-store'});
    if(!response.ok)throw new Error('No se pudo acceder a la imagen “'+item.name+'” (HTTP '+response.status+').');
    const type=(response.headers.get('content-type')||'').toLowerCase();
    if(type&&!type.startsWith('image/'))throw new Error('La URL de “'+item.name+'” no devolvió una imagen.');
  }
}

async function loadMasterForumPost(url,onStatus=()=>{}){
  let parsed;
  try{parsed=new URL(clean(url),location.href);}catch{throw new Error('El enlace permanente no es válido.');}
  if(parsed.origin!==location.origin)throw new Error('El mensaje maestro debe pertenecer a esta misma instalación de Moodle.');
  if(!/\/mod\/forum\/discuss\.php$/i.test(parsed.pathname))throw new Error('Use un enlace permanente de foro: discuss.php?...#p...');
  const postId=masterPostIdFromUrl(parsed.href);
  if(!/^\d+$/.test(postId))throw new Error('El enlace debe incluir el identificador de la publicación, por ejemplo #p471453.');

  onStatus('Leyendo publicación maestra...');
  const page=await fetchPage(parsed.href);
  const post=postNodes(page.doc).find((node,i)=>String(getPostId(node,i))===String(postId));
  if(!post)throw new Error('No se encontró la publicación '+postId+' en la discusión.');

  const contentEl=postContentElement(post);
  if(!contentEl)throw new Error('No se pudo localizar el contenido HTML de la publicación maestra.');

  const html=absolutizeMasterHtml(contentEl,page.finalUrl);
  const images=masterInlineImages(contentEl,page.finalUrl);
  await validateMasterImages(images,onStatus);

  const imageUrls=new Set(images.map(x=>x.src));
  const sourceAttachments=postAttachments(post).filter(x=>!imageUrls.has(x.url));
  if(sourceAttachments.length){
    throw new Error('La publicación maestra contiene '+sourceAttachments.length+' archivo(s) adjunto(s). La replicación de adjuntos está desactivada temporalmente; use un mensaje maestro sin archivos adjuntos.');
  }
  const attachmentFiles=[];

  const discussionId=masterDiscussionId(page.finalUrl)||masterDiscussionId(parsed.href);
  const signature='MFT_MASTER|'+discussionId+'|'+postId+'|'+hash(html+'||'+sourceAttachments.map(x=>x.name+'|'+x.url).join('||'));

  return {
    sourceUrl:parsed.href,
    discussionUrl:page.finalUrl.split('#')[0],
    discussionId,
    postId:String(postId),
    author:authorInfo(post).name||'',
    subject:postSubject(post),
    html,
    images,
    sourceAttachments,
    attachmentFiles,
    signature
  };
}

function masterImageMatch(post,master){
  if(!master?.images?.length)return true;
  const imgs=[...post.querySelectorAll('img[src]')];
  return master.images.every(expected=>imgs.some(img=>{
    const src=absoluteUrl(img.getAttribute('src'),location.href);
    const alt=clean(img.getAttribute('alt')||'');
    return src===expected.src || (!!alt&&norm(alt)===norm(expected.alt||expected.name));
  }));
}

async function existingMasterPost(doc,tutor,master){
  for(const post of postNodes(doc)){
    if(!isTutor(authorInfo(post),tutor))continue;
    if(!publishedTextMatch(post,master.html,'strict'))continue;
    if(!masterImageMatch(post,master))continue;
    if(!postAttachmentMatch(post,master.attachmentFiles))continue;
    return true;
  }
  return false;
}

async function verifyNewMasterPost(discussionUrl,tutor,master,oldIds,submission){
  const expectedId=postIdFromRedirect(submission?.url);
  for(let attempt=0;attempt<6;attempt++){
    await sleep(attempt?1250:650);
    const nodes=postNodes((await fetchPage(discussionUrl)).doc);
    const candidates=expectedId&&!oldIds.has(String(expectedId))
      ? nodes.filter((p,i)=>String(getPostId(p,i))===String(expectedId))
      : nodes.filter((p,i)=>!oldIds.has(String(getPostId(p,i))));
    for(let i=0;i<candidates.length;i++){
      const post=candidates[i],id=String(getPostId(post,i));
      if(!postedByTutor(post,tutor,expectedId))continue;
      if(!publishedTextMatch(post,master.html,expectedId?'new':'strict'))continue;
      if(!masterImageMatch(post,master))continue;
      if(!postAttachmentMatch(post,master.attachmentFiles))continue;
      return {ok:true,postId:id};
    }
  }
  return {ok:false};
}

function masterCampaignArgs(master){
  return {text:master.signature,images:[],attachments:master.attachmentFiles||[]};
}

async function sendMasterToUnit(unit,tutor,master,{test=false}={}){
  const args=masterCampaignArgs(master);
  if(wasSent(args.text,args.images,args.attachments,unit)&&!test)return {ok:true,skipped:true,reason:'registro-local'};

  const groupPage=await fetchPage(unit.url),discussions=discussionUrls(groupPage.doc);
  if(!discussions.length)throw new Error('No se encontró discusión en el destino.');

  const durl=discussions[0];
  if(master.discussionId&&masterDiscussionId(durl)===String(master.discussionId)){
    return {ok:true,skipped:true,source:true,url:durl,reason:'grupo-origen'};
  }

  const dpage=await fetchPage(durl);
  if(await existingMasterPost(dpage.doc,tutor,master)){
    markSent(args.text,args.images,args.attachments,unit,{test,url:durl,detected:true,method:'mensaje-maestro'});
    return {ok:true,skipped:true,url:durl,reason:'contenido'};
  }

  if(uncertainty(args.text,args.images,args.attachments,unit)){
    throw new Error('Este destino tiene una réplica del mensaje maestro pendiente de revisión.');
  }

  const root=findRootPost(dpage.doc);
  if(!root)throw new Error('No se encontró el mensaje raíz del foro destino.');
  let reply=replyLink(root,durl);
  if(!reply){
    const u=new URL('post.php',durl);
    u.searchParams.set('reply',getPostId(root,0));
    reply=u.href;
  }

  const baseline=new Set(postNodes(dpage.doc).map((p,i)=>String(getPostId(p,i))));
  let submission;
  try{
    submission=await postUsingNativeEditor(reply,master.html,[],master.attachmentFiles||[]);
  }catch(error){
    markUncertain(args.text,args.images,args.attachments,unit,{url:durl,reason:'Error al replicar mensaje maestro: '+error.message});
    throw new Error('No se pudo replicar el mensaje maestro. '+error.message);
  }

  const verified=await verifyNewMasterPost(durl,tutor,master,baseline,submission);
  if(!verified.ok){
    markUncertain(args.text,args.images,args.attachments,unit,{
      url:durl,postId:postIdFromRedirect(submission?.url),
      reason:'La réplica se envió pero no se verificó con todo su contenido.'
    });
    throw new Error('Moodle recibió la réplica, pero no se verificaron texto, imágenes y adjuntos. Revise el destino antes de reintentar.');
  }

  markSent(args.text,args.images,args.attachments,unit,{
    test,url:durl,detected:true,postId:verified.postId,method:'mensaje-maestro'
  });
  return {ok:true,skipped:false,url:durl,postId:verified.postId};
}

/* ========================= Configuration modal ========================= */

function updatePanelMeta(){const e=document.getElementById('mft-panel-meta');if(!e)return;const a=configuredClassrooms(),n=a.filter(x=>x.active).length;e.textContent=`${n} foro(s) activo(s) de ${a.length} configurado(s).`;}

/* ========================= Entorno: aulas -> foros y actividades ========================= */

const ENV_COURSES_KEY='mft_environment_courses_v1';

function normalizeCourseUrl(input){
  let u;
  try{u=new URL(String(input||'').trim(),location.href);}catch{throw new Error('Introduzca una URL válida del aula.');}
  if(u.origin!==location.origin)throw new Error('El aula debe pertenecer a la instalación Moodle actual.');
  if(!/\/course\/view\.php$/i.test(u.pathname))throw new Error('La URL debe corresponder a course/view.php.');
  const id=u.searchParams.get('id');
  if(!/^\d+$/.test(id||''))throw new Error('La URL del aula debe incluir id=.');
  const cleanUrl=new URL(u.origin+u.pathname);cleanUrl.searchParams.set('id',id);
  return cleanUrl.href;
}

function readEnvironmentCourses(){
  try{
    const store=GM_getValue(ENV_COURSES_KEY,{})||{};
    const list=Array.isArray(store?.[location.origin])?store[location.origin]:[];
    return list.map(x=>{
      try{
        const url=normalizeCourseUrl(x.url),id=new URL(url).searchParams.get('id')||'';
        return {id,url,name:clean(x.name)||('Aula '+id),active:x.active!==false};
      }catch{return null;}
    }).filter(Boolean);
  }catch{return[];}
}

function saveEnvironmentCourses(items){
  const store=(()=>{try{return GM_getValue(ENV_COURSES_KEY,{})||{};}catch{return{};}})();
  const map=new Map();
  for(const item of items||[]){
    try{
      const url=normalizeCourseUrl(item.url),id=new URL(url).searchParams.get('id')||'';
      if(!map.has(id))map.set(id,{id,url,name:clean(item.name)||('Aula '+id),active:item.active!==false});
    }catch{}
  }
  store[location.origin]=[...map.values()];
  GM_setValue(ENV_COURSES_KEY,store);
}

async function environmentCourseFromUrl(input,nameHint=''){
  const url=normalizeCourseUrl(input),page=await fetchPage(url);
  const id=new URL(url).searchParams.get('id')||courseIdFromDocument(page.doc)||'';
  const name=clean(nameHint)||gradingCourseName(page.doc,id,page.finalUrl)||clean(page.doc.querySelector('h1')?.textContent)||('Aula '+id);
  return {id:String(id),url,name,active:true};
}

function discoverForumsFromCourse(doc,baseUrl,course){
  const seen=new Set(),items=[];
  for(const a of doc.querySelectorAll('a[href*="/mod/forum/view.php"]')){
    try{
      const u=new URL(a.getAttribute('href'),baseUrl);
      if(u.origin!==location.origin)continue;
      const id=u.searchParams.get('id');if(!/^\d+$/.test(id||''))continue;
      const cleanUrl=new URL(u.origin+u.pathname);cleanUrl.searchParams.set('id',id);
      if(seen.has(cleanUrl.href))continue;seen.add(cleanUrl.href);
      const forumName=clean(a.querySelector('.instancename')?.textContent||a.textContent)||('Foro '+id);
      items.push({url:cleanUrl.href,forumName,courseId:course.id,courseName:course.name});
    }catch{}
  }
  return items;
}

async function scanEnvironmentCourse(course,onStatus=()=>{}){
  onStatus('Escaneando '+course.name+'...');
  const page=await fetchPage(course.url);
  const resolvedName=gradingCourseName(page.doc,course.id,page.finalUrl)||course.name;
  course.name=clean(resolvedName)||course.name;

  // Las tareas suelen estar visibles directamente en course/view.php.
  const assignments=discoverAssignments(page.doc,page.finalUrl,{courseId:course.id,courseName:course.name});

  // Para foros se combinan dos fuentes:
  // 1) enlaces visibles en la página del curso;
  // 2) mod/forum/index.php?id=CURSO, que Moodle usa como inventario completo
  //    y evita perder foros cuando el tema carga secciones de forma dinámica.
  const forumMap=new Map();
  for(const item of discoverForumsFromCourse(page.doc,page.finalUrl,course))forumMap.set(item.url,item);

  try{
    onStatus('Buscando foros de '+course.name+'...');
    const base=new URL(course.url,location.href);
    const forumIndex=new URL(base.origin+base.pathname.replace(/\/course\/view\.php$/i,'/mod/forum/index.php'));
    forumIndex.searchParams.set('id',String(course.id));
    const forumPage=await fetchPage(forumIndex.href);
    for(const item of discoverForumsFromCourse(forumPage.doc,forumPage.finalUrl,course))forumMap.set(item.url,item);
  }catch(error){
    console.warn('MFT forum index discovery',course.name,error);
  }

  const forums=[...forumMap.values()];
  const currentForums=configuredClassrooms();
  for(const forum of forums){
    const existing=currentForums.find(x=>x.url===forum.url);
    const label=forum.courseName+' · '+forum.forumName;
    if(existing){
      existing.name=label;
      existing.courseId=String(course.id);
      existing.courseName=course.name;
      existing.forumName=forum.forumName;
      existing.active=false;
    }else currentForums.push({
      uid:classroomUid(forum.url),
      name:label,
      url:forum.url,
      forumId:forumId(forum.url),
      active:false,
      courseId:String(course.id),
      courseName:course.name,
      forumName:forum.forumName
    });
  }
  // Reconciliar registros de versiones anteriores que aún no tienen aula asociada.
  for(const legacy of currentForums.filter(x=>!String(x.courseId||''))){
    try{
      const legacyPage=await fetchPage(legacy.url);
      const detectedCourseId=courseIdFromDocument(legacyPage.doc)||'';
      if(String(detectedCourseId)===String(course.id)){
        legacy.courseId=String(course.id);
        legacy.courseName=course.name;
        legacy.forumName=legacy.forumName||detectForumName(legacyPage.doc)||legacy.name;
        legacy.name=course.name+' · '+legacy.forumName;
      }
    }catch(error){
      console.warn('MFT legacy forum reconciliation',legacy.url,error);
    }
  }
  saveClassrooms(currentForums);

  const currentAssignments=readGradingTargets();
  for(const item of assignments){
    const existing=currentAssignments.find(x=>x.url===item.url);
    if(existing){
      existing.name=item.name;
      existing.courseId=String(course.id);
      existing.courseName=course.name;
      existing.active=false;
    }else currentAssignments.push({...item,active:false,courseId:String(course.id),courseName:course.name});
  }
  saveGradingTargets(currentAssignments);

  return {forums:forums.length,assignments:assignments.length};
}

function showEnvironmentConfig(options={}){
  const returnToGrading=typeof options.returnToGrading==='function'?options.returnToGrading:null;
  document.getElementById('mft-environment-config')?.remove();
  const ov=document.createElement('div');ov.id='mft-environment-config';
  ov.style.cssText='position:fixed;inset:0;z-index:320000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:18px;font-family:Arial,sans-serif;';
  const box=document.createElement('div');box.style.cssText='width:min(1100px,97vw);max-height:94vh;overflow:auto;background:white;border-radius:10px;padding:18px;color:#222;';
  const title=document.createElement('h2');title.textContent='⚙ Configurar entorno';title.style.marginTop='0';
  const intro=document.createElement('p');intro.style.cssText='font-size:13px;color:#555;line-height:1.5;';
  intro.textContent='Flujo único: configure las aulas, escanee y seleccione únicamente los foros y actividades con los que trabajará. Cada nuevo escaneo deja los elementos detectados sin seleccionar.';
  const summary=document.createElement('div');summary.style.cssText='padding:8px 10px;background:#f5f7fa;border:1px solid #dde3ea;border-radius:6px;font-size:12px;margin-bottom:10px;';
  const courseList=document.createElement('div'),inventory=document.createElement('div'),status=document.createElement('div');
  status.style.cssText='font-size:12px;line-height:1.4;margin:8px 0;color:#555;';
  const manual=document.createElement('div');manual.style.cssText='display:flex;gap:7px;flex-wrap:wrap;align-items:center;margin:10px 0;';
  const url=document.createElement('input');url.type='url';url.placeholder='URL del aula: .../course/view.php?id=123';url.style.cssText='flex:1 1 440px;min-width:260px;padding:7px;';
  const add=button('+ Añadir aula',COLOR.green),current=button('+ Aula actual',COLOR.blue),scan=button('🔎 Escanear aulas activas',COLOR.purple),forumsBtn=button('💬 Abrir Foros',COLOR.orange),gradingBtn=button('📝 Abrir Calificaciones',COLOR.purple),close=button('Cerrar',COLOR.gray);
  manual.append(url,add,current);

  function setForum(uid,checked){const arr=configuredClassrooms(),x=arr.find(v=>v.uid===uid);if(x){x.active=checked;saveClassrooms(arr);render();}}
  function setActivity(uid,checked){const arr=readGradingTargets(),x=arr.find(v=>v.uid===uid);if(x){x.active=checked;saveGradingTargets(arr);render();}}
  function render(){
    const courses=readEnvironmentCourses(),forums=configuredClassrooms(),activities=readGradingTargets();
    summary.innerHTML='<strong>'+courses.filter(x=>x.active).length+'</strong> aula(s) activa(s) · <strong>'+forums.filter(x=>x.active).length+'</strong> foro(s) seleccionado(s) · <strong>'+activities.filter(x=>x.active).length+'</strong> actividad(es) seleccionada(s).';
    courseList.innerHTML='<h3 style="margin-bottom:6px">1. Aulas configuradas</h3>';
    if(!courses.length){const n=document.createElement('p');n.textContent='Todavía no hay aulas configuradas.';n.style.color='#666';courseList.appendChild(n);}
    for(const course of courses){
      const row=document.createElement('div');row.style.cssText='display:grid;grid-template-columns:auto 1fr auto auto;gap:7px;align-items:center;padding:8px 0;border-bottom:1px solid #eee;';
      const ck=document.createElement('input');ck.type='checkbox';ck.checked=course.active;
      const info=document.createElement('div'),name=document.createElement('strong'),meta=document.createElement('div');
      name.textContent=course.name;meta.textContent='ID '+course.id+' · '+course.url;meta.style.cssText='font-size:11px;color:#666;overflow-wrap:anywhere;margin-top:2px;';info.append(name,meta);
      const open=button('Abrir',COLOR.blue),del=button('Quitar',COLOR.red);
      ck.onchange=()=>{const arr=readEnvironmentCourses(),x=arr.find(v=>v.id===course.id);if(x){x.active=ck.checked;saveEnvironmentCourses(arr);render();}};
      open.onclick=()=>window.open(course.url,'_blank','noopener');
      del.onclick=()=>{saveEnvironmentCourses(readEnvironmentCourses().filter(x=>x.id!==course.id));render();};
      row.append(ck,info,open,del);courseList.appendChild(row);
    }
    inventory.innerHTML='<h3 style="margin:14px 0 8px">2. Elementos detectados por aula</h3>';
    for(const course of courses){
      const fs=forums.filter(x=>String(x.courseId||'')===String(course.id));
      const as=activities.filter(x=>String(x.courseId||'')===String(course.id));
      const card=document.createElement('div');card.style.cssText='border:1px solid #d9e0e8;border-radius:8px;margin:10px 0;background:#fbfcfe;overflow:hidden;';
      const head=document.createElement('div');head.style.cssText='padding:9px 11px;background:#eef3f8;font-weight:700;color:#003057;';head.textContent=course.name+' · Aula ID '+course.id;
      const body=document.createElement('div');body.style.cssText='padding:9px 11px;';
      const fh=document.createElement('div');fh.innerHTML='<strong>Foros</strong> <span style="color:#666">('+fs.length+')</span>';body.appendChild(fh);
      if(!fs.length){const n=document.createElement('div');n.textContent='Sin foros detectados.';n.style.cssText='font-size:12px;color:#777;margin:6px 0;';body.appendChild(n);}
      for(const item of fs){const row=document.createElement('label');row.style.cssText='display:flex;gap:7px;padding:5px 0;font-size:12px;cursor:pointer;';const ck=document.createElement('input');ck.type='checkbox';ck.checked=item.active===true;ck.onchange=()=>setForum(item.uid,ck.checked);const t=document.createElement('span');t.textContent=item.forumName||item.name;row.append(ck,t);body.appendChild(row);}
      const ah=document.createElement('div');ah.innerHTML='<strong>Actividades de calificación</strong> <span style="color:#666">('+as.length+')</span>';ah.style.cssText='margin:10px 0 5px;border-top:1px solid #e3e7ec;padding-top:9px;';body.appendChild(ah);
      if(!as.length){const n=document.createElement('div');n.textContent='Sin tareas detectadas.';n.style.cssText='font-size:12px;color:#777;';body.appendChild(n);}
      for(const item of as){const row=document.createElement('label');row.style.cssText='display:flex;gap:7px;padding:5px 0;font-size:12px;cursor:pointer;';const ck=document.createElement('input');ck.type='checkbox';ck.checked=item.active===true;ck.onchange=()=>setActivity(item.uid,ck.checked);const t=document.createElement('span');t.textContent=item.name;row.append(ck,t);body.appendChild(row);}
      card.append(head,body);inventory.appendChild(card);
    }
  }
  add.onclick=async()=>{const raw=clean(url.value);if(!raw)return;add.disabled=true;try{const item=await environmentCourseFromUrl(raw),arr=readEnvironmentCourses(),x=arr.find(v=>v.id===item.id);if(x)Object.assign(x,item,{active:true});else arr.push(item);saveEnvironmentCourses(arr);url.value='';status.style.color=COLOR.green;status.textContent='✓ Aula añadida: '+item.name;render();}catch(e){status.style.color=COLOR.red;status.textContent='✗ '+e.message;}finally{add.disabled=false;}};
  current.onclick=async()=>{let courseUrl='';try{if(/\/course\/view\.php$/i.test(location.pathname))courseUrl=normalizeCourseUrl(location.href);else{const link=gradingCourseLink(document,location.href);if(link?.url)courseUrl=normalizeCourseUrl(link.url);}}catch{}if(!courseUrl){status.style.color=COLOR.red;status.textContent='No se pudo identificar el aula actual.';return;}current.disabled=true;try{const item=await environmentCourseFromUrl(courseUrl),arr=readEnvironmentCourses(),x=arr.find(v=>v.id===item.id);if(x)Object.assign(x,item,{active:true});else arr.push(item);saveEnvironmentCourses(arr);status.style.color=COLOR.green;status.textContent='✓ Aula actual añadida: '+item.name;render();}catch(e){status.style.color=COLOR.red;status.textContent='✗ '+e.message;}finally{current.disabled=false;}};
  scan.onclick=async()=>{const courses=readEnvironmentCourses().filter(x=>x.active);if(!courses.length){status.style.color=COLOR.orange;status.textContent='Active al menos un aula antes de escanear.';return;}scan.disabled=true;let nf=0,na=0;try{for(let i=0;i<courses.length;i++){status.textContent='Escaneando '+(i+1)+'/'+courses.length+' · '+courses[i].name+'...';const r=await scanEnvironmentCourse(courses[i],t=>status.textContent=t);nf+=r.forums;na+=r.assignments;await sleep(REQUEST_PAUSE);}saveEnvironmentCourses(courses);status.style.color=COLOR.green;status.textContent='✓ Escaneo finalizado: '+nf+' foro(s) y '+na+' actividad(es). Todos quedaron desmarcados.';render();}catch(e){status.style.color=COLOR.red;status.textContent='✗ '+e.message;}finally{scan.disabled=false;}};
  const finishEnvironment=()=>{ov.remove();if(returnToGrading)returnToGrading();};
  forumsBtn.onclick=()=>{ov.remove();showClassroomConfig();};
  gradingBtn.onclick=()=>{if(returnToGrading)finishEnvironment();else{ov.remove();showGradingShortcuts();}};
  close.onclick=finishEnvironment;
  if(returnToGrading){forumsBtn.style.display='none';gradingBtn.textContent='Volver a seleccionar actividades';}
  const actions=document.createElement('div');actions.style.cssText='display:flex;gap:7px;flex-wrap:wrap;margin-top:10px;';actions.append(scan,forumsBtn,gradingBtn,close);
  box.append(title,intro,summary,courseList,manual,inventory,actions,status);ov.appendChild(box);document.body.appendChild(ov);render();
}

function showClassroomConfig(){
  document.getElementById('mft-config')?.remove();
  const ov=document.createElement('div');ov.id='mft-config';ov.style.cssText='position:fixed;inset:0;z-index:250000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:18px;font-family:Arial,sans-serif;';
  const box=document.createElement('div');box.style.cssText='width:min(980px,96vw);max-height:94vh;overflow:auto;background:white;border-radius:10px;padding:18px;color:#222;';
  const h=document.createElement('h2');h.textContent='💬 Foros';h.style.marginTop='0';
  const info=document.createElement('p');info.style.cssText='font-size:13px;color:#555;';info.textContent='Los foros provienen únicamente del escaneo de aulas. Seleccione solo los que desea usar.';
  const list=document.createElement('div'),status=document.createElement('div');status.style.cssText='font-size:12px;color:#555;margin-top:8px;';
  const env=button('⚙ Configurar / escanear aulas',COLOR.green),mass=button('📢 Mensaje masivo',COLOR.orange),consolidateBtn=button('Consolidar foros seleccionados',COLOR.blue),close=button('Cerrar',COLOR.gray);
  function render(){list.innerHTML='';const courses=readEnvironmentCourses(),items=configuredClassrooms();for(const course of courses){const fs=items.filter(x=>String(x.courseId||'')===String(course.id));const card=document.createElement('div');card.style.cssText='border:1px solid #ddd;border-radius:7px;margin:9px 0;padding:10px;';const title=document.createElement('strong');title.textContent=course.name+' · Aula ID '+course.id;card.appendChild(title);if(!fs.length){const n=document.createElement('div');n.textContent='Sin foros detectados.';n.style.cssText='font-size:12px;color:#777;margin-top:6px;';card.appendChild(n);}for(const item of fs){const row=document.createElement('label');row.style.cssText='display:flex;gap:7px;padding:6px 0;font-size:12px;cursor:pointer;';const ck=document.createElement('input');ck.type='checkbox';ck.checked=item.active===true;ck.onchange=()=>{const arr=configuredClassrooms(),x=arr.find(v=>v.uid===item.uid);if(x){x.active=ck.checked;saveClassrooms(arr);render();}};const t=document.createElement('span');t.textContent=item.forumName||item.name;row.append(ck,t);card.appendChild(row);}list.appendChild(card);}status.textContent=items.filter(x=>x.active).length+' foro(s) seleccionado(s).';}
  env.onclick=()=>{ov.remove();showEnvironmentConfig();};mass.onclick=()=>{if(!activeClassrooms().length){status.style.color=COLOR.orange;status.textContent='Seleccione al menos un foro.';return;}ov.remove();massModal();};consolidateBtn.onclick=async()=>{if(!activeClassrooms().length){status.style.color=COLOR.orange;status.textContent='Seleccione al menos un foro.';return;}ov.remove();await consolidate();};close.onclick=()=>ov.remove();
  const actions=document.createElement('div');actions.style.cssText='display:flex;gap:7px;flex-wrap:wrap;margin-top:10px;';actions.append(env,mass,consolidateBtn,close);
  box.append(h,info,list,actions,status);ov.appendChild(box);document.body.appendChild(ov);render();
}

/* ========================= Participant-based mail assistant ========================= */

function participantUrlForCourse(courseId,referenceUrl=location.href){
  const id=String(courseId||'');
  if(!/^\d+$/.test(id))throw new Error('ID de aula no válido.');
  const u=new URL(referenceUrl,location.href);
  const base=u.pathname.replace(/\/(?:mod|course|local|user)\/.*$/i,'');
  u.pathname=base+'/user/index.php';
  u.search='?id='+encodeURIComponent(id);
  u.hash='';
  return u.href;
}

function readMailParticipantTargets(){
  let saved=[];
  try{saved=JSON.parse(userGet(K.mailParticipants)||'[]');}catch{}
  const map=new Map();

  for(const item of saved||[]){
    const courseId=String(item.courseId||'');
    if(!/^\d+$/.test(courseId))continue;
    const key=courseId;
    if(!map.has(key)){
      map.set(key,{
        courseId,
        name:clean(item.name)||('Aula '+courseId),
        active:item.active!==false,
        participantsUrl:clean(item.participantsUrl||''),
        forumUrl:clean(item.forumUrl||''),
        classroomUid:String(item.classroomUid||''),
        forumCount:Number(item.forumCount)||1
      });
    }
  }
  return [...map.values()];
}

function saveMailParticipantTargets(items){
  const unique=new Map();
  for(const x of items||[]){
    const courseId=String(x.courseId||'');
    if(!/^\d+$/.test(courseId))continue;
    if(!unique.has(courseId)){
      unique.set(courseId,{
        courseId,
        name:clean(x.name)||('Aula '+courseId),
        active:x.active!==false,
        participantsUrl:clean(x.participantsUrl||''),
        forumUrl:clean(x.forumUrl||''),
        classroomUid:String(x.classroomUid||''),
        forumCount:Number(x.forumCount)||1
      });
    }
  }
  userSet(K.mailParticipants,JSON.stringify([...unique.values()]));
}

async function detectMailCourseTargets(onStatus=()=>{}){
  const previous=new Map(readMailParticipantTargets().map(x=>[x.courseId,x]));
  const items=mailCenterCourses().map(course=>{
    const old=previous.get(String(course.id));
    return {courseId:String(course.id),name:course.name,active:old?old.active:false,participantsUrl:participantUrlForCourse(course.id,course.url),forumCount:0};
  });
  onStatus('Aulas activas identificadas.');
  saveMailParticipantTargets(items);
  return {items,errors:[]};
}

function showMailConfig(host=null){
  const embedded=host instanceof HTMLElement;
  if(!embedded)document.getElementById('mft-mail-config')?.remove();
  const ov=document.createElement('div');ov.id='mft-mail-config';
  ov.style.cssText='position:fixed;inset:0;z-index:275000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:18px;font-family:Arial,sans-serif;';
  const box=document.createElement('div');box.style.cssText='width:min(940px,96vw);max-height:92vh;overflow:auto;background:white;border-radius:10px;padding:18px;color:#222;';
  const title=document.createElement('h2');title.textContent='Correo masivo BCC / CCO';title.style.marginTop='0';
  const info=document.createElement('p');info.style.cssText='font-size:13px;color:#555;line-height:1.45;';
  info.textContent='El Toolkit abre el correo interno directamente en el aula seleccionada y crea el borrador mediante la interfaz normal de Moodle. Cuando aparece la ventana de redacción, agrega automáticamente a todos los estudiantes matriculados en CCO/BCC. El envío final permanece manual.';
  const top=document.createElement('div');top.style.cssText='display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px;padding-bottom:12px;border-bottom:1px solid #ddd;';
  const detect=button('Actualizar aulas',COLOR.gray);
  const launch=button('✉ Correo a todos los estudiantes (BCC)',COLOR.blue);
  launch.style.cssText+='font-weight:600;';
  top.append(launch,detect);
  const status=document.createElement('div');status.style.cssText='font-size:12px;margin:8px 0;line-height:1.4;';
  const list=document.createElement('div');

  let mailCourses=readMailParticipantTargets();
  function items(){return mailCourses;}
  function render(){
    const data=items();
    list.innerHTML='<h3 style="margin-bottom:6px">Aulas configuradas</h3>';
    if(!data.length){
      const p=document.createElement('p');p.textContent='No hay aulas activas. Use Configurar entorno.';list.appendChild(p);return;
    }
    for(const item of data){
      const row=document.createElement('div');row.style.cssText='border:1px solid #ddd;border-radius:7px;padding:9px;margin:7px 0;display:grid;grid-template-columns:auto minmax(150px,220px) 1fr auto;gap:7px;align-items:center;';
      const ck=document.createElement('input');ck.type='checkbox';ck.checked=item.active;
      const name=document.createElement('strong');name.textContent=item.name;name.style.fontSize='12px';
      const url=document.createElement('input');url.value=item.participantsUrl;url.placeholder='.../user/index.php?id=137';url.style.cssText='padding:6px;min-width:0;width:100%;box-sizing:border-box;';
      const open=button('Ver participantes',COLOR.gray);
      const meta=document.createElement('small');meta.style.cssText='grid-column:2 / -1;color:#666;overflow-wrap:anywhere;';
      meta.textContent='Aula Moodle ID '+item.courseId;
      ck.onchange=()=>{const x=mailCourses.find(v=>v.courseId===item.courseId);if(x){x.active=ck.checked;saveMailParticipantTargets(mailCourses);}};
      url.onchange=()=>{const x=mailCourses.find(v=>v.courseId===item.courseId);if(x){x.participantsUrl=clean(url.value);saveMailParticipantTargets(mailCourses);render();}};
      open.onclick=()=>{if(item.participantsUrl)window.open(item.participantsUrl,'_blank','noopener');};
      row.append(ck,name,url,open,meta);list.appendChild(row);
    }
  }

  async function refreshCourses(){
    detect.disabled=true;launch.disabled=true;status.style.color='#555';
    try{
      const result=await detectMailCourseTargets(text=>{status.textContent=text;});
      mailCourses=result.items;
      render();
      if(result.errors.length){
        status.style.color=COLOR.orange;
        status.textContent='Se identificaron '+mailCourses.length+' aula(s). '+result.errors.length+' foro(s) no pudieron leerse.';
      }else{
        status.style.color=COLOR.green;
        status.textContent='✓ '+mailCourses.length+' aula(s) identificada(s) desde Configurar entorno.';
      }
    }catch(error){
      status.style.color=COLOR.red;
      status.textContent='✗ '+error.message;
    }finally{
      detect.disabled=false;launch.disabled=false;
    }
  }
  detect.onclick=refreshCourses;

  launch.onclick=async()=>{
    let data=items().filter(x=>x.active);
    if(!data.length)return alert('Seleccione al menos un aula para correo.');
    if(data.length>1){
      status.style.color=COLOR.orange;
      status.textContent='Por ahora se prepara un aula por vez. Seleccione únicamente el aula que desea usar; después ampliaremos el flujo para combinar estudiantes de varias aulas.';
      return;
    }

    const target=data[0];
    userSet(K.pendingParticipantMail,JSON.stringify({
      courseId:String(target.courseId),
      name:target.name,
      participantsUrl:target.participantsUrl,
      started:Date.now(),
      recipientIds:[],
      loadAllStudents:true,
      stage:'open-compose'
    }));

    status.style.color=COLOR.green;
    status.textContent='Abriendo Correo en '+target.name+' para preparar el borrador...';
    const mailUrl=mailEndpoint('view.php',{t:'inbox',c:target.courseId,mftcompose:'1'});
    window.open(mailUrl,'_blank');
  };

  const close=button('Cerrar',COLOR.gray);close.onclick=()=>ov.remove();
  box.append(title,info,top,status,list);
  if(embedded){box.style.cssText='padding:10px 4px;color:#222;';host.replaceChildren(box);}else{box.appendChild(close);ov.appendChild(box);document.body.appendChild(ov);}
  render();
  refreshCourses();
}

function participantCheckboxes(doc=document){
  const selectors=[
    'input[type="checkbox"][name="userids[]"]',
    'input[type="checkbox"][name^="userids["]',
    'input[type="checkbox"][data-userid]',
    'table input[type="checkbox"][value]'
  ];
  const out=[];
  for(const selector of selectors){
    for(const el of doc.querySelectorAll(selector)){
      const id=String(el.getAttribute('data-userid')||el.value||'');
      if(!/^\d+$/.test(id)||el.disabled)continue;
      if(!out.some(x=>x.id===id))out.push({id,el});
    }
  }
  return out;
}

function findParticipantMailAction(doc=document){
  const nodes=[...doc.querySelectorAll('button,input[type="submit"],input[type="button"],a,[role="button"]')];
  for(const el of nodes){
    const text=clean([el.textContent,el.value,el.getAttribute?.('title'),el.getAttribute?.('aria-label')].filter(Boolean).join(' '));
    if(/(?:enviar|send).*(?:mail|correo)|(?:mail|correo).*(?:enviar|send)|mensaje de correo/i.test(text))return {type:'click',el,text};
  }
  for(const select of doc.querySelectorAll('select')){
    const option=[...select.options].find(o=>/(?:mail|correo)|mensaje de correo/i.test(clean(o.textContent)));
    if(option)return {type:'select',el:select,option,text:clean(option.textContent)};
  }
  return null;
}

async function assistParticipantMailPage(){
  const params=new URL(location.href).searchParams;
  if(params.get('mftmail')!=='1')return;
  const targets=participantCheckboxes(document);
  if(!targets.length){
    alert('Moodle Forum Toolkit no encontró las casillas de participantes. No se modificó la página.');
    return;
  }
  for(const x of targets){
    x.el.checked=true;
    x.el.dispatchEvent(new Event('change',{bubbles:true}));
  }
  let pending={};try{pending=JSON.parse(userGet(K.pendingParticipantMail)||'{}');}catch{}
  pending.recipientIds=targets.map(x=>x.id);
  pending.visibleSelected=targets.length;
  pending.loadAllStudents=true;
  pending.started=Date.now();
  userSet(K.pendingParticipantMail,JSON.stringify(pending));

  const action=findParticipantMailAction(document);
  if(!action){
    alert('Se seleccionaron '+targets.length+' participantes. Use ahora la acción nativa “Enviar mail / Mensaje de correo” de Moodle.');
    return;
  }
  if(action.type==='click'){
    action.el.scrollIntoView?.({block:'center'});
    action.el.click();
    return;
  }
  action.el.value=action.option.value;
  action.el.dispatchEvent(new Event('change',{bubbles:true}));
  const form=action.el.closest('form');
  const submit=form?.querySelector('button[type="submit"],input[type="submit"]');
  if(submit)submit.click();
  else alert('Se seleccionaron '+targets.length+' participantes y se eligió “'+action.text+'”. Continúe con el botón de Moodle para crear el mensaje.');
}

async function assistPendingCourseMailCompose(){
  let pending={};
  try{pending=JSON.parse(userGet(K.pendingParticipantMail)||'{}');}catch{}
  if(!pending?.courseId||pending.stage!=='open-compose')return false;

  const u=new URL(location.href);
  if(!/\/local\/mail\/view\.php$/i.test(u.pathname))return false;
  if(u.searchParams.get('t')==='drafts'&&/^\d+$/.test(u.searchParams.get('m')||''))return false;

  const requested=String(pending.courseId);
  const currentCourse=String(u.searchParams.get('c')||'');

  if(currentCourse!==requested){
    const next=mailEndpoint('view.php',{t:'inbox',c:requested,mftcompose:'1'});
    location.replace(next);
    return true;
  }

  const notice=document.createElement('div');
  notice.id='mft-mail-compose-progress';
  notice.style.cssText='position:fixed;right:14px;bottom:14px;z-index:299999;max-width:440px;padding:10px 12px;background:white;border:1px solid #bbb;border-radius:8px;box-shadow:0 3px 12px #0003;font:12px/1.45 Arial,sans-serif;';
  notice.textContent='Moodle Forum Toolkit: abriendo redacción para el aula '+requested+'...';
  document.body.appendChild(notice);

  const start=Date.now();
  while(Date.now()-start<12000){
    const candidates=internalMailClickableCandidates(document);
    const compose=candidates.find(x=>/^redactar\b/i.test(clean(x.text)))
      ||candidates.find(x=>/redactar|compose|nuevo mensaje|nuevo correo|write message/i.test(clean(x.text)));

    if(compose?.el){
      pending.stage='waiting-draft';
      pending.started=Date.now();
      userSet(K.pendingParticipantMail,JSON.stringify(pending));
      notice.textContent='Moodle Forum Toolkit: creando borrador...';
      try{
        compose.el.scrollIntoView?.({block:'center'});
        compose.el.click();
        return true;
      }catch(error){
        pending.stage='open-compose';
        userSet(K.pendingParticipantMail,JSON.stringify(pending));
      }
    }
    await sleep(300);
  }

  notice.style.color=COLOR.red;
  notice.textContent='No se encontró el botón Redactar en la ventana de correo. Puede pulsarlo manualmente; el Toolkit continuará automáticamente cuando Moodle abra el borrador.';
  return false;
}

async function enforcePendingMailBcc(){
  let pending={};try{pending=JSON.parse(userGet(K.pendingParticipantMail)||'{}');}catch{}
  if(!pending?.courseId)return;

  const u=new URL(location.href);
  if(!/\/local\/mail\/view\.php$/i.test(u.pathname)||u.searchParams.get('t')!=='drafts')return;
  const messageId=u.searchParams.get('m');
  if(!/^\d+$/.test(messageId||''))return;

  const notice=document.createElement('div');
  notice.style.cssText='position:fixed;right:14px;bottom:14px;z-index:299999;max-width:440px;padding:10px 12px;background:white;border:1px solid #bbb;border-radius:8px;box-shadow:0 3px 12px #0003;font:12px/1.45 Arial,sans-serif;';
  notice.textContent='Moodle Forum Toolkit: cargando todos los estudiantes del aula en CCO/BCC...';
  document.body.appendChild(notice);

  try{
    let roleId=studentRoleIdFromCompose(document);
    if(!roleId){
      const page=await fetchPage(location.href);
      roleId=studentRoleIdFromCompose(page.doc);
    }
    if(!roleId)throw new Error('No se pudo identificar el rol Estudiante en el borrador.');

    const candidates=await getInternalMailRecipientCandidates(messageId,'0',roleId);
    const ids=[...new Set(candidates.map(x=>String(x.id)).filter(id=>/^\d+$/.test(id)))];
    if(!ids.length)throw new Error('Moodle no devolvió estudiantes matriculados para este curso.');

    await setInternalMailBcc(messageId,ids);

    pending.recipientIds=ids;
    pending.totalStudents=ids.length;
    pending.loadedAt=Date.now();
    notice.style.color=COLOR.green;
    notice.innerHTML='<strong>✓ '+ids.length+' estudiante(s) cargados en CCO/BCC.</strong><br>Se tomó el listado completo del aula, no solo los participantes visibles. Revise destinatarios, asunto y contenido antes de enviar.';
    userRemove(K.pendingParticipantMail);
  }catch(error){
    notice.style.color=COLOR.red;
    notice.innerHTML='<strong>No se pudo completar la carga total en BCC.</strong><br>'+esc(error.message)+'<br>Revise manualmente los destinatarios antes de enviar.';
  }
}

/* ========================= Compact launcher and voluntary support ========================= */

function createDonationBanner(compact=false){
  const banner=document.createElement('div');
  banner.className='mft-donation';
  banner.textContent='Donaciones voluntarias · Llave '+DONATION_KEY;
  banner.title='Apoyo voluntario al desarrollo de Moodle Forum Toolkit';
  banner.style.cssText=(compact
    ?'position:relative;margin:0 auto;'
    :'margin:9px 0 0;')
    +'padding:7px 5px;background:#f5f8fc;color:#183f74;border:1px solid #dce4ef;border-radius:7px;'
    +'font-size:11px;font-weight:600;line-height:1.5;text-align:center;white-space:nowrap;'
    +'overflow-x:auto;overflow-y:hidden;box-sizing:border-box;width:100%;user-select:text;';
  return banner;
}

function attachCollapsiblePanel(panel,content,storageKey){
  const header=document.createElement('div');
  header.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 11px;min-height:42px;box-sizing:border-box;';
  const title=document.createElement('strong');
  title.id='mft-panel-title';
  title.textContent='Moodle Forum Toolkit v'+VERSION;
  title.style.cssText='font-size:13px;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
  const toggle=button('Ocultar ▾',COLOR.gray);
  toggle.style.cssText+='flex:0 0 auto;font-size:12px;padding:5px 7px;';
  toggle.type='button';
  toggle.setAttribute('aria-controls',content.id);
  content.style.cssText='display:block;max-height:calc(85vh - 54px);overflow-y:auto;padding:0 12px 12px;box-sizing:border-box;';
  panel.style.padding='0';
  panel.style.maxHeight='85vh';
  panel.style.overflow='hidden';
  const expandedWidth='min(390px,calc(100vw - 24px))';
  const collapsedWidth='min(238px,calc(100vw - 24px))';
  function applyCollapse(collapsed,persist=false){
    content.style.display=collapsed?'none':'block';
    panel.style.width=collapsed?collapsedWidth:expandedWidth;
    panel.setAttribute('data-mft-collapsed',collapsed?'true':'false');
    toggle.textContent=collapsed?'Mostrar ▴':'Ocultar ▾';
    toggle.setAttribute('aria-expanded',collapsed?'false':'true');
    toggle.setAttribute('aria-label',collapsed?'Desplegar Moodle Forum Toolkit':'Plegar Moodle Forum Toolkit');
    if(persist){try{GM_setValue(storageKey,collapsed);}catch(error){console.warn('MFT: no se pudo guardar el tamaño del panel.',error);}}
  }
  toggle.onclick=()=>applyCollapse(panel.getAttribute('data-mft-collapsed')!=='true',true);
  header.append(title,toggle);
  panel.append(header,content);
  let initiallyCollapsed=true;
  try{initiallyCollapsed=GM_getValue(storageKey,true)!==false;}catch(error){console.warn('MFT: no se pudo recuperar el estado del panel.',error);}
  applyCollapse(initiallyCollapsed);
}

/* ========================= Direct reply modal ========================= */

function directReplyModal(post,tutor,onSuccess=()=>{}) {
  document.getElementById('mft-direct-modal')?.remove();
  const ov=document.createElement('div');
  ov.id='mft-direct-modal';
  ov.style.cssText='position:fixed;inset:0;z-index:260000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:18px;font-family:Arial,sans-serif;';

  const box=document.createElement('div');
  box.style.cssText='width:min(900px,96vw);max-height:94vh;overflow:auto;background:white;border-radius:10px;padding:18px;color:#222;';

  const heading=document.createElement('h2');
  heading.textContent='Responder directamente';
  heading.style.marginTop='0';

  const meta=document.createElement('div');
  meta.style.cssText='font-size:13px;color:#555;margin-bottom:8px;';
  meta.textContent=[post.classroomName,post.group,post.author].filter(Boolean).join(' — ');

  const original=document.createElement('div');
  original.style.cssText='margin:10px 0 14px;padding:10px 12px;background:#f5f7fa;border:1px solid #dde3ea;border-radius:7px;line-height:1.45;';
  const originalTitle=document.createElement('div');
  originalTitle.style.cssText='font-size:12px;font-weight:700;color:#444;margin-bottom:6px;';
  originalTitle.textContent='Mensaje al que se responde';
  const originalText=document.createElement('div');
  originalText.style.cssText='white-space:pre-wrap;font-size:13px;';
  originalText.textContent=post.content||'(Sin contenido de texto)';
  original.append(originalTitle,originalText);

  const ta=document.createElement('textarea');
  const preview=document.createElement('div');
  const status=document.createElement('div');
  ta.value=`Hola ${firstTwoNames(post.author)}, ${userGet(K.quickText)||''}`.trim();
  ta.style.cssText='width:100%;min-height:170px;padding:9px;box-sizing:border-box;';
  preview.style.cssText='border:1px solid #ddd;border-radius:6px;padding:10px;margin-top:8px;min-height:80px;';
  status.style.cssText='font-size:12px;margin-top:8px;';

  box.append(heading,meta,original,ta);

  const manager=createImageEditor(ta,preview,[],[],{allowImages:false,allowAttachments:false});
  const attachmentHint=document.createElement('div');
  attachmentHint.style.cssText='font-size:11px;color:#666;margin-top:6px;line-height:1.4;';
  attachmentHint.textContent='La respuesta directa admite únicamente texto y enlaces. Para responder con imágenes o archivos, use “Abrir en Moodle” y complete la respuesta desde el editor nativo.';
  box.append(manager.root,attachmentHint,preview,status);

  const send=button('Enviar respuesta',COLOR.green);
  const open=linkButton('Abrir en Moodle',post.replyUrl);
  const cancel=button('Cancelar');

  send.onclick=async()=>{
    if(!clean(ta.value))return alert('La respuesta está vacía.');
    send.disabled=true;
    status.style.color='#555';
    status.textContent='Enviando respuesta...';
    try{
      const reply=await sendDirect(post,tutor,ta.value,[],[]);
      post.directAnswered=true;
      post.tutorInBranch=false;
      status.style.color=COLOR.green;
      status.textContent='✓ Respuesta publicada y verificada.';
      onSuccess(reply);
      setTimeout(()=>{manager.destroy();ov.remove();},900);
    }catch(e){
      status.style.color=COLOR.red;
      status.textContent='✗ '+e.message;
      send.disabled=false;
    }
  };

  cancel.onclick=()=>{manager.destroy();ov.remove();};
  box.append(send,open,cancel);
  ov.appendChild(box);
  document.body.appendChild(ov);
  manager.updatePreview();
}

/* ========================= Mass modal ========================= */

async function massModal(){
  const classrooms=activeClassrooms();
  if(!classrooms.length){showClassroomConfig();return;}
  document.getElementById('mft-mass')?.remove();

  const ov=document.createElement('div');
  ov.id='mft-mass';
  ov.style.cssText='position:fixed;inset:0;z-index:255000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:18px;font-family:Arial,sans-serif;';
  const box=document.createElement('div');
  box.style.cssText='width:min(1200px,97vw);max-height:96vh;overflow:auto;background:white;border-radius:10px;padding:18px;color:#222;';
  const loading=document.createElement('div');
  loading.textContent='Detectando aulas y grupos...';
  box.innerHTML='<h2 style="margin-top:0">📢 Mensaje masivo</h2>';
  box.appendChild(loading);
  ov.appendChild(box);
  document.body.appendChild(ov);

  const {units,errors}=await allUnits(classrooms,t=>loading.textContent=t);
  if(!units.length){loading.textContent='No se detectaron destinos.';return;}
  loading.remove();

  const tutor=tutorIdentity();
  let activeMode='compose',masterMessage=null,stopping=false;

  const instructions=document.createElement('div');
  instructions.style.cssText='font-size:12px;line-height:1.5;background:#f5f7fa;border:1px solid #dde3ea;border-radius:7px;padding:9px 11px;margin-bottom:10px;color:#444;';
  instructions.innerHTML='<strong>Redactar mensaje:</strong> permite enviar texto y enlaces directamente a los foros seleccionados. Este modo no carga imágenes ni archivos.<br><strong>Mensaje maestro:</strong> si necesita conservar formato o imágenes, publique primero el mensaje completo en uno de los foros de Moodle, copie el enlace permanente de esa publicación y péguelo aquí para replicarlo. Las imágenes incrustadas sí se conservan; los archivos adjuntos todavía no se replican automáticamente.';
  box.appendChild(instructions);

  // ---------- Tabs ----------
  const tabs=document.createElement('div');
  tabs.style.cssText='display:flex;gap:6px;margin-bottom:12px;border-bottom:1px solid #ddd;padding-bottom:8px;';
  const tabCompose=button('✍️ Redactar mensaje',COLOR.blue);
  const tabMaster=button('📋 Mensaje maestro',COLOR.gray);
  tabs.append(tabCompose,tabMaster);
  box.appendChild(tabs);

  const composePane=document.createElement('div');
  const masterPane=document.createElement('div');
  masterPane.style.display='none';

  // ---------- Compose pane ----------
  const ta=document.createElement('textarea');
  const preview=document.createElement('div');
  ta.value=userGet(K.massDraft)||DEFAULT_MASS_MESSAGE;
  ta.style.cssText='width:100%;height:300px;padding:9px;box-sizing:border-box;';
  preview.style.cssText='border:1px solid #ddd;border-radius:6px;padding:10px;max-height:300px;overflow:auto;background:white;';

  const grid=document.createElement('div');
  grid.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:12px;';
  const left=document.createElement('div'),right=document.createElement('div');
  left.append(ta);
  const manager=createImageEditor(ta,preview,[],[],{allowImages:false,allowAttachments:false});
  const composeHint=document.createElement('div');
  composeHint.style.cssText='font-size:12px;color:#666;margin-top:7px;line-height:1.4;';
  composeHint.innerHTML='<strong>Importante:</strong> Redactar mensaje solo admite texto y enlaces; no permite cargar imágenes ni archivos. Si el mensaje necesita imágenes o formato especial, publíquelo primero completo en uno de los foros de Moodle, copie el enlace permanente y utilice la pestaña <strong>“Mensaje maestro”</strong>. Los archivos adjuntos todavía no se replican automáticamente.';
  left.append(manager.root,composeHint);
  right.appendChild(preview);
  grid.append(left,right);
  composePane.appendChild(grid);

  // ---------- Master pane ----------
  const masterIntro=document.createElement('div');
  masterIntro.style.cssText='font-size:13px;color:#555;line-height:1.45;margin-bottom:8px;';
  masterIntro.textContent='Publique primero el mensaje completo en uno de los foros de Moodle y copie su enlace permanente. Péguelo aquí para replicar el formato, los enlaces y las imágenes incrustadas en los demás foros. Los archivos adjuntos todavía no se replican automáticamente.';
  const masterUrl=document.createElement('input');
  masterUrl.type='url';
  masterUrl.placeholder='.../mod/forum/discuss.php?d=35574#p471453';
  masterUrl.style.cssText='width:100%;padding:8px;box-sizing:border-box;';
  const loadMaster=button('Cargar publicación',COLOR.purple);
  const clearMaster=button('Limpiar',COLOR.gray);
  const masterLoadBar=document.createElement('div');
  masterLoadBar.style.cssText='display:flex;gap:7px;flex-wrap:wrap;margin-top:8px;';
  masterLoadBar.append(loadMaster,clearMaster);
  const masterInfo=document.createElement('div');
  masterInfo.style.cssText='margin-top:8px;font-size:12px;line-height:1.45;color:#555;';
  const masterPreview=document.createElement('div');
  masterPreview.style.cssText='display:none;margin-top:8px;border:1px solid #ddd;border-radius:6px;padding:10px;max-height:340px;overflow:auto;background:white;';
  masterPane.append(masterIntro,masterUrl,masterLoadBar,masterInfo,masterPreview);

  box.append(composePane,masterPane);

  // ---------- Shared controls ----------
  const status=document.createElement('div'),log=document.createElement('div');
  status.style.cssText='padding:8px;background:#f8f9fa;border:1px solid #ddd;border-radius:6px;margin:10px 0;';
  log.style.cssText='max-height:220px;overflow:auto;font-family:monospace;font-size:12px;white-space:pre-wrap;';

  const security=document.createElement('select');
  security.innerHTML='<option value="per-classroom">Prueba por cada aula</option><option value="one-test">Una prueba para toda la campaña</option><option value="no-test">Sin prueba previa</option>';
  security.value=userGet(K.massSecurity)||'one-test';

  const scope=document.createElement('select');
  scope.innerHTML='<option value="all">Todas las aulas activas</option>'+classrooms.map(a=>`<option value="${esc(a.uid)}">${esc(a.name)}</option>`).join('');

  const testTarget=document.createElement('select');
  for(const u of units){
    const o=document.createElement('option');
    o.value=u.key;
    o.textContent=`${u.classroomName} — ${u.name}`;
    testTarget.appendChild(o);
  }

  const test=button('Enviar prueba',COLOR.green);
  const send=button('Enviar campaña',COLOR.orange);
  const openReview=button('Abrir destino para revisar',COLOR.blue);
  const scan=button('Escanear publicaciones existentes',COLOR.blue);
  const confirmPosted=button('Confirmar publicación existente',COLOR.gray);
  const retry=button('Liberar reintento',COLOR.gray);
  const stop=button('Detener',COLOR.red);
  const close=button('Cerrar');
  stop.style.display='none';

  const controls=document.createElement('div');
  controls.style.cssText='display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:10px 0;';
  controls.append(
    document.createTextNode('Seguridad:'),security,
    document.createTextNode('Alcance:'),scope,
    document.createTextNode('Prueba:'),testTarget,test,send,openReview,scan,confirmPosted,retry,stop,close
  );
  box.append(controls,status,log);

  const selected=()=>scope.value==='all'?units:units.filter(u=>u.classroomUid===scope.value);
  const addLog=t=>{const d=document.createElement('div');d.textContent=t;log.appendChild(d);log.scrollTop=log.scrollHeight;};

  function currentArgs(){
    if(activeMode==='master'&&masterMessage)return masterCampaignArgs(masterMessage);
    return {text:ta.value,images:manager.images,attachments:manager.attachments};
  }

  function requirement(text,images,attachments,pending){
    if(!pending.length)return{ok:true,missing:[]};
    if(security.value==='no-test')return{ok:true,missing:[]};
    if(security.value==='one-test'){
      const ok=anyTested(text,images,attachments);
      return{ok,missing:ok?[]:['Se requiere una prueba verificada.']};
    }
    const ids=[...new Set(pending.map(u=>u.classroomUid))];
    const missing=ids.filter(id=>!classroomTested(text,images,attachments,id)).map(id=>classrooms.find(a=>a.uid===id)?.name||id);
    return{ok:!missing.length,missing};
  }

  function setMode(mode){
    activeMode=mode;
    composePane.style.display=mode==='compose'?'block':'none';
    masterPane.style.display=mode==='master'?'block':'none';
    tabCompose.style.background=mode==='compose'?COLOR.blue:COLOR.gray;
    tabMaster.style.background=mode==='master'?COLOR.blue:COLOR.gray;
    scan.style.display=mode==='compose'?'inline-block':'none';
    confirmPosted.style.display=mode==='compose'?'inline-block':'none';
    retry.style.display=mode==='compose'?'inline-block':'none';
    refresh();
  }

  function refresh(){
    userSet(K.massDraft,ta.value);
    userSet(K.massSecurity,security.value);

    const scopeUnits=selected();
    const args=currentArgs();

    if(activeMode==='compose'){
      const blocked=scopeUnits.filter(u=>!wasSent(args.text,args.images,args.attachments,u)&&uncertainty(args.text,args.images,args.attachments,u));
      const pending=scopeUnits.filter(u=>!wasSent(args.text,args.images,args.attachments,u)&&!uncertainty(args.text,args.images,args.attachments,u));
      const req=requirement(args.text,args.images,args.attachments,pending);

      status.innerHTML='<strong>Modo: mensaje redactado</strong>'
        +` · destinos: <strong>${scopeUnits.length}</strong> · pendientes: <strong>${pending.length}</strong> · <span style="color:${COLOR.orange}">revisión: <strong>${blocked.length}</strong></span>`
        +(!req.ok?' · <span style="color:'+COLOR.red+'">falta prueba: '+esc(req.missing.join(', '))+'</span>':' · <span style="color:'+COLOR.green+'">listo</span>');

      send.disabled=!pending.length||!req.ok;
      test.disabled=false;
    }else{
      if(!masterMessage){
        status.innerHTML='<strong>Modo: mensaje maestro</strong> · <span style="color:'+COLOR.orange+'">cargue primero una publicación de Moodle.</span>';
        send.disabled=true;test.disabled=true;
        return;
      }

      const blocked=scopeUnits.filter(u=>!wasSent(args.text,args.images,args.attachments,u)&&uncertainty(args.text,args.images,args.attachments,u));
      const pending=scopeUnits.filter(u=>!wasSent(args.text,args.images,args.attachments,u)&&!uncertainty(args.text,args.images,args.attachments,u));
      const req=requirement(args.text,args.images,args.attachments,pending);

      status.innerHTML='<strong>Modo: mensaje maestro p'+esc(masterMessage.postId)+'</strong>'
        +` · imágenes: <strong>${masterMessage.images.length}</strong>`
        +` · pendientes: <strong>${pending.length}</strong> · <span style="color:${COLOR.orange}">revisión: <strong>${blocked.length}</strong></span>`
        +(!req.ok?' · <span style="color:'+COLOR.red+'">falta prueba: '+esc(req.missing.join(', '))+'</span>':' · <span style="color:'+COLOR.green+'">listo</span>');

      send.disabled=!pending.length||!req.ok;
      test.disabled=false;
    }

    manager.updatePreview();
  }

  // ---------- Tabs ----------
  tabCompose.onclick=()=>setMode('compose');
  tabMaster.onclick=()=>setMode('master');

  // ---------- Master load ----------
  loadMaster.onclick=async()=>{
    const url=clean(masterUrl.value);
    if(!url)return alert('Pegue primero el enlace permanente de la publicación maestra.');
    loadMaster.disabled=true;send.disabled=true;test.disabled=true;
    masterInfo.style.color='#555';masterInfo.textContent='Cargando mensaje maestro...';
    masterPreview.style.display='none';masterPreview.innerHTML='';
    try{
      masterMessage=await loadMasterForumPost(url,text=>{masterInfo.textContent=text;});
      masterPreview.innerHTML=masterMessage.html;
      masterPreview.style.display='block';
      masterInfo.style.color=COLOR.green;
      masterInfo.innerHTML='<strong>✓ Publicación cargada.</strong> p'+esc(masterMessage.postId)
        +' · imágenes: <strong>'+masterMessage.images.length+'</strong>'
        +''
        +(masterMessage.subject?' · asunto: '+esc(masterMessage.subject):'')
        +'<br>El grupo de origen se omitirá automáticamente.';
      addLog('✓ Mensaje maestro cargado: p'+masterMessage.postId+' · '+masterMessage.images.length+' imagen(es).');
    }catch(error){
      masterMessage=null;
      masterInfo.style.color=COLOR.red;masterInfo.textContent='✗ '+error.message;
      addLog('✗ Mensaje maestro: '+error.message);
    }finally{
      loadMaster.disabled=false;
      refresh();
    }
  };

  clearMaster.onclick=()=>{
    masterMessage=null;
    masterUrl.value='';
    masterInfo.textContent='';
    masterPreview.innerHTML='';
    masterPreview.style.display='none';
    refresh();
  };

  // ---------- Shared test ----------
  test.onclick=async()=>{
    const unit=units.find(x=>x.key===testTarget.value);
    if(!unit)return;

    if(activeMode==='master'){
      if(!masterMessage)return alert('Cargue primero un mensaje maestro.');
      if(!confirm(`Se replicará el mensaje maestro como PRUEBA en:\n${unit.classroomName} — ${unit.name}\n\n¿Continuar?`))return;
      test.disabled=true;
      try{
        const r=await sendMasterToUnit(unit,tutor,masterMessage,{test:true});
        if(r.source)addLog('↷ El destino seleccionado es el grupo de origen; no se duplicó.');
        else addLog(r.skipped?'↷ El mensaje maestro ya existía / estaba registrado.':'✓ Prueba de mensaje maestro publicada y verificada.');
      }catch(e){
        addLog('✗ Maestro: '+e.message);
      }finally{refresh();}
      return;
    }

    if(!confirm(`Se publicará el mensaje de prueba en:\n${unit.classroomName} — ${unit.name}\n\n¿Continuar?`))return;
    test.disabled=true;
    try{
      const r=await sendMassToUnit(unit,tutor,ta.value,manager.images,manager.attachments,{test:true});
      addLog(`✓ Prueba verificada: ${unit.classroomName} — ${unit.name}${r.skipped?' (sin duplicar)':''}`);
    }catch(e){
      addLog('✗ '+e.message);
    }finally{test.disabled=false;refresh();}
  };

  // ---------- Shared campaign ----------
  send.onclick=async()=>{
    if(activeMode==='master'){
      if(!masterMessage)return alert('Cargue primero un mensaje maestro.');
      const args=masterCampaignArgs(masterMessage),scopeUnits=selected();
      const candidates=scopeUnits.filter(u=>!wasSent(args.text,args.images,args.attachments,u)&&!uncertainty(args.text,args.images,args.attachments,u));
      const req=requirement(args.text,args.images,args.attachments,candidates);
      if(!req.ok)return alert('No se cumple el nivel de seguridad: '+req.missing.join(', '));
      if(!candidates.length)return alert('No hay destinos pendientes para este mensaje maestro.');
      if(!confirm(`Se replicará el mensaje maestro en hasta ${candidates.length} destino(s).\nEl grupo de origen se omitirá automáticamente.\n\n¿Continuar?`))return;

      stopping=false;stop.style.display='inline-block';send.disabled=true;
      for(let i=0;i<candidates.length;i++){
        if(stopping)break;
        const unit=candidates[i];
        addLog(`→ Maestro: ${unit.classroomName} — ${unit.name}`);
        try{
          const r=await sendMasterToUnit(unit,tutor,masterMessage,{test:false});
          if(r.source)addLog('↷ Grupo origen omitido: '+unit.name);
          else addLog(r.skipped?'↷ Ya existía / registrado.':'✓ Réplica completa verificada.');
        }catch(e){
          addLog('✗ Maestro '+unit.name+': '+e.message);
        }
      }
      stop.style.display='none';refresh();
      return;
    }

    const text=ta.value,scopeUnits=selected(),
      targets=scopeUnits.filter(u=>!wasSent(text,manager.images,manager.attachments,u)&&!uncertainty(text,manager.images,manager.attachments,u)),
      req=requirement(text,manager.images,manager.attachments,targets);
    if(!req.ok)return alert('No se cumple el nivel de seguridad seleccionado.');
    if(!targets.length)return alert('No hay destinos pendientes.');
    if(!confirm(`Se publicará el mensaje en ${targets.length} destino(s) de foro.\n\n¿Continuar?`))return;

    stopping=false;stop.style.display='inline-block';send.disabled=true;
    for(let i=0;i<targets.length;i++){
      if(stopping)break;
      const u=targets[i];addLog(`→ Foro: ${u.classroomName} — ${u.name}`);
      try{
        const r=await sendMassToUnit(u,tutor,text,manager.images,manager.attachments,{test:false});
        addLog(r.skipped?'↷ Ya existía / registrado.':'✓ Foro publicado y verificado.');
      }catch(e){addLog('✗ Foro: '+e.message);}
    }
    stop.style.display='none';refresh();
  };

  // ---------- Compose-only secondary actions ----------
  openReview.onclick=()=>{
    const unit=units.find(u=>u.key===testTarget.value);
    if(!unit)return;
    if(activeMode==='master'){
      window.open(unit.url,'_blank','noopener');
      return;
    }
    const record=uncertainty(ta.value,manager.images,manager.attachments,unit);
    window.open(record?.url||unit.url,'_blank','noopener');
  };

  scan.onclick=function(){
    if(activeMode!=='compose')return;
    return (async()=>{
      const text=ta.value,images=manager.images,attachments=manager.attachments,html=renderMessage(text,images,'publish').trim();
      if(!html){alert('Escriba o pegue primero el mensaje cuya publicación desea buscar.');return;}
      const targets=selected().filter(u=>!wasSent(text,images,attachments,u));
      if(!targets.length){addLog('No hay destinos pendientes para revisar.');return;}
      scan.disabled=true;addLog(`Escaneo sin publicaciones: ${targets.length} destinos.`);
      let found=0,unfound=0;
      for(const unit of targets){
        try{
          const groupPage=await fetchPage(unit.url),discussions=discussionUrls(groupPage.doc);
          if(!discussions.length){unfound++;addLog(`— ${unit.classroomName} / ${unit.name}: sin discusión.`);continue;}
          const doc=(await fetchPage(discussions[0])).doc;
          if(await existingMassPost(doc,tutor,html,images,attachments)){
            markSent(text,images,attachments,unit,{url:discussions[0],detected:true,manualScan:true,test:false});
            found++;addLog(`✓ Encontrado en Moodle: ${unit.classroomName} / ${unit.name}. No se repetirá.`);
          }else{unfound++;addLog(`— Sin coincidencia segura: ${unit.classroomName} / ${unit.name}.`);}
        }catch(e){unfound++;addLog(`✗ Error al revisar ${unit.name}: ${e.message}`);}
        await sleep(REQUEST_PAUSE);
      }
      scan.disabled=false;addLog(`Escaneo finalizado: ${found} ya publicados; ${unfound} no confirmados.`);refresh();
    })();
  };

  confirmPosted.onclick=()=>{
    if(activeMode!=='compose')return;
    const unit=units.find(u=>u.key===testTarget.value),record=unit?uncertainty(ta.value,manager.images,manager.attachments,unit):null;
    if(!unit||!record){alert('Seleccione un destino marcado como pendiente de revisión.');return;}
    const url=record.url||unit.url;
    if(!confirm('Abra y revise en Moodle este destino:\n'+url+'\n\n¿CONFIRMA que el mensaje ya existe y NO debe repetirse?'))return;
    markSent(ta.value,manager.images,manager.attachments,unit,{url,manualConfirmation:true,test:false});
    addLog('✓ Publicación confirmada manualmente: '+unit.classroomName+' / '+unit.name);refresh();
  };

  retry.onclick=()=>{
    if(activeMode!=='compose')return;
    const unit=units.find(u=>u.key===testTarget.value),record=unit?uncertainty(ta.value,manager.images,manager.attachments,unit):null;
    if(!unit||!record){alert('Seleccione un destino marcado como pendiente de revisión.');return;}
    if(!confirm('Confirme que revisó Moodle y el mensaje NO está publicado.\n\n¿Autoriza un nuevo intento para '+unit.classroomName+' / '+unit.name+'?'))return;
    clearUncertain(ta.value,manager.images,manager.attachments,unit);
    addLog('↷ Destino habilitado para un nuevo intento: '+unit.classroomName+' / '+unit.name);refresh();
  };

  ta.addEventListener('input',refresh);
  security.onchange=refresh;
  scope.onchange=refresh;

  stop.onclick=()=>{stopping=true;addLog('⛔ Detención solicitada.');};
  close.onclick=()=>{manager.destroy();ov.remove();};

  if(errors.length)addLog(`Advertencia: ${errors.length} aula(s) no pudieron leerse.`);
  setMode('compose');
}
/* ========================= Conversation tree ========================= */

function conversationTree(posts) {
  const map=new Map(),parents=new Map(),roots=[];posts.forEach(p=>map.set(String(p.postId),{post:p,children:[]}));posts.forEach(p=>{const id=String(p.postId);let pa=String(p.parentPostId||'');if(pa===id||(pa&&!map.has(pa)))pa='';parents.set(id,pa);});posts.forEach(p=>{const start=String(p.postId),seen=new Set();let a=start;while(a){if(seen.has(a)){parents.set(start,'');break;}seen.add(a);a=parents.get(a)||'';}});posts.forEach(p=>{const id=String(p.postId),node=map.get(id),pa=parents.get(id);if(pa&&map.has(pa)&&pa!==id)map.get(pa).children.push(node);else roots.push(node);});return roots.length?roots:[...map.values()];
}

function answerState(post) { if(post.role!=='Estudiante')return'—';if(post.directAnswered)return'✅ Respondido directamente';if(post.tutorInBranch)return'🟡 Tutor presente en la rama';return'⚠ Sin respuesta directa'; }

/* ========================= Results UI ========================= */

function showResults(rows,groups){
  document.getElementById('mft-results')?.remove();const tutor=tutorIdentity(),ov=document.createElement('div');ov.id='mft-results';ov.style.cssText='position:fixed;inset:0;z-index:100000;background:white;overflow:auto;padding:14px;font-family:Arial,sans-serif;color:#222;';
  const bar=document.createElement('div'),summary=document.createElement('div'),controls=document.createElement('div'),listView=document.createElement('div'),convView=document.createElement('div'),mailView=document.createElement('div');bar.style.cssText='position:sticky;top:0;background:white;padding:8px 0 12px;border-bottom:1px solid #ccc;z-index:20;';summary.style.cssText='font-weight:bold;line-height:1.5;margin-bottom:7px;';controls.style.cssText='display:flex;gap:7px;flex-wrap:wrap;align-items:center;';listView.style.display='none';mailView.style.display='none';mailView.innerHTML='<p style="margin-top:16px">Correos internos: seleccione esta pestaña y pulse <strong>Actualizar</strong> para revisar manualmente el estado por aula.</p>';
  const listBtn=button('Vista lista',COLOR.gray),convBtn=button('Conversaciones',COLOR.blue),mailBtn=button('Correos'),refreshBtn=button('Actualizar',COLOR.purple),massBtn=button('📢 Mensaje masivo',COLOR.orange),configBtn=button('⚙ Foros',COLOR.gray),closeBtn=button('Cerrar');
  const classroomFilter=document.createElement('select'),ageFilter=document.createElement('select'),groupFilter=document.createElement('select'),order=document.createElement('select'),search=document.createElement('input');
  const classroomData=[...new Map(groups.map(g=>[g.classroomUid,{uid:g.classroomUid,name:g.classroomName}])).values()];classroomFilter.innerHTML='<option value="">Todas las aulas</option>'+classroomData.map(a=>`<option value="${esc(a.uid)}">${esc(a.name)}</option>`).join('');ageFilter.innerHTML='<option value="all">Todas las edades</option><option value="overdue">🔴 Más de 48 h</option><option value="priority">🟠 24–48 h</option><option value="recent">🟢 Menos de 24 h</option>';groupFilter.innerHTML='<option value="participation">Grupos con participación</option><option value="pending">Grupos con pendientes</option><option value="answered">Grupos completamente atendidos</option><option value="empty">Grupos sin participación</option><option value="all">Todos los grupos</option>';order.innerHTML='<option value="oldest">Más antiguo pendiente primero</option><option value="newest">Más reciente pendiente primero</option><option value="original">Orden original</option>';search.placeholder='Buscar estudiante o contenido...';search.style.padding='6px';
  controls.append(listBtn,convBtn,mailBtn,refreshBtn,massBtn,configBtn,classroomFilter,ageFilter,groupFilter,order,search,closeBtn);
  bar.append(summary,controls);
  const donationFooter=createDonationBanner(true);
  donationFooter.id='mft-conversation-donation';
  donationFooter.style.cssText+='position:sticky;bottom:0;z-index:15;margin-top:16px;box-shadow:0 -3px 10px rgba(0,0,0,.06);';
  donationFooter.style.display='none';
  ov.append(bar,listView,convView,mailView,donationFooter);
  document.body.appendChild(ov);
  let view='conv',mailData=null,mailLoading=false;
  const classroomSummaries=new Map(),groupSummaries=new Map();
  function updateSummary(){
    if(view==='mail'){
      if(mailLoading){summary.textContent='Consultando el correo interno por aula...';return;}
      if(!mailData){summary.textContent='Correos internos · Pulse Actualizar para consultar su estado.';return;}
      const received=mailData.flatMap(c=>c.received||[]),pending=received.filter(m=>!m.answered).length,answered=received.filter(m=>m.answered).length,unread=received.filter(m=>m.unread).length;
      summary.innerHTML=`Correo interno · <span style="color:${COLOR.red}">${pending} pendiente(s)</span> · <span style="color:${COLOR.green}">${answered} contestado(s)</span> · ${unread} no leído(s) · ${mailData.length} aula(s)`;
      return;
    }
    const base=rows.filter(r=>!classroomFilter.value||r.classroomUid===classroomFilter.value),students=base.filter(r=>r.role==='Estudiante'),pending=students.filter(r=>!r.directAnswered),over=pending.filter(p=>sla(p)?.code==='overdue').length,prio=pending.filter(p=>sla(p)?.code==='priority').length,recent=pending.filter(p=>sla(p)?.code==='recent').length;
    summary.innerHTML=`${students.length} mensajes de estudiantes · ${pending.length} pendientes · <span style="color:${COLOR.red}">🔴 >48 h: ${over}</span> · <span style="color:${COLOR.orange}">🟠 24–48 h: ${prio}</span> · <span style="color:${COLOR.green}">🟢 <24 h: ${recent}</span>`;
  }
  function ageMatch(p){if(ageFilter.value==='all')return true;return sla(p)?.code===ageFilter.value;}

  function registerDirectReply(post,reply){
    reply.classroomUid=post.classroomUid;
    reply.classroomName=post.classroomName;
    reply.forumId=post.forumId;
    reply.unitKey=post.unitKey;
    reply.group=post.group;
    reply.groupId=post.groupId;
    if(!rows.some(item=>item.discussionUrl===reply.discussionUrl&&String(item.postId)===String(reply.postId))){
      rows.push(reply);
      const d=groups.flatMap(g=>g.discussions).find(x=>x.url===post.discussionUrl);
      if(d)d.posts.push(reply);
    }
    return reply;
  }

  function inlineReplyEditor(post,onSuccess=()=>{}){
    const editor=document.createElement('div');
    editor.dataset.mftInlineReply='1';
    editor.style.cssText='margin-top:9px;padding:9px;background:#f7fbf8;border:1px solid #b9dfc5;border-radius:7px;white-space:normal;';

    const label=document.createElement('div');
    label.style.cssText='font-size:12px;font-weight:700;color:#155724;margin-bottom:6px;';
    label.textContent='Responder a '+(post.author||'este estudiante');

    const ta=document.createElement('textarea');
    ta.value=`Hola ${firstTwoNames(post.author)}, ${userGet(K.quickText)||''}`.trim();
    ta.placeholder='Escriba aquí la respuesta...';
    ta.style.cssText='width:100%;min-height:95px;padding:7px;box-sizing:border-box;resize:vertical;font:13px/1.4 Arial,sans-serif;';

    const hint=document.createElement('div');
    hint.style.cssText='font-size:11px;color:#666;margin:5px 0;line-height:1.35;';
    hint.textContent='Respuesta rápida: texto y enlaces. Para una edición más amplia conserve “Respuesta completa” o “Abrir en Moodle”.';

    const status=document.createElement('div');
    status.style.cssText='font-size:11px;color:#555;margin:5px 0;min-height:16px;';

    const actions=document.createElement('div');
    actions.style.cssText='display:flex;gap:6px;flex-wrap:wrap;align-items:center;';
    const send=button('Enviar respuesta',COLOR.green);
    const full=button('Respuesta completa',COLOR.blue);
    const open=linkButton('Abrir en Moodle',post.replyUrl,COLOR.gray);
    const cancel=button('Cancelar');

    const finish=reply=>{
      registerDirectReply(post,reply);
      post.directAnswered=true;
      post.tutorInBranch=false;
      onSuccess(reply);
      editor.remove();
    };

    send.onclick=async()=>{
      if(!clean(ta.value)){status.style.color=COLOR.red;status.textContent='La respuesta está vacía.';ta.focus();return;}
      send.disabled=true;full.disabled=true;cancel.disabled=true;
      status.style.color='#555';status.textContent='Enviando y verificando respuesta...';
      try{
        const reply=await sendDirect(post,tutor,ta.value,[],[]);
        status.style.color=COLOR.green;status.textContent='✓ Respuesta publicada y verificada.';
        finish(reply);
      }catch(error){
        status.style.color=COLOR.red;status.textContent='✗ '+error.message;
        send.disabled=false;full.disabled=false;cancel.disabled=false;
      }
    };

    full.onclick=()=>{
      directReplyModal(post,tutor,reply=>finish(reply));
    };
    cancel.onclick=()=>editor.remove();

    actions.append(send,full,open,cancel);
    editor.append(label,ta,hint,status,actions);
    setTimeout(()=>{ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length);},0);
    return editor;
  }

  function postActions(post,onSuccess,inlineTarget=null){
    const box=document.createElement('div');
    box.style.cssText='display:flex;gap:5px;flex-wrap:wrap;align-items:flex-start;';
    if(post.link)box.appendChild(linkButton('Abrir',post.link));
    const at=attachmentsUi(post);if(at)box.appendChild(at);

    if(post.role==='Estudiante'&&!post.directAnswered&&post.replyUrl){
      const quick=button('Responder aquí',COLOR.green);
      const full=button('Respuesta completa',COLOR.blue);
      const clearReplyButtons=()=>{quick.remove();full.remove();};

      quick.onclick=()=>{
        const host=inlineTarget||box;
        const existing=host.querySelector?.('[data-mft-inline-reply="1"]');
        if(existing){existing.querySelector('textarea')?.focus();return;}
        host.appendChild(inlineReplyEditor(post,reply=>{clearReplyButtons();onSuccess(reply);}));
      };
      full.onclick=()=>directReplyModal(post,tutor,reply=>{
        registerDirectReply(post,reply);
        clearReplyButtons();
        onSuccess(reply);
      });
      box.append(quick,full);
    }
    return box;
  }
  function renderList(){listView.innerHTML='';const table=document.createElement('table');table.style.cssText='width:100%;border-collapse:collapse;margin-top:12px;font-size:13px;';table.innerHTML='<thead><tr><th>Aula</th><th>Grupo</th><th>Autor</th><th>Fecha</th><th>Mensaje</th><th>Estado</th><th>48 h</th><th>Acciones</th></tr></thead><tbody></tbody>';for(const th of table.querySelectorAll('th'))th.style.cssText='border:1px solid #ccc;padding:7px;background:#f5f5f5;';const tbody=table.querySelector('tbody'),q=norm(search.value);let data=rows.filter(r=>(!classroomFilter.value||r.classroomUid===classroomFilter.value)&&(!q||norm([r.classroomName,r.group,r.author,r.content].join(' ')).includes(q)));if(ageFilter.value!=='all')data=data.filter(ageMatch).sort((a,b)=>(Number(a.dateTimestamp)||Infinity)-(Number(b.dateTimestamp)||Infinity));for(const r of data){const tr=document.createElement('tr');for(let i=0;i<8;i++){const td=document.createElement('td');td.style.cssText='border:1px solid #ddd;padding:7px;vertical-align:top;white-space:pre-wrap;';tr.appendChild(td);}const c=tr.children,age=postAge(r),s=sla(r);c[0].textContent=r.classroomName;c[1].textContent=r.group;c[2].textContent=r.author||'—';c[3].textContent=formatDate(r.dateTimestamp,r.dateRaw)+(age===null?'':`\nhace ${shortDuration(age)}`);c[4].textContent=r.content;const replyHost=document.createElement('div');c[4].appendChild(replyHost);c[5].textContent=answerState(r);c[6].textContent=s?`${s.icon} ${s.text}`:(r.directAnswered?'✅ Atendido':'—');if(s)c[6].style.color=s.color;c[7].appendChild(postActions(r,reply=>{
  const previousScroll=ov.scrollTop;
  c[5].textContent=answerState(r);
  c[6].textContent='✅ Atendido';
  c[6].style.color=COLOR.green;
  tr.style.background='#eaf7ee';
  if(reply){
    const responseRow=document.createElement('tr');
    responseRow.style.background='#e8f4fd';
    const values=[reply.classroomName,reply.group,reply.author||'Tutor',
      formatDate(reply.dateTimestamp,reply.dateRaw),reply.content,'Intervención del tutor','—'];
    for(let k=0;k<8;k++){
      const td=document.createElement('td');
      td.style.cssText='border:1px solid #ddd;padding:7px;vertical-align:top;white-space:pre-wrap;';
      if(k<7)td.textContent=values[k];
      else td.appendChild(postActions(reply,()=>{}));
      responseRow.appendChild(td);
    }
    tr.parentNode?.insertBefore(responseRow,tr.nextSibling);
  }
  updateSummary();
  ov.scrollTop=previousScroll;
},replyHost));tbody.appendChild(tr);}listView.appendChild(table);}
  function groupOldest(g){return oldestPending(g.discussions.flatMap(d=>d.posts));}
  function refreshConversationCounters(){
  // Update counters without removing a group from the currently displayed result.
  for(const {a,heading} of classroomSummaries.values()){
    const posts=a.groups.flatMap(g=>g.discussions).flatMap(d=>d.posts);
    const oldest=oldestPending(posts),state=oldest?sla(oldest):null;
    heading.textContent=`${a.name} — ${a.groups.length} grupo(s)${oldest
      ?` — ${state?.icon||''} más antiguo ${shortDuration(postAge(oldest)||0)}`:''}`;
  }
  for(const {group,heading} of groupSummaries.values()){
    const posts=group.discussions.flatMap(d=>d.posts);
    const students=posts.filter(p=>p.role==='Estudiante');
    const pending=students.filter(p=>!p.directAnswered);
    const oldest=oldestPending(posts),state=oldest?sla(oldest):null;
    heading.style.color=state?.color||(students.length?COLOR.green:'#555');
    heading.textContent=`${group.name} — ${students.length} mensajes — ${pending.length} pendientes${oldest
      ?` — ${state?.icon||''} más antiguo ${shortDuration(postAge(oldest)||0)}`:''}`;
  }
}

  function groupMatches(g){const posts=g.discussions.flatMap(d=>d.posts),students=posts.filter(p=>p.role==='Estudiante'),pending=students.filter(p=>!p.directAnswered),q=norm(search.value);if(classroomFilter.value&&g.classroomUid!==classroomFilter.value)return false;if(groupFilter.value==='participation'&&!students.length)return false;if(groupFilter.value==='pending'&&!pending.length)return false;if(groupFilter.value==='answered'&&!(students.length&&!pending.length))return false;if(groupFilter.value==='empty'&&students.length)return false;if(ageFilter.value!=='all'&&!pending.some(ageMatch))return false;if(q&&!norm([g.classroomName,g.name,...posts.map(p=>p.author+' '+p.content)].join(' ')).includes(q))return false;return true;}
  function renderNode(node,depth=0,seen=new Set()){
  const post=node.post,id=String(post.postId);
  if(seen.has(id)){
    const warning=document.createElement('div');
    warning.textContent='⚠ Ciclo omitido';
    return warning;
  }
  const ancestors=new Set(seen);
  ancestors.add(id);

  const wrap=document.createElement('div');
  wrap.style.cssText=`margin-top:8px;margin-left:${depth?24:0}px;padding-left:${depth?10:0}px;border-left:${depth?'3px solid #ccc':'none'};`;

  const details=document.createElement('details');
  details.open=post.role!=='Tutor';
  details.style.cssText=`border:1px solid #ccc;border-radius:6px;background:${post.role==='Tutor'?'#e8f4fd':(post.directAnswered?'#eaf7ee':'white')};overflow:hidden;`;

  const state=sla(post),age=postAge(post);
  const summaryRow=document.createElement('summary');
  summaryRow.style.cssText='cursor:pointer;padding:9px 10px;list-style-position:inside;user-select:none;';
  const answer=answerState(post);
  const preview=clean(post.content||'').replace(/\s+/g,' ').slice(0,110);
  summaryRow.innerHTML=
    '<strong>'+esc(post.author||'Sin autor')+' · '+esc(post.role||'')+'</strong>'
    +'<span data-mft-answer-state style="float:right;font-size:12px;margin-left:8px">'+esc(answer)+'</span>'
    +'<div style="font-size:11px;color:#777;margin-top:3px">'+esc(formatDate(post.dateTimestamp,post.dateRaw))+(age===null?'':' · hace '+esc(shortDuration(age)))+'</div>'
    +(post.role==='Tutor'
      ?'<div style="font-size:11px;color:#557;margin-top:3px">Mensaje del tutor contraído · '+esc(preview)+(post.content?.length>110?'…':'')+'</div>'
      :(post.role==='Estudiante'&&!post.directAnswered
        ?'<div style="font-size:11px;color:'+COLOR.red+';font-weight:700;margin-top:3px">⚠ Pendiente de respuesta directa</div>'
        :''));

  const body=document.createElement('div');
  body.style.cssText='padding:0 10px 10px;border-top:1px solid #ddd;';
  if(state){
    const slaLine=document.createElement('div');
    slaLine.dataset.mftSla='1';
    slaLine.style.cssText='font-size:12px;font-weight:bold;color:'+state.color+';margin-top:8px;';
    slaLine.textContent=state.icon+' '+state.text;
    body.appendChild(slaLine);
  }
  const content=document.createElement('div');
  content.style.cssText='margin-top:8px;white-space:pre-wrap;line-height:1.4;';
  content.textContent=post.content||'';
  body.appendChild(content);
  const replyHost=document.createElement('div');
  body.appendChild(replyHost);

  const actions=postActions(post,reply=>{
    const previousScroll=ov.scrollTop;
    details.style.background='#eaf7ee';
    const badge=summaryRow.querySelector('[data-mft-answer-state]');
    if(badge)badge.textContent=answerState(post);
    body.querySelector('[data-mft-sla]')?.remove();
    const pendingLine=[...summaryRow.querySelectorAll('div')].find(x=>x.textContent.includes('Pendiente de respuesta directa'));
    pendingLine?.remove();
    if(reply){
      const replyCard=renderNode({post:reply,children:[]},depth+1,ancestors);
      wrap.insertBefore(replyCard,wrap.children[1]||null);
    }
    updateSummary();
    refreshConversationCounters();
    ov.scrollTop=previousScroll;
  },replyHost);
  body.appendChild(actions);

  details.append(summaryRow,body);
  wrap.appendChild(details);
  for(const child of node.children)wrap.appendChild(renderNode(child,depth+1,ancestors));
  return wrap;
}
  function renderConversations(){convView.innerHTML='';classroomSummaries.clear();groupSummaries.clear();let gs=groups.filter(groupMatches);if(order.value!=='original')gs=[...gs].sort((a,b)=>{const aa=groupOldest(a),bb=groupOldest(b),ta=validTimestamp(aa?.dateTimestamp)?Number(aa.dateTimestamp):NaN,tb=validTimestamp(bb?.dateTimestamp)?Number(bb.dateTimestamp):NaN;if(!Number.isFinite(ta))return 1;if(!Number.isFinite(tb))return -1;return order.value==='oldest'?ta-tb:tb-ta;});const byClass=new Map();for(const g of gs){if(!byClass.has(g.classroomUid))byClass.set(g.classroomUid,{name:g.classroomName,groups:[]});byClass.get(g.classroomUid).groups.push(g);}for(const [uid,a] of byClass){const ad=document.createElement('details');ad.open=true;const as=document.createElement('summary');as.style.fontWeight='bold';const ap=a.groups.flatMap(g=>g.discussions).flatMap(d=>d.posts),ao=oldestPending(ap),ss=ao?sla(ao):null;as.textContent=`${a.name} — ${a.groups.length} grupo(s)${ao?` — ${ss?.icon||''} más antiguo ${shortDuration(postAge(ao)||0)}`:''}`;ad.appendChild(as);classroomSummaries.set(uid,{a,heading:as});for(const g of a.groups){const gd=document.createElement('details');gd.open=groupFilter.value==='pending';const gsumm=document.createElement('summary'),posts=g.discussions.flatMap(d=>d.posts),students=posts.filter(p=>p.role==='Estudiante'),pending=students.filter(p=>!p.directAnswered),old=oldestPending(posts),state=old?sla(old):null;gsumm.style.cssText=`font-weight:bold;color:${state?.color||(students.length?COLOR.green:'#555')};`;gsumm.textContent=`${g.name} — ${students.length} mensajes — ${pending.length} pendientes${old?` — ${state?.icon||''} más antiguo ${shortDuration(postAge(old)||0)}`:''}`;gd.appendChild(gsumm);groupSummaries.set(g.key,{group:g,heading:gsumm});for(const d of g.discussions){const dd=document.createElement('details');dd.open=true;const ds=document.createElement('summary');ds.textContent=d.title||'Discusión';ds.style.fontWeight='bold';dd.appendChild(ds);for(const root of conversationTree(d.posts))dd.appendChild(renderNode(root));gd.appendChild(dd);}ad.appendChild(gd);}convView.appendChild(ad);}if(!gs.length){const n=document.createElement('p');n.textContent='No hay grupos que cumplan los filtros.';convView.appendChild(n);}}
  function apply(){
    const list=view==='list',conv=view==='conv',mail=view==='mail';
    listBtn.style.background=list?COLOR.blue:COLOR.gray;
    convBtn.style.background=conv?COLOR.blue:COLOR.gray;
    mailBtn.style.background=mail?COLOR.blue:COLOR.gray;
    listView.style.display=list?'block':'none';convView.style.display=conv?'block':'none';mailView.style.display=mail?'block':'none';
    donationFooter.style.display=conv?'flex':'none';
    classroomFilter.style.display=mail?'none':'inline-block';
    ageFilter.style.display=mail?'none':'inline-block';
    groupFilter.style.display=conv?'inline-block':'none';
    order.style.display=conv?'inline-block':'none';
    search.style.display=mail?'none':'inline-block';
    updateSummary();
    if(list)renderList();else if(conv)renderConversations();
  }
  async function refreshMailReview(){
    if(mailLoading)return;
    mailLoading=true;refreshBtn.disabled=true;updateSummary();
    mailView.innerHTML='<p>Consultando el correo interno. Esta revisión se ejecuta únicamente cuando usted pulsa Actualizar.</p>';
    try{
      mailData=await fetchInternalMailReview(groups,text=>{summary.textContent=text;});
      renderMailReview(mailView,mailData);
      await checkInternalMail({silent:true});
    }catch(error){
      mailView.innerHTML='';
      const p=document.createElement('p');p.textContent='No fue posible revisar el correo interno: '+error.message;p.style.color=COLOR.red;mailView.appendChild(p);
    }finally{
      mailLoading=false;refreshBtn.disabled=false;updateSummary();
    }
  }
  listBtn.onclick=()=>{view='list';apply();};convBtn.onclick=()=>{view='conv';apply();};mailBtn.onclick=showMailCenter;refreshBtn.onclick=async()=>{if(view==='mail')await refreshMailReview();else{ov.remove();await consolidate();}};massBtn.onclick=massModal;configBtn.onclick=showClassroomConfig;closeBtn.onclick=()=>ov.remove();for(const e of [classroomFilter,ageFilter,groupFilter,order,search])e.addEventListener(e===search?'input':'change',apply);apply();
}

/* ========================= Consolidation ========================= */

async function consolidate(triggerBtn=null,statusNode=null){
  const classrooms=activeClassrooms();
  if(!classrooms.length){showClassroomConfig();return;}

  const btn=triggerBtn||document.getElementById('mft-consolidate');
  let status=statusNode||document.getElementById('mft-status');
  let transientStatus=false;

  if(btn?.disabled)return;
  if(!status){
    status=document.createElement('div');
    status.id='mft-consolidation-progress';
    status.style.cssText='position:fixed;right:14px;bottom:76px;z-index:265000;max-width:min(440px,calc(100vw - 28px));padding:10px 12px;background:white;color:#222;border:1px solid #bbb;border-radius:8px;box-shadow:0 3px 12px #0003;font:12px/1.4 Arial,sans-serif;';
    status.textContent='Preparando consolidación...';
    document.body.appendChild(status);
    transientStatus=true;
  }

  const old=btn?.textContent||'';
  if(btn){btn.disabled=true;btn.textContent='Procesando...';}

  try{
    const {units,errors}=await allUnits(classrooms,t=>{status.textContent=t;});
    if(!units.length)throw new Error('No se detectaron grupos/foros utilizables.');

    const tutor=tutorIdentity(),rows=[],groups=[];
    for(let i=0;i<units.length;i++){
      const u=units[i];
      status.textContent=`${i+1}/${units.length}: ${u.classroomName} — ${u.name}`;
      const page=await fetchPage(u.url),durls=discussionUrls(page.doc),group={...u,discussions:[]};
      const start=rows.length;
      for(let j=0;j<durls.length;j++){
        const durl=durls[j],dpage=await fetchPage(durl),posts=parseDiscussion(dpage.doc,u,durl,tutor);
        rows.push(...posts);
        group.discussions.push({url:durl,title:posts[0]?.subject||`Discusión ${j+1}`,posts});
        await sleep(REQUEST_PAUSE);
      }
      if(!rows.slice(start).some(p=>p.role==='Estudiante'))rows.push({classroomUid:u.classroomUid,classroomName:u.classroomName,forumId:u.forumId,unitKey:u.key,group:u.name,groupId:u.id,role:'',status:'Sin respuestas de estudiantes',author:'',authorId:'',dateRaw:'',dateTimestamp:null,subject:'',content:'No hay respuestas registradas por estudiantes en este destino.',attachments:[],profile:'',link:u.url,replyUrl:'',discussionUrl:'',postId:'',parentPostId:'',parentSource:'',directAnswered:false,tutorInBranch:false});
      groups.push(group);
    }

    const students=rows.filter(p=>p.role==='Estudiante'),pending=students.filter(p=>!p.directAnswered),over=pending.filter(p=>sla(p)?.code==='overdue').length;
    status.textContent=`Finalizado: ${units.length} destino(s), ${students.length} mensajes, ${pending.length} pendientes, ${over} con más de 48 h.${errors.length?` ${errors.length} aula(s) con error.`:''}`;
    showResults(rows,groups);
    if(transientStatus)setTimeout(()=>status.remove(),1600);
  }catch(e){
    console.error(e);
    status.textContent='Error: '+e.message;
    alert(e.message);
  }finally{
    if(btn){btn.disabled=false;btn.textContent=old;}
  }
}


/* ========================= Assignment shortcuts ========================= */

const GRADING_REGISTRY_KEY='mft_shared_grading_registry_v1';

function normalizeGradingUrl(input){
  let u;try{u=new URL(String(input||'').trim(),location.href);}catch{throw new Error('Introduzca una URL válida de la tarea.');}
  if(u.origin!==location.origin)throw new Error('La tarea debe pertenecer a la instalación Moodle actual.');
  if(!/\/mod\/assign\/view\.php$/i.test(u.pathname))throw new Error('La URL debe corresponder a mod/assign/view.php.');
  const id=u.searchParams.get('id');if(!/^\d+$/.test(id||''))throw new Error('La URL debe incluir id=.');
  const cleanUrl=new URL(u.origin+u.pathname);cleanUrl.searchParams.set('id',id);cleanUrl.searchParams.set('action','grading');return cleanUrl.href;
}
function gradingTargetUid(url){return 'assign_'+hash(url);}
function gradingCourseLink(doc=document,baseUrl=location.href){
  const selectors=[
    '[data-key="coursehome"] a[href*="/course/view.php"]',
    'nav[aria-label*="breadcrumb" i] a[href*="/course/view.php"]',
    '.breadcrumb a[href*="/course/view.php"]'
  ];
  for(const selector of selectors){
    const a=doc.querySelector(selector);if(!a)continue;
    try{return {url:new URL(a.getAttribute('href'),baseUrl).href,name:clean(a.textContent||'')};}catch{}
  }
  return null;
}
function gradingCourseName(doc=document,courseId='',baseUrl=location.href){
  const link=gradingCourseLink(doc,baseUrl),name=clean(link?.name||'');
  if(name&&!/^(inicio|home|curso|course)$/i.test(name))return name;
  if(/\/course\/view\.php$/i.test(new URL(baseUrl,location.href).pathname)){
    const h=clean(doc.querySelector('h1')?.textContent||'');if(h)return h;
  }
  return courseId?('Aula '+courseId):'Aula';
}
function readGradingTargets(){
  try{
    const store=GM_getValue(GRADING_REGISTRY_KEY,{});
    const list=Array.isArray(store?.[location.origin])?store[location.origin]:[];
    return list.map(x=>{try{const url=normalizeGradingUrl(x.url),courseId=String(x.courseId||'');return{uid:gradingTargetUid(url),name:clean(x.name)||'Actividad '+new URL(url).searchParams.get('id'),url,active:x.active!==false,courseId,courseName:clean(x.courseName)||gradingCourseName(document,courseId)};}catch{return null;}}).filter(Boolean);
  }catch{return[];}
}
function saveGradingTargets(items){
  const store=(()=>{try{return GM_getValue(GRADING_REGISTRY_KEY,{})||{};}catch{return{};}})(),seen=new Set(),cleanItems=[];
  for(const item of items||[]){try{const url=normalizeGradingUrl(item.url);if(seen.has(url))continue;seen.add(url);cleanItems.push({uid:gradingTargetUid(url),name:clean(item.name)||'Actividad '+new URL(url).searchParams.get('id'),url,active:item.active!==false,courseId:String(item.courseId||''),courseName:clean(item.courseName)||gradingCourseName(document,String(item.courseId||''))});}catch{}}
  store[location.origin]=cleanItems;GM_setValue(GRADING_REGISTRY_KEY,store);
}
function discoverAssignments(doc=document,baseUrl=location.href,courseMeta=null){
  let courseId=String(courseMeta?.courseId||''),courseName=clean(courseMeta?.courseName||'');
  if(!courseId){
    const courseLink=gradingCourseLink(doc,baseUrl);
    try{courseId=courseLink?new URL(courseLink.url).searchParams.get('id')||'':'';}catch{}
    if(!courseId&&/\/course\/view\.php$/i.test(new URL(baseUrl,location.href).pathname))courseId=new URL(baseUrl,location.href).searchParams.get('id')||'';
    if(!courseId)courseId=courseIdFromDocument(doc)||'';
  }
  if(!courseName)courseName=gradingCourseName(doc,courseId,baseUrl);
  const seen=new Set(),items=[];
  for(const a of doc.querySelectorAll('a[href*="/mod/assign/view.php"]')){
    try{
      const absolute=new URL(a.getAttribute('href'),baseUrl).href,url=normalizeGradingUrl(absolute);if(seen.has(url))continue;seen.add(url);
      const name=clean(a.querySelector('.instancename')?.textContent||a.textContent)||'Actividad '+new URL(url).searchParams.get('id');
      items.push({url,name,courseId:String(courseId),courseName});
    }catch{}
  }
  return items;
}

/* ========================= Assignment grading assistant ========================= */

const GRADING_KEYS = {criterionRemark:'mft_grading_criterion_remark',recoveryDate:'mft_grading_recovery_date',includeRecovery:'mft_grading_include_recovery',tutorName:'mft_grading_tutor_name',feedbackComment:'mft_grading_feedback_comment',noDeliveryTemplates:'mft_no_delivery_templates_v1',noDeliveryFeedback:'mft_no_delivery_feedback_v1'};
const DEFAULT_NO_DELIVERY_REMARK='No se realizó entrega válida de la actividad.';

function gradingOverviewRoute(){
  return /\/mod\/assign\/view\.php$/i.test(location.pathname) &&
    new URL(location.href).searchParams.get('action')==='grading';
}

function assignmentCmid(){
  try{return new URL(location.href).searchParams.get('id')||'';}catch{return '';}
}

function gradingFilterValue(value){
  return ({all:'',notsubmitted:'notsubmitted',submitted:'submitted',requiregrading:'requiregrading',graded:'graded'})[value]??'';
}

function gradingTableUrlForTarget(target,filter='all',page=0,groupId='0'){
  const url=new URL(target.url,location.href);
  url.searchParams.set('action','grading');
  url.searchParams.set('status',gradingFilterValue(filter));
  url.searchParams.set('page',String(page));
  url.searchParams.set('group',String(groupId||'0'));
  for(const key of ['userid','blindid','rownum'])url.searchParams.delete(key);
  return url.href;
}

function openCentralGradingPanel(){
  const target=readGradingTargets().find(x=>x.active);
  if(!target){
    alert('No hay actividades de calificación activas. Configure al menos una actividad primero.');
    return;
  }
  const url=new URL(gradingTableUrlForTarget(target,'all',0,'0'));
  // Preserve the separate working tab, but launch the centralizer automatically.
  url.searchParams.set('mftdashboard','1');
  window.open(url.href,'_blank','noopener');
}


function gradingSubmissionAttachments(doc,baseUrl=location.href){
  const map=new Map();
  const selectors=[
    '.assignsubmission_file a[href*="/pluginfile.php/"]',
    '.submissionfiles a[href*="/pluginfile.php/"]',
    '.filemanager a[href*="/pluginfile.php/"]',
    '.filemanager-container a[href*="/pluginfile.php/"]',
    '[data-region="filemanager"] a[href*="/pluginfile.php/"]',
    'a[href*="/pluginfile.php/"][href*="/assignsubmission_file/"]'
  ];
  const links=[...doc.querySelectorAll(selectors.join(','))];
  for(const a of links){
    const url=absoluteUrl(a.getAttribute('href'),baseUrl);
    if(!url||map.has(url))continue;
    let name=clean(a.textContent||a.getAttribute('title')||'');
    if(!name){
      try{name=decodeURIComponent(new URL(url).pathname.split('/').pop()||'Archivo adjunto');}
      catch{name='Archivo adjunto';}
    }
    // Evita imágenes decorativas del editor/rúbrica cuando no pertenecen a la entrega.
    const path=(()=>{try{return new URL(url).pathname;}catch{return '';}})();
    const inSubmission=/\/assignsubmission_file\//i.test(path) ||
      !!a.closest('.assignsubmission_file,.submissionfiles,.filemanager,.filemanager-container,[data-region="filemanager"]');
    if(!inSubmission)continue;
    map.set(url,{name,url});
  }
  return [...map.values()];
}

async function loadGradingAttachments(row){
  if(Array.isArray(row.attachments)&&row.attachmentsLoaded)return row.attachments;
  if(Array.isArray(row.attachments)&&row.attachments.length){
    row.attachmentsLoaded=true;
    return row.attachments;
  }
  if(!row.graderUrl){
    row.attachments=[];row.attachmentsLoaded=true;return [];
  }
  const page=await fetchPage(row.graderUrl);
  row.attachments=gradingSubmissionAttachments(page.doc,page.finalUrl);
  row.attachmentsLoaded=true;
  return row.attachments;
}

function gradingAttachmentsUi(row){
  const wrap=document.createElement('div');
  wrap.style.cssText='margin-top:6px;';
  const btn=button('📎 Adjuntos',COLOR.gray);
  btn.style.cssText+='margin-right:6px;';
  const box=document.createElement('div');
  box.style.cssText='display:none;margin-top:6px;padding:7px;border:1px solid #ddd;border-radius:6px;background:#fafafa;font-size:12px;';
  let loaded=false;

  btn.onclick=async()=>{
    if(loaded){box.style.display=box.style.display==='none'?'block':'none';return;}
    btn.disabled=true;btn.textContent='Buscando adjuntos...';
    try{
      const files=await loadGradingAttachments(row);
      loaded=true;box.innerHTML='';
      if(!files.length){
        box.textContent=row.notSubmitted?'No hay archivos: estudiante sin entrega.':'No se encontraron archivos adjuntos en esta entrega.';
        box.style.display='block';btn.textContent='📎 Adjuntos (0)';
        return;
      }
      btn.textContent='📎 Adjuntos ('+files.length+')';
      for(let i=0;i<files.length;i++){
        const file=files[i];
        const line=document.createElement('div');
        line.style.cssText='display:flex;gap:8px;align-items:center;justify-content:space-between;padding:4px 0;border-bottom:1px solid #eee;';
        const name=document.createElement('span');name.textContent=file.name;name.style.cssText='overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;';
        const downloadBtn=button('Descargar',COLOR.blue);downloadBtn.style.cssText+='flex:0 0 auto;';
        downloadBtn.onclick=async()=>{
          downloadBtn.disabled=true;
          const originalText=downloadBtn.textContent;
          downloadBtn.textContent='Descargando...';
          try{
            await downloadGradingAttachment(file,gradingRenamedAttachment(file,row,i,files.length));
          }catch(error){
            alert('No fue posible descargar el archivo con el nombre normalizado: '+error.message);
          }finally{
            downloadBtn.disabled=false;
            downloadBtn.textContent=originalText;
          }
        };
        line.append(name,downloadBtn);box.appendChild(line);
      }
      box.lastElementChild.style.borderBottom='0';
      box.style.display='block';
    }catch(error){
      box.textContent='No fue posible consultar los adjuntos: '+error.message;
      box.style.display='block';btn.textContent='📎 Adjuntos';
    }finally{btn.disabled=false;}
  };
  wrap.append(btn,box);
  return wrap;
}


function safeDownloadName(value){
  return clean(value||'archivo').replace(/[\\/:*?"<>|]+/g,'_').replace(/\s+/g,' ').trim().slice(0,140)||'archivo';
}

function showGradingShortcuts(options={}){
  const inDashboard=typeof options.onApply==='function';
  document.getElementById('mft-grading-shortcuts')?.remove();
  const ov=document.createElement('div');ov.id='mft-grading-shortcuts';ov.style.cssText='position:fixed;inset:0;z-index:310000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:18px;font-family:Arial,sans-serif;';
  const box=document.createElement('div');box.style.cssText='width:min(980px,96vw);max-height:92vh;overflow:auto;background:white;border-radius:10px;padding:18px;color:#222;';
  const h=document.createElement('h2');h.textContent='📝 '+(inDashboard?'Configurar actividades del panel':'Calificaciones');h.style.marginTop='0';
  const info=document.createElement('p');info.style.cssText='font-size:13px;color:#555;';
  info.textContent=inDashboard?'Revise las actividades seleccionadas por aula. Puede cambiar la selección y aplicarla en este mismo panel.':'Las actividades provienen únicamente del escaneo de aulas. Seleccione solo las que desea usar.';
  const list=document.createElement('div'),status=document.createElement('div');status.style.cssText='font-size:12px;color:#555;margin-top:8px;';
  const env=button('⚙ Configurar / escanear aulas',COLOR.green),openPanel=button(inDashboard?'Aplicar y actualizar panel':'Abrir panel de calificaciones',COLOR.purple),close=button(inDashboard?'Cancelar':'Cerrar',COLOR.gray);
  let pending=new Map(readGradingTargets().map(x=>[x.uid,x.active===true]));
  const selection=x=>inDashboard?(pending.has(x.uid)?pending.get(x.uid):x.active===true):x.active===true;
  function render(){
    list.innerHTML='';const courses=readEnvironmentCourses(),items=readGradingTargets();
    if(!courses.length){const p=document.createElement('p');p.textContent='No hay aulas configuradas. Configure y escanee primero las aulas.';list.appendChild(p);}
    const knownIds=new Set(courses.map(x=>String(x.id)));
    const groups=courses.map(x=>({name:x.name+' · Aula ID '+x.id,items:items.filter(t=>String(t.courseId||'')===String(x.id))}));
    const unassigned=items.filter(t=>!knownIds.has(String(t.courseId||'')));
    if(unassigned.length)groups.push({name:'Actividades registradas sin aula asociada',items:unassigned});
    for(const group of groups){
      const card=document.createElement('div');card.style.cssText='border:1px solid #ddd;border-radius:7px;margin:9px 0;padding:10px;';
      const title=document.createElement('strong');title.textContent=group.name;card.appendChild(title);
      if(!group.items.length){const n=document.createElement('div');n.textContent='Sin actividades detectadas.';n.style.cssText='font-size:12px;color:#777;margin-top:6px;';card.appendChild(n);}
      for(const item of group.items){
        const row=document.createElement('label');row.style.cssText='display:flex;gap:7px;padding:6px 0;font-size:12px;cursor:pointer;';
        const ck=document.createElement('input');ck.type='checkbox';ck.checked=selection(item);
        ck.onchange=()=>{
          if(inDashboard)pending.set(item.uid,ck.checked);
          else{const arr=readGradingTargets(),x=arr.find(v=>v.uid===item.uid);if(x){x.active=ck.checked;saveGradingTargets(arr);}}
          render();
        };
        const t=document.createElement('span');t.textContent=item.name;row.append(ck,t);card.appendChild(row);
      }
      list.appendChild(card);
    }
    status.style.color='#555';status.textContent=items.filter(selection).length+' actividad(es) seleccionada(s).';
  }
  env.onclick=()=>{
    if(inDashboard){
      if(readGradingTargets().some(x=>selection(x)!==(x.active===true))&&!window.confirm('Los cambios aún no aplicados en esta selección se descartarán al abrir la configuración de aulas. ¿Continuar?'))return;
      ov.remove();showEnvironmentConfig({returnToGrading:()=>showGradingShortcuts(options)});
    }else{ov.remove();showEnvironmentConfig();}
  };
  openPanel.onclick=()=>{
    const items=readGradingTargets().map(x=>({...x,active:selection(x)}));
    if(!items.some(x=>x.active)){status.style.color=COLOR.orange;status.textContent='Seleccione al menos una actividad.';return;}
    if(inDashboard){
      if(options.onApply(items)===false)return;
      ov.remove();
    }else{ov.remove();openCentralGradingPanel();}
  };
  close.onclick=()=>ov.remove();
  const actions=document.createElement('div');actions.style.cssText='display:flex;gap:7px;flex-wrap:wrap;margin-top:10px;';actions.append(env,openPanel,close);
  box.append(h,info,list,actions,status);ov.appendChild(box);document.body.appendChild(ov);render();
}

function gradingGroupCode(value){
  const text=clean(value||'');
  const numbers=text.match(/\d+/g)||[];
  if(!numbers.length)return safeDownloadName(text||'Grupo');
  const last=String(numbers[numbers.length-1]||'');
  if(last.length>=4)return safeDownloadName(last.slice(-4));
  return safeDownloadName(last||text||'Grupo');
}

function gradingStudentShortName(fullname){
  const words=clean(fullname||'Estudiante').split(/\s+/).filter(Boolean);
  return safeDownloadName(words[0]||'Estudiante');
}

function gradingRenamedAttachment(file,rowOrMeta={},index=0,total=1){
  const original=safeDownloadName(file?.name||'archivo');
  const group=gradingGroupCode(rowOrMeta.groupName||rowOrMeta.group||'Grupo');
  const studentId=safeDownloadName(rowOrMeta.userId||rowOrMeta.idMoodle||rowOrMeta.studentId||'SIN_ID');
  const student=gradingStudentShortName(rowOrMeta.fullname||rowOrMeta.student||'Estudiante');
  const dot=original.lastIndexOf('.');
  const ext=dot>0?original.slice(dot):'';
  const counter=total>1?'_'+String(index+1).padStart(2,'0'):'';
  return (group+'_'+studentId+'_'+student+counter).slice(0,170)+ext;
}

async function downloadGradingAttachment(file,filename){
  const response=await fetch(file.url,{
    credentials:'same-origin',
    cache:'no-store',
    redirect:'follow'
  });
  if(!response.ok)throw new Error('HTTP '+response.status+' al descargar '+(file.name||'archivo'));
  const contentType=String(response.headers.get('content-type')||'').toLowerCase();
  if(contentType.includes('text/html')){
    throw new Error('Moodle devolvió una página HTML en lugar del archivo. Verifique que la sesión siga activa.');
  }
  const blob=await response.blob();
  const objectUrl=URL.createObjectURL(blob);
  try{
    const a=document.createElement('a');
    a.href=objectUrl;
    a.download=filename;
    a.style.display='none';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }finally{
    setTimeout(()=>URL.revokeObjectURL(objectUrl),1500);
  }
}

async function collectGradingAttachments(rows,onStatus=()=>{}){
  const files=new Map();
  const eligible=rows.filter(row=>!row.notSubmitted);
  for(let i=0;i<eligible.length;i++){
    const row=eligible[i];
    onStatus('Buscando adjuntos: '+(i+1)+'/'+eligible.length+' · '+row.fullname);
    try{
      const attachments=await loadGradingAttachments(row);
      for(const file of attachments){
        const key=file.url;
        if(files.has(key))continue;
        files.set(key,{
          ...file,
          student:row.fullname||'Estudiante',
          userId:row.userId||'',
          group:row.groupName||'Grupo',
          activity:row.activityName||'Actividad'
        });
      }
    }catch(error){
      console.warn('MFT grading attachments bulk',row.fullname,error);
    }
    await sleep(100);
  }
  return [...files.values()];
}

async function downloadAttachmentToFolder(file,filename,directory){
  // A user-selected directory can be inspected; normal browser downloads cannot.
  let existing=null;
  try{existing=await directory.getFileHandle(filename,{create:false});}
  catch(error){if(error?.name!=='NotFoundError')throw error;}
  if(existing){
    const saved=await existing.getFile();
    if(saved.size>0)return 'skipped';
  }

  const response=await fetch(file.url,{credentials:'same-origin',cache:'no-store',redirect:'follow'});
  if(!response.ok)throw new Error('HTTP '+response.status+' al descargar '+(file.name||filename));
  const contentType=String(response.headers.get('content-type')||'').toLowerCase();
  if(contentType.includes('text/html'))throw new Error('Moodle devolvió HTML; compruebe la sesión.');
  const blob=await response.blob();
  if(!blob.size)throw new Error('Moodle devolvió un archivo vacío: '+filename);

  const handle=existing||await directory.getFileHandle(filename,{create:true});
  const writer=await handle.createWritable();
  try{await writer.write(blob);await writer.close();}
  catch(error){try{await writer.abort();}catch{}throw error;}

  const saved=await handle.getFile();
  if(saved.size!==blob.size)throw new Error('El archivo '+filename+' no coincide en tamaño después de guardarse.');
  return 'downloaded';
}

async function triggerBulkDownloads(files,onStatus=()=>{},directory=null){
  if(!files.length)throw new Error('No se encontraron archivos adjuntos en los estudiantes seleccionados.');
  const grouped=new Map();
  for(const file of files){
    const key=gradingGroupCode(file.group||'Grupo')+'::'+String(file.userId||'')+'::'+gradingStudentShortName(file.student||'Estudiante');
    if(!grouped.has(key))grouped.set(key,[]);
    grouped.get(key).push(file);
  }
  const positions=new Map();
  for(const [key,list] of grouped)for(let i=0;i<list.length;i++)positions.set(list[i].url,{index:i,total:list.length});
  const stats={total:files.length,downloaded:0,skipped:0,failed:0,traditional:!directory,errors:[]};
  for(let i=0;i<files.length;i++){
    const file=files[i];
    const pos=positions.get(file.url)||{index:0,total:1};
    const filename=gradingRenamedAttachment(file,{student:file.student,userId:file.userId,group:file.group},pos.index,pos.total);
    onStatus('Procesando '+(i+1)+'/'+files.length+' · '+filename+' · '+stats.downloaded+' nuevos, '+stats.skipped+' existentes, '+stats.failed+' fallidos');
    try{
      if(directory){
        const result=await downloadAttachmentToFolder(file,filename,directory);
        if(result==='skipped')stats.skipped++;
        else stats.downloaded++;
      }else{
        await downloadGradingAttachment(file,filename);
        stats.downloaded++;
        await sleep(350);
      }
    }catch(error){
      stats.failed++;
      stats.errors.push(filename+': '+error.message);
      console.warn('MFT descarga masiva',filename,error);
      // Continue with the rest; retry will skip files already saved in the folder.
    }
  }
  onStatus('Finalizado: '+stats.downloaded+' nuevo(s), '+stats.skipped+' existente(s), '+stats.failed+' fallido(s).'+(stats.traditional?' Chrome gestiona la finalización de las descargas.':' Archivos verificados en la carpeta.'));
  return stats;
}

function parseGradingOverview(doc){
  const table=doc.querySelector('table#submissions,#submissions');
  if(!table)return [];
  const rows=[];
  for(const tr of table.querySelectorAll('tbody tr')){
    const classText=tr.className||'',classMatch=String(classText).match(/(?:^|\s)user(\d+)(?:\s|$)/);
    const graderLink=[...tr.querySelectorAll('a[href]')].find(a=>{
      try{return new URL(a.getAttribute('href'),location.href).searchParams.get('action')==='grader';}catch{return false;}
    });
    let graderUrl=graderLink?absoluteUrl(graderLink.getAttribute('href'),location.href):'';
    let userId=classMatch?.[1]||'';
    if(graderUrl&&!userId){try{userId=new URL(graderUrl).searchParams.get('userid')||'';}catch{}}
    const profile=[...tr.querySelectorAll('a[href*="/user/"]')].find(a=>clean(a.textContent));
    const nameLink=tr.querySelector('.fullname a[href*="/user/"],[data-column="fullname"] a[href*="/user/"]')||profile;
    const extractVisibleName=node=>{
      if(!node)return '';
      const clone=node.cloneNode(true);
      for(const el of clone.querySelectorAll('img,.userinitials,.initials,.avatar,.userpicture,[data-region="userpicture"],[aria-hidden="true"]'))el.remove();
      return clean(clone.textContent||'');
    };
    let rawFullname=extractVisibleName(nameLink)||extractVisibleName(tr.querySelector('.fullname,[data-column="fullname"]'))||'';
    // Moodle/tema UNAD puede anteponer las iniciales del avatar sin separador: p. ej. YB + YENIS...
    const stuckInitials=rawFullname.match(/^([A-ZÁÉÍÓÚÜÑ]{2})([A-ZÁÉÍÓÚÜÑ][A-ZÁÉÍÓÚÜÑa-záéíóúüñ]+\s+.+)$/u);
    if(stuckInitials){
      const initials=stuckInitials[1],candidate=stuckInitials[2];
      const words=candidate.split(/\s+/).filter(Boolean);
      const candidateInitials=(words[0]?.[0]||'')+(words.length>1?(words[words.length-2]?.[0]||words[words.length-1]?.[0]||''):'');
      if(norm(initials)===norm(candidateInitials))rawFullname=candidate;
    }
    const fullname=clean(rawFullname);
    const emailLink=tr.querySelector('a[href^="mailto:"],a[href*="mailto%3A"],a[href*="mailto%3a"]');
    const emailCell=tr.querySelector('td.email,[data-column="email"],.email');
    const email=extractEmailAddress(emailLink?.getAttribute('href')||'')||
      extractEmailAddress(emailLink?.textContent||'')||
      extractEmailAddress(emailCell?.textContent||'');
    const profileUrl=profile?absoluteUrl(profile.getAttribute('href'),location.href):'';
    if(!fullname&&!graderUrl&&!userId)continue;
    if(!graderUrl&&userId){
      const u=new URL(location.href);u.searchParams.set('action','grader');u.searchParams.set('userid',userId);u.searchParams.set('rownum','0');graderUrl=u.href;
    }
    const attachments=gradingSubmissionAttachments(tr,location.href);
    const statusCell=tr.querySelector('td.status,[data-column="status"]');
    const statusText=clean(statusCell?.textContent||tr.querySelector('.submissioninfo')?.textContent||'');
    const gradeCell=tr.querySelector('td.grade,[data-column="grade"]');
    const gradeDisplay=gradeCell?.querySelector('.w-100')||gradeCell?.querySelector('.grade');
    const gradeText=clean(gradeDisplay?.textContent||(!gradeCell?.querySelector('a[href*="action=grader"]')?gradeCell?.textContent:'')||'');
    const submittedClass=!!tr.querySelector('.submissionstatussubmitted');
    const noSubmissionClass=!!tr.querySelector('.submissionstatusnew');
    const noSubmissionText=/no se ha enviado|sin entrega|no entregado|not submitted|no submission/i.test(statusText);
    const submitted=submittedClass||(!noSubmissionClass&&!noSubmissionText&&/enviado para calificar|submitted for grading|submitted/i.test(statusText));
    const draft=!!tr.querySelector('.submissionstatusdraft')||/borrador|draft/i.test(statusText);
    const explicitUngraded=/sin calificar|no calificado|not graded|ungraded/i.test(statusText+' '+gradeText);
    const gradedMarker=!!tr.querySelector('.submissiongraded');
    const needsMarker=!!tr.querySelector('.gradingreminder');
    const gradedText=!explicitUngraded&&/(^|\s)calificado(?:\s|$)|(^|\s)graded(?:\s|$)/i.test(statusText);
    const numericGradeFallback=!explicitUngraded&&!needsMarker&&!!gradeText&&!/^[-—]$/.test(gradeText)&&!/sin calificar|not graded/i.test(gradeText);
    const graded=!needsMarker&&(gradedMarker||gradedText||numericGradeFallback);
    const requiresGrading=needsMarker||!graded;
    rows.push({
      userId,fullname:fullname||(`Usuario ${userId||''}`.trim()),email,profileUrl,graderUrl,
      attachments,attachmentsLoaded:attachments.length>0,
      statusText:statusText||(!submitted?'Sin entrega':'Entrega registrada'),
      gradeText:gradeText||'—',submitted,draft,graded,requiresGrading,
      notSubmitted:!submitted
    });
  }
  return rows;
}

function gradingMaxPage(doc){
  let max=0;
  for(const a of doc.querySelectorAll('a[href*="page="]')){
    try{
      const u=new URL(a.getAttribute('href'),location.href),p=Number(u.searchParams.get('page'));
      if(Number.isInteger(p)&&p>max)max=p;
    }catch{}
  }
  return max;
}

async function resolveGradingTargetCourse(target,onStatus=()=>{}){
  try{
    onStatus('Identificando aula de '+target.name+'...');
    const page=await fetchPage(gradingTableUrlForTarget(target,'all',0,'0'));
    const courseLink=gradingCourseLink(page.doc,page.finalUrl);
    let courseId='';
    try{courseId=courseLink?new URL(courseLink.url,page.finalUrl).searchParams.get('id')||'':'';}catch{}
    if(!courseId)courseId=courseIdFromDocument(page.doc);
    if(/^\d+$/.test(courseId||''))target.courseId=String(courseId);
    const detectedName=gradingCourseName(page.doc,target.courseId,page.finalUrl);
    if(clean(detectedName)&&!/^english\s*\(en\)$/i.test(clean(detectedName)))target.courseName=clean(detectedName);
    if(!clean(target.courseName))target.courseName='Aula '+(target.courseId||'');
    return target;
  }catch(error){
    console.warn('MFT grading target course',target.name,error);
    return target;
  }
}

async function gradingGroupsFromConfiguredForums(target,onStatus=()=>{}){
  const groups=new Map(),forums=activeClassrooms();
  if(!forums.length)return [];

  let matchedCourse=false,matchedSingle=false;
  for(let i=0;i<forums.length;i++){
    const classroom=forums[i];
    try{
      onStatus('Revisando grupos en Foros: '+classroom.name+' ('+(i+1)+'/'+forums.length+')');
      const page=await fetchPage(classroom.url);
      const courseLink=gradingCourseLink(page.doc,page.finalUrl);
      let courseId='';
      try{courseId=courseLink?new URL(courseLink.url,page.finalUrl).searchParams.get('id')||'':'';}catch{}
      if(!courseId)courseId=courseIdFromDocument(page.doc)||'';
      if(!target.courseId||!courseId||String(target.courseId)!==String(courseId))continue;

      matchedCourse=true;
      if(clean(classroom.name))target.courseName=clean(classroom.name);

      const selector=groupSelector(page.doc);
      if(!selector){
        matchedSingle=true;
        continue;
      }

      let named=0;
      for(const opt of [...selector.options]){
        const id=String(opt.value||''),name=clean(opt.textContent);
        if(!/^\d+$/.test(id)||id==='0'||/todos|all participants|all groups|todos los participantes/i.test(name))continue;
        named++;
        if(!groups.has(id))groups.set(id,{id,name:name||('Grupo '+id),source:'foro'});
      }
      if(!named)matchedSingle=true;
    }catch(error){
      console.warn('MFT grading forum groups',classroom.name,error);
    }
  }

  if(groups.size)return [...groups.values()];
  if(matchedCourse&&matchedSingle)return [{id:'0',name:'Grupo único',source:'foro-unico'}];
  return [];
}

async function gradingGroupsFromTask(target,onStatus=()=>{}){
  const pages=[];
  const gradingUrl=gradingTableUrlForTarget(target,'all',0,'0');
  onStatus('Leyendo grupos desde la tarea: '+target.courseName+' — '+target.name);
  try{pages.push(await fetchPage(gradingUrl));}catch(error){console.warn('MFT grading groups grading page',error);}

  // También se revisa la vista normal de la tarea porque algunas configuraciones
  // de Moodle muestran el selector de grupos allí y no en action=grading.
  try{
    const normalUrl=new URL(target.url,location.href);
    normalUrl.searchParams.delete('action');
    normalUrl.searchParams.delete('status');
    normalUrl.searchParams.delete('page');
    normalUrl.searchParams.delete('group');
    pages.push(await fetchPage(normalUrl.href));
  }catch(error){console.warn('MFT grading groups task page',error);}

  const groups=new Map();
  let sawSelector=false;
  for(const page of pages){
    const selector=page.doc.querySelector('.groupselector select[name="group"],select#selectgroup,select[name="group"]')||groupSelector(page.doc);
    if(!selector)continue;
    sawSelector=true;
    for(const opt of [...selector.options]){
      const id=String(opt.value||''),name=clean(opt.textContent);
      if(!/^\d+$/.test(id)||id==='0'||/todos|all participants|all groups|todos los participantes/i.test(name))continue;
      if(!groups.has(id))groups.set(id,{id,name:name||('Grupo '+id),source:'tarea'});
    }
  }

  if(groups.size)return [...groups.values()];
  if(sawSelector)return [{id:'0',name:'Grupo único',source:'tarea-unico'}];

  // Último recurso: la tabla de calificaciones puede no tener selector porque
  // el curso realmente trabaja como grupo único.
  return [{id:'0',name:'Grupo único',source:'tarea-unico'}];
}

async function gradingUnitsForTarget(target,onStatus=()=>{}){
  onStatus('Detectando grupos: '+target.courseName+' — '+target.name);

  let groups=await gradingGroupsFromConfiguredForums(target,onStatus);
  let source='Foros';

  if(!groups.length){
    onStatus('No se encontraron grupos útiles en Foros. Detectando desde Calificaciones...');
    groups=await gradingGroupsFromTask(target,onStatus);
    source='Calificaciones';
  }

  onStatus(target.courseName+' — '+target.name+': '+groups.length+' grupo(s) detectado(s) desde '+source);
  return groups.map(group=>({
    key:target.uid+'::'+group.id,
    targetUid:target.uid,
    courseId:target.courseId,
    courseName:target.courseName||('Aula '+target.courseId),
    activityName:target.name,
    activityUrl:target.url,
    groupId:group.id,
    groupName:group.name,
    groupSource:group.source||(source==='Foros'?'foro':'tarea')
  }));
}

async function loadGradingUnit(target,unit,filter='all',onStatus=()=>{}){
  const first=await fetchPage(gradingTableUrlForTarget(target,filter,0,unit.groupId));
  let rows=parseGradingOverview(first.doc),max=gradingMaxPage(first.doc);
  for(let page=1;page<=max;page++){
    onStatus(target.courseName+' — '+target.name+' — '+unit.groupName+' · página '+(page+1)+'/'+(max+1));
    try{
      const next=await fetchPage(gradingTableUrlForTarget(target,filter,page,unit.groupId));
      rows.push(...parseGradingOverview(next.doc));
    }catch(error){console.warn('MFT grading page',page,error);}
    await sleep(80);
  }
  return [...new Map(rows.map(row=>[(row.userId||row.graderUrl),row])).values()].map(row=>{
    let graderUrl=row.graderUrl;
    if(graderUrl&&String(unit.groupId)!=='0'){
      try{const u=new URL(graderUrl,location.href);u.searchParams.set('group',String(unit.groupId));graderUrl=u.href;}catch{}
    }
    return {...row,graderUrl,targetUid:target.uid,courseId:target.courseId,courseName:target.courseName||('Aula '+target.courseId),activityName:target.name,activityUrl:target.url,groupId:unit.groupId,groupName:unit.groupName,unitKey:unit.key};
  });
}

async function loadCentralGradingOverview(filter='all',onStatus=()=>{}){
  const targets=readGradingTargets().filter(x=>x.active);
  if(!targets.length)throw new Error('No hay actividades de calificación activas. Añada al menos una desde Calificaciones.');
  const rows=[],units=[],errors=[];
  for(let i=0;i<targets.length;i++){
    const target=targets[i];
    try{
      await resolveGradingTargetCourse(target,onStatus);
      const targetUnits=await gradingUnitsForTarget(target,onStatus);
      units.push(...targetUnits);
      for(let j=0;j<targetUnits.length;j++){
        const unit=targetUnits[j];
        onStatus((i+1)+'/'+targets.length+' aulas/actividades · '+target.courseName+' — '+target.name+' — '+unit.groupName);
        try{rows.push(...await loadGradingUnit(target,unit,filter,onStatus));}
        catch(error){errors.push({target,unit,error:error.message});}
        await sleep(REQUEST_PAUSE);
      }
    }catch(error){errors.push({target,unit:null,error:error.message});}
  }
  return {rows,units,targets,errors};
}


const GRADING_EMAIL_CACHE=new Map();
const GRADING_ID_CACHE=new Map();
const GRADING_PROFILE_CACHE=new Map();

function extractEmailAddress(value){
  let text=String(value??'').trim();
  if(!text)return '';

  // Moodle/tema puede devolver el mailto o el texto visible codificado como %xx.
  for(let i=0;i<2;i++){
    try{
      const decoded=decodeURIComponent(text);
      if(decoded===text)break;
      text=decoded;
    }catch{break;}
  }

  text=text
    .replace(/&amp;/gi,'&')
    .replace(/^\s*mailto:/i,'')
    .replace(/[\u00a0\r\n\t]+/g,' ')
    .trim();

  // Los correos de estudiantes UNAD se recortan exactamente al dominio
  // institucional para evitar sufijos visuales como "Zona".
  const institutionalDomains=['unadvirtual.edu.co','unad.edu.co'];
  for(const domain of institutionalDomains){
    const re=new RegExp('([A-Z0-9._%+-]+)@'+domain.replace(/\./g,'\\.'),'i');
    const match=text.match(re);
    if(match){
      let local=match[1]||'';
      // Algunas celdas concatenan la etiqueta visible "correo" al usuario.
      local=local.replace(/^correo(?=[A-Z0-9._%+-])/i,'');
      const email=(local+'@'+domain).toLowerCase();
      if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return email;
    }
  }

  // Respaldo para otros dominios: toma solo el patrón de correo aislado.
  const match=text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if(!match)return '';
  let email=match[0].replace(/^correo(?=[A-Z0-9._%+-]*@)/i,'');
  email=email.replace(/(?:zona|zone)$/i,'');
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?email.toLowerCase():'';
}

function validEmail(value){
  return extractEmailAddress(value);
}

function emailFromProfileDocument(doc){
  const mailto=doc.querySelector('a[href^="mailto:"],a[href*="mailto%3A"],a[href*="mailto%3a"]');
  const fromMailto=extractEmailAddress(mailto?.getAttribute('href')||'')||extractEmailAddress(mailto?.textContent||'');
  if(fromMailto)return fromMailto;

  const selectors=['[data-profile-field="email"]','.profile_tree .email','.userprofile .email','dd.email','.email'];
  for(const selector of selectors){
    const email=extractEmailAddress(doc.querySelector(selector)?.textContent||'');
    if(email)return email;
  }

  for(const row of doc.querySelectorAll('dl,li,tr,.profile_tree section')){
    const text=clean(row.textContent||'');
    if(!/correo|email|e-mail/i.test(text))continue;
    const email=extractEmailAddress(text);
    if(email)return email;
  }
  return '';
}

function citizenIdFromProfileDocument(doc){
  const directSelectors=[
    '[data-profile-field="idnumber"]',
    '[data-profile-field="documento"]',
    '[data-profile-field="cedula"]',
    '.profile_tree .idnumber',
    '.userprofile .idnumber',
    'dd.idnumber',
    '.idnumber'
  ];
  for(const selector of directSelectors){
    const text=clean(doc.querySelector(selector)?.textContent||'');
    const match=text.match(/\b\d{5,15}\b/);
    if(match)return match[0];
  }

  const candidates=[...doc.querySelectorAll('dl,li,tr,.profile_tree section,.userprofile section,.card-body')];
  for(const row of candidates){
    const text=clean(row.textContent||'');
    if(!/(c[eé]dula(?:\s+de\s+ciudadan[ií]a)?|documento(?:\s+de\s+identidad)?|n[uú]mero\s+de\s+identificaci[oó]n|identificaci[oó]n|id\s*number)/i.test(text))continue;
    const values=text.match(/\b\d{5,15}\b/g)||[];
    if(values.length)return values[values.length-1];
  }
  return '';
}

async function gradingProfileData(row){
  const key=String(row.userId||row.profileUrl||'');
  if(key&&GRADING_PROFILE_CACHE.has(key))return GRADING_PROFILE_CACHE.get(key);
  if(!row.profileUrl){
    const empty={email:validEmail(row.email),citizenId:clean(row.citizenId||'')};
    if(key)GRADING_PROFILE_CACHE.set(key,empty);
    return empty;
  }
  try{
    const page=await fetchPage(row.profileUrl);
    const data={
      email:emailFromProfileDocument(page.doc)||validEmail(row.email),
      citizenId:citizenIdFromProfileDocument(page.doc)||clean(row.citizenId||'')
    };
    if(key)GRADING_PROFILE_CACHE.set(key,data);
    return data;
  }catch{
    const fallback={email:validEmail(row.email),citizenId:clean(row.citizenId||'')};
    if(key)GRADING_PROFILE_CACHE.set(key,fallback);
    return fallback;
  }
}

function gradingDeliveryLabel(row){
  if(row.notSubmitted)return 'No entregado';
  if(row.draft)return 'Borrador';
  if(row.submitted)return 'Entregado';
  return 'Entrega registrada';
}

function gradingReviewLabel(row){
  return row.graded?'Calificado':'No calificado';
}

function csvCell(value){
  const text=String(value??'').replace(/\r?\n/g,' ').trim();
  return '"'+text.replace(/"/g,'""')+'"';
}

function downloadCsv(filename,headers,rows){
  const csv='\uFEFF'+[headers,...rows].map(row=>row.map(csvCell).join(';')).join('\r\n');
  const blob=new Blob([csv],{type:'text/csv;charset=utf-8;'});
  const url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

async function exportAllGradingRowsCsv(data,onStatus=()=>{}){
  if(!data.length)throw new Error('No hay registros cargados para exportar.');
  for(const row of data)row.email=extractEmailAddress(row.email||'');
  const unique=new Map();
  for(const row of data){
    const key=String(row.userId||row.profileUrl||row.fullname);
    if(!unique.has(key))unique.set(key,row);
    else if(!unique.get(key).email&&row.email)unique.get(key).email=row.email;
  }

  const students=[...unique.values()];
  for(let i=0;i<students.length;i++){
    const row=students[i];
    if(!validEmail(row.email)||!/^\d{5,15}$/.test(clean(row.citizenId||''))){
      onStatus(`Obteniendo datos de perfil: ${i+1}/${students.length} · ${row.fullname}`);
      const profile=await gradingProfileData(row);
      row.email=validEmail(profile.email);
      row.citizenId=clean(profile.citizenId||'');
      const key=String(row.userId||row.profileUrl||'');
      if(key){GRADING_EMAIL_CACHE.set(key,row.email);GRADING_ID_CACHE.set(key,row.citizenId);}
      await sleep(80);
    }
  }

  const emailByUser=new Map(),idByUser=new Map();
  for(const row of students){
    const key=String(row.userId||row.profileUrl||row.fullname);
    emailByUser.set(key,validEmail(row.email));
    idByUser.set(key,clean(row.citizenId||''));
  }

  const headers=['Aula','Grupo','Nombre completo','Cédula de ciudadanía','Correo electrónico','Actividad','Estado de entrega','Estado de calificación','Nota','Estado Moodle','ID Moodle'];
  const rows=data.map(row=>[
    row.courseName||'',
    row.groupName||'',
    row.fullname||'',
    idByUser.get(String(row.userId||row.profileUrl||row.fullname))||clean(row.citizenId||''),
    emailByUser.get(String(row.userId||row.profileUrl||row.fullname))||validEmail(row.email),
    row.activityName||'',
    gradingDeliveryLabel(row),
    gradingReviewLabel(row),
    row.gradeText||'',
    row.statusText||'',
    row.userId||''
  ]);

  const stamp=new Date().toISOString().slice(0,10);
  downloadCsv('Moodle-Forum-Toolkit-calificaciones-'+stamp+'.csv',headers,rows);
  const found=students.filter(row=>validEmail(emailByUser.get(String(row.userId||row.profileUrl||row.fullname))||row.email)).length;
  const ids=students.filter(row=>/^\d{5,15}$/.test(idByUser.get(String(row.userId||row.profileUrl||row.fullname))||clean(row.citizenId||''))).length;
  return {records:rows.length,students:students.length,emails:found,missing:students.length-found,ids,missingIds:students.length-ids};
}

function createGradingDashboard(){
  document.getElementById('mft-grading-dashboard')?.remove();
  const ov=document.createElement('div');ov.id='mft-grading-dashboard';
  ov.style.cssText='position:fixed;inset:0;z-index:300000;background:#fff;color:#222;font-family:Arial,sans-serif;display:flex;flex-direction:column;';
  const head=document.createElement('div');head.style.cssText='padding:10px 14px;border-bottom:1px solid #ccc;background:white;display:flex;gap:8px;align-items:center;flex-wrap:wrap;z-index:2;';
  const title=document.createElement('strong');title.textContent='Calificaciones · Moodle Forum Toolkit';title.style.fontSize='16px';
  const deliveryFilter=document.createElement('select');
  deliveryFilter.innerHTML='<option value="all">Todas las entregas</option><option value="notsubmitted">No entregados</option><option value="submitted">Entregados</option>';
  const previousFilter=localStorage.getItem('mft_grading_dashboard_filter')||'all';
  deliveryFilter.value=['notsubmitted','submitted'].includes(previousFilter)?previousFilter:(localStorage.getItem('mft_grading_delivery_filter')||'all');
  const gradingFilter=document.createElement('select');
  gradingFilter.innerHTML='<option value="all">Todas las calificaciones</option><option value="ungraded">No calificados</option><option value="graded">Calificados</option>';
  gradingFilter.value=previousFilter==='graded'?'graded':previousFilter==='requiregrading'?'ungraded':(localStorage.getItem('mft_grading_review_filter')||'all');
  const courseFilter=document.createElement('select'),activityFilter=document.createElement('select'),groupFilter=document.createElement('select');
  const search=document.createElement('input');search.type='search';search.placeholder='Buscar nombre o ID Moodle...';search.style.cssText='padding:6px;min-width:190px;';
  const refresh=button('Actualizar',COLOR.purple),exportAll=button('Exportar todos CSV',COLOR.green),folderBtn=button('Seleccionar carpeta',COLOR.gray),downloadFiltered=button('Descargar adjuntos filtrados',COLOR.blue),downloadGroup=button('Descargar grupo',COLOR.gray),configure=button('Configurar actividades',COLOR.gray),close=button('Cerrar',COLOR.gray);
  const summary=document.createElement('span');summary.style.cssText='font-size:12px;color:#555;margin-left:auto;';
  let downloadDirectory=null;
  folderBtn.onclick=async()=>{
    if(typeof window.showDirectoryPicker!=='function'){
      summary.textContent='Este navegador no permite elegir carpetas. Se conserva la descarga tradicional.';
      return;
    }
    try{
      const handle=await window.showDirectoryPicker({mode:'readwrite'});
      downloadDirectory=handle;
      folderBtn.textContent='Carpeta: '+handle.name;
      folderBtn.title='Destino seleccionado: '+handle.name+'. Vuelva a pulsar para cambiarlo.';
      folderBtn.style.background=COLOR.green;
      summary.textContent='Carpeta seleccionada. Las descargas masivas omitirán archivos existentes con nombre coincidente y tamaño mayor que cero.';
    }catch(error){
      if(error?.name!=='AbortError')summary.textContent='No se pudo seleccionar la carpeta: '+error.message;
    }
  };
  head.append(title,deliveryFilter,gradingFilter,courseFilter,activityFilter,groupFilter,search,refresh,exportAll,folderBtn,downloadFiltered,downloadGroup,configure,summary,close);

  const body=document.createElement('div');body.style.cssText='display:grid;grid-template-columns:minmax(390px,42%) 1fr;min-height:0;flex:1;';
  const left=document.createElement('div');left.style.cssText='border-right:1px solid #ccc;overflow:auto;padding:10px;background:#fafafa;';
  const right=document.createElement('div');right.style.cssText='position:relative;min-width:0;background:white;';
  const hint=document.createElement('div');hint.style.cssText='padding:24px;color:#555;line-height:1.5;';
  hint.innerHTML='<strong>Calificaciones centralizadas</strong><br>La actualización recorre todas las actividades activas configuradas y todos sus grupos. Seleccione un estudiante a la izquierda para abrir a la derecha el calificador nativo de Moodle, incluida la rúbrica y la retroalimentación.';
  const frame=document.createElement('iframe');frame.id='mft-grading-frame';frame.style.cssText='display:none;width:100%;height:100%;border:0;background:white;';
  right.append(hint,frame);body.append(left,right);ov.append(head,body);document.body.appendChild(ov);

  let data=[],units=[],targets=[],errors=[],selected='';

  const focusGradingSearch=()=>{
    if(!ov.isConnected||document.getElementById('mft-grading-shortcuts')||document.getElementById('mft-environment-config'))return;
    const applyFocus=()=>{
      if(!ov.isConnected||document.getElementById('mft-grading-shortcuts')||document.getElementById('mft-environment-config'))return;
      try{
        search.focus({preventScroll:true});
        search.select();
      }catch{
        search.focus();
      }
    };
    applyFocus();
    setTimeout(applyFocus,80);
    setTimeout(applyFocus,250);
  };
  const gradingVisibilityFocus=()=>{if(document.visibilityState==='visible')focusGradingSearch();};
  window.addEventListener('focus',focusGradingSearch);
  window.addEventListener('pageshow',focusGradingSearch);
  document.addEventListener('visibilitychange',gradingVisibilityFocus);

  function fillSelect(select,label,items,valueKey,textFn){
    const previous=select.value;
    select.innerHTML='';
    const all=document.createElement('option');all.value='';all.textContent=label;select.appendChild(all);
    const seen=new Set();
    for(const item of items){
      const value=String(item[valueKey]||'');if(!value||seen.has(value))continue;seen.add(value);
      const option=document.createElement('option');option.value=value;option.textContent=textFn(item);select.appendChild(option);
    }
    if([...select.options].some(o=>o.value===previous))select.value=previous;
  }

  function rebuildFilters(){
    fillSelect(courseFilter,'Todas las aulas',targets,'courseId',x=>x.courseName||('Aula '+x.courseId));
    const activities=targets.filter(x=>!courseFilter.value||String(x.courseId)===courseFilter.value);
    fillSelect(activityFilter,'Todas las actividades',activities,'uid',x=>x.name);
    const unitOptions=units.filter(u=>(!courseFilter.value||String(u.courseId)===courseFilter.value)&&(!activityFilter.value||u.targetUid===activityFilter.value));
    fillSelect(groupFilter,'Todos los grupos',unitOptions,'key',u=>u.groupName);
  }

  function matches(row){
    if(deliveryFilter.value==='notsubmitted'&&!row.notSubmitted)return false;
    if(deliveryFilter.value==='submitted'&&!row.submitted)return false;
    if(gradingFilter.value==='graded'&&!row.graded)return false;
    if(gradingFilter.value==='ungraded'&&row.graded)return false;
    if(courseFilter.value&&String(row.courseId)!==courseFilter.value)return false;
    if(activityFilter.value&&row.targetUid!==activityFilter.value)return false;
    if(groupFilter.value&&row.unitKey!==groupFilter.value)return false;
    const rawQuery=clean(search.value);
    const q=norm(rawQuery);
    const idMatch=/^\d+$/.test(rawQuery)&&String(row.userId||'')===rawQuery;
    return !q||idMatch||norm([row.fullname,row.userId,row.email,row.statusText,row.gradeText,row.courseName,row.activityName,row.groupName].join(' ')).includes(q);
  }

  function render(){
    left.innerHTML='';
    const visible=data.filter(matches);
    const notSubmitted=visible.filter(x=>x.notSubmitted).length,graded=visible.filter(x=>x.graded).length,ungraded=visible.filter(x=>!x.graded).length;
    const classrooms=new Set(visible.map(x=>x.courseId).filter(Boolean)).size,groups=new Set(visible.map(x=>x.unitKey).filter(Boolean)).size,activities=new Set(visible.map(x=>x.targetUid).filter(Boolean)).size;
    const uniqueStudents=new Set(visible.map(x=>(x.courseId||'')+'::'+(x.userId||normName(x.fullname))).filter(Boolean)).size;
    const forumGroupUnits=units.filter(u=>String(u.groupSource||'').startsWith('foro')).length;
    const singleGroupUnits=units.filter(u=>u.groupSource==='foro-unico').length;
    summary.textContent=uniqueStudents+' estudiante(s) · '+visible.length+' registro(s) · '+classrooms+' aula(s) · '+activities+' actividad(es) · '+groups+' grupo(s)'+(forumGroupUnits?' ('+forumGroupUnits+' detectados desde Foros'+(singleGroupUnits?', '+singleGroupUnits+' grupo único':'')+')':'')+' · '+notSubmitted+' sin entrega · '+ungraded+' no calificados · '+graded+' calificados'+(errors.length?' · '+errors.length+' error(es)':'');
    if(!visible.length){
      const p=document.createElement('p');p.textContent='No hay estudiantes que coincidan con los filtros seleccionados.';left.appendChild(p);
    }else{
      for(const row of visible){
        const card=document.createElement('div');card.style.cssText='padding:9px;margin-bottom:7px;border:1px solid '+(selected===row.graderUrl?'#1976d2':'#ddd')+';border-radius:7px;background:white;';
        const context=document.createElement('div');context.style.cssText='font-size:11px;color:#666;margin-bottom:4px;font-weight:600;';context.textContent=(row.courseName||'Aula')+' · '+(row.activityName||'Actividad')+' · '+(row.groupName||'Grupo');
        const name=document.createElement('strong');name.textContent=row.fullname;
        const idLine=document.createElement('div');idLine.style.cssText='font-size:11px;color:#777;margin-top:2px;';idLine.textContent='ID Moodle: '+(row.userId||'no disponible');
        const state=document.createElement('div');state.style.cssText='font-size:12px;margin-top:4px;line-height:1.35;color:#555;';
        const badge=row.notSubmitted?'⚠ Sin entrega':row.requiresGrading?'🟠 Pendiente de calificar':row.graded?'✅ Calificado':'Entrega registrada';
        state.textContent=badge+' · Nota: '+row.gradeText+' · '+row.statusText;
        const actions=document.createElement('div');actions.style.cssText='display:flex;gap:6px;align-items:flex-start;flex-wrap:wrap;margin-top:7px;';
        const open=button(row.notSubmitted?'Calificar / aplicar 0':'Calificar',row.notSubmitted?COLOR.orange:COLOR.blue);
        open.onclick=()=>{selected=row.graderUrl;hint.style.display='none';frame.style.display='block';frame.src=row.graderUrl;render();};
        const attachmentsUi=gradingAttachmentsUi(row);
        actions.append(open,attachmentsUi);
        card.append(context,name,idLine,state,actions);left.appendChild(card);
      }
    }
    if(errors.length){
      const details=document.createElement('details');details.style.cssText='margin-top:10px;color:#8a4b00;';
      const sum=document.createElement('summary');sum.textContent='Ver '+errors.length+' error(es) de lectura';
      details.appendChild(sum);
      for(const err of errors){const d=document.createElement('div');d.style.cssText='font-size:12px;margin:5px 0;';d.textContent=(err.target?.courseName||'Aula')+' · '+(err.target?.name||'Actividad')+(err.unit?' · '+err.unit.groupName:'')+': '+err.error;details.appendChild(d);}
      left.appendChild(details);
    }
  }

  async function reload(){
    if(refresh.disabled)return;
    refresh.disabled=true;configure.disabled=true;left.innerHTML='<p>Recorriendo aulas, actividades y grupos configurados...</p>';summary.textContent='';
    localStorage.setItem('mft_grading_delivery_filter',deliveryFilter.value);
    localStorage.setItem('mft_grading_review_filter',gradingFilter.value);
    try{
      const result=await loadCentralGradingOverview('all',text=>summary.textContent=text);
      data=result.rows;units=result.units;targets=result.targets;errors=result.errors;
      rebuildFilters();render();
    }catch(error){
      data=[];units=[];targets=[];errors=[];left.innerHTML='';
      const p=document.createElement('p');p.style.color=COLOR.red;p.textContent='No fue posible cargar las calificaciones: '+error.message;left.appendChild(p);
      summary.textContent='';
    }finally{refresh.disabled=false;configure.disabled=false;}
  }

  deliveryFilter.onchange=()=>{localStorage.setItem('mft_grading_delivery_filter',deliveryFilter.value);render();};
  gradingFilter.onchange=()=>{localStorage.setItem('mft_grading_review_filter',gradingFilter.value);render();};
  courseFilter.onchange=()=>{rebuildFilters();render();};
  activityFilter.onchange=()=>{rebuildFilters();render();};
  groupFilter.onchange=render;
  search.addEventListener('input',render);
  refresh.onclick=reload;
  exportAll.onclick=async()=>{
    if(!data.length)return alert('Primero pulse Actualizar para cargar los registros.');
    exportAll.disabled=true;
    const previous=summary.textContent;
    try{
      const result=await exportAllGradingRowsCsv(data,text=>summary.textContent=text);
      summary.textContent=`CSV exportado: ${result.records} registro(s), ${result.students} estudiante(s), ${result.emails} correo(s), ${result.ids} cédula(s) encontradas${result.missing?', '+result.missing+' sin correo visible':''}${result.missingIds?', '+result.missingIds+' sin cédula visible':''}.`;
    }catch(error){
      summary.textContent='Error al exportar: '+error.message;
    }finally{
      exportAll.disabled=false;
      if(!summary.textContent)setTimeout(()=>summary.textContent=previous,1000);
    }
  };
  downloadFiltered.onclick=async()=>{
    const rows=data.filter(matches);
    if(!rows.length)return alert('No hay estudiantes visibles con los filtros actuales.');
    downloadFiltered.disabled=true;downloadGroup.disabled=true;
    try{
      const files=await collectGradingAttachments(rows,text=>summary.textContent=text);
      if(!files.length)throw new Error('No se encontraron adjuntos entre los registros filtrados.');
      if(!confirm('Se encontraron '+files.length+' archivo(s) adjunto(s) en '+rows.length+' registro(s) filtrado(s).\n\n¿Iniciar las descargas?'))return;
      const result=await triggerBulkDownloads(files,text=>summary.textContent=text,downloadDirectory);
      summary.textContent=(result.traditional?'Descargas solicitadas a Chrome: ':'Descarga verificada en carpeta: ')+result.downloaded+' nuevo(s), '+result.skipped+' omitido(s), '+result.failed+' fallido(s).';
    }catch(error){
      summary.textContent='Adjuntos: '+error.message;
    }finally{
      downloadFiltered.disabled=false;downloadGroup.disabled=false;
    }
  };

  downloadGroup.onclick=async()=>{
    if(!groupFilter.value)return alert('Seleccione primero un grupo en el filtro “Todos los grupos”.');
    const rows=data.filter(row=>row.unitKey===groupFilter.value)
      .filter(row=>{
        if(deliveryFilter.value==='notsubmitted'&&!row.notSubmitted)return false;
        if(deliveryFilter.value==='submitted'&&!row.submitted)return false;
        if(gradingFilter.value==='graded'&&!row.graded)return false;
        if(gradingFilter.value==='ungraded'&&row.graded)return false;
        if(courseFilter.value&&String(row.courseId)!==courseFilter.value)return false;
        if(activityFilter.value&&row.targetUid!==activityFilter.value)return false;
        const rawQuery=clean(search.value);
        const q=norm(rawQuery);
        const idMatch=/^\d+$/.test(rawQuery)&&String(row.userId||'')===rawQuery;
        return !q||idMatch||norm([row.fullname,row.userId,row.email,row.statusText,row.gradeText,row.courseName,row.activityName,row.groupName].join(' ')).includes(q);
      });
    if(!rows.length)return alert('No hay estudiantes del grupo que coincidan con los filtros actuales.');
    downloadFiltered.disabled=true;downloadGroup.disabled=true;
    try{
      const files=await collectGradingAttachments(rows,text=>summary.textContent=text);
      if(!files.length)throw new Error('No se encontraron adjuntos en el grupo seleccionado.');
      const groupName=units.find(u=>u.key===groupFilter.value)?.groupName||'grupo seleccionado';
      if(!confirm('Grupo: '+groupName+'\nArchivos encontrados: '+files.length+'.\n\n¿Iniciar las descargas?'))return;
      const result=await triggerBulkDownloads(files,text=>summary.textContent=text,downloadDirectory);
      summary.textContent='Grupo '+groupName+': '+result.downloaded+' nuevo(s), '+result.skipped+' omitido(s), '+result.failed+' fallido(s).'+(result.traditional?' Descargas gestionadas por Chrome.':' Archivos verificados en carpeta.');
    }catch(error){
      summary.textContent='Adjuntos del grupo: '+error.message;
    }finally{
      downloadFiltered.disabled=false;downloadGroup.disabled=false;
    }
  };

  configure.onclick=()=>{
    if(refresh.disabled||exportAll.disabled||downloadFiltered.disabled||downloadGroup.disabled)return;
    showGradingShortcuts({onApply:items=>{
      if(!ov.isConnected||refresh.disabled)return false;
      const activeIds=new Set(items.filter(x=>x.active).map(x=>x.uid));
      const current=data.find(x=>x.graderUrl===selected);
      const removeCurrent=!!(selected&&(!current||!activeIds.has(current.targetUid)));
      if(removeCurrent&&!window.confirm('La actividad del estudiante abierto ya no está seleccionada. Se cerrará su calificador. Verifique que guardó cualquier cambio. ¿Continuar?'))return false;
      saveGradingTargets(items);
      if(removeCurrent){
        selected='';frame.removeAttribute('src');frame.style.display='none';hint.style.display='';
      }
      reload();return true;
    }});
  };
  close.onclick=()=>{
    window.removeEventListener('focus',focusGradingSearch);
    window.removeEventListener('pageshow',focusGradingSearch);
    document.removeEventListener('visibilitychange',gradingVisibilityFocus);
    ov.remove();
  };
  focusGradingSearch();
  reload();
}

function createGradingOverviewPanel(){
  if(document.getElementById('mft-grading-overview-panel'))return;
  const panel=document.createElement('div');panel.id='mft-grading-overview-panel';
  panel.style.cssText='position:fixed;right:12px;bottom:12px;z-index:99999;width:min(390px,calc(100vw - 24px));max-height:85vh;background:white;color:#222;border:1px solid #aaa;border-radius:9px;box-shadow:0 3px 12px #0003;font-family:Arial,sans-serif;box-sizing:border-box;';
  const content=document.createElement('div');content.id='mft-grading-overview-content';
  const info=document.createElement('div');info.style.cssText='font-size:12px;line-height:1.45;margin-bottom:8px;';
  info.innerHTML='<strong>Calificaciones de la actividad</strong><br>Filtre estudiantes y mantenga la rúbrica de Moodle abierta en la misma vista.';
  const open=button('Abrir panel de calificaciones',COLOR.blue);open.style.cssText+='width:100%;padding:8px;box-sizing:border-box;';
  open.onclick=createGradingDashboard;
  const donation=createDonationBanner();
  content.append(info,open,donation);
  attachCollapsiblePanel(panel,content,'mft_grading_overview_collapsed_v1');
  document.body.appendChild(panel);
}

function gradingRoute(){
  return /\/mod\/assign\/view\.php$/i.test(location.pathname) &&
    new URL(location.href).searchParams.get('action')==='grader';
}

function gradingStudentName(){
  const candidates=[
    document.querySelector('[data-region="user-info"] h3'),
    document.querySelector('.userheading h2'),
    document.querySelector('.gradingform .fullname'),
    document.querySelector('h2')
  ];
  for(const node of candidates){const value=clean(node?.textContent||'');if(value)return value;}
  return 'el estudiante actual';
}

function dispatchFieldChange(field){
  field.dispatchEvent(new Event('input',{bubbles:true}));
  field.dispatchEvent(new Event('change',{bubbles:true}));
}

function formatRecoveryDate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return '';
  const [y,m,d]=value.split('-').map(Number);
  return new Intl.DateTimeFormat('es-CO',{day:'numeric',month:'long',year:'numeric'}).format(new Date(y,m-1,d));
}

function gradingFeedbackHtml(recoveryDate='',includeRecovery=true){
  const dateText=formatRecoveryDate(recoveryDate);
  const recovery=includeRecovery&&dateText?`
<tr>
<td style="padding:0 35px 25px;">
<div style="background-color:#fff9e6;border-left:4px solid #ffcc00;padding:12px 20px;">
<p style="margin:0;font-size:14px;color:#856404;">
<strong>Oportunidad de recuperación:</strong> Se brinda mediación de tiempo para la entrega del producto, con plazo máximo ${esc(dateText)}.
</p>
<p style="margin:8px 0 0;font-size:14px;color:#856404;">La entrega se realiza por este mismo medio.</p>
</div>
</td>
</tr>`:'';
  return `
<table style="background-color:#f0f2f5;width:100%;border-collapse:collapse;font-family:'Segoe UI',Arial,sans-serif;padding:20px;">
<tbody><tr><td style="padding:20px 0;" align="center">
<table style="background-color:#ffffff;width:95%;max-width:750px;border-radius:12px;overflow:hidden;box-shadow:0 4px 15px rgba(0,0,0,0.08);border-collapse:collapse;">
<tbody>
<tr><td style="padding:15px 30px;border-bottom:1px solid #f0f0f0;">
<div style="font-size:22px;font-weight:700;color:#003057;letter-spacing:.5px;">UNAD</div>
</td></tr>
<tr><td style="padding:25px 35px;">
<p style="margin:0 0 15px;color:#003057;font-size:17px;"><strong>Cordial saludo,</strong></p>
<p style="margin:0;color:#444;font-size:15px;line-height:1.5;">Al revisar el entorno de evaluación, no se evidencia una entrega válida de la actividad. Por tal motivo, y respetando los tiempos establecidos, la calificación asignada para esta tarea es de <strong>0 puntos, marcada como reprobada.</strong></p>
</td></tr>
${recovery}
</tbody></table>
</td></tr></tbody></table>`;
}

function setGradingFeedback(html){
  const tinymce=PAGE.tinymce||window.tinymce;
  const editor=tinymce?.get?.('id_assignfeedbackcomments_editor') ||
    tinymce?.editors?.find?.(e=>/assignfeedbackcomments_editor/i.test(e.id||''));
  if(editor){editor.setContent(html);editor.save();return true;}
  const field=document.querySelector('textarea[name="assignfeedbackcomments_editor[text]"],textarea#id_assignfeedbackcomments_editor');
  if(field){field.value=html;dispatchFieldChange(field);return true;}
  const atto=document.querySelector('[contenteditable="true"][id*="assignfeedbackcomments"]');
  if(atto){atto.innerHTML=html;atto.dispatchEvent(new Event('input',{bubbles:true}));return true;}
  return false;
}


function noDeliveryTemplateId(){
  const cmid=assignmentCmid();
  return /^\d+$/.test(cmid||'')?String(cmid):'default';
}

function readNoDeliveryTemplates(){
  try{
    const raw=GM_getValue(GRADING_KEYS.noDeliveryTemplates,{});
    return raw&&typeof raw==='object'&&!Array.isArray(raw)?raw:{};
  }catch{return {};}
}

function readNoDeliveryTemplate(){
  const store=readNoDeliveryTemplates();
  return store?.[location.origin]?.[noDeliveryTemplateId()]||null;
}

function saveNoDeliveryTemplate(template){
  const store=readNoDeliveryTemplates();
  if(!store[location.origin]||typeof store[location.origin]!=='object')store[location.origin]={};
  store[location.origin][noDeliveryTemplateId()]={...template,updatedAt:Date.now()};
  GM_setValue(GRADING_KEYS.noDeliveryTemplates,store);
}

function gradingFeedbackText(){
  const tinymce=PAGE.tinymce||window.tinymce;
  const editor=tinymce?.get?.('id_assignfeedbackcomments_editor') ||
    tinymce?.editors?.find?.(e=>/assignfeedbackcomments_editor/i.test(e.id||''));
  let html='';
  if(editor)html=editor.getContent()||'';
  else{
    const field=document.querySelector('textarea[name="assignfeedbackcomments_editor[text]"],textarea#id_assignfeedbackcomments_editor');
    if(field)html=field.value||'';
    else html=document.querySelector('[contenteditable="true"][id*="assignfeedbackcomments"]')?.innerHTML||'';
  }
  if(!html)return '';
  const div=document.createElement('div');div.innerHTML=html;
  return clean(div.innerText||div.textContent||html);
}

function setGradingFeedbackText(text){
  const html=esc(String(text||'')).replace(/\n/g,'<br>');
  return setGradingFeedback(html);
}

function gradingStudentKey(){
  try{
    const u=new URL(location.href);
    const user=u.searchParams.get('userid')||'';
    const row=u.searchParams.get('rownum')||'';
    const name=gradingStudentName();
    return [user,row,name].join('::');
  }catch{
    return gradingStudentName();
  }
}

function gradingCriterionTitle(row,index){
  const title=clean(
    row.querySelector('.criterionshortname')?.textContent||
    row.querySelector('.criterionname')?.textContent||
    row.querySelector('.criteriondescription')?.textContent||
    row.querySelector('.description')?.textContent||
    ''
  );
  return (title||('Criterio '+(index+1))).slice(0,220);
}

function gradingCriterionModels(){
  const rows=[...document.querySelectorAll('tr.criterion')].filter(row=>
    row.querySelector('input[id*="-criteria-"][id$="-score"],textarea[id*="-criteria-"][id$="-remark"],input[type="radio"][name*="[criteria]"][name$="[levelid]"]')
  );
  return rows.map((row,index)=>{
    const scoreInput=row.querySelector('input[id*="-criteria-"][id$="-score"]');
    const remarkInput=row.querySelector('textarea[id*="-criteria-"][id$="-remark"]');
    const radios=[...row.querySelectorAll('input[type="radio"][name*="[criteria]"][name$="[levelid]"]')];
    const maxText=clean(row.querySelector('.criteriondescriptionscore')?.textContent||scoreInput?.closest('td')?.textContent||'');
    const maxMatch=maxText.match(/\/\s*(-?\d+(?:[.,]\d+)?)/);
    const maxScore=maxMatch?Number(maxMatch[1].replace(',','.')):null;
    const levels=radios.map(radio=>{
      const cell=radio.closest('.level,td')||radio.parentElement;
      const scoreText=clean(cell?.querySelector('.scorevalue,.score')?.textContent||'');
      const label=clean(cell?.textContent||scoreText||radio.value);
      return {value:String(radio.value),scoreText,label:label.slice(0,180),radio};
    });
    return {row,index,title:gradingCriterionTitle(row,index),scoreInput,remarkInput,radios,levels,maxScore};
  });
}

function gradingRubricImportStorageKey(){
  // El CSV de rúbrica pertenece a la sesión de calificación de la actividad,
  // no al estudiante actualmente abierto. sessionStorage se conserva al
  // navegar/recargar dentro de la misma pestaña y se limpia al cerrar la sesión.
  return 'mft_grading_rubric_import_session_'+location.origin+'_'+(assignmentCmid()||'default');
}

function normalizeCsvHeader(value){
  return norm(value||'').replace(/[^a-z0-9]+/g,' ').trim();
}

function parseCsvRows(text){
  const source=String(text||'').replace(/^\uFEFF/,'');
  const firstLine=source.split(/\r?\n/,1)[0]||'';
  const counts={
    ';':(firstLine.match(/;/g)||[]).length,
    ',':(firstLine.match(/,/g)||[]).length,
    '\t':(firstLine.match(/\t/g)||[]).length
  };
  const delimiter=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0]?.[0]||';';
  const rows=[];let row=[],field='',quoted=false;
  for(let i=0;i<source.length;i++){
    const ch=source[i];
    if(ch==='"'){
      if(quoted&&source[i+1]==='"'){field+='"';i++;}
      else quoted=!quoted;
      continue;
    }
    if(!quoted&&ch===delimiter){row.push(field);field='';continue;}
    if(!quoted&&(ch==='\n'||ch==='\r')){
      if(ch==='\r'&&source[i+1]==='\n')i++;
      row.push(field);field='';
      if(row.some(v=>String(v).trim()!==''))rows.push(row);
      row=[];continue;
    }
    field+=ch;
  }
  row.push(field);
  if(row.some(v=>String(v).trim()!==''))rows.push(row);
  if(!rows.length)return {headers:[],records:[]};
  const headers=rows[0].map(v=>clean(v));
  const records=rows.slice(1).map(values=>{
    const out={};
    headers.forEach((h,i)=>out[h]=clean(values[i]??''));
    return out;
  });
  return {headers,records};
}

function googleSheetExportInfo(value){
  const raw=clean(value||'');
  if(!raw)throw new Error('Pegue la URL del Google Sheet.');
  let u;
  try{u=new URL(raw);}catch{throw new Error('La URL de Google Sheets no es válida.');}
  if(u.hostname!=='docs.google.com'||!u.pathname.includes('/spreadsheets/d/')){
    throw new Error('Use un enlace de Google Sheets (docs.google.com/spreadsheets/d/...).');
  }
  const m=u.pathname.match(/\/spreadsheets\/d\/([^/]+)/i);
  const spreadsheetId=m?.[1]||'';
  if(!spreadsheetId)throw new Error('No se pudo identificar el ID del Google Sheet.');
  let gid=u.searchParams.get('gid')||'';
  if(!gid){
    const hm=String(u.hash||'').match(/(?:^#|[&#])gid=(\d+)/i);
    gid=hm?.[1]||'';
  }
  const base='https://docs.google.com/spreadsheets/d/'+encodeURIComponent(spreadsheetId);
  const gvizUrl=base+'/gviz/tq?tqx=out:csv&headers=1'+(gid?'&gid='+encodeURIComponent(gid):'');
  const exportUrl=base+'/export?format=csv'+(gid?'&gid='+encodeURIComponent(gid):'');
  return {spreadsheetId,gid,gvizUrl,exportUrl,sourceUrl:raw};
}

function gmRequestText(url){
  return new Promise((resolve,reject)=>{
    GM_xmlhttpRequest({
      method:'GET',
      url,
      anonymous:false,
      timeout:30000,
      headers:{'Accept':'text/csv,text/plain,*/*'},
      onload:response=>{
        const text=String(response.responseText||'');
        if(response.status<200||response.status>=300){
          reject(new Error('Google devolvió HTTP '+response.status+' al consultar '+url+'.'));
          return;
        }
        const ct=String(response.responseHeaders||'').toLowerCase();
        if(/<!doctype html|<html/i.test(text)||/text\/html/.test(ct)){
          reject(new Error('Google devolvió HTML en lugar del contenido CSV.'));
          return;
        }
        if(!text.trim()){
          reject(new Error('Google devolvió una respuesta vacía.'));
          return;
        }
        resolve(text);
      },
      ontimeout:()=>reject(new Error('La consulta a Google Sheets superó el tiempo de espera.')),
      onerror:()=>reject(new Error('Tampermonkey bloqueó o no pudo completar la solicitud a '+url+'.'))
    });
  });
}

async function loadGoogleSheetRubricImport(url){
  const info=googleSheetExportInfo(url);
  let text='',lastError=null,usedUrl='';
  for(const candidate of [info.exportUrl,info.gvizUrl]){
    try{
      text=await gmRequestText(candidate);
      usedUrl=candidate;
      break;
    }catch(error){
      lastError=error;
    }
  }
  if(!text){
    throw new Error((lastError?.message||'No fue posible leer Google Sheets.')+' Verifique que el enlace tenga acceso general como Lector o que la cuenta de Google abierta tenga permiso.');
  }
  const parsed=parseCsvRows(text);
  if(!parsed.headers.length||!parsed.records.length)throw new Error('La pestaña de Google Sheets no contiene encabezados y estudiantes legibles.');
  const payload={
    source:'gsheet',
    sourceUrl:info.sourceUrl,
    spreadsheetId:info.spreadsheetId,
    gid:info.gid,
    readUrl:usedUrl,
    name:'Google Sheet',
    headers:parsed.headers,
    records:parsed.records,
    loadedAt:Date.now()
  };
  saveGradingRubricImport(payload);
  return payload;
}

function saveGradingRubricImport(payload){
  sessionStorage.setItem(gradingRubricImportStorageKey(),JSON.stringify(payload||{}));
}

function readGradingRubricImport(){
  try{
    const raw=sessionStorage.getItem(gradingRubricImportStorageKey());
    const data=raw?JSON.parse(raw):null;
    return data&&Array.isArray(data.records)?data:null;
  }catch{return null;}
}

function clearGradingRubricImport(){
  sessionStorage.removeItem(gradingRubricImportStorageKey());
}

function importedRecordValue(record,candidates=[]){
  const entries=Object.entries(record||{});
  for(const candidate of candidates){
    const wanted=normalizeCsvHeader(candidate);
    const found=entries.find(([key])=>normalizeCsvHeader(key)===wanted);
    if(found&&clean(found[1])!=='')return clean(found[1]);
  }
  return '';
}

function currentGradingStudentId(){
  try{return new URL(location.href).searchParams.get('userid')||'';}catch{return '';}
}

function canonicalImportedMoodleId(value){
  let raw=clean(value);
  if(/^\d{1,3}(?:[., ]\d{3})+$/.test(raw))raw=raw.replace(/[., ]/g,'');
  else if(/^\d+[.,]0+$/.test(raw))raw=raw.replace(/[.,]0+$/,'');
  return /^\d+$/.test(raw)?raw.replace(/^0+(?=\d)/,''):'';
}
function importedMoodleId(record){
  return importedRecordValue(record,['ID Moodle','Moodle ID','userid','ID']);
}
function findImportedGradingRecords(records){
  const all=records||[];
  const userId=canonicalImportedMoodleId(currentGradingStudentId());
  const studentName=normName(gradingStudentName());
  const sameName=record=>!!studentName&&studentName!=='EL ESTUDIANTE ACTUAL'&&normName(importedRecordValue(record,['Nombre completo','Estudiante','Nombre','Nombre estudiante']))===studentName;
  const hasIds=all.some(record=>!!importedMoodleId(record));
  if(userId){
    const byId=all.filter(record=>canonicalImportedMoodleId(importedMoodleId(record))===userId);
    if(byId.length){
      return all.filter(record=>canonicalImportedMoodleId(importedMoodleId(record))===userId||(!importedMoodleId(record)&&sameName(record)));
    }
  }
  if(hasIds)return [];
  return all.filter(sameName);
}
function importedGradingRecordLabel(record,index){
  const parts=['Evaluación '+(index+1)];
  if(!importedMoodleId(record))parts.push('Sin ID Moodle: verificar identidad');
  for(const fields of [
    ['Actividad','Reto','Nombre de actividad'],
    ['Intento','Entrega','Versión','Fecha de entrega'],
    ['Estado de revisión','Situación','Estado','Estado de evaluación'],
    ['Total final /100','Total final','Nota final','Total /100','Nota','Total'],
    ['Nombre del archivo','Archivo']
  ]){
    const value=importedRecordValue(record,fields);
    if(value)parts.push(value.slice(0,75));
  }
  const notes=Object.entries(record||{}).filter(([key,value])=>
    /^(?:c\s*\d+|criterio\s*\d+)\s+(?:nota|puntaje|puntos)(?:\s|$)/.test(normalizeCsvHeader(key))&&clean(value)!==''
  ).map(([key,value])=>clean(key)+': '+clean(value));
  if(notes.length)parts.push(notes.slice(0,6).join(', '));
  return parts.join(' · ');
}

function parseImportedRubricScore(value,model){
  const raw=clean(value).replace(/\u00a0/g,' ').trim();
  if(!raw)return '';
  const normalized=raw.replace(',','.');
  // Admitir «16», «16,0», «16/16», «16 de 16», «16 puntos».
  const match=normalized.match(/^([+-]?\d+(?:\.\d+)?)\s*(?:(?:\/|de)\s*(\d+(?:\.\d+)?)\s*(?:puntos?|pts?)?|(?:puntos?|pts?))?\s*$/i);
  if(!match)return '';
  const number=Number(match[1]);
  if(!Number.isFinite(number)||number<0)return '';
  const max=Number.isFinite(model?.maxScore)?Number(model.maxScore):null;
  if(max!==null&&number>max)return '';
  if(match[2]&&max!==null&&Math.abs(Number(match[2])-max)>0.000001)return '';
  return String(number);
}

function rubricImportScoreSource(record,model){
  const n=model.index+1;
  const entries=Object.entries(record||{});
  // Priorizar el encabezado específico de rúbrica: C1 Nota /16, C1 Nota, etc.
  const patterns=[
    new RegExp('^c\\s*'+n+'\\s+(?:nota|puntaje|puntos|calificacion)(?:\\s|$)'),
    new RegExp('^criterio\\s*'+n+'\\s+(?:nota|puntaje|puntos|calificacion)(?:\\s|$)'),
    new RegExp('^(?:nota|puntaje|puntos|calificacion)\\s+(?:c\\s*'+n+'|criterio\\s*'+n+')(?:\\s|$)'),
    new RegExp('^c\\s*'+n+'\\s+')
  ];
  const excluded=/comentario|observacion|retroalimentacion|feedback|justificacion/;
  for(const pattern of patterns){
    for(const [header,value] of entries){
      const normalized=normalizeCsvHeader(header),raw=clean(value);
      if(!pattern.test(normalized)||excluded.test(normalized)||!raw)continue;
      const parsed=parseImportedRubricScore(raw,model);
      if(parsed!=='')return {header,raw,score:parsed};
    }
  }
  return null;
}

function rubricImportCriterionValue(record,model,type){
  const n=model.index+1;
  const title=clean(model.title||'');
  const suffix=type==='score'?'Nota':'Observación';
  const short=type==='score'
    ?['C'+n+' Nota','Criterio '+n+' Nota','Nota C'+n,'Nota criterio '+n,'Puntaje C'+n,'Puntos C'+n,'C'+n+' Puntaje','C'+n+' Puntos','Criterio '+n+' Puntaje','Criterio '+n+' Puntos']
    :['C'+n+' Observación','Criterio '+n+' Observación','Observación C'+n,'C'+n+' Comentario','Comentario C'+n,'Comentario criterio '+n,'Criterio '+n+' Comentario'];
  if(title)short.unshift(title+' '+suffix,suffix+' '+title);

  if(type==='score'){
    const source=rubricImportScoreSource(record,model);
    if(source)return source.score;
  }
  const direct=importedRecordValue(record,short);
  if(direct!==''){
    if(type==='remark')return direct;
    const number=parseImportedRubricScore(direct,model);
    if(number!=='')return number;
  }

  // Se admiten nombres de encabezados en cualquier posición, como:
  // C1 Estrategia /22, Criterio 1 Puntaje, Puntaje C1, C1 Comentario.
  // Nunca asociamos el total final como nota individual de un criterio.
  const criterionRx=new RegExp('(?:^|\\s)(?:c\\s*'+n+'|criterio\\s*'+n+')(?:\\s|$)');
  for(const [key,value] of Object.entries(record||{})){
    const header=normalizeCsvHeader(key),raw=clean(value);
    if(!criterionRx.test(header)||raw==='')continue;
    const isComment=/comentario|observacion|retroalimentacion|feedback|justificacion/.test(header);
    if(type==='remark'&&isComment)return raw;
    if(type==='score'&&!isComment){
      const number=parseImportedRubricScore(raw,model);
      if(number!=='')return number;
    }
  }
  return '';
}

function rubricImportCoverage(record,models=gradingCriterionModels()){
  const scores=[],remarks=[];
  for(const model of models){
    if(rubricImportCriterionValue(record,model,'score')!=='')scores.push(model.index+1);
    if(rubricImportCriterionValue(record,model,'remark')!=='')remarks.push(model.index+1);
  }
  const feedback=!!rubricImportFeedbackValue(record);
  const missingScores=models.filter(model=>!scores.includes(model.index+1)).map(model=>model.index+1);
  return {scores,remarks,feedback,total:scores.length+remarks.length+(feedback?1:0),missingScores};
}

function rubricImportFeedbackValue(record){
  return importedRecordValue(record,['Retroalimentación','Comentarios de retroalimentación','Comentario general','Feedback','Retroalimentación general']);
}

function rubricImportTemplateHeaders(models){
  const headers=['ID Moodle','Correo electrónico','Nombre completo'];
  for(const model of models){
    const n=model.index+1;
    headers.push('C'+n+' Nota','C'+n+' Observación');
  }
  headers.push('Retroalimentación');
  return headers;
}

function downloadCurrentRubricImportTemplate(){
  const models=gradingCriterionModels();
  if(!models.length)throw new Error('No se detectaron criterios de rúbrica.');
  const headers=rubricImportTemplateHeaders(models);
  const row=[currentGradingStudentId(),' ',gradingStudentName()];
  for(const model of models)row.push('','');
  row.push('');
  downloadCsv('Plantilla-rubrica-'+(assignmentCmid()||'actividad')+'.csv',headers,[row]);
}

function ensureGradingNotifyStudent(){
  const selectors=[
    'input#id_sendstudentnotifications',
    'input[name="sendstudentnotifications"]',
    'input[name*="sendstudentnotifications"]',
    'input[id*="sendstudentnotifications"]'
  ];
  let checkbox=null;
  for(const selector of selectors){
    checkbox=document.querySelector(selector);
    if(checkbox)break;
  }
  if(!checkbox){
    for(const label of document.querySelectorAll('label')){
      if(!/notificar\s+al\s+estudiante|notify\s+student/i.test(clean(label.textContent||'')))continue;
      const forId=label.getAttribute('for');
      checkbox=(forId&&document.getElementById(forId))||label.querySelector('input[type="checkbox"]');
      if(checkbox)break;
    }
  }
  if(checkbox&&checkbox.type==='checkbox'&&!checkbox.checked){
    checkbox.checked=true;
    dispatchFieldChange(checkbox);
    try{checkbox.dispatchEvent(new Event('click',{bubbles:true}));}catch{}
  }
  return !!checkbox;
}

function createCompactGradingTemplate(statusTarget,options={}){
  const details=document.createElement('details');details.open=true;details.style.cssText='margin-top:8px;border:1px solid #d8dde4;border-radius:7px;padding:8px;background:#fafafa;';
  const summary=document.createElement('summary');summary.textContent='Plantilla resumida de criterios';summary.style.cssText='cursor:pointer;font-weight:700;color:#003057;';
  const importState=document.createElement('div');importState.style.cssText='font-size:12px;font-weight:700;line-height:1.35;margin:7px 0;padding:6px 8px;border-radius:5px;background:#f2f4f7;color:#555;';
  importState.textContent='Sin CSV o Google Sheet precargado';
  const duplicateBox=document.createElement('div');duplicateBox.style.cssText='display:none;border:1px solid #e9bf67;background:#fff9e9;border-radius:6px;padding:8px;margin:7px 0;';
  const duplicateLabel=document.createElement('label');duplicateLabel.textContent='Varias evaluaciones del mismo estudiante: seleccione cuál desea utilizar';duplicateLabel.style.cssText='display:block;font-size:12px;font-weight:700;margin-bottom:5px;';
  const duplicateSelect=document.createElement('select');duplicateSelect.style.cssText='width:100%;padding:7px;box-sizing:border-box;font-size:12px;';
  duplicateBox.append(duplicateLabel,duplicateSelect);
  const help=document.createElement('div');help.style.cssText='font-size:11px;color:#666;line-height:1.4;margin:7px 0;';help.textContent='Use estos mismos campos para cualquier calificación. “Prellenar No enviado” carga 0, observaciones y retroalimentación guardadas; luego puede editar antes de aplicar.';
  const list=document.createElement('div'),actions=document.createElement('div'),total=document.createElement('div');
  actions.style.cssText='display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;';
  total.style.cssText='font-size:12px;font-weight:600;margin-top:6px;color:#555;';
  const feedbackBox=document.createElement('div');feedbackBox.style.cssText='margin-top:10px;padding-top:8px;border-top:1px solid #d8dde4;';
  const feedbackLabel=document.createElement('label');feedbackLabel.textContent='Comentarios de retroalimentación';feedbackLabel.style.cssText='display:block;font-size:12px;font-weight:700;color:#003057;margin-bottom:5px;';
  const feedback=document.createElement('textarea');feedback.placeholder='Comentario general de retroalimentación para este estudiante';feedback.style.cssText='width:100%;min-height:76px;padding:6px;box-sizing:border-box;';
  const feedbackHelp=document.createElement('div');feedbackHelp.textContent='Si conserva sin cambios el comentario prellenado, se mantiene el formato HTML de No enviado. Si lo edita, se aplica el texto modificado.';feedbackHelp.style.cssText='font-size:11px;color:#666;line-height:1.35;margin-top:4px;';
  feedbackBox.append(feedbackLabel,feedback,feedbackHelp);
  const prefill=button('Prellenar No enviado',COLOR.orange),applyTop=button('Aplicar a rúbrica',COLOR.blue),applySaveTop=button('Aplicar y guardar',COLOR.green),apply=button('Aplicar a rúbrica',COLOR.blue),applySave=button('Aplicar y guardar',COLOR.green);
  const topActions=document.createElement('div');topActions.style.cssText='display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 8px;';
  for(const btn of [prefill,applyTop,applySaveTop])btn.style.cssText+='flex:1 1 110px;padding:8px;box-sizing:border-box;font-weight:700;';
  topActions.append(prefill,applyTop,applySaveTop);
  actions.append(apply,applySave);
  details.append(summary,importState,duplicateBox,help,topActions,list,total,feedbackBox,actions);

  let controls=[],lastStudent='',syncTimer=null,syncing=false,noDeliveryMode=false;
  let importSelectionKey='',selectedImportIndex=-1,ambiguousImport=false;
  const currentImportSelectionKey=()=>String(options.getImportVersion?.()||'')+'::'+(canonicalImportedMoodleId(currentGradingStudentId())||normName(gradingStudentName()));
  let feedbackHtmlBacking='',feedbackOriginalText='',feedbackDirty=false;
  feedback.addEventListener('input',()=>{feedbackDirty=true;});

  const htmlToText=html=>{const div=document.createElement('div');div.innerHTML=String(html||'');return clean(div.innerText||div.textContent||'');};
  const setImportState=(state)=>{
    const id=currentGradingStudentId()||'no disponible';
    const source=options.getImportSource?.()||'csv';
    const label=source==='gsheet'?'Google Sheet':'CSV';
    if(state==='searching'){
      importState.style.background='#fff8e1';importState.style.color='#8a5a00';
      importState.textContent='Buscando estudiante en '+label+'... ID Moodle: '+id;
    }else if(state==='found'){
      importState.style.background='#eaf7ee';importState.style.color=COLOR.green;
      importState.textContent='✓ Estudiante encontrado en '+label+' · ID Moodle: '+id;
    }else if(state==='notfound'){
      importState.style.background='#fff3e8';importState.style.color=COLOR.orange;
      importState.textContent='⚠ Estudiante no encontrado en '+label+' · ID Moodle: '+id;
    }else if(state==='multiple'){
      importState.style.background='#fff3d6';importState.style.color='#865800';
      importState.textContent='⚠ Varias evaluaciones en '+label+' · ID Moodle: '+id+' · seleccione una antes de aplicar.';
    }else if(state==='unmapped'){
      importState.style.background='#fff0ed';importState.style.color=COLOR.red;
      importState.textContent='⚠ Estudiante encontrado en '+label+', pero no se identificaron notas ni observaciones por encabezado.';
    }else{
      importState.style.background='#f2f4f7';importState.style.color='#555';
      importState.textContent='Sin CSV o Google Sheet precargado';
    }
  };

  const fillFromImport=record=>{
    if(!record||!controls.length)return false;

    // Si existe una fuente precargada y el estudiante fue encontrado, esa fuente
    // es autoritativa. Se limpian primero los valores heredados de Moodle para
    // evitar que queden residuos de una calificación anterior.
    let filled=0;
    for(const c of controls){
      const score=rubricImportCriterionValue(record,c.model,'score');
      const remark=rubricImportCriterionValue(record,c.model,'remark');

      if(c.kind==='score'&&!c.input.disabled){
        c.input.value=score!==''?String(score).replace(',','.'):'';
        if(score!=='')filled++;
      }else if(c.kind==='level'&&c.model.levels?.length){
        c.input.value='';
        if(score!==''){
          const numeric=Number(String(score).replace(',','.'));
          let chosen=null;
          if(Number.isFinite(numeric)){
            let best=Infinity;
            for(const level of c.model.levels){
              const m=String(level.scoreText||level.label||'').match(/-?\d+(?:[.,]\d+)?/);
              const n=m?Number(m[0].replace(',','.')):NaN;
              if(Number.isFinite(n)&&Math.abs(n-numeric)<best){best=Math.abs(n-numeric);chosen=level;}
            }
          }
          if(chosen){c.input.value=String(chosen.value);filled++;}
        }
      }

      c.remark.value=remark!==''?remark:'';
      if(remark!=='')filled++;
    }

    const importedFeedback=rubricImportFeedbackValue(record);
    feedback.value=importedFeedback!==''?importedFeedback:'';
    feedbackHtmlBacking='';
    feedbackOriginalText=feedback.value;
    feedbackDirty=true;
    if(importedFeedback!=='')filled++;

    noDeliveryMode=false;
    recalc();
    statusTarget.style.color=COLOR.green;
    statusTarget.textContent='✓ Datos cargados con prioridad desde la fuente precargada para '+gradingStudentName()+'.';
    return true;
  };

  const recalc=()=>{
    let sum=0,max=0,count=0,allNumeric=true;
    for(const c of controls){
      if(c.kind!=='score')continue;
      const value=String(c.input.value||'').trim().replace(',','.');
      if(value===''){allNumeric=false;continue;}
      const n=Number(value);if(!Number.isFinite(n)){allNumeric=false;continue;}
      sum+=n;count++;
      if(Number.isFinite(c.model.maxScore))max+=c.model.maxScore;else allNumeric=false;
    }
    total.textContent=count?(allNumeric&&max?('Total ingresado: '+sum+' / '+max):('Total ingresado: '+sum)):'';
  };

  const render=()=>{
    if(syncing)return false;
    syncing=true;
    try{
      const models=gradingCriterionModels();

      // Resolver primero la fuente autoritativa del estudiante actual.
      // Si existe registro en CSV/Google Sheet, NO se toman como base los
      // valores previos de Moodle al reconstruir la plantilla.
      const datasetAvailable=options.hasImportedDataset?.()===true;
      const candidates=datasetAvailable?(options.getImportedRecords?.()||[]):[];
      const selectionKey=currentImportSelectionKey();
      const changedSelection=selectionKey!==importSelectionKey;
      if(changedSelection){importSelectionKey=selectionKey;selectedImportIndex=-1;}
      ambiguousImport=candidates.length>1;
      const imported=candidates.length===1?candidates[0]
        :(ambiguousImport&&selectedImportIndex>=0?candidates[selectedImportIndex]||null:null);
      const coverage=imported?rubricImportCoverage(imported,models):null;
      const hasImportedContent=!!(coverage&&coverage.total>0);
      duplicateBox.style.display=ambiguousImport?'block':'none';
      if(ambiguousImport){
        if(changedSelection||selectedImportIndex<0)details.open=true;
        duplicateLabel.textContent='Se encontraron '+candidates.length+' evaluaciones. Seleccione una para cargar notas y observaciones.';
        duplicateSelect.innerHTML='';
        const placeholder=document.createElement('option');
        placeholder.value='';placeholder.textContent='— Seleccione la evaluación correcta —';
        duplicateSelect.appendChild(placeholder);
        candidates.forEach((record,index)=>{
          const opt=document.createElement('option');opt.value=String(index);
          opt.textContent=importedGradingRecordLabel(record,index);
          duplicateSelect.appendChild(opt);
        });
        duplicateSelect.value=selectedImportIndex>=0?String(selectedImportIndex):'';
      }

      if(datasetAvailable){
        setImportState('searching');
        options.onImportLookupStatus?.('searching');
      }else{
        setImportState('none');
      }

      if(!models.length){
        if(ambiguousImport&&selectedImportIndex<0){setImportState('multiple');options.onImportLookupStatus?.('multiple',candidates);}
        return false;
      }
      list.innerHTML='';controls=[];
      for(const model of models){
        const card=document.createElement('div');card.style.cssText='padding:7px 0;border-top:1px solid #e1e4e8;';
        const label=document.createElement('div');label.style.cssText='font-size:12px;font-weight:700;margin-bottom:5px;';label.textContent=(model.index+1)+'. '+model.title;
        const grid=document.createElement('div');grid.style.cssText='display:grid;grid-template-columns:110px 1fr;gap:6px;align-items:start;';
        const scoreLabel=document.createElement('span');scoreLabel.textContent='Nota';scoreLabel.style.cssText='font-size:11px;color:#555;padding-top:7px;';
        let scoreControl=null,kind='score';
        if(model.scoreInput){
          scoreControl=document.createElement('input');scoreControl.type='number';scoreControl.step='any';scoreControl.min='0';
          if(Number.isFinite(model.maxScore))scoreControl.max=String(model.maxScore);
          const importedScore=imported?rubricImportCriterionValue(imported,model,'score'):'';
          scoreControl.value=imported?(importedScore!==''?String(importedScore).replace(',','.'):''):(ambiguousImport?'':(model.scoreInput.value||''));
          scoreControl.placeholder=Number.isFinite(model.maxScore)?('0 – '+model.maxScore):'Nota';
          scoreControl.style.cssText='width:100%;padding:5px;box-sizing:border-box;';
          scoreControl.addEventListener('input',recalc);
          if(imported){
            const source=rubricImportScoreSource(imported,model);
            const trace=document.createElement('div');
            trace.style.cssText='grid-column:2;font-size:10px;line-height:1.3;margin:-3px 0 4px;';
            if(source){
              trace.style.color=COLOR.green;
              trace.textContent='Fuente: '+source.header+' = '+source.raw+' → nota '+source.score;
            }else{
              trace.style.color=COLOR.orange;
              const candidates=Object.entries(imported).filter(([key])=>
                new RegExp('^c\\s*'+(model.index+1)+'(?:\\s|$)').test(normalizeCsvHeader(key))||
                new RegExp('^criterio\\s*'+(model.index+1)+'(?:\\s|$)').test(normalizeCsvHeader(key))
              ).map(([key,val])=>key+' = '+clean(val)).slice(0,5);
              trace.textContent='No se reconoció el puntaje. Campos C'+(model.index+1)+': '+(candidates.join(' | ')||'sin columnas relacionadas');
            }
            scoreControl.dataset.mftSourceHeader=source?.header||'';
            scoreControl.dataset.mftSourceRaw=source?.raw||'';
            scoreControl.dataset.mftSourceTrace=trace.textContent;
            scoreControl.dataset.mftSourceValid=source?'1':'0';
          }
        }else if(model.radios.length){
          kind='level';scoreControl=document.createElement('select');scoreControl.style.cssText='width:100%;padding:5px;box-sizing:border-box;';
          const empty=document.createElement('option');empty.value='';empty.textContent='Seleccione nivel';scoreControl.appendChild(empty);
          for(const level of model.levels){
            const opt=document.createElement('option');opt.value=level.value;opt.textContent=(level.scoreText?level.scoreText+' · ':'')+level.label;scoreControl.appendChild(opt);
            if(!imported&&!ambiguousImport&&level.radio.checked)scoreControl.value=level.value;
          }
          if(imported){
            const score=rubricImportCriterionValue(imported,model,'score');
            if(score!==''){
              const matches=model.levels.filter(level=>{
                const m=String(level.scoreText||'').match(/-?\d+(?:[.,]\d+)?/);
                return m&&Number(m[0].replace(',','.'))===Number(score);
              });
              if(matches.length===1)scoreControl.value=matches[0].value;
            }
          }
        }else{
          scoreControl=document.createElement('input');scoreControl.disabled=true;scoreControl.placeholder='No editable';scoreControl.style.cssText='width:100%;padding:5px;box-sizing:border-box;';
        }
        const remarkLabel=document.createElement('span');remarkLabel.textContent='Observación';remarkLabel.style.cssText='font-size:11px;color:#555;padding-top:7px;';
        const remark=document.createElement('textarea');
        remark.value=imported?rubricImportCriterionValue(imported,model,'remark'):(ambiguousImport?'':(model.remarkInput?.value||''));
        remark.placeholder='Observación específica de este criterio';remark.style.cssText='width:100%;min-height:54px;padding:5px;box-sizing:border-box;';
        grid.append(scoreLabel,scoreControl);
        if(scoreControl.dataset.mftSourceTrace){
          const trace=document.createElement('div');
          trace.style.cssText='grid-column:2;font-size:10px;line-height:1.3;margin:-3px 0 4px;';
          trace.style.color=scoreControl.dataset.mftSourceValid==='1'?COLOR.green:COLOR.orange;
          trace.textContent=scoreControl.dataset.mftSourceTrace;
          grid.appendChild(trace);
        }
        grid.append(remarkLabel,remark);card.append(label,grid);list.appendChild(card);
        controls.push({model,input:scoreControl,remark,kind});
      }
      feedback.value=imported?rubricImportFeedbackValue(imported):(ambiguousImport?'':gradingFeedbackText());
      feedbackHtmlBacking='';
      feedbackOriginalText=feedback.value;
      feedbackDirty=!!imported;
      noDeliveryMode=false;
      lastStudent=gradingStudentKey();
      recalc();

      if(imported&&hasImportedContent){
        setImportState('found');
        if(ambiguousImport)importState.textContent+=' · Evaluación '+(selectedImportIndex+1)+' de '+candidates.length+' seleccionada';
        options.onImportLookupStatus?.('found',imported,coverage);
        statusTarget.style.color=coverage.missingScores.length?COLOR.orange:COLOR.green;
        statusTarget.textContent='Datos importados para '+gradingStudentName()+': '+coverage.scores.length+' nota(s), '+coverage.remarks.length+' observación(es)'+(coverage.feedback?' y retroalimentación general.':'.')+
          (coverage.missingScores.length?' Faltan puntajes en C'+coverage.missingScores.join(', C')+'. Verifique los encabezados y el formato de las celdas.':'');
      }else if(imported){
        setImportState('unmapped');
        options.onImportLookupStatus?.('unmapped',imported,coverage);
        statusTarget.style.color=COLOR.red;
        const headers=Object.keys(imported).filter(k=>clean(imported[k])!=='');
        statusTarget.textContent='⚠ Coincide el estudiante, pero ninguna columna de la evaluación pudo vincularse a la rúbrica. Encabezados con datos: '+headers.slice(0,16).join(' | ')+(headers.length>16?' …':'');
      }else if(ambiguousImport){
        setImportState('multiple');
        options.onImportLookupStatus?.('multiple',candidates);
        statusTarget.style.color=COLOR.orange;
        statusTarget.textContent='Se encontraron '+candidates.length+' evaluaciones. Seleccione una en la plantilla antes de aplicar notas.';
      }else if(datasetAvailable){
        setImportState('notfound');
        options.onImportLookupStatus?.('notfound');
      }
      return true;
    }finally{syncing=false;}
  };

  duplicateSelect.onchange=()=>{
    if(currentImportSelectionKey()!==importSelectionKey){render();return;}
    selectedImportIndex=duplicateSelect.value===''?-1:Number(duplicateSelect.value);
    render();
  };

  const scheduleSync=(force=false)=>{
    clearTimeout(syncTimer);
    syncTimer=setTimeout(()=>{
      const key=gradingStudentKey();
      if(force||key!==lastStudent){
        let tries=0;
        const attempt=()=>{
          tries++;
          if(render()){
            if(options.hasImportedDataset?.()!==true){
              statusTarget.style.color=COLOR.green;
              statusTarget.textContent='Plantilla sincronizada con '+gradingStudentName()+'.';
            }
            return;
          }
          if(tries<40)setTimeout(attempt,300);
        };
        attempt();
      }
    },200);
  };

  const applyCurrent=({saveNoDelivery=true}={})=>{
    if(currentImportSelectionKey()!==importSelectionKey||gradingStudentKey()!==lastStudent)
      throw new Error('El estudiante o la fuente cambió. Espere a que se actualice la plantilla.');
    const matches=options.getImportedRecords?.()||[];
    if(matches.length>1&&(selectedImportIndex<0||selectedImportIndex>=matches.length)&&!noDeliveryMode)
      throw new Error('Hay varias evaluaciones del estudiante: seleccione una antes de aplicar.');
    const imported=matches.length===1?matches[0]:(selectedImportIndex>=0?matches[selectedImportIndex]:null);
    if(imported&&!noDeliveryMode){
      const coverage=rubricImportCoverage(imported);
      if(coverage.total===0)throw new Error('El estudiante coincide, pero no se reconocen columnas de calificación ni observaciones. Revise los encabezados.');
      // La validación final de applyCurrent comprueba las notas introducidas en los controles.
      // No bloquear si el tutor completó manualmente un puntaje ausente en la fuente.
    }
    let applied=0;
    for(const c of controls){
      const {model}=c;
      if(c.kind==='score'&&model.scoreInput){
        const raw=String(c.input.value||'').trim().replace(',','.');
        if(raw==='')throw new Error('Falta la nota del criterio '+(model.index+1)+'.');
        const value=Number(raw);if(!Number.isFinite(value)||value<0)throw new Error('La nota del criterio '+(model.index+1)+' no es válida.');
        if(Number.isFinite(model.maxScore)&&value>model.maxScore)throw new Error('La nota del criterio '+(model.index+1)+' supera el máximo de '+model.maxScore+'.');
        model.scoreInput.value=String(value);dispatchFieldChange(model.scoreInput);
      }else if(c.kind==='level'&&model.radios.length){
        if(!c.input.value)throw new Error('Falta seleccionar el nivel del criterio '+(model.index+1)+'.');
        const radio=model.radios.find(r=>String(r.value)===String(c.input.value));
        if(!radio)throw new Error('No se encontró el nivel seleccionado del criterio '+(model.index+1)+'.');
        if(!radio.checked)radio.click();
      }
      if(model.remarkInput){model.remarkInput.value=c.remark.value;dispatchFieldChange(model.remarkInput);}
      applied++;
    }
    const feedbackSet=(feedbackHtmlBacking&&!feedbackDirty&&feedback.value===feedbackOriginalText)
      ?setGradingFeedback(feedbackHtmlBacking)
      :setGradingFeedbackText(feedback.value);

    if(noDeliveryMode&&saveNoDelivery){
      const baseRemark=clean(options.getBaseRemark?.()||'')||DEFAULT_NO_DELIVERY_REMARK;
      const criteria=controls.map(c=>({
        index:c.model.index,
        title:c.model.title,
        remark:String(c.remark.value||baseRemark),
        score:c.kind==='score'?String(c.input.value||''):'',
        level:c.kind==='level'?String(c.input.value||''):''
      }));
      const feedbackHtml=(feedbackHtmlBacking&&!feedbackDirty&&feedback.value===feedbackOriginalText)
        ?feedbackHtmlBacking
        :esc(String(feedback.value||'')).replace(/\n/g,'<br>');
      saveNoDeliveryTemplate({baseRemark,criteria,feedbackHtml});
    }
    ensureGradingNotifyStudent();
    return {applied,feedbackSet};
  };

  prefill.onclick=async()=>{
    prefill.disabled=true;
    try{
      if(!controls.length&&!render())throw new Error('No se detectaron criterios de calificación.');
      statusTarget.style.color='#555';statusTarget.textContent='Preparando plantilla de No enviado...';
      const cfg=await (options.getNoDeliveryConfig?.()||{});
      const saved=readNoDeliveryTemplate();
      const baseRemark=clean(cfg.remark||saved?.baseRemark||userGet(GRADING_KEYS.criterionRemark)||'')||DEFAULT_NO_DELIVERY_REMARK;
      const savedCriteria=Array.isArray(saved?.criteria)?saved.criteria:[];
      for(const c of controls){
        const stored=savedCriteria.find(x=>Number(x.index)===Number(c.model.index)&&(!x.title||x.title===c.model.title))
          ||savedCriteria.find(x=>x.title&&x.title===c.model.title);

        if(c.kind==='score'&&!c.input.disabled){
          c.input.value=stored&&stored.score!==undefined&&String(stored.score)!==''?String(stored.score):'0';
        }else if(c.kind==='level'&&c.model.levels?.length){
          if(stored?.level&&c.model.levels.some(level=>String(level.value)===String(stored.level))){
            c.input.value=String(stored.level);
          }else{
            let best=null,bestScore=Infinity;
            for(const level of c.model.levels){
              const m=String(level.scoreText||level.label||'').match(/-?\d+(?:[.,]\d+)?/),n=m?Number(m[0].replace(',','.')):NaN;
              if(Number.isFinite(n)&&n<bestScore){bestScore=n;best=level;}
            }
            c.input.value=String((best||c.model.levels[0]).value);
          }
        }
        c.remark.value=clean(stored?.remark||'')||baseRemark;
      }
      let html='';
      const configuredFeedback=String(cfg.feedbackHtml||'').trim();
      if(configuredFeedback)html=configuredFeedback;
      else html=String(saved?.feedbackHtml||'').trim();
      // Limpia firmas heredadas de versiones anteriores.
      if(html){
        html=html.replace(/<tr><td[^>]*>\s*<p[^>]*>\s*Atentamente,[\s\S]*?<\/tr>/i,'');
      }
      if(!html)html=gradingFeedbackHtml(cfg.recoveryDate||'',cfg.includeRecovery!==false);
      feedbackHtmlBacking=html;feedback.value=htmlToText(html);feedbackOriginalText=feedback.value;feedbackDirty=false;noDeliveryMode=true;recalc();
      statusTarget.style.color=COLOR.green;
      statusTarget.textContent='✓ No enviado prellenado en los mismos campos. Revise o modifique y luego pulse “Aplicar a rúbrica” o “Aplicar y guardar”.';
    }catch(error){statusTarget.style.color=COLOR.red;statusTarget.textContent='Error en prellenado: '+error.message;}
    finally{prefill.disabled=false;}
  };

  const doApply=()=>{
    try{
      const result=applyCurrent({saveNoDelivery:true});
      statusTarget.style.color=result.feedbackSet?COLOR.green:COLOR.orange;
      statusTarget.textContent='Aplicado a '+result.applied+' criterio(s)'+(result.feedbackSet?' y retroalimentación.':'. No se detectó el campo general de retroalimentación.')+(noDeliveryMode?' La plantilla de No enviado quedó actualizada para esta actividad.':'')+' Revise Moodle y guarde cuando esté conforme.';
    }catch(error){statusTarget.style.color=COLOR.red;statusTarget.textContent='Error en plantilla: '+error.message;}
  };

  const doApplySave=()=>{
    try{
      for(const btn of [applySave,applySaveTop])btn.disabled=true;
      const result=applyCurrent({saveNoDelivery:true});
      ensureGradingNotifyStudent();
      const saveButton=findGradingSaveButton(false);
      if(!saveButton)throw new Error('No se encontró el botón Guardar cambios de Moodle.');
      statusTarget.style.color=COLOR.green;
      statusTarget.textContent='Aplicado a '+result.applied+' criterio(s). Guardando cambios en Moodle...';
      saveButton.scrollIntoView({behavior:'smooth',block:'center'});
      setTimeout(()=>saveButton.click(),200);
    }catch(error){
      for(const btn of [applySave,applySaveTop])btn.disabled=false;
      statusTarget.style.color=COLOR.red;
      statusTarget.textContent='Error al aplicar y guardar: '+error.message;
    }
  };

  apply.onclick=doApply;
  applyTop.onclick=doApply;
  applySave.onclick=doApplySave;
  applySaveTop.onclick=doApplySave;

  details.mftNoDeliveryActive=()=>noDeliveryMode;
  details.mftApplyCurrent=applyCurrent;
  details.mftFillFromImport=fillFromImport;
  details.mftSetImportState=setImportState;
  details.mftRefreshImportedCurrent=()=>{
    importSelectionKey='';selectedImportIndex=-1;
    const ok=render();
    if(!ok)scheduleSync(true);
    return ok;
  };
  details.mftReloadImportedCurrent=()=>{
    const ok=render();
    if(!ok){scheduleSync(true);return false;}
    const candidates=options.getImportedRecords?.()||[];
    const imported=candidates.length===1?candidates[0]:(selectedImportIndex>=0?candidates[selectedImportIndex]:null);
    return !!(imported&&rubricImportCoverage(imported).total);
  };

  const observer=new MutationObserver(()=>scheduleSync(false));
  observer.observe(document.body,{childList:true,subtree:true});
  const poll=setInterval(()=>scheduleSync(false),800);
  const forceSync=()=>scheduleSync(true);
  const visibilitySync=()=>{if(document.visibilityState==='visible')scheduleSync(true);};
  window.addEventListener('pageshow',forceSync);
  window.addEventListener('load',forceSync);
  document.addEventListener('visibilitychange',visibilitySync);
  details.addEventListener('DOMNodeRemoved',()=>{
    if(!details.isConnected){
      observer.disconnect();clearInterval(poll);clearTimeout(syncTimer);
      window.removeEventListener('pageshow',forceSync);
      window.removeEventListener('load',forceSync);
      document.removeEventListener('visibilitychange',visibilitySync);
    }
  },{once:true});
  scheduleSync(true);
  setTimeout(()=>scheduleSync(true),1200);
  setTimeout(()=>scheduleSync(true),3000);
  ensureGradingNotifyStudent();
  return details;
}

function findGradingSaveButton(preferNext=true){
  const candidates=[...document.querySelectorAll('button,input[type="submit"]')].filter(x=>!x.disabled);
  const text=x=>clean(x.textContent||x.value||'');
  if(preferNext){
    const next=candidates.find(x=>/guardar.*(siguiente|mostrar.*siguiente)|save.*(next|show.*next)/i.test(text(x)) || /saveandshownext/i.test(x.name||x.id||''));
    if(next)return next;
  }
  return document.getElementById('id_submitbutton') ||
    candidates.find(x=>/guardar.*cambios|save.*changes/i.test(text(x)) || /savechanges|submitbutton/i.test(x.name||x.id||'')) || null;
}

function createGradingPanel(){
  if(document.getElementById('mft-grading-panel'))return;
  const panel=document.createElement('div');panel.id='mft-grading-panel';
  panel.style.cssText='position:fixed;right:12px;bottom:12px;z-index:99999;width:min(390px,calc(100vw - 24px));max-height:85vh;background:white;color:#222;border:1px solid #aaa;border-radius:9px;box-shadow:0 3px 12px #0003;font-family:Arial,sans-serif;box-sizing:border-box;';
  const content=document.createElement('div');content.id='mft-grading-panel-content';
  const intro=document.createElement('div');intro.style.cssText='font-size:12px;line-height:1.45;margin-bottom:8px;';
  intro.innerHTML='<strong>Asistente de calificación</strong><br>Para estudiantes sin entrega, use primero “Prellenar No enviado”. Después revise los mismos criterios y observaciones que usaría en cualquier calificación.';

  const importBox=document.createElement('details');importBox.style.cssText='margin:8px 0;border:1px solid #cfd8e3;border-radius:7px;padding:7px;background:#f8fbff;';
  const importSummary=document.createElement('summary');importSummary.textContent='Calificación desde CSV / Google Sheets';importSummary.style.cssText='cursor:pointer;font-weight:700;color:#003057;';
  const importHelp=document.createElement('div');importHelp.style.cssText='font-size:11px;color:#666;line-height:1.4;margin:7px 0;';importHelp.textContent='Puede cargar un CSV o pegar la URL de un Google Sheet. Los datos se relacionan por encabezado, no por posición de columna. La fuente queda disponible durante esta sesión de calificación.';
  const importActions=document.createElement('div');importActions.style.cssText='display:flex;gap:6px;flex-wrap:wrap;align-items:center;';
  const fileInput=document.createElement('input');fileInput.type='file';fileInput.accept='.csv,text/csv,text/plain';fileInput.style.cssText='max-width:100%;font-size:12px;';
  const sheetRow=document.createElement('div');sheetRow.style.cssText='display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:7px;';
  const sheetUrl=document.createElement('input');sheetUrl.type='url';sheetUrl.placeholder='Pegar URL de Google Sheet...';sheetUrl.style.cssText='flex:1 1 220px;min-width:180px;padding:6px;box-sizing:border-box;';
  const loadSheet=button('Cargar / actualizar Google Sheet',COLOR.green);
  const templateBtn=button('Descargar plantilla CSV',COLOR.gray),reloadImport=button('Cargar datos precargados',COLOR.blue),clearImport=button('Quitar fuente cargada',COLOR.red);
  const importStatus=document.createElement('div');importStatus.style.cssText='font-size:11px;color:#555;margin-top:6px;line-height:1.4;';
  const loadedImport=readGradingRubricImport();
  if(loadedImport?.source==='gsheet'&&loadedImport.sourceUrl)sheetUrl.value=loadedImport.sourceUrl;
  importStatus.textContent=loadedImport
    ? ((loadedImport.source==='gsheet'?'Google Sheet':'CSV')+' cargado: '+loadedImport.records.length+' estudiante(s).')
    : 'No hay fuente precargada para esta actividad.';
  importActions.append(fileInput,templateBtn,reloadImport,clearImport);
  sheetRow.append(sheetUrl,loadSheet);
  importBox.append(importSummary,importHelp,importActions,sheetRow,importStatus);

  const existingNoDeliveryTemplate=readNoDeliveryTemplate();
  const settings=document.createElement('details');settings.style.cssText='margin:8px 0;border:1px solid #ead7d7;border-radius:7px;padding:7px;background:#fffafa;';
  const settingsSummary=document.createElement('summary');settingsSummary.textContent='Opciones de prellenado No enviado';settingsSummary.style.cssText='cursor:pointer;font-weight:700;color:#a72828;';
  const remarkLabel=document.createElement('label');remarkLabel.textContent='Observación base para criterios';remarkLabel.style.cssText='display:block;font-size:12px;font-weight:600;margin-top:8px;';
  const remark=document.createElement('textarea');remark.value=clean(userGet(GRADING_KEYS.criterionRemark)||'')||clean(existingNoDeliveryTemplate?.baseRemark||'')||DEFAULT_NO_DELIVERY_REMARK;remark.style.cssText='width:100%;min-height:58px;box-sizing:border-box;margin-top:4px;padding:6px;';
  const recoveryRow=document.createElement('div');recoveryRow.style.cssText='display:flex;gap:7px;align-items:center;flex-wrap:wrap;margin-top:8px;';
  const include=document.createElement('input');include.type='checkbox';include.checked=userGet(GRADING_KEYS.includeRecovery)!=='0';
  const includeLabel=document.createElement('label');includeLabel.style.cssText='display:flex;align-items:center;gap:5px;font-size:12px;';includeLabel.append(include,document.createTextNode('Incluir oportunidad de recuperación'));
  const date=document.createElement('input');date.type='date';date.value=userGet(GRADING_KEYS.recoveryDate)||'2026-10-04';date.style.padding='5px';
  const feedbackLabel=document.createElement('label');feedbackLabel.textContent='Retroalimentación de No enviado';feedbackLabel.style.cssText='display:block;font-size:12px;font-weight:600;margin-top:8px;';
  const feedbackTemplate=document.createElement('textarea');feedbackTemplate.style.cssText='width:100%;min-height:120px;box-sizing:border-box;margin-top:4px;padding:6px;';
  const savedFeedbackText=clean(userGet(GRADING_KEYS.noDeliveryFeedback)||'');
  if(savedFeedbackText)feedbackTemplate.value=savedFeedbackText;
  else{
    const initialHtml=String(existingNoDeliveryTemplate?.feedbackHtml||gradingFeedbackHtml(date.value,include.checked));
    const div=document.createElement('div');div.innerHTML=initialHtml;feedbackTemplate.value=clean(div.innerText||div.textContent||'');
  }
  recoveryRow.append(includeLabel,date);settings.append(settingsSummary,remarkLabel,remark,recoveryRow,feedbackLabel,feedbackTemplate);
  const persist=()=>{userSet(GRADING_KEYS.criterionRemark,remark.value);userSet(GRADING_KEYS.recoveryDate,date.value);userSet(GRADING_KEYS.includeRecovery,include.checked?'1':'0');userSet(GRADING_KEYS.noDeliveryFeedback,feedbackTemplate.value);};
  remark.addEventListener('input',persist);feedbackTemplate.addEventListener('input',persist);date.addEventListener('change',persist);include.addEventListener('change',()=>{date.disabled=!include.checked;persist();});date.disabled=!include.checked;

  const templateStatus=document.createElement('div');templateStatus.style.cssText='font-size:12px;line-height:1.4;margin:7px 0;color:#555;';templateStatus.textContent='La plantilla resumida no modifica Moodle hasta pulsar Aplicar.';
  const compactTemplate=createCompactGradingTemplate(templateStatus,{
    getBaseRemark:()=>remark.value,
    hasImportedDataset:()=>{
      const dataset=readGradingRubricImport();
      return !!(dataset&&Array.isArray(dataset.records)&&dataset.records.length);
    },
    getImportSource:()=>readGradingRubricImport()?.source||'csv',
    getImportedRecords:()=>{
      const dataset=readGradingRubricImport();
      return dataset?findImportedGradingRecords(dataset.records):[];
    },
    getImportVersion:()=>{
      const dataset=readGradingRubricImport();
      return String(dataset?.loadedAt||'');
    },
    onImportLookupStatus:(state,record,coverage)=>{
      const id=currentGradingStudentId()||'no disponible';
      if(state==='searching'){
        importStatus.style.color='#555';
        importStatus.textContent='Buscando estudiante en la fuente precargada... ID Moodle: '+id;
      }else if(state==='found'){
        importStatus.style.color=coverage?.missingScores?.length?COLOR.orange:COLOR.green;
        importStatus.textContent='Estudiante encontrado. ID Moodle: '+id+' · '+(coverage?.scores?.length||0)+' notas y '+(coverage?.remarks?.length||0)+' observaciones reconocidas.';
      }else if(state==='notfound'){
        importStatus.style.color=COLOR.orange;
        importStatus.textContent='⚠ Estudiante no encontrado en la fuente precargada. ID Moodle: '+id+'.';
      }else if(state==='multiple'){
        importStatus.style.color=COLOR.orange;
        compactTemplate.open=true;
        importStatus.textContent='⚠ '+(Array.isArray(record)?record.length:'Varias')+' evaluaciones para ID Moodle '+id+'. Seleccione una en la plantilla resumida.';
      }else if(state==='unmapped'){
        importStatus.style.color=COLOR.red;
        importStatus.textContent='⚠ ID Moodle '+id+' encontrado, pero no se reconocieron las columnas de evaluación. Revise los encabezados listados bajo la plantilla.';
      }
    },
    getNoDeliveryConfig:async()=>{
      persist();
      return {remark:remark.value,recoveryDate:date.value,includeRecovery:include.checked,feedbackHtml:esc(String(feedbackTemplate.value||'')).replace(/\n/g,'<br>')};
    }
  });

  compactTemplate.mftSetImportState?.(loadedImport&&Array.isArray(loadedImport.records)&&loadedImport.records.length?'searching':'none');

  templateBtn.onclick=()=>{
    try{downloadCurrentRubricImportTemplate();}
    catch(error){importStatus.style.color=COLOR.red;importStatus.textContent='Error al crear plantilla: '+error.message;}
  };
  reloadImport.onclick=()=>{
    importStatus.style.color='#555';
    importStatus.textContent='Buscando estudiante en la fuente precargada... ID Moodle: '+(currentGradingStudentId()||'no disponible');
    compactTemplate.mftSetImportState?.('searching');
    const dataset=readGradingRubricImport();
    if(!dataset||!Array.isArray(dataset.records)||!dataset.records.length){
      compactTemplate.mftSetImportState?.('none');
      importStatus.style.color=COLOR.red;
      importStatus.textContent='No hay CSV ni Google Sheet precargado para esta actividad.';
      return;
    }
    const matches=findImportedGradingRecords(dataset.records);
    if(matches.length>1){
      compactTemplate.open=true;
      const ok=compactTemplate.mftReloadImportedCurrent?.();
      if(!ok){importStatus.style.color=COLOR.orange;
        importStatus.textContent='Hay '+matches.length+' evaluaciones. Seleccione una en la plantilla resumida.';}
      return;
    }
    const matched=matches[0]||null;
    if(!matched){
      compactTemplate.mftSetImportState?.('notfound');
      importStatus.style.color=COLOR.red;
      importStatus.textContent='No se encontró al estudiante actual en la fuente precargada. ID Moodle actual: '+(currentGradingStudentId()||'no disponible')+'.';
      return;
    }
    const ok=compactTemplate.mftReloadImportedCurrent?.() ?? compactTemplate.mftFillFromImport?.(matched);
    compactTemplate.mftSetImportState?.(ok?'found':'notfound');
    importStatus.style.color=ok?COLOR.green:COLOR.orange;
    importStatus.textContent=ok
      ? '✓ Datos precargados manualmente para '+gradingStudentName()+'.'
      : 'Se encontró al estudiante en el CSV, pero no fue posible llenar los campos de la plantilla.';
  };
  clearImport.onclick=()=>{
    clearGradingRubricImport();
    compactTemplate.mftRefreshImportedCurrent?.();
    compactTemplate.mftSetImportState?.('none');
    importStatus.style.color='#555';
    importStatus.textContent='Fuente retirada. La rúbrica ya no se prellenará automáticamente.';
  };
  loadSheet.onclick=async()=>{
    loadSheet.disabled=true;
    compactTemplate.mftSetImportState?.('searching');
    importStatus.style.color='#555';
    importStatus.textContent='Consultando Google Sheets...';
    try{
      const dataset=await loadGoogleSheetRubricImport(sheetUrl.value);
      sheetUrl.value=dataset.sourceUrl||sheetUrl.value;
      const matched=findImportedGradingRecords(dataset.records);
      compactTemplate.mftRefreshImportedCurrent?.();
      const coverage=matched.length===1?rubricImportCoverage(matched[0]):null;
      importStatus.style.color=matched.length===1&&coverage?.total>0&&!coverage.missingScores.length?COLOR.green:COLOR.orange;
      importStatus.textContent='Google Sheet leído: '+dataset.records.length+' registro(s).'+(matched.length>1?' Hay '+matched.length+' evaluaciones para este estudiante: seleccione una.':matched.length===1?(coverage?.total>0?' Estudiante encontrado; '+coverage.scores.length+' notas y '+coverage.remarks.length+' observaciones reconocidas.'+(coverage.missingScores.length?' Faltan notas C'+coverage.missingScores.join(', C')+'.':''):' Estudiante identificado, pero las columnas de calificación NO coinciden con la rúbrica. Consulte el diagnóstico en la plantilla.'):' Estudiante actual no encontrado.');
    }catch(error){
      compactTemplate.mftSetImportState?.('none');
      importStatus.style.color=COLOR.red;
      importStatus.textContent='Error al cargar Google Sheet: '+error.message;
    }finally{
      loadSheet.disabled=false;
    }
  };

  fileInput.onchange=async()=>{
    const file=fileInput.files?.[0];if(!file)return;
    importStatus.style.color='#555';importStatus.textContent='Leyendo '+file.name+'...';
    try{
      const text=await file.text();
      const parsed=parseCsvRows(text);
      if(!parsed.headers.length||!parsed.records.length)throw new Error('El CSV no contiene encabezados y estudiantes.');
      saveGradingRubricImport({source:'csv',name:file.name,headers:parsed.headers,records:parsed.records,loadedAt:Date.now()});
      const matched=findImportedGradingRecords(parsed.records);
      compactTemplate.mftRefreshImportedCurrent?.();
      const coverage=matched.length===1?rubricImportCoverage(matched[0]):null;
      importStatus.style.color=matched.length===1&&coverage?.total>0&&!coverage.missingScores.length?COLOR.green:COLOR.orange;
      importStatus.textContent=parsed.records.length+' registro(s) cargados desde '+file.name+(matched.length>1?' · '+matched.length+' evaluaciones para el estudiante: seleccione una.':matched.length===1?(coverage?.total>0?' · '+coverage.scores.length+' notas y '+coverage.remarks.length+' observaciones reconocidas.'+(coverage.missingScores.length?' Faltan notas C'+coverage.missingScores.join(', C')+'.':''):' · estudiante encontrado, pero las columnas de rúbrica no coinciden. Consulte diagnóstico.'):' · estudiante actual no encontrado.');
    }catch(error){
      importStatus.style.color=COLOR.red;importStatus.textContent='Error al cargar CSV: '+error.message;
    }
  };

  const note=document.createElement('div');note.style.cssText='font-size:11px;color:#666;margin-top:8px;line-height:1.4;';
  note.textContent='El CSV o Google Sheet cargado se conserva durante esta sesión y prellena automáticamente al estudiante identificado por ID Moodle o nombre. La posición de las columnas no importa: se usan los encabezados. “Notificar al estudiante” se activa automáticamente.';

  const nativeSaveCapture=event=>{
    if(!compactTemplate.mftNoDeliveryActive?.())return;
    const btn=event.target?.closest?.('button,input[type="submit"]');if(!btn||btn.disabled)return;
    const txt=clean(btn.textContent||btn.value||''),isSave=/guardar|save/i.test(txt)||/submitbutton|savechanges|saveandshownext/i.test(btn.name||btn.id||'');
    if(!isSave)return;
    try{ensureGradingNotifyStudent();compactTemplate.mftApplyCurrent?.({saveNoDelivery:true});}
    catch(error){
      event.preventDefault();event.stopImmediatePropagation();
      templateStatus.style.color=COLOR.red;templateStatus.textContent='No se pudo aplicar la plantilla antes de guardar: '+error.message;
    }
  };
  document.addEventListener('click',nativeSaveCapture,true);

  const donation=createDonationBanner();
  content.append(intro,importBox,settings,compactTemplate,templateStatus,note,donation);
  attachCollapsiblePanel(panel,content,'mft_grading_panel_collapsed_v1');
  document.body.appendChild(panel);
}


/* ========================= SAI · No presentados ========================= */

function saiSelectVisibleText(id,text){
  const select=document.getElementById(id);
  if(!select)return {ok:false,error:'No se encontró '+id};
  const wanted=norm(text);
  const option=[...select.options].find(opt=>norm(opt.textContent)===wanted);
  if(!option)return {ok:false,error:'No se encontró la opción “'+text+'”'};
  select.value=option.value;
  select.dispatchEvent(new Event('input',{bubbles:true}));
  select.dispatchEvent(new Event('change',{bubbles:true}));
  select.dispatchEvent(new Event('blur',{bubbles:true}));
  try{
    if(typeof PAGE.jQuery==='function')PAGE.jQuery(select).trigger('chosen:updated');
    else if(typeof window.jQuery==='function')window.jQuery(select).trigger('chosen:updated');
  }catch{}
  return {ok:true};
}

const SAI_OBSERVATION_MEMORY_KEY='mft_sai_observation_memory_v1';

function readSaiObservationMemory(){
  try{
    const value=GM_getValue(SAI_OBSERVATION_MEMORY_KEY,{});
    return value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  }catch{return{};}
}

function savedSaiObservation(type){
  return clean(readSaiObservationMemory()?.[type]||'');
}

function saveSaiObservation(type,text){
  const value=clean(text);
  if(!value)return;
  const store=readSaiObservationMemory();
  store[type]=value;
  GM_setValue(SAI_OBSERVATION_MEMORY_KEY,store);
}

function saiObservationForType(type){
  return savedSaiObservation(type)||saiScenarioConfig(type).observacion;
}

function saiScenarioConfig(type){
  if(type==='reprobado'){
    return {
      label:'Reprobado / bajo rendimiento',
      motivo:'Entrega actividad con bajo rendimiento académico',
      forma:'Curso virtual (foros, mensajería interna)',
      accion:'Mediación en mejora de sus productos según retroalimentación',
      resultado:'No responde',
      observacion:'Para la actividad actual, se brindó al estudiante la oportunidad de corregir su trabajo y mejorar la entrega de acuerdo con la retroalimentación realizada. Se efectuó acompañamiento por los canales institucionales disponibles; a la fecha no se ha obtenido respuesta.'
    };
  }
  return {
    label:'No presentado',
    motivo:'No entregó la actividad',
    forma:'Curso virtual (foros, mensajería interna)',
    accion:'Mediación en tiempo para la entrega de actividades académicas',
    resultado:'No responde',
    observacion:'Para la actividad actual, se realizó acompañamiento y se remitieron las alertas correspondientes sobre los tiempos de entrega. Se contactó al estudiante mediante los canales institucionales disponibles; a la fecha no se ha obtenido respuesta.'
  };
}

async function prefillSaiScenario(type,status,observationOverride=''){
  const config=saiScenarioConfig(type);
  if(clean(observationOverride))config.observacion=clean(observationOverride);
  saveSaiObservation(type,config.observacion);
  const results=[];
  if(status){
    status.style.color='#555';
    status.textContent='Aplicando campos SAI y esperando sincronización de AUREA...';
  }

  const steps=[
    ['saiu41motivocontacto',config.motivo],
    ['saiu41contacto_forma',config.forma],
    ['saiu41acciones',config.accion],
    ['saiu41resultados',config.resultado]
  ];

  for(const [id,text] of steps){
    results.push(saiSelectVisibleText(id,text));
    await sleep(350);
  }

  const obs=document.getElementById('saiu41contacto_observa');
  if(obs){
    obs.value=config.observacion;
    dispatchFieldChange(obs);
    obs.dispatchEvent(new Event('blur',{bubbles:true}));
  }else results.push({ok:false,error:'No se encontró el campo de observaciones'});

  // AUREA realiza actualizaciones internas después de los cambios de los selectores.
  // Esta espera reduce el riesgo de guardar mientras el formulario aún está sincronizándose.
  await sleep(1200);

  const errors=results.filter(x=>!x.ok).map(x=>x.error);
  if(status){
    status.style.color=errors.length?COLOR.orange:COLOR.green;
    status.textContent=errors.length
      ? 'Prellenado parcial para '+config.label+'. '+errors.join(' · ')
      : 'Campos SAI prellenados y sincronizados para '+config.label+'. Ya puede revisar y guardar manualmente.';
  }
  return {ok:!errors.length,errors,config};
}
function createSaiNoPresentadoPanel(){
  if(document.getElementById('mft-sai-panel'))return;
  const panel=document.createElement('div');panel.id='mft-sai-panel';
  panel.style.cssText='position:fixed;right:12px;bottom:12px;z-index:999999;width:min(390px,calc(100vw - 24px));background:white;color:#222;border:1px solid #aaa;border-radius:9px;box-shadow:0 3px 12px #0003;font-family:Arial,sans-serif;padding:12px;box-sizing:border-box;';
  const title=document.createElement('strong');title.textContent='Moodle Forum Toolkit · SAI';
  const info=document.createElement('div');info.style.cssText='font-size:12px;line-height:1.45;color:#555;margin:7px 0;';
  info.textContent='Seleccione el tipo de acompañamiento y ajuste la observación si es necesario. La última observación aplicada se recuerda para las siguientes ventanas SAI. El Toolkit no guarda ni cierra el formulario automáticamente.';
  const select=document.createElement('select');
  select.style.cssText='width:100%;padding:7px;box-sizing:border-box;margin:4px 0 7px;';
  select.innerHTML='<option value="no-presentado">No presentado</option><option value="reprobado">Reprobado / bajo rendimiento</option>';
  const obsLabel=document.createElement('label');obsLabel.textContent='Observación SAI';obsLabel.style.cssText='display:block;font-size:12px;font-weight:600;margin:5px 0 3px;';
  const observation=document.createElement('textarea');
  observation.style.cssText='width:100%;min-height:115px;padding:7px;box-sizing:border-box;resize:vertical;';
  const status=document.createElement('div');status.style.cssText='font-size:12px;line-height:1.4;margin:7px 0;color:#555;';
  const loadDefault=()=>{
    observation.value=saiObservationForType(select.value);
    const hasSaved=!!savedSaiObservation(select.value);
    status.style.color='#555';
    status.textContent=hasSaved
      ? 'Se cargó la última observación utilizada para este tipo de SAI.'
      : 'Revise la observación y aplique el prellenado cuando esté listo.';
  };
  loadDefault();
  select.onchange=loadDefault;
  const apply=button('Aplicar prellenado SAI',COLOR.green);
  apply.style.cssText+='width:100%;padding:9px;box-sizing:border-box;';
  apply.onclick=async()=>{
    apply.disabled=true;
    try{await prefillSaiScenario(select.value,status,observation.value);}
    finally{apply.disabled=false;}
  };
  panel.append(title,info,select,obsLabel,observation,status,apply);
  document.body.appendChild(panel);
}
function saiRoute(){
  return location.hostname==='aurea2.unad.edu.co' && /\/c2\/saiacompanaest\.php$/i.test(location.pathname);
}

/* ========================= Legacy native editor helper ========================= */

async function insertPendingNativeReply(){
  const raw=userGet(K.pendingReply);if(!raw)return;let data;try{data=JSON.parse(raw);}catch{userRemove(K.pendingReply);return;}if(Date.now()-Number(data.created||0)>600000){userRemove(K.pendingReply);return;}
  const text=data.text||'';for(let i=0;i<25;i++){try{const editor=window.tinymce?.editors?.find(e=>/message/i.test(e.id||''))||window.tinymce?.activeEditor;if(editor){editor.setContent(esc(text).replace(/\n/g,'<br>'));editor.save();userRemove(K.pendingReply);return;}const atto=document.querySelector('.editor_atto_content[contenteditable="true"], [contenteditable="true"][id*="message"]');if(atto){atto.innerHTML=esc(text).replace(/\n/g,'<br>');userRemove(K.pendingReply);return;}const ta=document.querySelector('textarea[name="message[text]"],textarea[name="message"]');if(ta){ta.value=text;userRemove(K.pendingReply);return;}}catch{}await sleep(300);}
}

function showToolkitStartupError(error){
  console.error('MFT startup error',error);
  try{
    document.getElementById('mft-startup-error')?.remove();
    const box=document.createElement('div');
    box.id='mft-startup-error';
    box.style.cssText='position:fixed;right:12px;bottom:12px;z-index:1000000;max-width:min(460px,calc(100vw - 24px));padding:11px 13px;background:#fff3f3;color:#8b1e1e;border:1px solid #dc3545;border-radius:8px;box-shadow:0 3px 12px #0003;font:12px/1.45 Arial,sans-serif;';
    const title=document.createElement('strong');title.textContent='Moodle Forum Toolkit v'+VERSION+' · Error de inicio';
    const detail=document.createElement('div');detail.style.marginTop='5px';detail.textContent=clean(error?.message||error||'Error desconocido');
    const hint=document.createElement('div');hint.style.cssText='margin-top:5px;color:#555;';hint.textContent='El Toolkit detectó el fallo antes de continuar. Recargue la página o reporte este mensaje.';
    box.append(title,detail,hint);document.body.appendChild(box);
  }catch{}
}

function toolkitStartupSelfCheck(){
  const missing=[];
  if(typeof showEnvironmentConfig!=='function')missing.push('showEnvironmentConfig');
  if(typeof showClassroomConfig!=='function')missing.push('showClassroomConfig');
  if(typeof showGradingShortcuts!=='function')missing.push('showGradingShortcuts');
  if(typeof showMailConfig!=='function')missing.push('showMailConfig');
  if(typeof showMailCenter!=='function')missing.push('showMailCenter');
  if(typeof createGradingPanel!=='function')missing.push('createGradingPanel');
  if(typeof createSaiNoPresentadoPanel!=='function')missing.push('createSaiNoPresentadoPanel');
  if(missing.length)throw new Error('Faltan componentes críticos: '+missing.join(', '));
}

try{
  toolkitStartupSelfCheck();
  if(/\/user\/index\.php$/i.test(location.pathname)&&new URL(location.href).searchParams.get('mftmail')==='1'){assistParticipantMailPage();return;}
  if(/\/local\/mail\/view\.php$/i.test(location.pathname)){
    const mailUrl=new URL(location.href);
    if(mailUrl.searchParams.get('t')==='drafts'&&/^\d+$/.test(mailUrl.searchParams.get('m')||'')){
      enforcePendingMailBcc();
    }else{
      assistPendingCourseMailCompose();
    }
  }
  
  if(saiRoute()){createSaiNoPresentadoPanel();return;}
  
  if(gradingRoute()){createGradingPanel();return;}
  if(gradingOverviewRoute()){
    createGradingOverviewPanel();
    if(new URL(location.href).searchParams.get('mftdashboard')==='1')createGradingDashboard();
    return;
  }
  if(/\/mod\/forum\/post\.php$/i.test(location.pathname)){insertPendingNativeReply();return;}
  
  /* ========================= Main panel ========================= */
  
  function createPanel(){
    if(document.getElementById('mft-panel'))return;
    const panel=document.createElement('div');panel.id='mft-panel';
    panel.style.cssText='position:fixed;right:12px;bottom:12px;z-index:99999;width:min(390px,calc(100vw - 24px));max-height:85vh;background:white;color:#222;border:1px solid #aaa;border-radius:9px;box-shadow:0 3px 12px #0003;font-family:Arial,sans-serif;box-sizing:border-box;';
    const content=document.createElement('div');content.id='mft-panel-content';
    const intro=document.createElement('div');intro.style.cssText='font-size:12px;color:#555;line-height:1.45;margin:2px 0 8px;';intro.textContent='Configure primero las aulas y luego utilice los módulos de trabajo.';
    const environment=button('⚙ Configurar entorno',COLOR.green),mail=button('✉ Centralizador de correos',COLOR.blue),forums=button('💬 Foros',COLOR.orange),grading=button('📝 Calificaciones',COLOR.purple);
    for(const btn of [environment,mail,forums,grading])btn.style.cssText+='width:100%;margin-top:7px;padding:10px;box-sizing:border-box;font-weight:600;';
    environment.onclick=showEnvironmentConfig;
    mail.onclick=showMailCenter;
    forums.onclick=showClassroomConfig;
    grading.onclick=showGradingShortcuts;
    const donation=createDonationBanner();
    const about=document.createElement('details');about.style.cssText='margin-top:8px;font-size:11px;color:#555;';about.innerHTML='<summary style="cursor:pointer">Acerca de</summary><div style="margin-top:5px;line-height:1.4">Desarrollado por <strong>'+AUTHOR+'</strong><br>Código abierto · Licencia MIT<br>Herramienta independiente y no oficial.</div>';
    content.append(intro,environment,mail,forums,grading,donation,about);
    attachCollapsiblePanel(panel,content,'mft_main_panel_collapsed_v2');
    document.body.appendChild(panel);
  }
  // The launcher is available only once the tutor has opened a Moodle course or forum.
  const onForum=/\/mod\/forum\/view\.php$/i.test(location.pathname);
  const onCourse=/\/course\/view\.php$/i.test(location.pathname);
  const onAssign=/\/mod\/assign\/view\.php$/i.test(location.pathname);
  const onParticipants=/\/user\/index\.php$/i.test(location.pathname);
  const onMail=/\/local\/mail\/view\.php$/i.test(location.pathname);
  if(onForum||onCourse||onAssign||onParticipants||onMail){
    if(typeof createPanel!=='function')throw new Error('Falta el componente crítico createPanel.');
    createPanel();
  }
  
}catch(error){
  showToolkitStartupError(error);
}
})();