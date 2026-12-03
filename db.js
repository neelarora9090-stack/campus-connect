// Simple JSON-file database (no native dependencies, works anywhere incl. Render)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const FILE = path.join(DATA_DIR, 'db.json');
const MAX_MESSAGES = 5000; // keep file small

const now = () => new Date().toISOString();
const id = () => crypto.randomUUID();

function defaults() {
  return {
    users: [],
    channels: [
      { id: 'general', name: 'general', description: 'Talk about anything campus related', readOnly: false, createdBy: 'system', createdAt: now() },
      { id: 'announcements', name: 'announcements', description: 'Official updates (faculty only can post)', readOnly: true, createdBy: 'system', createdAt: now() },
      { id: 'doubts', name: 'doubts', description: 'Ask academic doubts, get help from peers', readOnly: false, createdBy: 'system', createdAt: now() },
      { id: 'events', name: 'events', description: 'Fests, workshops, club activities', readOnly: false, createdBy: 'system', createdAt: now() },
      { id: 'placements', name: 'placements', description: 'Internships, jobs and placement prep', readOnly: false, createdBy: 'system', createdAt: now() }
    ],
    messages: [], // channel messages
    dms: [],      // direct messages
    notices: [
      { id: id(), title: 'Welcome to Campus Connect', body: 'Use channels for group discussion, DMs for private chat and this Notice Board for official notices.', category: 'General', authorId: 'system', authorName: 'Campus Connect', createdAt: now() }
    ]
  };
}

let data;
try {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  data = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : defaults();
} catch (e) {
  console.error('Could not load DB, starting fresh:', e.message);
  data = defaults();
}

let timer = null;
function save() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (data.messages.length > MAX_MESSAGES) data.messages = data.messages.slice(-MAX_MESSAGES);
    if (data.dms.length > MAX_MESSAGES) data.dms = data.dms.slice(-MAX_MESSAGES);
    fs.writeFile(FILE, JSON.stringify(data, null, 2), (err) => {
      if (err) console.error('DB save failed:', err.message);
    });
  }, 300);
}

save();

module.exports = { data, save, id, now };
