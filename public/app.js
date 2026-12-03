// ================= Campus Connect - client =================
const $ = (s) => document.querySelector(s);
const state = {
  token: localStorage.getItem('cc_token'),
  me: null,
  channels: [],
  users: [],
  online: new Set(),
  active: null,        // { type: 'channel' | 'dm' | 'notices', id }
  unread: {},          // key -> count
  cache: {},           // key -> messages[]
  socket: null
};

// ---------- helpers ----------
async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + state.token },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.me) logout();
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const initials = (n) => n.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase();
const colorFor = (s) => {
  const colors = ['#6c5cff', '#0ea5e9', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#8b5cf6', '#14b8a6'];
  let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return colors[h % colors.length];
};
const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const fmtDay = (d) => {
  const day = new Date(d).toDateString();
  if (day === new Date().toDateString()) return 'Today';
  if (day === new Date(Date.now() - 864e5).toDateString()) return 'Yesterday';
  return new Date(d).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
};
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('show'), 3000);
}
function avatar(name, cls = 'avatar') {
  const a = el('div', cls, initials(name));
  a.style.background = colorFor(name);
  return a;
}
const keyOf = (a) => (a.type === 'channel' ? 'ch:' + a.id : 'dm:' + a.id);
const dmKey = (m) => 'dm:' + (m.from === state.me.id ? m.to : m.from);

// ---------- auth screen ----------
document.querySelectorAll('.tab').forEach((tab) => tab.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
  $('#loginForm').classList.toggle('hidden', tab.dataset.tab !== 'login');
  $('#registerForm').classList.toggle('hidden', tab.dataset.tab !== 'register');
  $('#authError').textContent = '';
}));

async function handleAuth(e, path) {
  e.preventDefault();
  $('#authError').textContent = '';
  try {
    const body = Object.fromEntries(new FormData(e.target));
    const { token, user } = await api(path, { method: 'POST', body });
    state.token = token; state.me = user;
    localStorage.setItem('cc_token', token);
    startApp();
  } catch (err) { $('#authError').textContent = err.message; }
}
$('#loginForm').addEventListener('submit', (e) => handleAuth(e, '/api/login'));
$('#registerForm').addEventListener('submit', (e) => handleAuth(e, '/api/register'));

function logout() {
  localStorage.removeItem('cc_token');
  location.reload();
}
$('#logoutBtn').addEventListener('click', logout);

// ---------- boot ----------
async function boot() {
  if (!state.token) return $('#auth').classList.remove('hidden');
  try {
    state.me = await api('/api/me');
    startApp();
  } catch {
    localStorage.removeItem('cc_token');
    $('#auth').classList.remove('hidden');
  }
}

async function startApp() {
  $('#auth').classList.add('hidden');
  $('#app').classList.remove('hidden');
  $('#meName').textContent = state.me.name;
  $('#meRole').textContent = `${state.me.role} · ${state.me.course}`;
  const av = $('#meAvatar'); av.textContent = initials(state.me.name); av.style.background = colorFor(state.me.name);
  if (state.me.role === 'faculty') $('#noticeForm').classList.remove('hidden');

  [state.channels, state.users] = await Promise.all([api('/api/channels'), api('/api/users')]);
  state.users.forEach((u) => u.online && state.online.add(u.id));
  connectSocket();
  renderSidebar();
  openChat({ type: 'channel', id: state.channels[0].id });
}

// ---------- socket ----------
function connectSocket() {
  const s = io({ auth: { token: state.token } });
  state.socket = s;

  s.on('connect_error', (e) => { if (e.message === 'unauthorized') logout(); });

  s.on('presence', (ids) => { state.online = new Set(ids); renderUsers(); updateHeader(); });

  s.on('user:new', (u) => {
    if (!state.users.find((x) => x.id === u.id)) state.users.push(u);
    renderUsers();
  });

  s.on('channel:new', (c) => {
    state.channels.push(c);
    s.emit('channel:join', c.id);
    renderChannels();
  });

  s.on('channel:message', (m) => receive('ch:' + m.channelId, m));
  s.on('dm:message', (m) => {
    receive(dmKey(m), m);
    if (m.from !== state.me.id && !(state.active?.type === 'dm' && state.active.id === m.from)) {
      toast(`New message from ${m.name}`);
    }
  });

  s.on('typing', (t) => {
    const a = state.active; if (!a) return;
    const match = (t.channelId && a.type === 'channel' && a.id === t.channelId) || (t.dmFrom && a.type === 'dm' && a.id === t.dmFrom);
    if (!match) return;
    $('#typing').textContent = `${t.name} is typing...`;
    clearTimeout(state._typingT);
    state._typingT = setTimeout(() => ($('#typing').textContent = ''), 2000);
  });

  s.on('notice:new', (n) => {
    if (state.active?.type === 'notices') loadNotices();
    else { $('#noticeBadge').classList.remove('hidden'); toast('New notice: ' + n.title); }
  });
  s.on('notice:deleted', () => state.active?.type === 'notices' && loadNotices());
}

function receive(key, m) {
  if (state.cache[key]) state.cache[key].push(m);
  const a = state.active;
  if (a && a.type !== 'notices' && keyOf(a) === key) {
    if (!state.cache[key]) return; // history still loading, it will include this
    appendMessage(m, state.cache[key][state.cache[key].length - 2]);
    $('#typing').textContent = '';
  } else if (m.userId !== state.me.id && m.from !== state.me.id) {
    state.unread[key] = (state.unread[key] || 0) + 1;
    renderSidebar();
  }
}

// ---------- sidebar ----------
function renderSidebar() { renderChannels(); renderUsers(); }

function renderChannels() {
  const list = $('#channelList'); list.innerHTML = '';
  state.channels.forEach((c) => {
    const b = el('button', 'nav-item');
    if (state.active?.type === 'channel' && state.active.id === c.id) b.classList.add('active');
    b.append(el('span', 'ico', c.readOnly ? '📢' : '#'), el('span', 'name', c.name));
    const n = state.unread['ch:' + c.id];
    if (n) b.append(el('span', 'badge', n));
    b.onclick = () => openChat({ type: 'channel', id: c.id });
    list.append(b);
  });
}

function renderUsers() {
  const list = $('#userList'); list.innerHTML = '';
  const q = $('#userSearch').value.toLowerCase();
  state.users
    .filter((u) => u.id !== state.me.id && u.name.toLowerCase().includes(q))
    .sort((a, b) => state.online.has(b.id) - state.online.has(a.id) || a.name.localeCompare(b.name))
    .forEach((u) => {
      const b = el('button', 'nav-item');
      if (state.active?.type === 'dm' && state.active.id === u.id) b.classList.add('active');
      const av = avatar(u.name, 'mini-avatar');
      av.append(el('span', 'dot' + (state.online.has(u.id) ? ' on' : '')));
      b.append(av, el('span', 'name', u.name + (u.role === 'faculty' ? ' (Faculty)' : '')));
      const n = state.unread['dm:' + u.id];
      if (n) b.append(el('span', 'badge', n));
      b.onclick = () => openChat({ type: 'dm', id: u.id });
      list.append(b);
    });
  if (!list.children.length) list.append(el('p', 'side-title', q ? 'No match' : 'No one else yet'));
}
$('#userSearch').addEventListener('input', renderUsers);

document.querySelector('[data-view="notices"]').addEventListener('click', () => openNotices());

// ---------- chat ----------
function updateHeader() {
  const a = state.active; if (!a) return;
  if (a.type === 'channel') {
    const c = state.channels.find((x) => x.id === a.id);
    $('#chatTitle').textContent = '# ' + c.name;
    $('#chatSub').textContent = c.description || 'Channel';
  } else if (a.type === 'dm') {
    const u = state.users.find((x) => x.id === a.id);
    $('#chatTitle').textContent = u.name;
    $('#chatSub').textContent = `${u.role} · ${u.course} · ${state.online.has(u.id) ? '🟢 online' : 'offline'}`;
  }
}

async function openChat(target) {
  state.active = target;
  const key = keyOf(target);
  delete state.unread[key];
  $('#sidebar').classList.remove('open');
  $('#chatView').classList.remove('hidden');
  $('#noticeView').classList.add('hidden');
  document.querySelector('[data-view="notices"]').classList.remove('active');
  $('#typing').textContent = '';
  updateHeader();
  renderSidebar();

  const ro = target.type === 'channel' && state.channels.find((c) => c.id === target.id).readOnly && state.me.role !== 'faculty';
  $('#msgForm').classList.toggle('hidden', ro);
  $('#readOnlyNote').classList.toggle('hidden', !ro);

  if (!state.cache[key]) {
    $('#messages').innerHTML = '';
    const url = target.type === 'channel' ? `/api/channels/${target.id}/messages` : `/api/dm/${target.id}`;
    state.cache[key] = await api(url);
  }
  if (state.active !== target) return; // user switched while loading
  renderMessages(state.cache[key]);
  if (!ro) $('#msgInput').focus();
}

function renderMessages(list) {
  const box = $('#messages'); box.innerHTML = '';
  if (!list.length) {
    const e = el('div', 'empty');
    e.append(el('div', 'big', '👋'), el('p', null, state.active.type === 'dm'
      ? 'This is the start of your private conversation. Say hi!'
      : 'No messages yet. Start the conversation!'));
    box.append(e);
    return;
  }
  list.forEach((m, i) => appendMessage(m, list[i - 1], false));
  box.scrollTop = box.scrollHeight;
}

function appendMessage(m, prev, scroll = true) {
  const box = $('#messages');
  box.querySelector('.empty')?.remove();
  const sender = m.userId || m.from;
  if (!prev || fmtDay(prev.createdAt) !== fmtDay(m.createdAt)) box.append(el('div', 'day-sep', fmtDay(m.createdAt)));
  const cont = prev && (prev.userId || prev.from) === sender &&
    new Date(m.createdAt) - new Date(prev.createdAt) < 5 * 60 * 1000 &&
    fmtDay(prev.createdAt) === fmtDay(m.createdAt);

  const row = el('div', 'msg' + (cont ? ' cont' : ''));
  const body = el('div', 'msg-body');
  if (!cont) {
    const meta = el('div', 'msg-meta');
    meta.append(el('strong', null, m.name));
    if (m.role === 'faculty') meta.append(el('span', 'role-tag', 'Faculty'));
    meta.append(el('time', null, fmtTime(m.createdAt)));
    body.append(meta);
  }
  body.append(el('div', 'msg-text', m.text));
  row.append(avatar(m.name), body);
  box.append(row);
  if (scroll) box.scrollTop = box.scrollHeight;
}

$('#msgForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('#msgInput').value.trim();
  if (!text) return;
  const a = state.active;
  const done = (res) => res?.error && toast(res.error);
  if (a.type === 'channel') state.socket.emit('channel:message', { channelId: a.id, text }, done);
  else state.socket.emit('dm:send', { to: a.id, text }, done);
  $('#msgInput').value = '';
});

let lastTyping = 0;
$('#msgInput').addEventListener('input', () => {
  if (Date.now() - lastTyping < 1500) return;
  lastTyping = Date.now();
  const a = state.active;
  state.socket.emit('typing', a.type === 'channel' ? { channelId: a.id } : { to: a.id });
});

// ---------- notices ----------
function openNotices() {
  state.active = { type: 'notices' };
  $('#sidebar').classList.remove('open');
  $('#chatView').classList.add('hidden');
  $('#noticeView').classList.remove('hidden');
  $('#noticeBadge').classList.add('hidden');
  document.querySelector('[data-view="notices"]').classList.add('active');
  $('#chatTitle').textContent = 'Notice Board';
  $('#chatSub').textContent = state.me.role === 'faculty' ? 'Post official notices for all students' : 'Official notices from faculty';
  renderSidebar();
  loadNotices();
}

async function loadNotices() {
  const notices = await api('/api/notices');
  const list = $('#noticeList'); list.innerHTML = '';
  if (!notices.length) list.append(el('div', 'empty', 'No notices yet.'));
  notices.forEach((n) => {
    const card = el('article', 'notice');
    const top = el('div', 'notice-top');
    const left = el('div');
    left.append(el('h4', null, n.title), el('span', 'cat', n.category));
    top.append(left);
    if (n.authorId === state.me.id) {
      const d = el('button', 'del', 'Delete');
      d.onclick = async () => { if (confirm('Delete this notice?')) { await api('/api/notices/' + n.id, { method: 'DELETE' }); } };
      top.append(d);
    }
    card.append(top, el('p', null, n.body), el('small', null, `Posted by ${n.authorName} · ${fmtDay(n.createdAt)}, ${fmtTime(n.createdAt)}`));
    list.append(card);
  });
}

$('#noticeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api('/api/notices', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    e.target.reset();
    toast('Notice published');
  } catch (err) { toast(err.message); }
});

// ---------- new channel modal ----------
$('#addChannelBtn').addEventListener('click', () => { $('#modal').classList.remove('hidden'); $('#channelForm input').focus(); });
$('#cancelModal').addEventListener('click', () => $('#modal').classList.add('hidden'));
$('#channelForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#channelError').textContent = '';
  try {
    const c = await api('/api/channels', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    e.target.reset();
    $('#modal').classList.add('hidden');
    setTimeout(() => openChat({ type: 'channel', id: c.id }), 100);
  } catch (err) { $('#channelError').textContent = err.message; }
});

// ---------- mobile menu ----------
$('#menuBtn').addEventListener('click', () => $('#sidebar').classList.toggle('open'));

boot();
