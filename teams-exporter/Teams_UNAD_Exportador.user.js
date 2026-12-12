// ==UserScript==
// @name         Teams UNAD - Exportador de conversaciones
// @namespace    https://github.com/JuanBiomedico/Moodle-Forum-Toolkit
// @version      0.2.0
// @description  Exporta mensajes cargados de chats de Teams a JSON, CSV y HTML imprimible; recorrido con pausa y reanudacion.
// @match        https://teams.microsoft.com/*
// @match        https://teams.cloud.microsoft/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/JuanBiomedico/Moodle-Forum-Toolkit/main/teams-exporter/Teams_UNAD_Exportador.user.js
// @downloadURL  https://raw.githubusercontent.com/JuanBiomedico/Moodle-Forum-Toolkit/main/teams-exporter/Teams_UNAD_Exportador.user.js
// ==/UserScript==
(function () {
  'use strict';
  if (window.__unadTeamsExporterV2) return;
  window.__unadTeamsExporterV2 = true;
  const SEL = '[data-tid="chat-pane-message"]';
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const escapeHTML = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const slug = v => String(v).replace(/[^a-z0-9_-]/gi, '_').slice(0,65);
  let running = false, paused = false, cancel = false, messages = {}, key = '';
  function conversationKey() {
    const heading = document.querySelector('[data-tid="chat-header"]')?.innerText?.trim() || document.title;
    return 'teams-unad-v2:' + location.pathname + ':' + heading.slice(0,100);
  }
  function load() {
    const next = conversationKey();
    if (next !== key) {
      key = next;
      messages = GM_getValue(key, {}) || {};
      setStatus('Conversacion: ' + Object.keys(messages).length + ' mensajes guardados');
    }
  }
  function persist() { GM_setValue(key, messages); }
  function capture() {
    load();
    let added = 0;
    document.querySelectorAll(SEL).forEach(el => {
      const text = (el.innerText || '').trim();
      if (!text) return;
      const id = el.getAttribute('data-message-id') || el.id || 'text-' + text;
      const author = el.querySelector('[data-tid*="author"], [data-tid*="sender"]')?.innerText?.trim() || '';
      const time = el.querySelector('time')?.getAttribute('datetime') || '';
      if (!messages[id]) added++;
      messages[id] = {id, author, time, text};
    });
    if (added) persist();
    return added;
  }
  function scrollParent(el) {
    for (let p = el?.parentElement; p; p = p.parentElement) {
      const style = getComputedStyle(p);
      if (p.scrollHeight > p.clientHeight + 80 && /auto|scroll/.test(style.overflowY)) return p;
    }
    return null;
  }
  let status;
  function setStatus(s) { if (status) status.textContent = s; }
  function download(filename, data, type) {
    const blob = new Blob([data], {type});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  function exportAs(format) {
    capture();
    const arr = Object.values(messages);
    const base = 'Teams_UNAD_' + slug(key.slice(-65)) + '_' + new Date().toISOString().slice(0,10);
    if (format === 'json') download(base+'.json', JSON.stringify(arr,null,2), 'application/json;charset=utf-8');
    if (format === 'csv') {
      const q = v => '"' + String(v ?? '').replace(/"/g,'""') + '"';
      download(base+'.csv', ['id,author,time,text', ...arr.map(m => [m.id,m.author,m.time,m.text].map(q).join(','))].join('\r\n'), 'text/csv;charset=utf-8');
    }
    if (format === 'html') {
      const body = arr.map(m => '<article><div class="meta">'+escapeHTML(m.author || 'Remitente no identificado')+' · '+escapeHTML(m.time || 'Fecha no disponible')+'</div><div class="msg">'+escapeHTML(m.text)+'</div><small>'+escapeHTML(m.id)+'</small></article>').join('');
      const html = '<!doctype html><html lang="es"><meta charset="utf-8"><title>Evidencias Teams UNAD</title><style>body{font:14px Arial;max-width:850px;margin:35px auto;color:#242424}h1{font-size:20px}article{page-break-inside:avoid;border:1px solid #ddd;border-radius:9px;margin:15px 0;padding:15px}.meta{font-weight:bold;color:#454078;margin-bottom:9px}.msg{white-space:pre-wrap;line-height:1.45}small{color:#888;font-size:9px}@media print{body{margin:0}article{break-inside:avoid}}</style><h1>Registro reconstruido de Teams - UNAD</h1><p>Documento generado a partir de mensajes cargados en la interfaz; no es una exportacion oficial de Microsoft Teams.</p>'+body+'</html>';
      download(base+'.html',html,'text/html;charset=utf-8');
    }
    setStatus(arr.length + ' mensajes exportados a ' + format.toUpperCase());
  }
  async function start() {
    if (running) { paused = !paused; setStatus(paused ? 'Pausado' : 'Reanudado'); return; }
    load(); running = true; paused = false; cancel = false;
    let stagnant = 0;
    for (let step = 0; step < 800 && !cancel; step++) {
      while (paused && !cancel) await wait(300);
      if (cancel) break;
      if (conversationKey() !== key) { setStatus('Se cambio de chat: recorrido detenido'); break; }
      const added = capture();
      const el = document.querySelector(SEL);
      const scroller = scrollParent(el);
      if (!scroller) { setStatus('No se encontro el panel desplazable'); break; }
      const oldTop = scroller.scrollTop;
      scroller.scrollTop = Math.max(0, oldTop - scroller.clientHeight * .75);
      await wait(1100);
      const more = capture();
      stagnant = added + more === 0 ? stagnant + 1 : 0;
      setStatus('Paso '+(step+1)+' · '+Object.keys(messages).length+' mensajes · sin nuevos: '+stagnant);
      if (stagnant >= 12) break;
    }
    persist(); running = false; paused = false; setStatus('Recorrido finalizado · '+Object.keys(messages).length+' mensajes guardados');
  }
  function addButton(parent, label, fn) {
    const b = document.createElement('button'); b.textContent = label;
    b.style.cssText = 'padding:7px 9px;border:1px solid #aaa;border-radius:6px;background:white;color:#222;cursor:pointer;font:12px Arial';
    b.addEventListener('click', fn); parent.append(b);
  }
  function init() {
    if (document.getElementById('unad-teams-exporter-panel')) return;
    const p = document.createElement('section'); p.id = 'unad-teams-exporter-panel';
    p.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483646;width:285px;padding:12px;background:#f6f6fc;color:#222;border:1px solid #999;border-radius:12px;box-shadow:0 4px 22px #0003;font:13px Arial';
    const heading = document.createElement('strong'); heading.textContent = 'Teams UNAD · Exportador v0.2'; p.append(heading);
    status = document.createElement('p'); status.style.cssText='font-size:11px;line-height:1.4'; p.append(status);
    const controls = document.createElement('div'); controls.style.cssText='display:flex;flex-wrap:wrap;gap:5px'; p.append(controls);
    addButton(controls,'Iniciar / Pausar',start);
    addButton(controls,'Detener',()=>{cancel=true;paused=false;setStatus('Deteniendo...');});
    addButton(controls,'Capturar visibles',()=>{capture();setStatus(Object.keys(messages).length+' mensajes guardados');});
    addButton(controls,'JSON',()=>exportAs('json'));
    addButton(controls,'CSV',()=>exportAs('csv'));
    addButton(controls,'HTML / PDF',()=>exportAs('html'));
    document.body.append(p); load();
    setInterval(()=>{if(!running) load();},2500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',init,{once:true}); else init();
})();
