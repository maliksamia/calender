require('dotenv').config();
const express = require('express');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');

// ── Auto-generate SECRET_KEY if missing ───────────────────────────────────────
if (!process.env.SECRET_KEY) {
  const key = uuidv4();
  process.env.SECRET_KEY = key;
  // Append to .env file so it persists
  try {
    const envPath = path.join(__dirname, '..', '.env');
    if (fs.existsSync(envPath)) {
      fs.appendFileSync(envPath, `\nSECRET_KEY=${key}`);
    }
    console.log('[Startup] 🔑 Generated new SECRET_KEY');
  } catch (e) {
    console.warn('[Startup] Could not persist SECRET_KEY to .env:', e.message);
  }
}

const { testConnection } = require('./db/connection');
const { initSchema } = require('./db/schema');
const { verifyBotToken, setWebhook, sendMessage, initBot, isLocalhost } = require('./services/telegram');
const { startScheduler } = require('./services/scheduler');
const { handleMessage } = require('./handlers/conversation');

const webhookRoute = require('./routes/webhook');
const oauthRoute = require('./routes/oauth');

const app = express();
const PORT = parseInt(process.env.PORT || '3000');
const BASE_URL = process.env.BASE_URL;
const ADMIN_ID = process.env.ADMIN_TELEGRAM_ID;

// ── Middleware ─────────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ── Routes ─────────────────────────────────────────────────────────────────────
app.use('/webhook', webhookRoute);
app.use('/oauth', oauthRoute);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), bot: 'CalBot' });
});

// ── Startup Checklist ──────────────────────────────────────────────────────────
async function startup() {
  const localMode = isLocalhost();
  console.log('\n══════════════════════════════════════');
  console.log(`   CalBot — Starting Up... 🤖  [${localMode ? 'POLLING' : 'WEBHOOK'} MODE]`);
  console.log('══════════════════════════════════════\n');

  const errors = [];

  // Step 1: Database
  try {
    await testConnection();
    await initSchema();
    console.log('[Startup] ✅ Step 1: Database ready\n');
  } catch (err) {
    const msg = `[Startup] ❌ Step 1: Database failed — ${err.message}`;
    console.error(msg);
    errors.push(msg);
  }

  // Step 2: Telegram bot — init in correct mode
  try {
    await initBot(handleMessage);          // polling or webhook-ready
    const me = await verifyBotToken();
    console.log(`[Startup] ✅ Step 2: Bot @${me.username} ready\n`);
  } catch (err) {
    const msg = `[Startup] ❌ Step 2: Telegram init failed — ${err.message}`;
    console.error(msg);
    errors.push(msg);
  }

  // Step 3: Webhook registration (skip for localhost)
  if (localMode) {
    console.log('[Startup] ℹ️  Step 3: Skipped webhook (polling mode)\n');
  } else if (!BASE_URL) {
    console.warn('[Startup] ⚠️  Step 3: BASE_URL not set — skipping webhook');
  } else {
    try {
      await setWebhook(BASE_URL);
      console.log('[Startup] ✅ Step 3: Telegram webhook registered\n');
    } catch (err) {
      const msg = `[Startup] ❌ Step 3: Webhook failed — ${err.message}`;
      console.error(msg);
      errors.push(msg);
      if (ADMIN_ID) sendMessage(ADMIN_ID, `⚠️ Webhook failed:\n<code>${err.message}</code>`);
    }
  }

  // Step 4: Reminder scheduler
  try {
    startScheduler();
    console.log('[Startup] ✅ Step 4: Reminder scheduler running\n');
  } catch (err) {
    const msg = `[Startup] ❌ Step 4: Scheduler failed — ${err.message}`;
    console.error(msg);
    errors.push(msg);
  }

  // Summary
  const ts = new Date().toISOString();
  if (errors.length === 0) {
    console.log('══════════════════════════════════════');
    console.log(`🚀 CalBot is ready! [${ts}]`);
    console.log('══════════════════════════════════════\n');
    if (ADMIN_ID) sendMessage(ADMIN_ID, `✅ <b>CalBot is ready!</b>\n🕐 ${ts}`);
  } else {
    console.warn('\n⚠️ CalBot started with errors:');
    errors.forEach(e => console.warn(' •', e));
    console.log('');
    if (ADMIN_ID) {
      sendMessage(ADMIN_ID,
        `⚠️ <b>CalBot started with ${errors.length} error(s):</b>\n` +
        errors.map(e => `• ${e}`).join('\n')
      );
    }
  }
}

// ── Start Server ──────────────────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`[Server] HTTP server listening on port ${PORT}`);
  await startup();
});

// Global unhandled rejection guard
process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught exception:', err.message);
});
