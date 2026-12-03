# Campus Connect 🎓💬

**Campus Connect** is a real-time student communication web app for colleges. Students and faculty can chat in topic channels, send private direct messages and follow an official notice board, all updating live without refreshing the page.

---

## ✨ Features

| Feature | Description |
|---|---|
| 🔐 Authentication | Sign up / log in with email and password (passwords hashed with bcrypt, sessions via JWT) |
| 👥 Roles | **Student** and **Faculty** roles with different permissions |
| # Channels | Default channels: `general`, `announcements`, `doubts`, `events`, `placements`; anyone can create new ones |
| 📢 Read-only channel | Only faculty can post in `#announcements` |
| 💬 Direct messages | Private one-to-one chat between any two users |
| ⚡ Real-time | Instant messages, typing indicator, online/offline status (Socket.io) |
| 🔔 Unread badges | Unread count per channel / DM + toast pop-ups |
| 📋 Notice Board | Faculty publish categorised notices (Exam, Event, Placement...); students see them live |
| 🔍 People search | Find classmates and faculty quickly |
| 📱 Responsive | Works on desktop and mobile |

---

## 🛠 Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript
- **Backend:** Node.js, Express.js
- **Real-time:** Socket.io (WebSockets)
- **Auth & Security:** bcryptjs (password hashing), JSON Web Tokens
- **Storage:** JSON file database (`data/db.json`), no setup needed
- **Hosting:** Render (free tier)

---

## 📁 Project Structure

```
campus-connect/
├── server.js          # Express server, REST API and Socket.io events
├── db.js              # JSON file database + default channels
├── public/
│   ├── index.html     # UI (login + chat app)
│   ├── style.css      # Styling
│   └── app.js         # Client logic (API calls, sockets, rendering)
├── render.yaml        # One-click Render deployment config
├── package.json
└── README.md
```

---

## 🚀 Run Locally

Requires **Node.js 18+**.

```bash
npm install
npm start
```

Open **http://localhost:3000**. To test the real-time chat, open a second browser (or an incognito window), register another user and message each other.

---

## 🌐 Deploy on Render

1. Push this project to a GitHub repository:
   ```bash
   git init
   git add .
   git commit -m "Campus Connect - initial commit"
   git branch -M main
   git remote add origin https://github.com/<your-username>/campus-connect.git
   git push -u origin main
   ```
2. Go to **https://render.com** → sign in with GitHub.
3. Click **New + → Web Service** and select the `campus-connect` repo.
4. Settings:
   - **Runtime:** Node
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
   - **Environment Variable:** `JWT_SECRET` = any long random text
5. Click **Create Web Service**. After a minute or two the app is live at `https://campus-connect-xxxx.onrender.com`.

> Alternatively use **New + → Blueprint**; Render reads `render.yaml` and sets everything up automatically.

**Note (free tier):** the app sleeps after ~15 min of no traffic (first load takes ~30–50 s), and stored data resets when the service restarts or redeploys. Open the link a minute before your presentation.

---

## 🔌 API Overview

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/register` | Create account |
| POST | `/api/login` | Log in, returns JWT |
| GET | `/api/me` | Current user |
| GET | `/api/users` | All users + online status |
| GET / POST | `/api/channels` | List / create channels |
| GET | `/api/channels/:id/messages` | Channel history |
| GET | `/api/dm/:userId` | DM history |
| GET / POST | `/api/notices` | List / publish notices (faculty) |
| DELETE | `/api/notices/:id` | Delete own notice |
| GET | `/health` | Health check |

**Socket events:** `channel:message`, `dm:send` / `dm:message`, `typing`, `presence`, `channel:new`, `notice:new`, `user:new`

---

## 🔮 Future Scope

- File and image sharing in chats
- MongoDB / PostgreSQL for permanent storage
- College email verification (OTP)
- Group study rooms and video calls
- Push notifications and a mobile app
- Admin panel for moderating content

---

## 👤 Author

**Neel Arora**, BCA, JIMS Vasant Kunj (GGSIPU)
