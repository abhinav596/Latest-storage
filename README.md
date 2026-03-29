# TeleVault — Deploy to Railway or Render

Use your real Telegram account (no bots) as unlimited cloud storage, accessible from your phone anywhere.

---

## Project structure

```
televault/
├── server.js       ← backend (Node.js + GramJS)
├── package.json
├── railway.toml    ← Railway config (auto-detected)
└── public/
    └── index.html  ← frontend (served by Express)
```

---

## Step 1 — Get a free Telegram API key

1. Go to **https://my.telegram.org/apps**
2. Log in with your phone number
3. Click **Create new application** (any name, e.g. "MyVault")
4. Copy **App api_id** and **App api_hash** — you'll enter these in the app

---

## Step 2 — Deploy (pick one)

### Option A: Railway (recommended, free tier available)

1. Push this project to a GitHub repo
2. Go to **https://railway.app** → New Project → Deploy from GitHub
3. Select your repo → Railway auto-detects `railway.toml` and deploys
4. Click your deployment → **Settings** → copy the public URL (e.g. `https://televault-production.up.railway.app`)
5. Open that URL on your phone 🎉

### Option B: Render (free tier)

1. Push to GitHub
2. Go to **https://render.com** → New → Web Service
3. Connect your repo
4. Set:
   - **Build Command:** `npm install`
   - **Start Command:** `node server.js`
   - **Environment:** Node
5. Deploy → copy the public URL → open on your phone

---

## Step 3 — Use the app

1. Open the deployed URL on your phone (add to home screen for app-like feel)
2. Enter your **API ID** and **API Hash** from Step 1
3. Enter your **phone number** — a code arrives in Telegram
4. Enter the code → you're in!

Files appear in your **Telegram Saved Messages** — you can also see and access them directly in Telegram.

---

## Security

- Your session is stored in your **browser's localStorage only**
- The backend server holds active connections but never persists credentials to disk
- All traffic goes through your own Railway/Render deployment — no third parties
- You can disconnect anytime (clears local session)

## File limits

- Up to **2 GB per file** (Telegram's limit for user accounts)
- Unlimited total storage
