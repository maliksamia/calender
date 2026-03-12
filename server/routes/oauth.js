const express = require('express');
const router = express.Router();
const { getAuthUrl, exchangeCodeForTokens } = require('../services/googleCalendar');
const { findByTelegramId, updateTokens, upsertUser } = require('../db/users');
const { sendMessage } = require('../services/telegram');
const path = require('path');

// GET /oauth/start?telegram_id=12345
router.get('/start', (req, res) => {
  const telegramId = req.query.telegram_id;
  if (!telegramId) return res.status(400).send('Missing telegram_id');
  const url = getAuthUrl(telegramId);
  res.redirect(url);
});

// GET /oauth/callback?code=...&state=<telegramId>
router.get('/callback', async (req, res) => {
  const { code, state: telegramId, error } = req.query;

  if (error) {
    console.error('[OAuth] User denied access:', error);
    return res.send(`<html><body style="font-family:sans-serif;text-align:center;padding:40px">
      <h2>❌ Authorization Denied</h2>
      <p>You declined access to Google Calendar. Return to Telegram to try again.</p>
    </body></html>`);
  }

  if (!code || !telegramId) {
    return res.status(400).send('Missing code or state');
  }

  try {
    const tokens = await exchangeCodeForTokens(code);

    // Ensure user exists
    await upsertUser(telegramId, null);

    // Store tokens
    const expiry = tokens.expiry_date ? new Date(tokens.expiry_date) : null;
    await updateTokens(telegramId, tokens.access_token, tokens.refresh_token, expiry);

    console.log(`[OAuth] ✅ Tokens stored for user ${telegramId}`);

    // Notify user in Telegram
    await sendMessage(telegramId,
      `✅ <b>Google Calendar Connected!</b>\n\n` +
      `You're all set! Try creating your first event:\n` +
      `<i>"Team standup tomorrow at 9 AM"</i>`
    );

    // Return success page
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>CalBot — Connected!</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
      background: linear-gradient(135deg, #0f0c29, #302b63, #24243e);
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
    }
    .card {
      background: rgba(255,255,255,0.1);
      backdrop-filter: blur(20px);
      border: 1px solid rgba(255,255,255,0.2);
      border-radius: 24px;
      padding: 48px 40px;
      text-align: center;
      max-width: 420px;
      width: 90%;
    }
    .icon { font-size: 64px; margin-bottom: 16px; animation: bounce 0.6s ease; }
    @keyframes bounce {
      0% { transform: scale(0); opacity: 0; }
      60% { transform: scale(1.2); }
      100% { transform: scale(1); opacity: 1; }
    }
    h1 { font-size: 28px; font-weight: 700; margin-bottom: 12px; }
    p { opacity: 0.8; line-height: 1.6; font-size: 16px; }
    .tip {
      margin-top: 24px;
      background: rgba(255,255,255,0.1);
      border-radius: 12px;
      padding: 16px;
      font-size: 14px;
    }
    .tip b { color: #a78bfa; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✅</div>
    <h1>You're Connected!</h1>
    <p>Google Calendar is now linked to your CalBot account.</p>
    <div class="tip">
      Return to Telegram and try:<br><br>
      <b>"Team meeting tomorrow at 3 PM"</b>
    </div>
  </div>
</body>
</html>`);
  } catch (err) {
    console.error('[OAuth] Callback error:', err.message);
    res.status(500).send(`<html><body style="font-family:sans-serif;text-align:center;padding:40px">
      <h2>⚠️ Something went wrong</h2>
      <p>Could not connect your Google Calendar. Please try again from Telegram.</p>
      <p><small>${err.message}</small></p>
    </body></html>`);
  }
});

module.exports = router;
