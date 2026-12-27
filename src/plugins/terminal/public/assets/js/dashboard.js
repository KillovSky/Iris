/* Dashboard da Íris: espelho do WhatsApp (conversas, mídias, reações, ações de grupo) */

'use strict';

/* Estado global ────────────────────────────────── */
let allGroups = [], cur = null, curPanel = null, sideTab = 'all', chipFilter = 'all';
let msgMap = {}, lastMsg = {}, unread = {}, localReacts = {}, pendingMedia = null;
let replyTo = null, editingMsg = null, emojiOpen = false, fmtOpen = false;
let csResults = [], csIdx = -1, paletteOpen = false, cpIdx = 0;
let msgsTodayCount = 0, emojiCat = 'people', recentEmojis = [], acOpen = false, acIdx = 0;
let startTime = Date.now();
const contactNames = {};

/* Utilitários ──────────────────────────────────── */
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
// Argumento de string JS dentro de on*="...": escapa para JS e depois para HTML.
const jsq = s => esc(String(s ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r/g, '\\r').replace(/\n/g, '\\n'));
const isGrp  = id => String(id).includes('@g.us');
const shortId  = j => j.replace(/@.*/, '');
const waLink   = j => { const n = shortId(j); return n.match(/^\d+$/) ? `wa.me/${n}` : n; };
const fmtJid   = (j, name) => name || (j.includes('@g.us') ? `Grupo#${shortId(j).slice(0,6)}` : `wa.me/${shortId(j)}`);
const fmtBytes = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
const attr = esc;
const isPrivate = id => /@(s\.whatsapp\.net|lid)$/.test(id);
const av = n => (String(n ?? '?').trim()[0] ?? '?').toUpperCase();
const $ = id => document.getElementById(id);

function fmtTime(ts) {
  if (!ts) return '';
  const d = new Date(ts < 1e12 ? ts * 1000 : ts), n = new Date();
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (n - d < 7 * 86400000) return d.toLocaleDateString('pt-BR', { weekday: 'short' });
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}
function fmtFull(ts) {
  const d = new Date(ts < 1e12 ? ts * 1000 : ts);
  return d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
function fmtDay(ts) {
  const d = new Date(ts < 1e12 ? ts * 1000 : ts), df = Math.floor((Date.now() - d) / 86400000);
  if (df === 0) return 'Hoje';
  if (df === 1) return 'Ontem';
  if (df < 7) return d.toLocaleDateString('pt-BR', { weekday: 'long' });
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
function fmtUptime() {
  const s = Math.floor((Date.now() - startTime) / 1000);
  if (s < 60) return s + 's';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';
}

const GRADS = [
  ['#00d4a1','#0051ff'], ['#9b72f5','#f43f8e'], ['#ff8f5e','#ffc555'],
  ['#28e88a','#4db8ff'], ['#f84b6d','#ff8f5e'], ['#4db8ff','#9b72f5'],
  ['#ffc555','#28e88a'], ['#9b72f5','#00d4a1'], ['#f472b6','#fbbf24'], ['#34d399','#60a5fa']
];
function grad(id)  { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) & 0xFFFF; const [a, b] = GRADS[h % GRADS.length]; return `linear-gradient(135deg,${a},${b})`; }
function gradC(id) { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) & 0xFFFF; return GRADS[h % GRADS.length][0]; }

/** Formata texto WhatsApp + destaca @mentions */
function fmtWA(s) {
  s = esc(s);
  s = s.replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
  s = s.replace(/_([^_\n]+)_/g, '<i>$1</i>');
  s = s.replace(/~([^~\n]+)~/g, '<s>$1</s>');
  s = s.replace(/```([\s\S]+?)```/g, '<code style="display:block;white-space:pre-wrap;margin:.3rem 0">$1</code>');
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:underline;border: 2px solid;text-underline-offset:2px">$1</a>');
  // @mentions
  s = s.replace(/@(\d+)/g, '<span class="mention">@$1</span>');
  return s;
}

/* Toast ────────────────────────────────────────── */
function toast(msg, type = 'ok') {
  const w = $('toast-wrap'), el = document.createElement('div');
  el.className = 'toast ' + type;
  const ic  = type === 'ok' ? '✓' : type === 'err' ? '✕' : type === 'warn' ? '⚠' : '·';
  const col = type === 'ok' ? 'var(--green)' : type === 'err' ? 'var(--red)' : type === 'warn' ? 'var(--yellow)' : 'var(--purple)';
  el.innerHTML = `<span style="color:${col}">${ic}</span><span style="flex:1">${esc(msg)}</span>`;
  w.appendChild(el);
  setTimeout(() => { el.style.animation = 'toast-out .2s forwards'; setTimeout(() => el.remove(), 200); }, 3700);
}

/* API helper ───────────────────────────────────── */
async function api(method, path, body) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body) opts.body = JSON.stringify(body);
  try { return await (await fetch(path, opts)).json(); } catch { return null; }
}

/* Auth ─────────────────────────────────────────── */
async function logout() { await fetch('/logout', { method: 'POST' }); location.href = '/login'; }

/* Modals ───────────────────────────────────────── */
function openModal(id)  { $(id).classList.add('show') }
function closeModal(id) { $(id).classList.remove('show') }
document.addEventListener('click', e => {
  for (const id of ['modal-nc', 'modal-bc']) {
    const el = $(id);
    if (el && el.classList.contains('show') && e.target === el) closeModal(id);
  }
});

/* Keyboard shortcuts ───────────────────────────── */
function openSC()  { $('sc-modal').classList.add('show') }
function closeSC() { $('sc-modal').classList.remove('show') }

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (paletteOpen)                                        { closePalette(); return; }
    if ($('sc-modal').classList.contains('show'))           { closeSC(); return; }
    closeModal('modal-nc'); closeModal('modal-bc'); closePro();
    if (replyTo)   clearReply();
    if (editingMsg) clearEdit();
    if ($('csbar').classList.contains('show')) toggleCS();
    closeLb(); closeCtx(); closeSbCtx();
    return;
  }
  if (e.key === '?' && !e.ctrlKey && !['INPUT','TEXTAREA'].includes(document.activeElement?.tagName)) { openSC(); return; }
  if (e.ctrlKey && e.key === 'k') { e.preventDefault(); togglePalette(); return; }
  if (e.ctrlKey && e.key === 'n') { e.preventDefault(); openModal('modal-nc'); return; }
  if (e.ctrlKey && e.key === 'd' && cur) { e.preventDefault(); togglePanel(); return; }
  if (e.ctrlKey && e.key === 'f' && cur) { e.preventDefault(); toggleCS(); return; }
  if (paletteOpen) {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveCp(1); return; }
    if (e.key === 'ArrowUp')   { e.preventDefault(); moveCp(-1); return; }
    if (e.key === 'Enter')     { e.preventDefault(); execCp(); return; }
  }
  const inp = $('cinput');
  if (document.activeElement === inp) {
    if (e.ctrlKey && e.key === 'b') { e.preventDefault(); applyFmt('bold');   return; }
    if (e.ctrlKey && e.key === 'i') { e.preventDefault(); applyFmt('italic'); return; }
    if (e.ctrlKey && e.key === 'e') { e.preventDefault(); applyFmt('code');   return; }
    if (e.ctrlKey && e.key === 's') { e.preventDefault(); applyFmt('strike'); return; }
  }
});

/* Sidebar resize ───────────────────────────────── */
(() => {
  const h = $('sb-resizer'), sb = $('sidebar');
  if (!h || !sb) return;
  let drag = false, sx = 0, sw = 0;
  h.addEventListener('mousedown', e => {
    drag = true; sx = e.clientX; sw = sb.offsetWidth;
    h.classList.add('drag'); document.body.style.cssText = 'cursor:col-resize;user-select:none';
  });
  document.addEventListener('mousemove', e => {
    if (!drag) return;
    const w = Math.max(220, Math.min(520, sw + (e.clientX - sx)));
    sb.style.width = w + 'px';
    document.documentElement.style.setProperty('--sb', w + 'px');
  });
  document.addEventListener('mouseup', () => {
    if (!drag) return;
    drag = false; h.classList.remove('drag'); document.body.style.cssText = '';
  });
})();

/* Mobile sidebar toggle ────────────────────────── */
function toggleMobileSidebar() { $('sidebar')?.classList.toggle('open') }

/* Lightbox ─────────────────────────────────────── */
function openLb(src, mime, name) {
  const wrap = $('lb-content'), dl = $('lb-dl');
  if ((mime || '').startsWith('video/'))
    wrap.innerHTML = `<video src="${src}" controls autoplay style="max-width:93vw;max-height:89vh;border-radius:10px"></video>`;
  else
    wrap.innerHTML = `<img src="${src}" alt="" style="max-width:93vw;max-height:89vh;object-fit:contain;border-radius:10px">`;
  dl.href = src; dl.download = name || 'iris-media';
  $('lb').classList.add('show');
}
function closeLb() { $('lb').classList.remove('show'); $('lb-content').innerHTML = ''; }
$('lb')?.addEventListener('click', e => { if (e.target === e.currentTarget || e.target.id === 'lb') closeLb(); });
function dlSrc(src, name, mime) {
  const a = document.createElement('a'); a.href = src; a.download = name || 'media';
  if (mime) a.type = mime; document.body.appendChild(a); a.click(); a.remove();
}

/* Context menus ────────────────────────────────── */
function closeCtx()   { $('msg-ctx').classList.remove('show') }
function closeSbCtx() { $('sb-ctx').classList.remove('show') }

document.addEventListener('click', e => {
  if (!$('msg-ctx').contains(e.target)) closeCtx();
  if (!$('sb-ctx').contains(e.target))  closeSbCtx();
  if (!e.target.closest('.rpicker') && !e.target.closest('.mac'))
    document.querySelectorAll('.rpicker.show').forEach(p => p.classList.remove('show'));
  if (!e.target.closest('.mac-toggle') && !e.target.closest('.mfloat-menu'))
    closeAllMsgMenus();
});

/* Menu flutuante de ações da mensagem - abre só com clique na setinha,
   nunca com hover, então funciona igual em mouse, touch ou qualquer webview */
function closeAllMsgMenus() {
  document.querySelectorAll('.mfloat-menu.show').forEach(m => m.classList.remove('show'));
  document.querySelectorAll('.mac-toggle.open').forEach(b => b.classList.remove('open'));
}
function toggleMsgMenu(e, btn) {
  e.preventDefault(); e.stopPropagation();
  const menu = btn.nextElementSibling;
  const willOpen = !menu.classList.contains('show');
  closeAllMsgMenus();
  if (willOpen) { menu.classList.add('show'); btn.classList.add('open') }
}

function openMsgCtx(e, msgId) {
  e.preventDefault(); e.stopPropagation();
  const msgs = msgMap[cur?.id] || [];
  const m = msgs.find(x => x.id === msgId); if (!m) return;
  const ctx = $('msg-ctx');
  ctx.innerHTML = `
    <div class="cxi" onclick="startReply('${jsq(msgId)}');closeCtx()"><span class="ci">↩</span>Responder</div>
    <div class="cxi" onclick="copyTxt('${jsq(msgId)}');closeCtx()"><span class="ci">📋</span>Copiar texto</div>
    ${m.fromMe ? `<div class="cxi" onclick="startEdit('${jsq(msgId)}');closeCtx()"><span class="ci">✏</span>Editar</div>` : ''}
    <div class="cxi" onclick="pinMsg('${jsq(msgId)}');closeCtx()"><span class="ci">📌</span>Fixar mensagem</div>
    <div class="cxi" onclick="starMsg('${jsq(msgId)}');closeCtx()"><span class="ci">⭐</span>Favoritar</div>
    <div class="cxi" onclick="inspectMsg('${jsq(msgId)}');closeCtx()"><span class="ci">🔍</span>Inspecionar JSON</div>
    <div class="cx-sep"></div>
    ${m.fromMe ? `<div class="cxi red" onclick="deleteMsg('${jsq(msgId)}');closeCtx()"><span class="ci">🗑</span>Apagar para todos</div>` : ''}
    <div class="cxi red" onclick="removeUI('${jsq(msgId)}');closeCtx()"><span class="ci">✕</span>Remover da UI</div>`;
  const x = Math.min(e.clientX, window.innerWidth - 185);
  const y = Math.min(e.clientY, window.innerHeight - ctx.scrollHeight - 8);
  ctx.style.left = x + 'px'; ctx.style.top = y + 'px'; ctx.classList.add('show');
}

function openSbCtx(e, chatId) {
  e.preventDefault();
  const g = chatList().find(x => x.id === chatId); if (!g) return;
  const ctx = $('sb-ctx');
  ctx.innerHTML = `
    <div class="cxi" onclick="selectGroup('${jsq(chatId)}');closeSbCtx()"><span class="ci">💬</span>Abrir</div>
    <div class="cx-sep"></div>
    <div class="cxi" onclick="markRead('${jsq(chatId)}');closeSbCtx()"><span class="ci">✓</span>Marcar como lido</div>
    ${isPrivate(chatId) ? '' : `
    <div class="cx-sep"></div>
    <div class="cxi red" onclick="quickIgnore('${jsq(chatId)}');closeSbCtx()">
      <span class="ci">${g.ignore_group ? '✅' : '🚫'}</span>${g.ignore_group ? 'Ativar grupo' : 'Ignorar grupo'}
    </div>`}`;
  const x = Math.min(e.clientX, window.innerWidth - 180);
  const y = Math.min(e.clientY, window.innerHeight - 96);
  ctx.style.left = x + 'px'; ctx.style.top = y + 'px'; ctx.classList.add('show');
}

/* Message actions ──────────────────────────────── */
function startReply(msgId) {
  const m = (msgMap[cur?.id] || []).find(x => x.id === msgId); if (!m) return;
  replyTo = m;
  $('reply-sndr').textContent = m.fromMe ? 'Você' : (m.senderName || fmtJid(m.senderId || '', null));
  $('reply-txt').textContent  = m.mediaType && m.mediaType !== 'text' ? `[${m.mediaType}]` : (m.body || '').slice(0, 80);
  $('reply-bar').classList.add('show');
  $('cinput').focus();
}
function clearReply() { replyTo = null; $('reply-bar').classList.remove('show'); }

function startEdit(msgId) {
  const m = (msgMap[cur?.id] || []).find(x => x.id === msgId);
  if (!m || !m.fromMe) return;
  editingMsg = m;
  const inp = $('cinput');
  inp.value = m.body || ''; autoResize(inp);
  $('edit-bar').classList.add('show');
  inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
}
function clearEdit() {
  editingMsg = null; $('edit-bar').classList.remove('show');
  const inp = $('cinput'); inp.value = ''; autoResize(inp);
}

/* `navigator.clipboard` só existe em HTTPS ou localhost; fora disso usa o método antigo. */
async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* tenta o fallback */ }
  }
  const area = document.createElement('textarea');
  area.value = text; area.style.position = 'fixed'; area.style.opacity = '0';
  document.body.appendChild(area); area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  area.remove();
  return ok;
}

async function copyTxt(msgId) {
  const m = (msgMap[cur?.id] || []).find(x => x.id === msgId);
  if (!m?.body) return;
  toast(await copyText(m.body) ? 'Copiado! 📋' : 'Não foi possível copiar', 'ok');
}

function inspectMsg(msgId) {
  const m = (msgMap[cur?.id] || []).find(x => x.id === msgId);
  if (m) { console.log('[Iris Inspector]', JSON.stringify(m, null, 2)); toast('Ver console (F12) para o JSON', 'info'); }
}
function removeUI(msgId) {
  if (!cur) return;
  const buf = msgMap[cur.id]; if (!buf) return;
  const i = buf.findIndex(x => x.id === msgId);
  if (i !== -1) { buf.splice(i, 1); renderFeed(); toast('Removido da visualização'); }
}
function starMsg(msgId) {
  const s = new Set(JSON.parse(localStorage.getItem('iris_starred') || '[]'));
  s.has(msgId) ? s.delete(msgId) : s.add(msgId);
  localStorage.setItem('iris_starred', JSON.stringify([...s]));
  renderFeed(); toast(s.has(msgId) ? 'Favoritado ⭐' : 'Desfavoritado');
}

function openReactPicker(msgId, btnEl) {
  document.querySelectorAll('.rpicker.show').forEach(p => p.classList.remove('show'));
  const picker = btnEl.nextElementSibling;
  if (picker) picker.classList.toggle('show');
}
function doReact(msgId, emoji, pickerEl) {
  pickerEl.classList.remove('show');
  const m = (msgMap[cur?.id] || []).find(x => x.id === msgId); if (!m) return;
  if (!localReacts[msgId]) localReacts[msgId] = {};
  const r = localReacts[msgId];
  if (r[emoji]) delete r[emoji]; else r[emoji] = (r[emoji] || 0) + 1;
  renderFeed();
  api('POST', '/api/dashboard/react', {
    chatId: cur.id, msgId,
    remoteJid:  m.key?.remoteJid || cur.id,
    fromMe:     m.fromMe,
    senderId:   m.senderId || m.key?.participant || '',
    body:       m.body || '',
    emoji,
  }).then(res => { if (!res?.ok) toast('Reação falhou: ' + (res?.error || '?'), 'err'); });
}

/* Acções Baileys extras ────────────────────────── */
async function doForward(msgId) {
  const num = prompt('Encaminhar para (número ou chatId):');
  if (!num) return;
  const toChatId = num.includes('@') ? num : num.replace(/\D/g,'') + '@s.whatsapp.net';
  const r = await api('POST', '/api/dashboard/forward', { msgId, fromChatId: cur?.id, toChatId });
  toast(r?.ok ? 'Mensagem encaminhada!' : (r?.error || 'Falha ao encaminhar'), r?.ok ? 'ok' : 'err');
}

async function doMarkRead(chatId) {
  await api('POST', '/api/dashboard/read', { chatId });
  toast('Marcado como lido ✓', 'ok');
}

async function doSetPresence(chatId, presence) {
  await api('POST', '/api/dashboard/presence', { chatId, presence });
}

async function doGetInvite() {
  if (!cur) return;
  const r = await api('GET', '/api/dashboard/group-invite?chatId=' + encodeURIComponent(cur.id));
  if (r?.ok && r.link) {
    navigator.clipboard?.writeText(r.link);
    toast('Link copiado: ' + r.link, 'ok');
  } else toast(r?.error || 'Falha ao obter link', 'err');
}

async function doResetInvite() {
  if (!cur || !confirm('Revogar link atual e gerar novo?')) return;
  const r = await api('POST', '/api/dashboard/group-invite-reset', { chatId: cur.id });
  if (r?.ok) { navigator.clipboard?.writeText(r.link || ''); toast('Novo link copiado!', 'ok'); }
  else toast(r?.error || 'Falha', 'err');
}

async function doDisappearing() {
  if (!cur) return;
  const opts = ['0 = Desativar', '86400 = 24 horas', '604800 = 7 dias', '7776000 = 90 dias'];
  const sel = prompt('Mensagens temporárias — escolha a duração:\n' + opts.join('\n'));
  if (sel === null) return;
  const r = await api('POST', '/api/dashboard/disappearing', { chatId: cur.id, duration: Number(sel) });
  toast(r?.ok ? 'Configurado!' : (r?.error || 'Falha'), r?.ok ? 'ok' : 'err');
}

async function doGroupSettings() {
  if (!cur) return;
  const subject = prompt('Novo nome do grupo (em branco = manter):');
  if (subject === null) return;
  const desc = prompt('Nova descrição (em branco = manter):');
  if (desc === null) return;
  const body = { chatId: cur.id };
  if (subject.trim()) body.subject = subject.trim();
  if (desc.trim())    body.desc    = desc.trim();
  const r = await api('POST', '/api/dashboard/group-settings', body);
  toast(r?.ok ? 'Grupo atualizado!' : (r?.error || 'Falha'), r?.ok ? 'ok' : 'err');
}

/* Presença */

/** Assina presença (online/visto por último) do contato do chat aberto. */
async function doPresenceSubscribe(chatId) {
  if (isGrp(chatId)) return; // presença só existe para contatos privados
  await api('POST', '/api/dashboard/presence-subscribe', { chatId }).catch(() => null);
}

/** Solicita mensagens mais antigas que a primeira carregada no chat (on-demand history sync). */
async function doLoadOlder() {
  if (!cur) return;
  const buf = msgMap[cur.id] || [];
  const oldest = buf[0];
  if (!oldest) { toast('Nada para carregar ainda', 'warn'); return; }
  const r = await api('POST', '/api/dashboard/history', {
    chatId: cur.id, oldestId: oldest.id, fromMe: !!oldest.fromMe,
    timestamp: Math.floor((oldest.timestamp || Date.now()) / 1000), count: 50,
  });
  toast(r?.ok ? 'Histórico solicitado — mensagens chegam em instantes' : (r?.error || 'Falha'), r?.ok ? 'ok' : 'err');
}

/** Aplica ou remove um label (WhatsApp Business) no chat aberto. */
async function doLabel(remove = false) {
  if (!cur) return;
  const labelId = prompt(remove ? 'ID do label a remover:' : 'ID do label a aplicar (veja em WhatsApp Business > Labels):');
  if (!labelId?.trim()) return;
  const r = await api('POST', '/api/dashboard/label', { chatId: cur.id, labelId: labelId.trim(), remove });
  toast(r?.ok ? (remove ? 'Label removido' : 'Label aplicado') : (r?.error || 'Falha — requer conta Business'), r?.ok ? 'ok' : 'err');
}

/** Cria um canal (newsletter) via prompt rápido. */
async function doCreateChannel() {
  const name = prompt('Nome do canal:');
  if (!name?.trim()) return;
  const description = prompt('Descrição (opcional):') || undefined;
  const r = await api('POST', '/api/dashboard/channels/create', { name: name.trim(), description });
  if (r?.ok) toast(`Canal criado: ${r.channel?.name || name}`, 'ok');
  else toast(r?.error || 'Falha ao criar canal', 'err');
}

/** Cria uma comunidade (agrupa vários grupos) via prompt rápido. */
async function doCreateCommunity() {
  const subject = prompt('Nome da comunidade:');
  if (!subject?.trim()) return;
  const body = prompt('Descrição:') || '';
  const r = await api('POST', '/api/dashboard/communities/create', { subject: subject.trim(), body });
  if (r?.ok) toast(`Comunidade criada: ${subject}`, 'ok');
  else toast(r?.error || 'Falha ao criar comunidade', 'err');
}


async function deleteMsg(msgId) {
  const m = (msgMap[cur?.id] || []).find(x => x.id === msgId); if (!m) return;
  const r = await api('POST', '/api/dashboard/delete-message', { chatId: cur.id, msgId, remoteJid: m.key?.remoteJid || cur.id, fromMe: m.fromMe });
  if (r?.ok) { removeUI(msgId); toast('Mensagem apagada 🗑'); }
  else toast('Erro ao apagar: ' + (r?.error || '?'), 'err');
}
async function pinMsg(msgId) {
  const m = (msgMap[cur?.id] || []).find(x => x.id === msgId); if (!m) return;
  const r = await api('POST', '/api/dashboard/pin-message', { chatId: cur.id, msgId, remoteJid: m.key?.remoteJid || cur.id, fromMe: m.fromMe, duration: 86400 });
  if (r?.ok) toast('Mensagem fixada 📌'); else toast('Erro: ' + (r?.error || '?'), 'err');
}

/* Media builders ───────────────────────────────── */
const MEDIA_TYPES = ['image', 'video', 'gif', 'audio', 'sticker', 'document'];

function mediaSrc(m) {
  if (!m.hasMedia || !MEDIA_TYPES.includes(m.mediaType)) return null;
  return `/api/dashboard/media?chatId=${encodeURIComponent(m.chatId)}&id=${encodeURIComponent(m.id)}`;
}

function mediaData(m, src) {
  const mime = m.mediaMime || '';
  const name = m.mediaFilename || `iris-media.${(mime.split('/')[1] || 'bin').split(';')[0]}`;
  return `data-src="${attr(src)}" data-mime="${attr(mime)}" data-name="${attr(name)}"`;
}

function openMedia(el) { openLb(el.dataset.src, el.dataset.mime, el.dataset.name); }
function saveMedia(el) { dlSrc(el.dataset.src, el.dataset.name, el.dataset.mime); }

function mediaFailed(el) {
  const box = el.closest('.mm') || el;
  box.outerHTML = '<div class="mph">⚠️ Mídia indisponível</div>';
}

function buildMedia(m) {
  const t    = m.mediaType || '';
  const src  = mediaSrc(m);
  const data = src ? mediaData(m, src) : '';
  const url  = src ? attr(src) : '';
  const save = `<button class="dl-btn" ${data} onclick="event.stopPropagation();saveMedia(this)">⬇</button>`;
  const noMedia = (icon, label) => `<div class="mph">${icon} ${esc(label || t)}</div>`;

  if (t === 'sticker') return src
    ? `<div class="mm"><img style="width:110px;height:110px;object-fit:contain;display:block" src="${url}" loading="lazy" onerror="mediaFailed(this)">${save}</div>`
    : noMedia('🪄', 'Sticker');

  if (t === 'image') return src
    ? `<div class="mm"><img class="mimg loading" src="${url}" loading="lazy" ${data} onload="this.classList.remove('loading')" onerror="mediaFailed(this)" onclick="openMedia(this)">${save}</div>`
    : noMedia('🖼️', 'Imagem');

  // O GIF do WhatsApp é um MP4 sem áudio.
  if (t === 'gif') return src
    ? `<div class="mm"><video class="mvid" src="${url}" autoplay loop muted playsinline onerror="mediaFailed(this)"></video>${save}</div>`
    : noMedia('🎞️', 'GIF');

  if (t === 'video') return src
    ? `<div class="mm"><video class="mvid" src="${url}" controls preload="metadata" onerror="mediaFailed(this)"></video>${save}</div>`
    : noMedia('🎬', 'Vídeo');

  if (t === 'audio') return src
    ? `<div class="mm"><audio class="maud" src="${url}" controls preload="none" onerror="mediaFailed(this)"></audio></div>`
    : noMedia('🎵', 'Áudio');

  if (t === 'document') {
    const name = m.mediaFilename || 'documento';
    const ext  = (name.split('.').pop() || '').toLowerCase();
    const icon = { pdf: '📕', zip: '📦', rar: '📦', '7z': '📦', txt: '📝', csv: '📝', json: '📝', doc: '📝', docx: '📝', xls: '📊', xlsx: '📊', ppt: '📊', pptx: '📊' }[ext] || '📄';
    return src
      ? `<a class="mdoc" href="${url}" download="${attr(name)}" onclick="event.stopPropagation()"><span class="mdoc-ic">${icon}</span><div><div class="mdoc-nm">${esc(name)}</div><div class="mdoc-sb">Baixar ${esc(ext.toUpperCase())}</div></div></a>`
      : noMedia(icon, name);
  }

  if (t === 'location') {
    const lat = m.locationLat || 0, lng = m.locationLng || 0;
    return `<a class="mloc" href="https://maps.google.com/?q=${lat},${lng}" target="_blank"><span style="font-size:1.5rem">📍</span><div><div style="font-size:.8rem;font-weight:500">Ver localização</div><div style="font-size:.65rem;color:var(--tx2);font-family:'JetBrains Mono',monospace">${lat.toFixed?.(4) ?? lat}, ${lng.toFixed?.(4) ?? lng}</div></div></a>`;
  }

  if (t === 'poll') return noMedia('📊', m.body || 'Enquete');
  if (t === 'reaction') return noMedia('😊', m.body || 'Reação');
  if (t === 'contact') return noMedia('👤', m.body || 'Contato');
  if (t === 'viewOnce') return noMedia('🔐', 'Ver uma vez');
  return noMedia('📁', t);
}

function buildQuoted(q) {
  if (!q) return '';
  const sender   = q.senderName || shortId(q.senderId || '');
  const hasMedia = q.mediaType && q.mediaType !== 'text';
  let body = '';
  if (hasMedia) {
    const ic = { image: '🖼️ Imagem', video: '🎬 Vídeo', audio: '🎵 Áudio', sticker: '🪄 Sticker', document: '📄 Documento' }[q.mediaType] || '📁';
    body = `<div class="q-med">${ic}${q.body ? ' — ' + esc(q.body.slice(0, 50)) : ''}</div>`;
  } else {
    body = `<div class="q-body">${esc((q.body || '').slice(0, 100))}</div>`;
  }
  return `<div class="quoted" onclick="scrollToMsg('${jsq(q.id || '')}')"><div class="q-snd">${esc(sender)}</div>${body}</div>`;
}

function scrollToMsg(msgId) {
  const el = document.getElementById('msg-' + msgId);
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  const b = el.querySelector('.bubble');
  if (!b) return;
  b.classList.remove('flash-hl'); void b.offsetWidth; // reinicia a animação se clicar de novo rápido
  b.classList.add('flash-hl');
  setTimeout(() => b.classList.remove('flash-hl'), 1400);
}

/* Emoji system ─────────────────────────────────── */
const ECATS = [
  { k: 'recent', i: '🕐' }, { k: 'people', i: '😀' }, { k: 'nature', i: '🐻' },
  { k: 'food', i: '🍕' }, { k: 'activity', i: '⚽' }, { k: 'travel', i: '✈️' },
  { k: 'objects', i: '💡' }, { k: 'symbols', i: '💯' }
];
const EDATA = {
  people:   ['😀','😃','😄','😁','😆','😅','🤣','😂','🙂','😊','😇','🥰','😍','🤩','😘','😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🤐','😐','😑','😶','😏','😒','🙄','😬','🤥','😌','😔','😪','😴','😷','🤒','🤕','🤢','🤮','🤧','😵','🤯','🤠','🥳','😎','🤓','😕','😟','🙁','☹️','😮','😯','😲','😳','🥺','😦','😧','😨','😰','😥','😢','😭','😱','😤','😡','😠','🤬','😈','💀','💩','🤡','👻','👍','👎','👏','🙌','🫶','💪','✌️','🤞','🤟','🤘','👋','🤚','✋','🖐','🖖','👌','🤌','🤏','☝️','👆','👇','👈','👉'],
  nature:   ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔','🐧','🐦','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🐛','🦋','🐌','🐞','🐜','🐢','🐍','🦎','🦕','🐙','🦑','🦐','🐡','🐠','🐟','🐬','🐳','🐋','🦈','🌹','🌺','🌸','🌼','🌻','🌞','🌙','⭐','🌟','☁️','⛅','⛈','🌧','🌨','⛄','🌊','🌈','🌂','⚡','🔥','💧'],
  food:     ['🍕','🍔','🍟','🌭','🍿','🥚','🍳','🥞','🍞','🥐','🧀','🥗','🌮','🌯','🍱','🍣','🍤','🍦','🍧','🍨','🍩','🍪','🎂','🍰','🧁','🍫','🍬','🍭','🥛','☕','🍵','🧃','🥤','🧋','🍺','🍻','🥂','🍷','🍸','🍹','🥃','🧊','🍴','🥢'],
  activity: ['⚽','🏀','🏈','⚾','🥎','🏐','🏉','🎾','🏸','🎯','🎱','🎮','🕹','🎲','🧩','🧸','🎭','🎨','🎬','🎤','🎧','🎼','🎹','🥁','🎷','🎺','🎸','🎻','🏆','🥇','🥈','🥉','🎖','🎗','🎫','🎟','🤹','🎠','🎡','🎢','🎪'],
  travel:   ['🚗','🚕','🚙','🚌','🚎','🏎','🚓','🚑','🚒','🛻','🚚','🚛','🚜','🏍','🛵','🚲','🛴','✈️','🛩','🚁','🚀','🛸','⚓','⛵','🚤','🛳','🚢','🏔','🗻','🏕','🏖','🏜','🏝','🏞','🏟','🏛','🏗','🏘','🏠','🏡','🏢','🏨','🏪','🏬','🏭','🏯','🏰','💒','🗼','🗽','⛪','🕌','⛩','🌍','🌎','🌏'],
  objects:  ['⌚','📱','💻','🖥','🖨','⌨','🖱','💽','💾','💿','📷','📸','📹','🎥','📞','☎️','📺','📻','🧭','⏱','⌛','⏰','🔋','🔌','💡','🔦','🕯','🔒','🔓','🔑','🗝','🔨','⛏','⚒','🛠','🔧','🔩','⚙️','🔭','🔬','💉','🩹','💊','🩺','🧬','🦠','🧹','🧺','🧻','🛁','🚿','🧼','🧴','💈'],
  symbols:  ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','☮️','✝️','☪️','🕉','☸️','✡️','🔯','☯️','⚛️','♈','♉','♊','♋','♌','♍','♎','♏','♐','♑','♒','♓','🔱','⚜️','🔰','♻️','✅','❌','⭕','🛑','⛔','🚫','💯','💢','♨️','❗','❕','❓','❔','‼️','⁉️'],
};

function buildECats() {
  $('ep-cats').innerHTML = ECATS.map(c => `<button class="ec${c.k === emojiCat ? ' on' : ''}" onclick="setECat('${c.k}')" title="${c.k}">${c.i}</button>`).join('');
}
function setECat(cat) { emojiCat = cat; buildECats(); renderEGrid(); }
function renderEGrid(filter = '') {
  let emojis;
  if (filter)             emojis = Object.values(EDATA).flat().filter(e => e.includes(filter)).slice(0, 64);
  else if (emojiCat === 'recent') emojis = recentEmojis.length ? recentEmojis : EDATA.people.slice(0, 32);
  else                    emojis = EDATA[emojiCat] || [];
  $('eg').innerHTML = emojis.map(e => `<button class="eb" onclick="insertE('${e}')" title="${e}">${e}</button>`).join('');
}
function filterE(v) { renderEGrid(v); }
function toggleEmoji() {
  emojiOpen = !emojiOpen;
  $('ep').classList.toggle('show', emojiOpen);
  if (emojiOpen) { $('ep-search').value = ''; buildECats(); renderEGrid(); setTimeout(() => $('ep-search').focus(), 60); }
}
function insertE(e) {
  const inp = $('cinput'), pos = inp.selectionStart;
  inp.value = inp.value.slice(0, pos) + e + inp.value.slice(inp.selectionEnd);
  inp.selectionStart = inp.selectionEnd = pos + [...e].length;
  inp.focus(); autoResize(inp);
  recentEmojis = [e, ...recentEmojis.filter(x => x !== e)].slice(0, 24);
}

/* Format ───────────────────────────────────────── */
function toggleFmt() { fmtOpen = !fmtOpen; $('fmt-bar').classList.toggle('show', fmtOpen); }
function applyFmt(type) {
  const inp = $('cinput');
  const s = inp.selectionStart, en = inp.selectionEnd, sel = inp.value.slice(s, en);
  const wrap = { bold: ['*','*'], italic: ['_','_'], strike: ['~','~'], code: ['`','`'], mono: ['```','```'] }[type];
  if (!wrap) return;
  const [a, b] = wrap;
  inp.value = inp.value.slice(0, s) + a + sel + b + inp.value.slice(en);
  inp.selectionStart = s + a.length; inp.selectionEnd = en + a.length;
  inp.focus(); autoResize(inp);
}

/* Quick replies ────────────────────────────────── */
const QR_LIST = ['Olá! 👋', 'Ok!', 'Aguarda um momento…', 'Entendido! ✓', '👍', 'Em breve respondo', 'Obrigado!'];
function showQR() {
  if (!cur) return;
  const el = $('qreplies');
  el.innerHTML = QR_LIST.map(r => `<button class="qr-btn" onclick="insertQR('${jsq(r)}')">${esc(r)}</button>`).join('');
  el.classList.add('show');
}
function insertQR(t) {
  $('cinput').value = t; autoResize($('cinput')); $('cinput').focus();
  $('qreplies').classList.remove('show');
}

/* Cmd autocomplete ─────────────────────────────── */
const CMDS = [
  { n: '/sticker', c: 'mídia',   d: 'Converter imagem em sticker' },
  { n: '/ping',    c: 'sistema', d: 'Latência do bot' },
  { n: '/rank',    c: 'leveling',d: 'Ranking do grupo' },
  { n: '/ban',     c: 'mod',     d: 'Banir usuário' },
  { n: '/kick',    c: 'mod',     d: 'Remover usuário' },
  { n: '/warn',    c: 'mod',     d: 'Advertir usuário' },
  { n: '/mute',    c: 'mod',     d: 'Silenciar' },
  { n: '/unmute',  c: 'mod',     d: 'Remover silêncio' },
  { n: '/everyone',c: 'grupo',   d: 'Mencionar todos' },
  { n: '/chess',   c: 'games',   d: 'Jogar xadrez' },
  { n: '/meme',    c: 'fun',     d: 'Gerar meme' },
  { n: '/help',    c: 'sistema', d: 'Ver todos os comandos' },
  { n: '/giveaway',c: 'fun',     d: 'Sortear entre membros' },
  { n: '/fitness', c: 'util',    d: 'Calcular IMC/KCAL' },
  { n: '/info',    c: 'sistema', d: 'Info do bot' },
  { n: '/health',  c: 'dono',    d: 'Diagnóstico do sistema' },
];
function updateAC(val) {
  const ac = $('cmdac');
  if (!val.startsWith('/') || val.includes(' ')) { ac.classList.remove('show'); acOpen = false; return; }
  const matches = CMDS.filter(c => c.n.startsWith(val.toLowerCase())).slice(0, 6);
  if (!matches.length) { ac.classList.remove('show'); acOpen = false; return; }
  ac.innerHTML = matches.map((c, i) => `<div class="caci${i === acIdx ? ' sel' : ''}" onclick="selAC('${jsq(c.n)}')"><span class="caci-name">${esc(c.n)}</span><span class="caci-desc">${esc(c.d)}</span><span class="caci-cat">${esc(c.c)}</span></div>`).join('');
  ac.classList.add('show'); acOpen = true;
}
function selAC(name) {
  const inp = $('cinput'); inp.value = name + ' '; inp.focus(); autoResize(inp);
  $('cmdac').classList.remove('show'); acOpen = false; acIdx = 0;
}

/* File / drag ──────────────────────────────────── */
function showDrag() { $('drag-ovl').classList.add('show') }
function hideDrag() { $('drag-ovl').classList.remove('show') }
function onDrop(e)  { e.preventDefault(); hideDrag(); const f = e.dataTransfer?.files?.[0]; if (f) processFile(f); }
function onFile(inp){ const f = inp.files?.[0]; if (f) processFile(f); inp.value = ''; }
function processFile(f) {
  if (f.size > 16 * 1024 * 1024) { toast('Arquivo muito grande (máx 16 MB)', 'err'); return; }
  const r = new FileReader();
  r.onload = ev => {
    const du = ev.target.result;
    pendingMedia = { file: f, base64: du.split(',')[1], dataUrl: du, name: f.name, size: f.size, mime: f.type, forceSticker: false };
    showPrev();
  };
  r.readAsDataURL(f);
}
function showPrev() {
  if (!pendingMedia) return;
  const th = $('prev-thumb'), ic = $('prev-icon'), stickerBtn = $('prev-sticker-btn');
  if (pendingMedia.mime.startsWith('image/')) { th.src = pendingMedia.dataUrl; th.classList.add('show'); ic.style.display = 'none'; }
  else {
    th.classList.remove('show'); ic.style.display = 'flex';
    const ext = (pendingMedia.name.split('.').pop() || '').toUpperCase();
    ic.textContent = pendingMedia.mime.startsWith('video/') ? '🎬' : pendingMedia.mime.startsWith('audio/') ? '🎵' : ext === 'PDF' ? '📄' : ext === 'ZIP' || ext === 'RAR' ? '📦' : '📄';
  }
  // Botão de "enviar como figurinha" só faz sentido pra imagens estáticas —
  // GIF já vira animação própria, e vídeo/áudio/documentos não viram sticker.
  const isStaticImage = pendingMedia.mime.startsWith('image/') && pendingMedia.mime !== 'image/gif';
  if (isStaticImage) {
    stickerBtn.style.display = '';
    stickerBtn.classList.toggle('active', pendingMedia.forceSticker === true);
  } else {
    stickerBtn.style.display = 'none';
    pendingMedia.forceSticker = false;
  }
  $('prev-name').textContent = pendingMedia.name;
  $('prev-size').textContent = fmtBytes(pendingMedia.size);
  $('media-prev').classList.add('show');
}
function toggleStickerMode() {
  if (!pendingMedia) return;
  pendingMedia.forceSticker = !pendingMedia.forceSticker;
  $('prev-sticker-btn').classList.toggle('active', pendingMedia.forceSticker === true);
}
function clearMedia() {
  pendingMedia = null; $('media-prev').classList.remove('show');
  $('prev-thumb').src = ''; $('prev-thumb').classList.remove('show');
  $('prev-sticker-btn').style.display = 'none';
}

/* Compose ──────────────────────────────────────── */
function autoResize(el) {
  el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 120) + 'px';
  const cc = $('char-cnt'), l = el.value.length;
  if (l > 800) { cc.textContent = l + '/4096'; cc.classList.add('show'); cc.className = 'char-cnt show ' + (l > 4000 ? 'over' : l > 3000 ? 'warn' : ''); }
  else cc.classList.remove('show');
}
function onCInput() { const inp = $('cinput'); autoResize(inp); updateAC(inp.value.trimStart()); }
function onCKey(e) {
  if (acOpen) {
    const items = document.querySelectorAll('.caci');
    if (e.key === 'ArrowDown') { e.preventDefault(); acIdx = Math.min(acIdx + 1, items.length - 1); updateAC($('cinput').value); return; }
    if (e.key === 'ArrowUp')   { e.preventDefault(); acIdx = Math.max(acIdx - 1, 0); updateAC($('cinput').value); return; }
    if (e.key === 'Tab')       { e.preventDefault(); items[acIdx]?.click(); return; }
  }
  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMsg(); return; }
  if (e.key === 'Escape') { if (replyTo) clearReply(); else if (editingMsg) clearEdit(); return; }
}

async function sendMsg() {
  if (!cur) return;
  const inp  = $('cinput');
  const text = inp.value.trim();
  if (pendingMedia) { await doSendMedia(text); return; }
  if (!text) return;
  if (editingMsg) {
    const r = await api('POST', '/api/dashboard/edit-message', { chatId: cur.id, msgId: editingMsg.id, remoteJid: editingMsg.key?.remoteJid || cur.id, newText: text });
    if (r?.ok) { const m = (msgMap[cur.id] || []).find(x => x.id === editingMsg.id); if (m) { m.body = text; m._edited = true; } clearEdit(); renderFeed(); toast('Mensagem editada ✏'); }
    else toast('Erro ao editar: ' + (r?.error || '?'), 'err');
    return;
  }
  inp.value = ''; autoResize(inp);
  $('qreplies').classList.remove('show');
  const body = { chatId: cur.id, text };
  if (replyTo?.key) body.quotedMsgKey = { remoteJid: replyTo.key.remoteJid, id: replyTo.key.id, fromMe: replyTo.key.fromMe };
  clearReply();
  setTyping(true);
  const r = await api('POST', '/api/dashboard/send', body);
  setTyping(false);
  if (r?.ok) { msgsTodayCount++; updateStats(); } else toast('Erro: ' + (r?.error || 'rede'), 'err');
}

async function doSendMedia(caption) {
  if (!pendingMedia || !cur) return;
  setTyping(true);
  const mime = pendingMedia.mime || '';
  // Detecta tipo para flags corretos no servidor - sticker é sempre uma
  // escolha explícita do usuário (botão 🏷️), nunca inferida do mimetype:
  // .webp é um formato de imagem comum (não só de figurinha), então
  // assumir sticker=true so por causa do mimetype mandava fotos normais
  // como figurinha por engano.
  const ptt       = mime.startsWith('audio/') && (mime.includes('ogg') || mime.includes('opus') || mime.includes('mpeg') || mime.includes('mp4'));
  const asGif     = mime === 'image/gif';
  const asSticker = pendingMedia.forceSticker === true && mime.startsWith('image/') && !asGif;
  const r = await api('POST', '/api/dashboard/send-media', {
    chatId:      cur.id,
    mediaBase64: pendingMedia.base64,
    mimetype:    mime,
    caption:     caption || undefined,
    filename:    pendingMedia.name,
    ptt:         ptt,
    asGif:       asGif,
    asSticker:   asSticker,
  });
  setTyping(false); clearMedia();
  if (r?.ok) { toast(asSticker ? 'Figurinha enviada 🏷️' : 'Mídia enviada 📎'); msgsTodayCount++; updateStats(); const inp = $('cinput'); inp.value = ''; autoResize(inp); }
  else toast('Erro: ' + (r?.error || 'falha'), 'err');
}
function setTyping(a) { $('typing-ind').textContent = a ? '✦ Enviando…' : ''; }

/* Send to any / broadcast ──────────────────────── */
async function sendToAny() {
  const num  = $('nc-num').value.replace(/\D/g, '');
  const text = $('nc-txt').value.trim();
  if (!num)  return toast('Digite o número', 'err');
  if (!text) return toast('Digite a mensagem', 'err');
  const r = await api('POST', '/api/dashboard/send-to-any', { number: num, text });
  if (r?.ok) { toast('Enviado para +' + num + ' ✓'); closeModal('modal-nc'); $('nc-num').value = ''; $('nc-txt').value = ''; }
  else toast('Erro: ' + (r?.error || '?'), 'err');
}

function openBroadcast() {
  const list = $('bc-list');
  const gs   = allGroups.filter(g => isGrp(g.id));
  list.innerHTML = gs.map(g => `<div class="bc-item"><input type="checkbox" class="bc-cb" value="${esc(g.id)}" onchange="bcCnt()"><span class="bc-lbl">${esc(g.name || g.id)}</span></div>`).join('');
  bcCnt(); openModal('modal-bc'); setTimeout(() => $('bc-txt').focus(), 60);
}
function bcToggleAll() { const cbs = document.querySelectorAll('.bc-cb'); const any = [...cbs].some(c => !c.checked); cbs.forEach(c => c.checked = any); bcCnt(); }
function bcCnt()        { const n = document.querySelectorAll('.bc-cb:checked').length; $('bc-cnt').textContent = n + ' grupo' + (n !== 1 ? 's' : ''); }

async function sendBroadcast() {
  const text    = $('bc-txt').value.trim();
  const targets = [...document.querySelectorAll('.bc-cb:checked')].map(c => c.value);
  if (!text)         return toast('Escreva a mensagem', 'err');
  if (!targets.length) return toast('Selecione ao menos um grupo', 'err');
  closeModal('modal-bc'); toast(`Enviando para ${targets.length} grupos…`, 'info');
  let ok = 0, fail = 0;
  for (const chatId of targets) {
    const r = await api('POST', '/api/dashboard/send', { chatId, text });
    if (r?.ok) ok++; else fail++;
    await new Promise(res => setTimeout(res, 380));
  }
  toast(`Broadcast: ${ok} enviados${fail ? ', ' + fail + ' falha(s)' : ''}`, fail ? 'err' : 'ok');
  $('bc-txt').value = '';
}

/* Sidebar ──────────────────────────────────────── */
function rememberContact(m) {
  if (!m.fromMe && isPrivate(m.chatId) && m.senderName) contactNames[m.chatId] = m.senderName;
}

function privateChat(id) {
  return { id, name: contactNames[id] || `+${shortId(id)}`, memberCount: 0, members: [], features: {} };
}

/** Grupos cadastrados mais as conversas privadas que têm mensagens. */
function chatList() {
  return [...allGroups, ...Object.keys(lastMsg).filter(isPrivate).map(privateChat)];
}

function setTab(tab) {
  sideTab = tab;
  ['all','groups','unread'].forEach(t => $('stab-' + t).classList.toggle('on', t === tab));
  renderList();
}
function setChip(chip) {
  chipFilter = chip;
  document.querySelectorAll('.chip').forEach(c => c.classList.remove('on'));
  $('chip-' + chip).classList.add('on');
  renderList();
}
function onSbSrch() { $('sb-clr').classList.toggle('show', !!$('sb-srch').value); renderList(); }
function clrSrch()  { $('sb-srch').value = ''; $('sb-clr').classList.remove('show'); renderList(); }
function markRead(chatId) { unread[chatId] = 0; renderList(); }

async function quickIgnore(chatId) {
  const g = allGroups.find(x => x.id === chatId); if (!g) return;
  const v = !g.ignore_group;
  const r = await api('PATCH', `/api/dashboard/groups/${encodeURIComponent(chatId)}`, { ignore_group: v });
  if (r?.ok) { g.ignore_group = v ? 1 : 0; renderList(); toast(v ? 'Grupo ignorado 🚫' : 'Grupo ativo ✅'); } else toast('Erro', 'err');
}

async function loadGroups() {
  const r = await api('GET', '/api/dashboard/groups');
  if (!r?.ok) return;
  allGroups = r.groups; updateStats(); renderList();
}
async function loadLastMsgs() {
  const r = await api('GET', '/api/dashboard/last-messages');
  if (!r?.ok) return;
  for (const { chatId, msg } of (r.lastMessages || [])) { lastMsg[chatId] = msg; rememberContact(msg); }
  renderList();
}

function updateStats() {
  $('sv-msgs').textContent = msgsTodayCount;
  const gc = allGroups.filter(g => isGrp(g.id) && !g.ignore_group).length;
  $('sv-grps').textContent = gc;
  $('sp-grps').style.display = gc ? 'flex' : 'none';

  // Stats bar
  const ut = $('stat-uptime'); if (ut) ut.textContent = fmtUptime();
  const sg = $('stat-groups'); if (sg) sg.textContent = gc;
  const sm = $('stat-msgs');   if (sm) sm.textContent = msgsTodayCount;
}

function previewStr(m) {
  if (!m) return '';
  const mt = m.mediaType;
  if (mt && mt !== 'text') {
    const ic = { image: '🖼', video: '🎬', audio: '🎵', sticker: '🪄', document: '📄' }[mt] || '📁';
    return ic + ' ' + (m.body ? m.body.slice(0, 30) : mt);
  }
  return (m.fromMe ? '✓ ' : '') + (m.body || '').slice(0, 56);
}

function renderList() {
  const el = $('glist');
  const q  = ($('sb-srch').value || '').toLowerCase();
  let list = chatList();
  if (sideTab === 'groups') list = list.filter(g => isGrp(g.id));
  if (sideTab === 'unread') list = list.filter(g => (unread[g.id] || 0) > 0);
  if (chipFilter === 'active')   list = list.filter(g => !g.ignore_group);
  if (chipFilter === 'ignored')  list = list.filter(g => g.ignore_group);
  if (chipFilter === 'lv')       list = list.filter(g => g.leveling || g.features?.leveling);
  if (chipFilter === 'al')       list = list.filter(g => g.antilink || g.features?.antilink);
  if (chipFilter === 'starred')  list = list.filter(g => (JSON.parse(localStorage.getItem('iris_starred') || '[]')).some(id => id === g.id));
  if (q) list = list.filter(g => (g.name || g.id).toLowerCase().includes(q) || g.id.toLowerCase().includes(q));
  list = [...list].sort((a, b) => (unread[b.id] ? 1 : 0) - (unread[a.id] ? 1 : 0) || (lastMsg[b.id]?.timestamp || 0) - (lastMsg[a.id]?.timestamp || 0));

  if (!list.length) { el.innerHTML = '<div class="feed-empty">Nenhuma conversa</div>'; return; }

  el.innerHTML = list.map(g => {
    const last  = lastMsg[g.id], ts = last ? fmtTime(last.timestamp) : '';
    const active = cur?.id === g.id, ud = unread[g.id] || 0;
    const gg     = grad(g.id);
    const badges = [
      g.ignore_group ? '<span class="bdg off">ign</span>' : '',
      (g.leveling || g.features?.leveling)  ? '<span class="bdg on">lv</span>' : '',
      (g.antilink  || g.features?.antilink) ? '<span class="bdg on">link</span>' : '',
      (g.antispam  || g.features?.antispam) ? '<span class="bdg pu">spam</span>' : '',
      (g.welcome   || g.features?.welcome)  ? '<span class="bdg on">👋</span>' : '',
    ].join('');

    return `<div class="gitem${active ? ' active' : ''}" onclick="selectGroup('${jsq(g.id)}')" oncontextmenu="openSbCtx(event,'${jsq(g.id)}')">
      <div class="gav">
        <div class="gav-in" style="background:${gg}">${av(g.name)}</div>
        <div class="online-ring"></div>
      </div>
      <div class="ginfo">
        <div class="g-row1"><span class="g-name">${esc(g.name || g.id)}</span>${ts ? `<span class="g-time">${ts}</span>` : ''}</div>
        ${last ? `<div class="g-prev">${esc(previewStr(last))}</div>` : ''}
        <div class="g-meta"><div class="g-badges">${badges}</div>${ud > 0 ? `<div class="udot">${ud > 99 ? '99+' : ud}</div>` : ''}</div>
      </div>
    </div>`;
  }).join('');
}

/* Select group ─────────────────────────────────── */
async function selectGroup(chatId) {
  const r = isPrivate(chatId)
    ? { ok: true, group: privateChat(chatId) }
    : await api('GET', `/api/dashboard/groups/${encodeURIComponent(chatId)}`);
  if (!r?.ok) return toast('Erro ao carregar grupo', 'err');
  cur = r.group; unread[chatId] = 0; renderList();
  $('chat-empty').style.display = 'none';
  const cv = $('cv'); cv.style.display = 'flex';
  const gg = grad(chatId);
  $('cv-av').style.background = gg;
  $('cv-av').textContent       = av(r.group.name.replace(/^\+/, ''));
  $('cv-title').textContent    = r.group.name || r.group.id;
  $('cv-sub').textContent      = isGrp(chatId) ? (r.group.memberCount + ' membros') : 'conversa privada';
  $('dp-title').textContent    = r.group.name || r.group.id;
  const inp = $('cinput'); inp.value = ''; autoResize(inp);
  clearReply(); clearEdit(); clearMedia(); $('qreplies').classList.remove('show');
  // Mobile: fecha sidebar ao selecionar
  if (window.innerWidth <= 680) $('sidebar')?.classList.remove('open');
  await loadMessages(chatId);
  void doPresenceSubscribe(chatId);
  if (curPanel) renderDP(curPanel);
}

/* Messages ─────────────────────────────────────── */
async function loadMessages(chatId) {
  const feed = $('mfeed');
  feed.innerHTML = '<div class="feed-loading">Carregando mensagens…</div>';
  const r = await api('GET', `/api/dashboard/messages?chatId=${encodeURIComponent(chatId)}&limit=120`);
  if (!r?.ok) { feed.innerHTML = '<div class="feed-empty">Erro ao carregar</div>'; return; }
  msgMap[chatId] = r.messages || [];
  msgMap[chatId].forEach(rememberContact);
  if (cur?.id === chatId) { renderFeed(); setTimeout(() => scrollBot(false), 80); }
}

function pushMessage(msg) {
  if (!msgMap[msg.chatId]) msgMap[msg.chatId] = [];
  const buf = msgMap[msg.chatId];
  if (buf.some(m => m.id === msg.id)) return;
  buf.push(msg); if (buf.length > 300) buf.shift();
  lastMsg[msg.chatId] = msg;
  rememberContact(msg);
  const isCur = cur?.id === msg.chatId;
  const feed  = $('mfeed');
  const atBot = !feed || feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 110;
  if (!isCur) unread[msg.chatId] = (unread[msg.chatId] || 0) + 1;
  msgsTodayCount++; updateStats(); renderList();
  if (isCur) {
    renderFeed();
    if (atBot) setTimeout(() => scrollBot(false), 50);
    else {
      const btn = $('scrollbtn'), sbu = $('sbu');
      btn.classList.add('show');
      const c = (parseInt(sbu.textContent) || 0) + 1;
      sbu.textContent = c > 99 ? '99+' : c; sbu.classList.add('show');
    }
  }
}

function renderFeed() {
  const feed = $('mfeed');
  if (!feed || !cur) return;
  const msgs = msgMap[cur.id] || [];
  if (!msgs.length) { feed.innerHTML = '<div class="feed-empty">// aguardando mensagens…</div>'; return; }
  const atBot  = feed.scrollTop + feed.clientHeight >= feed.scrollHeight - 90;
  const starred = new Set(JSON.parse(localStorage.getItem('iris_starred') || '[]'));
  let html = '', lastDay = '', lastSender = '', lastTs = 0;

  // Rastreia a janela "comando → resposta da Íris": qualquer mensagem de outro
  // remetente que chegue pouco depois de um comando (mesma janela usada no
  // agrupamento acima) é marcada como resposta automática, mesmo vindo em
  // várias linhas seguidas (burst), até algo fora dessa janela aparecer.
  let cmdSender = null, cmdWindowEnd = 0;

  for (let i = 0; i < msgs.length; i++) {
    const m   = msgs[i];
    const day = fmtDay(m.timestamp);
    if (day !== lastDay) { html += `<div class="day-sep"><span>${day}</span></div>`; lastDay = day; lastSender = ''; }

    const out       = m.fromMe, sid = m.senderId || 'me';
    const samePrev  = sid === lastSender && (m.timestamp - lastTs) < 300;
    const nextM     = msgs[i + 1];
    const sameNext  = nextM && (nextM.senderId || 'me') === sid && (nextM.timestamp - m.timestamp) < 300;
    lastSender = sid; lastTs = m.timestamp;

    const isCmd = /^[!/.]/.test(m.body || '');
    let isResp = false;
    if (isCmd) { cmdSender = sid; cmdWindowEnd = m.timestamp + 300; }
    else if (cmdSender !== null && sid !== cmdSender && m.timestamp <= cmdWindowEnd) { isResp = true; cmdWindowEnd = m.timestamp + 300; }
    else { cmdSender = null; }

    const reacts = localReacts[m.id] || {};
    const reactsHtml = Object.entries(reacts).length
      ? `<div class="reacts">${Object.entries(reacts).map(([e, c]) => `<div class="rpill" onclick="doReact('${jsq(m.id || i)}','${jsq(e)}',this.closest('.reacts'))">${esc(e)}<span class="rc">${c}</span></div>`).join('')}</div>` : '';

    let rCls = 'mr' + (out ? ' out' : ' in') + (isCmd ? ' cmd' : (isResp ? ' resp' : ''));
    if (!samePrev) rCls += ' first';
    if (!sameNext) rCls += ' last';
    if (samePrev && sameNext) rCls += ' grp';

    const gg         = grad(sid);
    const qData      = m.quotedMsg || m.quotedMessage || null;
    const quotedHtml = buildQuoted(qData);
    const hasMedia   = m.mediaType && m.mediaType !== 'text';

    // Cluster final (estrela · editado · hora · check) - em vez de virar uma
    // linha extra sempre visível (sobrando espaço), ele flutua junto do fim
    // do texto, no estilo WhatsApp/Telegram.
    const starEl   = starred.has(m.id) ? '<span class="tr-star" title="Favoritada">⭐</span>' : '';
    const editedEl = m._edited ? '<span class="tr-edited">editado</span>' : '';
    const tick = out ? `<svg class="ticks" width="13" height="9" viewBox="0 0 14 9" fill="none"><path d="M1 5l3 3L13 1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>` : '';
    const trail = `<span class="trail">${starEl}${editedEl}<span class="tr-time"${m.timestamp ? ` title="${fmtFull(m.timestamp)}"` : ''}>${fmtTime(m.timestamp)}</span>${tick}</span>`;

    let bodyHtml = '';
    if (!hasMedia) {
      bodyHtml = `${quotedHtml}<span class="mbody">${fmtWA(m.body || '')}${trail}</span>`;
    } else {
      let h = buildMedia(m);
      if (m.body) h += `<div class="mcap">${fmtWA(m.body)}${trail}</div>`;
      else h += `<div class="mtime mtime-media"${m.timestamp ? ` title="${fmtFull(m.timestamp)}"` : ''}>${starEl}${editedEl}<span class="tr-time">${fmtTime(m.timestamp)}</span>${tick}</div>`;
      bodyHtml = quotedHtml + h;
    }

    const quickReacts = ['👍','❤️','😂','😮','😢','🙏','🔥','💯']
      .map(e => `<button class="rpe" onclick="doReact('${jsq(m.id || i)}','${e}',this.closest('.rpicker'));event.stopPropagation()">${e}</button>`).join('');

    // Selo discreto no canto do balão para diferenciar comando / resposta da Íris
    const flagHtml = isCmd
      ? '<span class="tag-flag tag-cmd" title="Comando">⌘</span>'
      : (isResp ? '<span class="tag-flag tag-resp" title="Resposta automática da Íris">⚡</span>' : '');

    html += `<div class="${rCls}" id="msg-${esc(m.id || i)}">
      <div class="mgutter">
        ${!out ? `<div class="av-wrap"><div class="av-sm" style="background:${gg}" title="${esc(m.senderName || shortId(sid))}">${av(m.senderName || shortId(sid))}</div></div>` : ''}
        <div class="bubble" oncontextmenu="openMsgCtx(event,'${jsq(m.id || i)}')" data-ts="${m.timestamp}">
          ${flagHtml}
          <button class="mac-toggle" onclick="toggleMsgMenu(event,this)" title="Mais opções">⌃</button>
          <div class="mfloat-menu">
            <span class="mac-react">
              <button class="mac" onclick="openReactPicker('${jsq(m.id || i)}',this)" title="Reagir">😊</button>
              <div class="rpicker">${quickReacts}<div class="rp-sep"></div><button class="rpe" title="Mais">➕</button></div>
            </span>
            <button class="mac" onclick="startReply('${jsq(m.id || i)}');closeAllMsgMenus()" title="Responder">↩</button>
            <button class="mac" onclick="copyTxt('${jsq(m.id || i)}');closeAllMsgMenus()" title="Copiar">📋</button>
            <button class="mac" onclick="openMsgCtx(event,'${jsq(m.id || i)}')" title="Mais">⋯</button>
          </div>
          ${!out && !samePrev && m.senderName ? `<div class="msender" style="color:${gradC(sid)}">${esc(m.senderName)}</div>` : ''}
          ${bodyHtml}
          ${reactsHtml}
        </div>
        ${out ? `<div class="av-wrap"></div>` : ''}
      </div>
    </div>`;
  }

  const playing = [...feed.querySelectorAll('video, audio')].filter(el => !el.paused);
  feed.innerHTML = html;
  for (const old of playing) {
    const id  = old.closest('.mr')?.id;
    const now = id && document.getElementById(id)?.querySelector(old.tagName);
    if (now) { now.replaceWith(old); void old.play().catch(() => {}); }
  }
  if (atBot) feed.scrollTop = feed.scrollHeight;
  const q = ($('csi')?.value || '').trim();
  if (q) hlCS(q);
}

/* Scroll ───────────────────────────────────────── */
function scrollBot(smooth = true) {
  const f = $('mfeed'); if (!f) return;
  f.scrollTo({ top: f.scrollHeight, behavior: smooth ? 'smooth' : 'instant' });
  const btn = $('scrollbtn'), sbu = $('sbu');
  btn.classList.remove('show'); sbu.classList.remove('show'); sbu.textContent = '';
}
function onFeedScroll() {
  const f = $('mfeed'); if (!f) return;
  const at = f.scrollTop + f.clientHeight >= f.scrollHeight - 120;
  $('scrollbtn').classList.toggle('show', !at);
  if (at) { const sbu = $('sbu'); sbu.classList.remove('show'); sbu.textContent = ''; }
}

/* In-chat search ───────────────────────────────── */
function toggleCS() {
  const bar = $('csbar'), on = bar.classList.contains('show');
  if (on) { bar.classList.remove('show'); clearCSHL(); $('csi').value = ''; $('cs-info').textContent = ''; }
  else    { bar.classList.add('show'); setTimeout(() => $('csi').focus(), 60); }
}
function clearCSHL() { document.querySelectorAll('.mr').forEach(el => el.style.outline = ''); csResults = []; csIdx = -1; }
function doCS() { const q = ($('csi').value || '').trim(); clearCSHL(); if (!q) { $('cs-info').textContent = ''; return; } hlCS(q); }
function hlCS(q) {
  const rows = document.querySelectorAll('.mr'); csResults = [];
  rows.forEach(row => { const txt = row.querySelector('.mbody')?.textContent || ''; if (txt.toLowerCase().includes(q.toLowerCase())) csResults.push(row); });
  $('cs-info').textContent = csResults.length ? `1/${csResults.length}` : '0 resultados';
  if (csResults.length) { csIdx = csResults.length - 1; navCS(0); }
}
function navCS(dir) {
  if (!csResults.length) return;
  csIdx = Math.max(0, Math.min(csResults.length - 1, csIdx + dir));
  csResults.forEach((el, i) => el.style.outline = i === csIdx ? '2px solid var(--accent)' : 'none');
  csResults[csIdx]?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  $('cs-info').textContent = `${csIdx + 1}/${csResults.length}`;
}

/* Detail panel ─────────────────────────────────── */
function openPanel(tab)  { curPanel = tab; $('dpanel').classList.add('show'); swPanel(tab); }
function closePanel()    { $('dpanel').classList.remove('show'); curPanel = null; }
function togglePanel()   { $('dpanel').classList.contains('show') ? closePanel() : openPanel(curPanel || 'info'); }

function buildActions() {
  if (!cur) return '<div class="feed-empty">Selecione um grupo</div>';
  const isGrpChat = isGrp(cur.id);
  return `
    <div style="padding:12px;display:flex;flex-direction:column;gap:8px">
      <div style="font-size:11px;color:var(--fg2);text-transform:uppercase;letter-spacing:.5px;margin-bottom:4px">💬 Mensagens</div>
      <button class="bxs" style="width:100%;justify-content:flex-start;gap:8px" onclick="doMarkRead('${jsq(cur.id)}')">
        ✓ <span>Marcar tudo como lido</span>
      </button>
      <button class="bxs" style="width:100%;justify-content:flex-start;gap:8px" onclick="doSetPresence('${jsq(cur.id)}','composing')">
        ✍️ <span>Mostrar "digitando..."</span>
      </button>
      <button class="bxs" style="width:100%;justify-content:flex-start;gap:8px" onclick="doLoadOlder()">
        📜 <span>Carregar mensagens antigas</span>
      </button>
      <div style="font-size:11px;color:var(--fg2);text-transform:uppercase;letter-spacing:.5px;margin:8px 0 4px">🏷️ Labels (Business)</div>
      <button class="bxs" style="width:100%;justify-content:flex-start;gap:8px" onclick="doLabel(false)">
        🏷️ <span>Aplicar label</span>
      </button>
      <button class="bxs" style="width:100%;justify-content:flex-start;gap:8px" onclick="doLabel(true)">
        🗑️ <span>Remover label</span>
      </button>
      ${isGrpChat ? `
      <div style="font-size:11px;color:var(--fg2);text-transform:uppercase;letter-spacing:.5px;margin:8px 0 4px">🔗 Convite</div>
      <button class="bxs" style="width:100%;justify-content:flex-start;gap:8px" onclick="doGetInvite()">
        🔗 <span>Copiar link de convite</span>
      </button>
      <button class="bxs" style="width:100%;justify-content:flex-start;gap:8px" onclick="doResetInvite()">
        🔄 <span>Revogar e gerar novo link</span>
      </button>
      <div style="font-size:11px;color:var(--fg2);text-transform:uppercase;letter-spacing:.5px;margin:8px 0 4px">⚙️ Configurações</div>
      <button class="bxs" style="width:100%;justify-content:flex-start;gap:8px" onclick="doGroupSettings()">
        ✏️ <span>Editar nome / descrição</span>
      </button>
      <button class="bxs" style="width:100%;justify-content:flex-start;gap:8px" onclick="doDisappearing()">
        ⏱️ <span>Mensagens temporárias</span>
      </button>
      ` : ''}
    </div>
  `;
}
function swPanel(tab) {
  curPanel = tab;
  ['info','features','members','media','settings','actions'].forEach(t => {
    const el = $('dtab-' + t); if (el) el.classList.toggle('on', t === tab);
  });
  renderDP(tab);
}
function renderDP(tab) {
  const body = $('dbody');
  if (!cur) { body.innerHTML = '<div class="feed-empty">Selecione um grupo</div>'; return; }
  if (isPrivate(cur.id) && ['features', 'members', 'settings'].includes(tab)) {
    body.innerHTML = '<div class="dp-pad"><div class="gempty">Disponível apenas em grupos</div></div>';
    return;
  }
  if (tab === 'info')     body.innerHTML = buildInfo();
  if (tab === 'actions')  body.innerHTML = buildActions();
  if (tab === 'features') body.innerHTML = buildFeats();
  if (tab === 'members')  body.innerHTML = buildMembers();
  if (tab === 'media')    buildMediaGal(body);
  if (tab === 'settings') body.innerHTML = buildSettings();
}

function buildInfo() {
  const g = cur, gg = grad(g.id);
  const feats = Object.entries(g.features || {}).filter(([, v]) => v).map(([k]) => k);
  const desc  = g.description ? `<div style="font-size:.7rem;color:var(--tx2);text-align:center;line-height:1.45;margin-top:.2rem;font-style:italic">${esc(g.description.slice(0, 120))}</div>` : '';
  return `<div class="dp-pad">
    <div class="info-hero">
      <div class="info-av" style="background:${gg}">${av(g.name)}</div>
      <div style="font-size:.9rem;font-weight:600;text-align:center">${esc(g.name || g.id)}</div>
      <div style="font-size:.61rem;color:var(--tx3);font-family:'JetBrains Mono',monospace">${esc(shortId(g.id))}</div>
      ${desc}
      ${g.ignore_group ? '<span class="bdg off" style="font-size:.64rem;padding:.06rem .32rem">Ignorado</span>' : ''}
    </div>
    <div class="pstats" style="margin-bottom:.7rem">
      <div class="pstat"><div class="pstat-v">${g.memberCount || 0}</div><div class="pstat-k">membros</div></div>
      <div class="pstat"><div class="pstat-v" style="color:var(--purple)">${feats.length}</div><div class="pstat-k">features</div></div>
      <div class="pstat"><div class="pstat-v" style="color:var(--blue)">${(msgMap[g.id] || []).length}</div><div class="pstat-k">msgs</div></div>
    </div>
    <div class="sec-lbl">Features ativas</div>
    <div style="display:flex;flex-wrap:wrap;gap:.2rem;margin-bottom:.7rem">
      ${feats.length ? feats.map(f => `<span class="bdg on" style="font-size:.64rem;padding:.07rem .32rem">${esc(f)}</span>`).join('') : '<span style="font-size:.7rem;color:var(--tx3)">Nenhuma</span>'}
    </div>
    <div class="sep"></div>
    <div class="sec-lbl">Envio rápido</div>
    <textarea class="s-inp" id="info-ta" placeholder="Mensagem para o grupo…" style="resize:none;height:56px"></textarea>
    <button class="btn-save" style="width:100%;margin-top:.3rem" onclick="quickSend()">▶ Enviar</button>
  </div>`;
}
async function quickSend() {
  const t = ($('info-ta')?.value || '').trim();
  if (!t || !cur) return toast('Mensagem vazia', 'err');
  const r = await api('POST', '/api/dashboard/send', { chatId: cur.id, text: t });
  if (r?.ok) { toast('Enviado! ✓'); $('info-ta').value = ''; } else toast('Erro', 'err');
}

const FEATS = [
  { k: 'leveling',    n: '📈 Leveling',     d: 'XP e level-up por mensagem' },
  { k: 'welcome',     n: '👋 Welcome',      d: 'Mensagem ao entrar' },
  { k: 'farewell',    n: '🚪 Farewell',     d: 'Mensagem ao sair' },
  { k: 'antilink',    n: '🔗 Anti-link',    d: 'Remove links não autorizados' },
  { k: 'antispam',    n: '🛡 Anti-spam',    d: 'Limite de mensagens/min' },
  { k: 'muteall',     n: '🔇 Mute all',     d: 'Só admins enviam' },
  { k: 'antifake',    n: '🚫 Anti-fake',    d: 'Bloqueia números falsos' },
  { k: 'autopromote', n: '⬆ Auto-promote',  d: 'Promover por nível' },
];
function buildFeats() {
  const g = cur;
  return `<div class="dp-pad">${FEATS.map(f => `<div class="feat-row">
    <div><div class="feat-name">${f.n}</div><div class="feat-desc">${f.d}</div></div>
    <label class="tgl"><input type="checkbox" ${(g.features || {})[f.k] ? 'checked' : ''} onchange="toggleFeat('${f.k}',this.checked)"><span class="tgl-sl"></span></label>
  </div>`).join('')}</div>`;
}
async function toggleFeat(key, en) {
  const r = await api('PATCH', `/api/dashboard/groups/${encodeURIComponent(cur.id)}`, { feature: key, enabled: en });
  if (r?.ok) {
    if (!cur.features) cur.features = {}; cur.features[key] = en;
    const g = allGroups.find(x => x.id === cur.id);
    if (g) { g[key] = en ? 1 : 0; if (!g.features) g.features = {}; g.features[key] = en; }
    toast(`${key}: ${en ? 'ativado ✓' : 'desativado'}`); renderList();
  } else { toast('Erro: ' + (r?.error || '?'), 'err'); renderDP('features'); }
}

function buildMembers() {
  const g = cur;
  const rows = (g.members || []).map(m => {
    const sid = shortId(m.id), name = m.name || sid, mg = grad(m.id);
    const pill = m.admin === 'superadmin'
      ? `<span class="apill spill">superadmin</span>`
      : m.admin === 'admin' ? `<span class="apill">admin</span>` : '';
    const acts = `<div class="macts">
      ${!m.admin ? `<button class="bxs bpro" onclick="event.stopPropagation();mAct('promote','${jsq(m.id)}')">▲</button>` : ''}
      ${m.admin === 'admin' ? `<button class="bxs bdem" onclick="event.stopPropagation();mAct('demote','${jsq(m.id)}')">▼</button>` : ''}
      ${m.admin !== 'superadmin' ? `<button class="bxs brem" onclick="event.stopPropagation();mAct('remove','${jsq(m.id)}')">✕</button>` : ''}
    </div>`;
    return `<div class="mrow" onclick="openPro('${jsq(m.id)}','${jsq(name)}')">
      <div class="mav-d"><div class="mav-d-in" style="background:${mg}">${av(name)}</div></div>
      <div class="minfo"><div class="mname">${esc(name)}</div><div class="mid">${esc(sid)}</div></div>
      ${pill}${acts}
    </div>`;
  }).join('');
  return `<div class="dp-pad">
    <div class="mcnt">${g.memberCount} membro${g.memberCount !== 1 ? 's' : ''}</div>
    <input class="mfilt" placeholder="Filtrar…" oninput="fltM(this.value)">
    <div id="mlist">${rows}</div>
  </div>`;
}
function fltM(q) { q = q.toLowerCase(); document.querySelectorAll('#mlist .mrow').forEach(r => r.style.display = r.textContent.toLowerCase().includes(q) ? '' : 'none'); }
async function mAct(action, userId) {
  if (!confirm(`${action} ${userId.replace(/@.*/, '')}?`)) return;
  const r = await api('POST', `/api/dashboard/member/${action}`, { chatId: cur.id, userId });
  if (r?.ok) { toast(`Membro ${action === 'promote' ? 'promovido' : action === 'demote' ? 'rebaixado' : 'removido'} ✓`); await selectGroup(cur.id); }
  else toast('Erro: ' + (r?.error || '?'), 'err');
}

async function buildMediaGal(body) {
  body.innerHTML = '<div class="feed-loading">Carregando…</div>';
  const msgs = (msgMap[cur?.id] || []).filter(m => ['image','video','sticker'].includes(m.mediaType) && mediaSrc(m));
  if (!msgs.length) { body.innerHTML = '<div class="dp-pad"><div class="gempty">Nenhuma mídia nesta conversa</div></div>'; return; }
  body.innerHTML = `<div style="padding:.52rem .88rem .32rem;font-size:.58rem;text-transform:uppercase;letter-spacing:.1em;color:var(--tx3);font-family:'JetBrains Mono',monospace">${msgs.length} itens</div>
    <div class="mgal">${msgs.map(m => {
      const src = mediaSrc(m), data = mediaData(m, src);
      return m.mediaType === 'video'
        ? `<div class="gthumb" ${data} onclick="openMedia(this)"><video src="${attr(src)}" preload="metadata"></video><span class="gtype">🎬</span></div>`
        : `<div class="gthumb" ${data} onclick="openMedia(this)"><img src="${attr(src)}" loading="lazy" alt=""></div>`;
    }).join('')}</div>`;
}

function buildSettings() {
  const g = cur;
  return `<div class="dp-pad">
    <div class="sec-lbl">Configurações</div>
    <div class="s-row"><div class="s-lbl">Prefixo de comandos</div><input class="s-inp" id="cfg-pfx" value="${esc(g.prefix || '!')}" maxlength="5"><button class="btn-save" onclick="saveCfg('prefix',document.getElementById('cfg-pfx').value)">Salvar</button></div>
    <div class="s-row"><div class="s-lbl">Idioma</div>
      <select class="s-inp" id="cfg-lang" onchange="saveCfg('lang',this.value)">
        <option value="pt-BR" ${(g.lang || 'pt-BR') === 'pt-BR' ? 'selected' : ''}>🇧🇷 PT-BR</option>
        <option value="en-US" ${g.lang === 'en-US' ? 'selected' : ''}>🇺🇸 EN-US</option>
        <option value="es"    ${g.lang === 'es'    ? 'selected' : ''}>🇪🇸 Español</option>
      </select>
    </div>
    <div class="sep"></div>
    <div class="warn-box">
      <div class="warn-title">⚠️ Modo Ignorar</div>
      <div class="warn-desc">Quando ativo, a Íris ignora completamente este grupo — sem comandos, XP, welcome ou farewell.</div>
      ${g.features?.ignore_group || g.ignore_group
        ? `<button class="btn-ok"     onclick="toggleIgnore(false)">✅ Ativar grupo</button>`
        : `<button class="btn-danger" onclick="toggleIgnore(true)">🚫 Ignorar grupo</button>`}
    </div>
  </div>`;
}
async function saveCfg(field, value) {
  if (!String(value).trim()) return toast('Inválido', 'err');
  const body = {}; body[field] = value;
  const r = await api('PATCH', `/api/dashboard/groups/${encodeURIComponent(cur.id)}`, body);
  if (r?.ok) { cur[field] = value; toast(`${field} salvo ✓`); } else toast('Erro', 'err');
}
async function toggleIgnore(ignored) {
  const r = await api('PATCH', `/api/dashboard/groups/${encodeURIComponent(cur.id)}`, { ignore_group: ignored });
  if (r?.ok) { toast(ignored ? 'Ignorado 🚫' : 'Ativo ✅'); await selectGroup(cur.id); await loadGroups(); } else toast('Erro', 'err');
}

/* Profile drawer ───────────────────────────────── */
function openPro(userId, displayName) {
  $('pbody').innerHTML = '<div class="p-empty">Carregando…</div>';
  $('pdrawer').classList.add('show');
  loadPro(userId, displayName);
}
function closePro() { $('pdrawer').classList.remove('show'); }

async function loadPro(userId, displayName) {
  const r = await api('GET', `/api/dashboard/profile/${encodeURIComponent(userId)}`);
  const body = $('pbody');
  if (!r?.ok) { body.innerHTML = '<div class="p-empty">Erro ao carregar.</div>'; return; }
  const p = r.profile, name = p.displayName ?? displayName ?? shortId(userId);
  const pg       = grad(userId);
  const totalMsgs = p.leveling.reduce((a, l) => a + (l.messages || 0), 0) || p.user?.messages || 0;
  const totalXp   = p.leveling.reduce((a, l) => a + (l.xp || 0), 0) || p.user?.xp || 0;
  const topLv     = p.leveling.reduce((b, l) => l.level > b ? l.level : b, p.user?.level || 0);
  const bk        = p.bank, xpPct = Math.min(100, totalXp % 100);

  body.innerHTML = `
    <div class="p-hero">
      <div class="p-av"><div style="position:absolute;inset:0;border-radius:50%;background:${pg};display:flex;align-items:center;justify-content:center;font-size:1.55rem;font-family:'Syne',sans-serif;font-weight:900">${av(name)}</div></div>
      <div class="p-name">${esc(name)}</div>
      <div class="p-jid">${esc(shortId(userId))}</div>
      ${(p.user?.ban || p.user?.dnd) ? `<div class="p-badges">${p.user?.ban ? '<span class="pbd ban">banido</span>' : ''}${p.user?.dnd ? '<span class="pbd dnd">DND</span>' : ''}</div>` : ''}
    </div>
    <div class="p-sec">
      <div class="p-sec-t">Estatísticas</div>
      <div class="pstats">
        <div class="pstat"><div class="pstat-v" style="color:var(--purple)">${topLv}</div><div class="pstat-k">nível</div></div>
        <div class="pstat"><div class="pstat-v">${totalMsgs.toLocaleString('pt-BR')}</div><div class="pstat-k">msgs</div></div>
        <div class="pstat"><div class="pstat-v" style="color:var(--blue)">${totalXp.toLocaleString('pt-BR')}</div><div class="pstat-k">XP</div></div>
      </div>
      <div class="xp-wrap">
        <div class="xp-lbl"><span>Lv ${topLv} → ${topLv + 1}</span><span>${xpPct}%</span></div>
        <div class="xp-bar"><div class="xp-fill" style="width:${xpPct}%"></div></div>
      </div>
    </div>
    ${p.leveling.length ? `<div class="p-sec"><div class="p-sec-t">Leveling (${p.leveling.length} grupos)</div>${p.leveling.map(l => `<div class="lrow"><span class="lg" title="${esc(l.group_id)}">${esc(shortId(l.group_id))}</span><span class="llv">Lv ${l.level}</span><span class="lxp">${l.xp} XP</span></div>`).join('')}</div>` : ''}
    ${bk ? `<div class="p-sec"><div class="p-sec-t">Banco virtual</div><div class="pstats">
      <div class="pstat"><div class="pstat-v">${(bk.coins || 0).toLocaleString('pt-BR')}</div><div class="pstat-k">💰 coins</div></div>
      <div class="pstat"><div class="pstat-v" style="color:#a78bfa">${(bk.diamonds || 0).toLocaleString('pt-BR')}</div><div class="pstat-k">💎</div></div>
      <div class="pstat"><div class="pstat-v" style="color:var(--blue)">${(bk.rubis || 0).toLocaleString('pt-BR')}</div><div class="pstat-k">💠</div></div>
    </div></div>` : ''}
    <div class="p-send">
      <textarea class="p-ta" id="ps-ta" placeholder="Mensagem direta para ${esc(name)}…"></textarea>
      <button class="p-send-btn" onclick="sendDirect('${jsq(userId)}')">▶ Enviar mensagem direta</button>
    </div>`;
}
async function sendDirect(userId) {
  const t = ($('ps-ta')?.value || '').trim();
  if (!t) return toast('Digite a mensagem', 'err');
  const r = await api('POST', '/api/dashboard/send-to-any', { number: shortId(userId), text: t });
  if (r?.ok) { toast('Enviado! ✓'); $('ps-ta').value = ''; } else toast('Erro', 'err');
}

/* Command palette ──────────────────────────────── */
const CP_ACTS = [
  { i: '💬', n: 'Nova conversa', d: 'Enviar para qualquer número', k: 'Ctrl N', fn: () => openModal('modal-nc') },
  { i: '📡', n: 'Broadcast',     d: 'Enviar para múltiplos grupos',                fn: openBroadcast },
  { i: '📢', n: 'Criar canal',   d: 'Novo canal (newsletter)',                     fn: doCreateChannel },
  { i: '🌐', n: 'Criar comunidade', d: 'Nova comunidade (agrupa grupos)',          fn: doCreateCommunity },
  { i: '⌨',  n: 'Atalhos',       d: 'Ver todos os atalhos',         k: '?',       fn: openSC },
  { i: '📊', n: 'Stats',          d: 'Estatísticas do bot',                         fn: () => location.href = '/stats' },
  { i: '⚙',  n: 'Configurações', d: 'Configurar o bot',                            fn: () => location.href = '/config' },
  { i: '🖥',  n: 'Terminal',      d: 'Terminal web',                                fn: () => location.href = '/terminal' },
  { i: '📋', n: 'Logs',           d: 'Logs do sistema',                             fn: () => location.href = '/logs' },
  { i: '📘', n: 'API Docs',       d: 'Documentação da API',                         fn: () => location.href = '/api-docs' },
  { i: '🚪', n: 'Sair',           d: 'Logout',                                      fn: logout },
];

function togglePalette() { paletteOpen ? closePalette() : openPalette(); }
function openPalette() { paletteOpen = true; $('cpal-ov').classList.add('show'); setTimeout(() => $('cpal-inp').focus(), 60); updatePalette(); }
function closePalette() { paletteOpen = false; $('cpal-ov').classList.remove('show'); $('cpal-inp').value = ''; cpIdx = 0; }

function updatePalette() {
  const q   = ($('cpal-inp').value || '').toLowerCase();
  const res = $('cpal-res');
  let html  = '';
  const acts = CP_ACTS.filter(a => !q || a.n.toLowerCase().includes(q) || a.d.toLowerCase().includes(q));
  if (acts.length) {
    html += `<div class="cp-sec">Ações</div>`;
    acts.forEach(a => { html += `<div class="cpitem" onclick="execCP(${CP_ACTS.indexOf(a)})"><span class="cpi-ic">${a.i}</span><div class="cpi-info"><div class="cpi-name">${esc(a.n)}</div><div class="cpi-desc">${esc(a.d)}</div></div>${a.k ? `<span class="cpi-kbd">${esc(a.k)}</span>` : ''}</div>`; });
  }
  if (q && allGroups.length) {
    const gs = allGroups.filter(g => (g.name || g.id).toLowerCase().includes(q)).slice(0, 5);
    if (gs.length) {
      html += `<div class="cp-sec">Conversas</div>`;
      gs.forEach(g => { html += `<div class="cpitem" onclick="closePalette();selectGroup('${jsq(g.id)}')"><span class="cpi-ic">${isGrp(g.id) ? '👥' : '👤'}</span><div class="cpi-info"><div class="cpi-name">${esc(g.name || g.id)}</div><div class="cpi-desc">${esc(shortId(g.id))}</div></div></div>`; });
    }
  }
  if (!html) html = `<div style="padding:1.6rem;text-align:center;color:var(--tx3);font-size:.76rem;font-family:'JetBrains Mono',monospace">Nenhum resultado</div>`;
  res.innerHTML = html; cpIdx = 0; hlCp();
}
function execCP(idx) { CP_ACTS[idx]?.fn?.(); closePalette(); }
function moveCp(d)   { const its = document.querySelectorAll('#cpal-res .cpitem'); cpIdx = Math.max(0, Math.min(its.length - 1, cpIdx + d)); hlCp(); }
function hlCp()      { document.querySelectorAll('#cpal-res .cpitem').forEach((el, i) => { el.classList.toggle('sel', i === cpIdx); if (i === cpIdx) el.scrollIntoView({ block: 'nearest' }); }); }
function execCp()    { document.querySelectorAll('#cpal-res .cpitem')[cpIdx]?.click(); }

/* Connection ───────────────────────────────────── */
function setConn(state) {
  const dot = $('cdot'), lbl = $('clbl');
  dot.className = 'cdot ' + state;
  lbl.textContent = { online: 'Online', connecting: 'Reconectando…', offline: 'Offline' }[state] ?? state;
}

/* Socket.IO ────────────────────────────────────── */
function initSocket() {
  if (!window.io) { setConn('offline'); return; }
  const socket = io({ path: '/socket.io', reconnectionDelay: 2000, reconnectionDelayMax: 10000 });
  socket.on('connect',       () => setConn('online'));
  socket.on('disconnect',    () => setConn('connecting'));
  socket.on('connect_error', () => setConn('connecting'));
  socket.on('whatsapp:history', msgs => {
    if (!Array.isArray(msgs)) return;
    for (const m of msgs) {
      if (!msgMap[m.chatId]) msgMap[m.chatId] = [];
      if (!msgMap[m.chatId].some(x => x.id === m.id)) msgMap[m.chatId].push(m);
      lastMsg[m.chatId] = m;
      rememberContact(m);
    }
    renderList(); if (cur && msgMap[cur.id]) renderFeed();
  });
  socket.on('whatsapp:message', msg => pushMessage(msg));
  socket.on('whatsapp:command', evt => pushMessage({
    id: 'cmd-' + evt.chatId + '-' + Date.now(),
    chatId: evt.chatId, senderId: evt.senderId,
    senderName: evt.senderId.replace(/@.*/, ''),
    body: evt.command, mediaType: 'text',
    timestamp: evt.timestamp, fromMe: false,
  }));
  socket.on('whatsapp:status', d => {
    if (d?.connected === false) setConn('offline');
    else if (d?.connected === true) setConn('online');
  });
}

/* Stats bar uptime tick ────────────────────────── */
setInterval(() => { const ut = $('stat-uptime'); if (ut) ut.textContent = fmtUptime(); }, 10000);

/* Init ─────────────────────────────────────────── */
(async () => {
  await loadGroups();
  await loadLastMsgs();
  initSocket();
  updateStats();
})();