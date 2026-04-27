// Pi Chat - frontend
(() => {
'use strict';

const API = {
  chat: '/api/chat',
  conversations: '/api/conversations',
  documents: '/api/documents',
  upload: '/api/documents/upload',
  transcribe: '/api/transcribe',
  status: '/api/status',
};

const state = {
  conversationId: null,
  conversations: [],
  documents: [],
  useRag: false,
  sending: false,
  recorder: null,
  recChunks: [],
  recording: false,
};

// ---------- helpers ----------
const $ = (id) => document.getElementById(id);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const escapeHtml = (s) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const diffDays = Math.floor((now - d) / 86400000);
  if (diffDays < 7) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
function fmtSize(b) {
  if (b == null) return '';
  if (b < 1024) return b + ' B';
  if (b < 1024*1024) return (b/1024).toFixed(1)+' KB';
  return (b/1048576).toFixed(1)+' MB';
}

// ---------- toasts ----------
function toast(msg, type='info') {
  const t = el('div', `toast pointer-events-auto px-4 py-2.5 rounded-xl text-sm shadow-lg border ${
    type==='error' ? 'bg-red-950 border-red-900 text-red-200' :
    type==='success' ? 'bg-emerald-950 border-emerald-900 text-emerald-200' :
    'bg-zinc-900 border-zinc-800 text-zinc-200'
  }`);
  t.textContent = msg;
  $('toasts').appendChild(t);
  setTimeout(() => { t.classList.add('leaving'); setTimeout(()=>t.remove(), 250); }, 4000);
}

// ---------- API ----------
async function api(path, opts={}) {
  const res = await fetch(path, opts);
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try { const j = await res.json(); msg = j.detail || j.message || msg; } catch {}
    throw new Error(msg);
  }
  return res.json();
}

// ---------- markdown-ish ----------
function renderContent(text) {
  if (text == null) return '';
  // code fences
  let out = '';
  let i = 0;
  const re = /```(\w*)\n?([\s\S]*?)```/g;
  let m, last = 0;
  while ((m = re.exec(text)) !== null) {
    out += escapeHtml(text.slice(last, m.index)).replace(/\n/g,'<br>');
    out += `<pre><code>${escapeHtml(m[2])}</code></pre>`;
    last = m.index + m[0].length;
  }
  let rest = escapeHtml(text.slice(last));
  // inline code
  rest = rest.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  rest = rest.replace(/\n/g, '<br>');
  out += rest;
  return out;
}

// ---------- conversations ----------
async function loadConversations() {
  try {
    state.conversations = await api(API.conversations);
    renderConvList();
  } catch (e) {
    toast('Failed to load conversations: ' + e.message, 'error');
  }
}

function renderConvList() {
  const list = $('conv-list');
  list.innerHTML = '';
  if (!state.conversations.length) {
    list.appendChild(el('div', 'text-xs text-zinc-500 px-3 py-4 text-center', 'No conversations yet'));
    return;
  }
  for (const c of state.conversations) {
    const active = c.id === state.conversationId;
    const item = el('div',
      `conv-item group flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer transition ${active ? 'bg-zinc-800 text-zinc-100' : 'hover:bg-zinc-800/60 text-zinc-300'}`);
    item.innerHTML = `
      <div class="flex-1 min-w-0">
        <div class="text-sm truncate">${escapeHtml(c.title || 'Untitled')}</div>
        <div class="text-[10px] text-zinc-500">${fmtTime(c.updated_at || c.created_at)} · ${c.message_count||0} msg</div>
      </div>
      <button class="del-btn shrink-0 text-zinc-500 hover:text-red-400 transition" title="Delete">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="w-4 h-4"><path d="M3 6h18M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>
      </button>`;
    item.addEventListener('click', (e) => {
      if (e.target.closest('.del-btn')) return;
      selectConversation(c.id);
    });
    item.querySelector('.del-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteConversation(c.id);
    });
    list.appendChild(item);
  }
}

async function selectConversation(id) {
  state.conversationId = id;
  closeSidebarMobile();
  try {
    const conv = await api(`${API.conversations}/${id}`);
    $('conv-title').textContent = conv.title || 'Conversation';
    renderMessages(conv.messages || []);
    renderConvList();
  } catch (e) {
    toast('Failed to load conversation: ' + e.message, 'error');
  }
}

async function deleteConversation(id) {
  if (!confirm('Delete this conversation?')) return;
  try {
    await api(`${API.conversations}/${id}`, { method: 'DELETE' });
    state.conversations = state.conversations.filter(c => c.id !== id);
    if (state.conversationId === id) {
      state.conversationId = null;
      const next = state.conversations[0];
      if (next) selectConversation(next.id);
      else clearChat();
    }
    renderConvList();
  } catch (e) {
    toast('Delete failed: ' + e.message, 'error');
  }
}

function clearChat() {
  state.conversationId = null;
  $('conv-title').textContent = 'New conversation';
  $('message-list').innerHTML = '';
  $('message-list').classList.add('hidden');
  $('empty-state').classList.remove('hidden');
}

// ---------- messages ----------
function renderMessages(msgs) {
  const list = $('message-list');
  list.innerHTML = '';
  if (!msgs.length) {
    $('empty-state').classList.remove('hidden');
    list.classList.add('hidden');
    return;
  }
  $('empty-state').classList.add('hidden');
  list.classList.remove('hidden');
  for (const m of msgs) appendMessage(m.role, m.content, m.rag_sources);
  scrollMessages();
}

function appendMessage(role, content, ragSources) {
  $('empty-state').classList.add('hidden');
  $('message-list').classList.remove('hidden');
  const list = $('message-list');
  const wrap = el('div', `flex ${role==='user' ? 'justify-end' : 'justify-start'}`);
  const bubble = el('div', `msg max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
    role==='user'
      ? 'bg-indigo-500/90 text-white rounded-br-md'
      : 'bg-zinc-900 border border-zinc-800 text-zinc-100 rounded-bl-md'
  }`);
  bubble.innerHTML = renderContent(content);
  wrap.appendChild(bubble);
  list.appendChild(wrap);

  if (role === 'assistant' && ragSources && ragSources.length) {
    const pillWrap = el('div', 'flex justify-start');
    const pill = el('details', 'group max-w-[85%] mt-1 text-xs text-zinc-400');
    pill.innerHTML = `
      <summary class="inline-flex items-center gap-1 cursor-pointer px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 hover:border-indigo-500/50 transition list-none">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="w-3 h-3"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/></svg>
        Used ${ragSources.length} source${ragSources.length>1?'s':''}
      </summary>
      <div class="mt-2 space-y-1.5 pl-1">
        ${ragSources.map(s => `
          <div class="bg-zinc-900 border border-zinc-800 rounded-lg p-2">
            <div class="font-medium text-zinc-300 text-[11px] mb-0.5">${escapeHtml(s.filename||'')}</div>
            <div class="text-zinc-500 text-[11px] leading-snug">${escapeHtml(s.snippet||'')}</div>
          </div>`).join('')}
      </div>`;
    pillWrap.appendChild(pill);
    list.appendChild(pillWrap);
  }
  scrollMessages();
  return bubble;
}

function appendTyping() {
  const list = $('message-list');
  $('empty-state').classList.add('hidden');
  list.classList.remove('hidden');
  const wrap = el('div', 'flex justify-start typing-wrap');
  wrap.innerHTML = `
    <div class="msg bg-zinc-900 border border-zinc-800 rounded-2xl rounded-bl-md px-4 py-3">
      <span class="typing-dots"><span></span><span></span><span></span></span>
    </div>`;
  list.appendChild(wrap);
  scrollMessages();
  return wrap;
}

function scrollMessages() {
  const m = $('messages');
  m.scrollTop = m.scrollHeight;
}

// ---------- send ----------
async function sendMessage() {
  if (state.sending) return;
  const input = $('input');
  const text = input.value.trim();
  if (!text) return;
  state.sending = true;
  $('send-btn').disabled = true;

  appendMessage('user', text, null);
  input.value = '';
  autoResize();
  const typing = appendTyping();

  try {
    const data = await api(API.chat, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversation_id: state.conversationId,
        message: text,
        use_rag: state.useRag,
      }),
    });
    typing.remove();
    appendMessage('assistant', data.reply || '', data.rag_sources);
    if (data.conversation_id && data.conversation_id !== state.conversationId) {
      state.conversationId = data.conversation_id;
    }
    await loadConversations();
  } catch (e) {
    typing.remove();
    toast('Send failed: ' + e.message, 'error');
  } finally {
    state.sending = false;
    $('send-btn').disabled = false;
    input.focus();
  }
}

// ---------- documents ----------
async function loadDocuments() {
  try {
    state.documents = await api(API.documents);
    renderDocs();
  } catch (e) {
    // silent on first load failure but show in list
    renderDocs();
  }
}

function renderDocs() {
  const list = $('docs-list');
  list.innerHTML = '';
  if (!state.documents.length) {
    list.appendChild(el('div','text-[11px] text-zinc-500 text-center py-2','No documents'));
    return;
  }
  for (const d of state.documents) {
    const row = el('div','group flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-zinc-800/60 transition text-xs');
    row.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="w-3.5 h-3.5 text-zinc-500 shrink-0"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/></svg>
      <div class="flex-1 min-w-0">
        <div class="truncate text-zinc-200">${escapeHtml(d.filename||'')}</div>
        <div class="text-[10px] text-zinc-500">${d.chunks||0} chunks · ${fmtSize(d.size)}</div>
      </div>
      <button class="opacity-0 group-hover:opacity-100 text-zinc-500 hover:text-red-400 transition" title="Delete">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="w-3.5 h-3.5"><path d="M6 6l12 12M18 6L6 18"/></svg>
      </button>`;
    row.querySelector('button').addEventListener('click', () => deleteDocument(d.id));
    list.appendChild(row);
  }
}

async function uploadFile(file) {
  const fd = new FormData();
  fd.append('file', file);
  $('upload-progress').classList.remove('hidden');
  $('upload-name').textContent = 'Uploading ' + file.name;
  $('upload-pct').textContent = '0%';
  $('upload-bar').style.width = '0%';

  try {
    const res = await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', API.upload);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const pct = Math.round((e.loaded/e.total)*100);
          $('upload-pct').textContent = pct + '%';
          $('upload-bar').style.width = pct + '%';
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try { resolve(JSON.parse(xhr.responseText)); } catch (e) { reject(e); }
        } else {
          let msg = `HTTP ${xhr.status}`;
          try { const j = JSON.parse(xhr.responseText); msg = j.detail || msg; } catch {}
          reject(new Error(msg));
        }
      };
      xhr.onerror = () => reject(new Error('network error'));
      xhr.send(fd);
    });
    state.documents.push(Object.assign({ size: file.size, uploaded_at: new Date().toISOString() }, res));
    renderDocs();
    toast(`Uploaded ${res.filename} (${res.chunks} chunks)`, 'success');
  } catch (e) {
    toast('Upload failed: ' + e.message, 'error');
  } finally {
    $('upload-progress').classList.add('hidden');
  }
}

async function deleteDocument(id) {
  if (!confirm('Delete this document?')) return;
  try {
    await api(`${API.documents}/${id}`, { method: 'DELETE' });
    state.documents = state.documents.filter(d => d.id !== id);
    renderDocs();
  } catch (e) {
    toast('Delete failed: ' + e.message, 'error');
  }
}

// ---------- status ----------
function colorFor(pct, warn=70, danger=85) {
  if (pct == null) return 'text-zinc-400';
  if (pct >= danger) return 'text-red-400';
  if (pct >= warn) return 'text-amber-400';
  return 'text-emerald-400';
}
function tempColor(t) {
  if (t == null) return 'text-zinc-400';
  if (t >= 75) return 'text-red-400';
  if (t >= 65) return 'text-amber-400';
  return 'text-emerald-400';
}

async function loadStatus() {
  try {
    const s = await api(API.status);
    const cpu = s.cpu_percent;
    const ram = s.ram?.percent;
    const t = s.temp_c;
    const cv = $('cpu-val'); cv.textContent = cpu!=null ? Math.round(cpu)+'%' : '–'; cv.className = colorFor(cpu);
    const rv = $('ram-val'); rv.textContent = ram!=null ? Math.round(ram)+'%' : '–'; rv.className = colorFor(ram);
    const tv = $('temp-val'); tv.textContent = t!=null ? Math.round(t)+'°C' : '–'; tv.className = tempColor(t);
    const ok = !!s.ollama?.ok;
    $('ollama-dot').className = 'w-2 h-2 rounded-full ' + (ok ? 'bg-emerald-500' : 'bg-red-500');
    $('ollama-model').textContent = s.ollama?.model || (ok ? 'ok' : 'down');
  } catch (e) {
    $('ollama-dot').className = 'w-2 h-2 rounded-full bg-red-500';
    $('ollama-model').textContent = 'offline';
  }
}

// ---------- mic ----------
async function toggleMic() {
  if (state.recording) {
    state.recorder?.stop();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const rec = new MediaRecorder(stream);
    state.recorder = rec;
    state.recChunks = [];
    rec.ondataavailable = (e) => { if (e.data.size>0) state.recChunks.push(e.data); };
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop());
      state.recording = false;
      $('mic-btn').classList.remove('recording');
      $('rec-status').classList.add('hidden');
      $('mic-icon').innerHTML = '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10a7 7 0 01-14 0M12 19v3"/>';
      const blob = new Blob(state.recChunks, { type: 'audio/webm' });
      const fd = new FormData();
      fd.append('audio', blob, 'recording.webm');
      try {
        const res = await fetch(API.transcribe, { method:'POST', body: fd });
        if (!res.ok) throw new Error('HTTP '+res.status);
        const data = await res.json();
        const input = $('input');
        input.value = (input.value ? input.value + ' ' : '') + (data.text || '');
        autoResize();
        input.focus();
        toast('Transcribed', 'success');
      } catch (e) {
        toast('Transcribe failed: ' + e.message, 'error');
      }
    };
    rec.start();
    state.recording = true;
    $('mic-btn').classList.add('recording');
    $('rec-status').classList.remove('hidden');
    $('mic-icon').innerHTML = '<rect x="6" y="6" width="12" height="12" rx="2"/>';
  } catch (e) {
    toast('Mic unavailable: ' + e.message, 'error');
  }
}

// ---------- input ----------
function autoResize() {
  const ta = $('input');
  ta.style.height = 'auto';
  const max = 6 * 24 + 16; // ~6 lines
  ta.style.height = Math.min(ta.scrollHeight, max) + 'px';
}

// ---------- sidebar mobile ----------
function openSidebarMobile() {
  $('sidebar').classList.remove('hidden');
  $('sidebar').classList.add('flex');
  $('sidebar-backdrop').classList.remove('hidden');
}
function closeSidebarMobile() {
  if (window.innerWidth >= 768) return;
  $('sidebar').classList.add('hidden');
  $('sidebar').classList.remove('flex');
  $('sidebar-backdrop').classList.add('hidden');
}

// ---------- wire up ----------
function wire() {
  $('new-chat').addEventListener('click', () => { clearChat(); renderConvList(); $('input').focus(); closeSidebarMobile(); });

  $('send-btn').addEventListener('click', sendMessage);
  $('input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  $('input').addEventListener('input', autoResize);

  $('rag-toggle').addEventListener('change', (e) => { state.useRag = e.target.checked; });

  $('mic-btn').addEventListener('click', toggleMic);

  // docs panel toggle
  $('docs-toggle').addEventListener('click', () => {
    const p = $('docs-panel');
    p.classList.toggle('hidden');
    $('docs-chevron').style.transform = p.classList.contains('hidden') ? 'rotate(-90deg)' : '';
  });

  // dropzone
  const dz = $('dropzone');
  const fi = $('file-input');
  dz.addEventListener('click', () => fi.click());
  fi.addEventListener('change', () => {
    [...fi.files].forEach(uploadFile);
    fi.value = '';
  });
  ['dragenter','dragover'].forEach(ev => dz.addEventListener(ev, (e) => {
    e.preventDefault(); e.stopPropagation();
    dz.classList.add('border-indigo-500/80','text-zinc-100');
  }));
  ['dragleave','drop'].forEach(ev => dz.addEventListener(ev, (e) => {
    e.preventDefault(); e.stopPropagation();
    dz.classList.remove('border-indigo-500/80','text-zinc-100');
  }));
  dz.addEventListener('drop', (e) => {
    const files = [...(e.dataTransfer?.files||[])];
    files.forEach(uploadFile);
  });

  // example prompts
  document.querySelectorAll('.example-prompt').forEach(b => {
    b.addEventListener('click', () => {
      $('input').value = b.textContent.trim();
      autoResize();
      $('input').focus();
    });
  });

  // mobile sidebar
  $('open-sidebar').addEventListener('click', openSidebarMobile);
  $('close-sidebar').addEventListener('click', closeSidebarMobile);
  $('sidebar-backdrop').addEventListener('click', closeSidebarMobile);
  window.addEventListener('resize', () => {
    if (window.innerWidth >= 768) {
      $('sidebar').classList.remove('hidden');
      $('sidebar').classList.add('flex');
      $('sidebar-backdrop').classList.add('hidden');
    } else {
      $('sidebar').classList.add('hidden');
      $('sidebar').classList.remove('flex');
    }
  });
  // ensure sidebar visibility matches viewport on load
  if (window.innerWidth >= 768) {
    $('sidebar').classList.remove('hidden');
    $('sidebar').classList.add('flex');
  }
}

// ---------- init ----------
async function init() {
  wire();
  autoResize();
  await Promise.all([loadConversations(), loadDocuments(), loadStatus()]);
  // Auto-select most recent
  if (state.conversations.length) {
    selectConversation(state.conversations[0].id);
  }
  setInterval(loadStatus, 5000);
}

document.addEventListener('DOMContentLoaded', init);
})();
