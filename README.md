# CalBot — Telegram × Google Calendar Automation Agent

A smart scheduling assistant that lets you create, manage, and get reminders for Google Calendar events through natural conversation in Telegram.

---

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment
Copy `.env.example` to `.env` and fill in your credentials:
```bash
cp .env.example .env
```

| Variable | Description |
|---|---|
| `TELEGRAM_BOT_TOKEN` | From [@BotFather](https://t.me/BotFather) |
| `GOOGLE_CLIENT_ID` | Google Cloud Console → OAuth 2.0 Client |
| `GOOGLE_CLIENT_SECRET` | Same as above |
| `GOOGLE_REDIRECT_URI` | `{BASE_URL}/oauth/callback` |
| `DB_HOST` | PostgreSQL host |
| `DB_PORT` | Default: `5432` |
| `DB_NAME` | Database name |
| `DB_USER` | Database user |
| `DB_PASSWORD` | Database password |
| `BASE_URL` | Public HTTPS URL (ngrok or your domain) |

> `SECRET_KEY` is auto-generated on first run.

### 3. Start the server
```bash
npm start
```

The startup checklist will:
1. Connect to PostgreSQL and create all tables automatically
2. Verify your Telegram bot token
3. Register the Telegram webhook
4. Start the reminder scheduler

---

## Project Structure

```
calender agent/
├── server/
│   ├── index.js                  ← Entry point & startup checklist
│   ├── db/
│   │   ├── connection.js         ← PostgreSQL pool
│   │   ├── schema.js             ← Auto-create tables
│   │   ├── users.js              ← User CRUD
│   │   ├── events.js             ← Event CRUD
│   │   └── reminders.js         ← Reminder queue
│   ├── services/
│   │   ├── telegram.js           ← Bot messaging
│   │   ├── googleCalendar.js     ← Google Calendar API + OAuth
│   │   ├── nlp.js                ← Natural language parsing
│   │   └── scheduler.js         ← Background reminder cron
│   ├── handlers/
│   │   ├── commands.js           ← Slash command handlers
│   │   ├── conversation.js       ← NLP pipeline + state machine
│   │   └── state.js              ← Per-user conversation state
│   └── routes/
│       ├── webhook.js            ← POST /webhook
│       └── oauth.js              ← GET /oauth/start, /oauth/callback
├── client/                       ← OAuth success landing page
├── .env.example
├── .gitignore
└── package.json
```

---

## Telegram Commands

| Command | Description |
|---|---|
| `/start` | Welcome + Google OAuth link |
| `/today` | List today's events |
| `/tomorrow` | List tomorrow's events |
| `/events` | List next 7 days |
| `/delete [name]` | Delete an event |
| `/update [name]` | Update an event |
| `/timezone [tz]` | Set timezone (e.g. `Asia/Dhaka`) |
| `/help` | Show all commands |

### Natural Language Examples
- *"Team meeting tomorrow at 3 PM"*
- *"Doctor's appointment next Friday at 10 AM"*
- *"Lunch with Sara on March 20 at noon"*
- *"Call with client this evening remind me 15 minutes before"*

---

## Public URL Setup (ngrok)

For local development, use [ngrok](https://ngrok.com):
```bash
ngrok http 3000
```
Use the generated `https://...ngrok.io` URL as your `BASE_URL`.

---

## Database

Tables are created automatically. View them in pgAdmin:
```sql
SELECT * FROM users;
SELECT * FROM events;
SELECT * FROM reminder_queue;
```
