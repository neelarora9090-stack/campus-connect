const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./db');

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'campus-connect-dev-secret';

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '100kb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- helpers ----------
const clean = (s, max = 2000) => String(s || '').trim().slice(0, max);
const publicUser = ({ password, ...u }) => u;
const sign = (u) => jwt.sign({ id: u.id }, JWT_SECRET, { expiresIn: '7d' });
const findUser = (id) => db.data.users.find((u) => u.id === id);
const online = new Map(); // userId -> number of open sockets

function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  try {
    const { id } = jwt.verify(token, JWT_SECRET);
    const user = findUser(id);
    if (!user) throw new Error('no user');
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: 'Please log in again' });
  }
}

// ---------- auth routes ----------
app.post('/api/register', async (req, res) => {
  const name = clean(req.body.name, 50);
  const email = clean(req.body.email, 100).toLowerCase();
  const password = String(req.body.password || '');
  const role = req.body.role === 'faculty' ? 'faculty' : 'student';
  const course = clean(req.body.course, 50) || 'General';

  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password are required' });
  if (!/^\S+@\S+\.\S+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (db.data.users.some((u) => u.email === email)) return res.status(409).json({ error: 'Email already registered' });

  const user = {
    id: db.id(), name, email, role, course,
    password: await bcrypt.hash(password, 10),
    createdAt: db.now()
  };
  db.data.users.push(user);
  db.save();
  io.emit('user:new', publicUser(user));
  res.json({ token: sign(user), user: publicUser(user) });
});

app.post('/api/login', async (req, res) => {
  const email = clean(req.body.email, 100).toLowerCase();
  const user = db.data.users.find((u) => u.email === email);
  if (!user || !(await bcrypt.compare(String(req.body.password || ''), user.password))) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  res.json({ token: sign(user), user: publicUser(user) });
});

app.get('/api/me', auth, (req, res) => res.json(publicUser(req.user)));

// ---------- data routes ----------
app.get('/api/users', auth, (req, res) => {
  res.json(db.data.users.map((u) => ({ ...publicUser(u), online: online.has(u.id) })));
});

app.get('/api/channels', auth, (req, res) => res.json(db.data.channels));

app.post('/api/channels', auth, (req, res) => {
  const name = clean(req.body.name, 30).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '');
  if (!name) return res.status(400).json({ error: 'Channel name required' });
  if (db.data.channels.some((c) => c.name === name)) return res.status(409).json({ error: 'Channel already exists' });
  const channel = {
    id: db.id(), name,
    description: clean(req.body.description, 120),
    readOnly: false, createdBy: req.user.id, createdAt: db.now()
  };
  db.data.channels.push(channel);
  db.save();
  io.emit('channel:new', channel);
  res.json(channel);
});

app.get('/api/channels/:id/messages', auth, (req, res) => {
  res.json(db.data.messages.filter((m) => m.channelId === req.params.id).slice(-100));
});

app.get('/api/dm/:userId', auth, (req, res) => {
  const a = req.user.id, b = req.params.userId;
  res.json(db.data.dms.filter((m) => (m.from === a && m.to === b) || (m.from === b && m.to === a)).slice(-100));
});

app.get('/api/notices', auth, (req, res) => res.json([...db.data.notices].reverse()));

app.post('/api/notices', auth, (req, res) => {
  if (req.user.role !== 'faculty') return res.status(403).json({ error: 'Only faculty can post notices' });
  const title = clean(req.body.title, 120);
  const body = clean(req.body.body, 3000);
  if (!title || !body) return res.status(400).json({ error: 'Title and details are required' });
  const notice = {
    id: db.id(), title, body,
    category: clean(req.body.category, 30) || 'General',
    authorId: req.user.id, authorName: req.user.name, createdAt: db.now()
  };
  db.data.notices.push(notice);
  db.save();
  io.emit('notice:new', notice);
  res.json(notice);
});

app.delete('/api/notices/:id', auth, (req, res) => {
  const i = db.data.notices.findIndex((n) => n.id === req.params.id);
  if (i === -1) return res.status(404).json({ error: 'Not found' });
  if (db.data.notices[i].authorId !== req.user.id) return res.status(403).json({ error: 'You can only delete your own notices' });
  db.data.notices.splice(i, 1);
  db.save();
  io.emit('notice:deleted', req.params.id);
  res.json({ ok: true });
});

app.get('/health', (req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

// ---------- real-time (Socket.io) ----------
io.use((socket, next) => {
  try {
    const { id } = jwt.verify(socket.handshake.auth.token, JWT_SECRET);
    const user = findUser(id);
    if (!user) throw new Error();
    socket.user = user;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});

const broadcastPresence = () => io.emit('presence', [...online.keys()]);

io.on('connection', (socket) => {
  const me = socket.user;
  online.set(me.id, (online.get(me.id) || 0) + 1);
  socket.join(`user:${me.id}`);
  db.data.channels.forEach((c) => socket.join(`ch:${c.id}`));
  broadcastPresence();

  socket.on('channel:join', (channelId) => socket.join(`ch:${channelId}`));

  socket.on('channel:message', ({ channelId, text } = {}, ack) => {
    const channel = db.data.channels.find((c) => c.id === channelId);
    text = clean(text);
    if (!channel || !text) return ack && ack({ error: 'Invalid message' });
    if (channel.readOnly && me.role !== 'faculty') return ack && ack({ error: 'Only faculty can post in #' + channel.name });
    const msg = { id: db.id(), channelId, userId: me.id, name: me.name, role: me.role, text, createdAt: db.now() };
    db.data.messages.push(msg);
    db.save();
    io.to(`ch:${channelId}`).emit('channel:message', msg);
    ack && ack({ ok: true });
  });

  socket.on('dm:send', ({ to, text } = {}, ack) => {
    text = clean(text);
    if (!findUser(to) || !text || to === me.id) return ack && ack({ error: 'Invalid message' });
    const msg = { id: db.id(), from: me.id, to, name: me.name, role: me.role, text, createdAt: db.now() };
    db.data.dms.push(msg);
    db.save();
    io.to(`user:${to}`).to(`user:${me.id}`).emit('dm:message', msg);
    ack && ack({ ok: true });
  });

  socket.on('typing', ({ channelId, to } = {}) => {
    if (channelId) socket.to(`ch:${channelId}`).emit('typing', { channelId, userId: me.id, name: me.name });
    else if (to) socket.to(`user:${to}`).emit('typing', { dmFrom: me.id, userId: me.id, name: me.name });
  });

  socket.on('disconnect', () => {
    const n = (online.get(me.id) || 1) - 1;
    n <= 0 ? online.delete(me.id) : online.set(me.id, n);
    broadcastPresence();
  });
});

server.listen(PORT, () => console.log(`Campus Connect running on http://localhost:${PORT}`));
