const TelegramBot = require('node-telegram-bot-api');
require('dotenv').config();

let bot;
let isPollingMode = false;

/**
 * Returns true if we are running on localhost (no public webhook possible).
 */
function isLocalhost() {
  const base = (process.env.BASE_URL || '').toLowerCase();
  return base.includes('localhost') || base.includes('127.0.0.1');
}

/**
 * Get (or create) the singleton bot instance.
 * In polling mode, polling is handled by initBot(); here we always get polling:false
 * so we can still call sendMessage etc.
 */
function getBot() {
  if (!bot) {
    bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: false });
  }
  return bot;
}

/**
 * Initialise the bot in the correct mode.
 * - localhost  → polling (long-poll Telegram)
 * - production → webhook (Telegram pushes to our server)
 * Returns the bot instance.
 */
async function initBot(onMessage) {
  const token = process.env.TELEGRAM_BOT_TOKEN;

  if (isLocalhost()) {
    isPollingMode = true;
    // Create bot in polling mode
    bot = new TelegramBot(token, { polling: true });
    bot.on('message', (msg) => onMessage({ message: msg }));
    bot.on('edited_message', (msg) => onMessage({ edited_message: msg }));
    console.log('[Telegram] ✅ Polling mode active (localhost detected)');
  } else {
    // Webhook mode — bot created without polling, webhook set separately
    bot = new TelegramBot(token, { polling: false });
    console.log('[Telegram] ✅ Webhook mode active');
  }
  return bot;
}

async function sendMessage(chatId, text, options = {}) {
  const b = getBot();
  try {
    return await b.sendMessage(chatId, text, { parse_mode: 'HTML', ...options });
  } catch (err) {
    console.error(`[Telegram] sendMessage failed (attempt 1): ${err.message}`);
    await new Promise(r => setTimeout(r, 3000));
    try {
      return await b.sendMessage(chatId, text, { parse_mode: 'HTML', ...options });
    } catch (err2) {
      console.error(`[Telegram] sendMessage failed (attempt 2): ${err2.message}`);
      return null;
    }
  }
}

// ── Formatters ────────────────────────────────────────────────────────────────

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
  });
}

function formatTime(timeStr) {
  const [h, m] = timeStr.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, '0')} ${period}`;
}

// ── Message Templates ─────────────────────────────────────────────────────────

/** Welcome / Connect screen */
function sendConnectButton(chatId, authUrl, username) {
  const text =
    `<b>CalBot — Smart Calendar Assistant</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `Hello, <b>${username || 'there'}</b>! Welcome to CalBot.\n\n` +
    `I help you manage your Google Calendar directly from Telegram — create events, set reminders, and stay organised, all through simple conversation.\n\n` +
    `<b>To get started</b>, connect your Google Calendar by tapping the button below. The process takes under 30 seconds.\n\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n` +
    `<i>Once connected, try: "Team meeting tomorrow at 3 PM"</i>`;

  return sendMessage(chatId, text, {
    reply_markup: {
      inline_keyboard: [[
        { text: '📅  Connect Google Calendar', url: authUrl }
      ]]
    }
  });
}

/** Not connected — mid-conversation prompt */
function sendNotConnectedButton(chatId, authUrl) {
  const text =
    `<b>Google Calendar Not Connected</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `Your Google Calendar is not linked yet. Please connect it first to create or manage events.\n\n` +
    `Tap the button below to authorise access.`;

  return sendMessage(chatId, text, {
    reply_markup: {
      inline_keyboard: [[
        { text: '📅  Connect Google Calendar', url: authUrl }
      ]]
    }
  });
}

/** Token expired — reconnect prompt */
function sendReconnectButton(chatId, authUrl) {
  const text =
    `<b>Session Expired</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `Your Google Calendar authorisation has expired. Please reconnect to continue using CalBot.`;

  return sendMessage(chatId, text, {
    reply_markup: {
      inline_keyboard: [[
        { text: '🔄  Reconnect Google Calendar', url: authUrl }
      ]]
    }
  });
}

/** Event creation confirmation */
function sendEventConfirmation(chatId, event) {
  const datePart = event.event_date && event.event_date.toISOString
    ? event.event_date.toISOString().split('T')[0]
    : String(event.event_date).split('T')[0];

  const text =
    `<b>✓  Event Scheduled</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `<b>${event.title}</b>\n\n` +
    `  📅  ${formatDate(datePart)}\n` +
    `  🕐  ${formatTime(event.event_time)}\n` +
    `  🔔  Reminder ${event.reminder_minutes} min before\n\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n` +
    `<i>Event added to your Google Calendar.</i>`;

  return sendMessage(chatId, text);
}

/** Reminder alert */
function sendReminder(chatId, reminder) {
  const datePart = reminder.event_date && reminder.event_date.toISOString
    ? reminder.event_date.toISOString().split('T')[0]
    : String(reminder.event_date).split('T')[0];

  const text =
    `<b>🔔  Upcoming Event Reminder</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `<b>${reminder.title}</b>\n\n` +
    `  🕐  ${formatTime(reminder.event_time)}\n` +
    `  📅  ${formatDate(datePart)}\n\n` +
    `Starting in <b>${reminder.reminder_minutes} minutes</b>.`;

  return sendMessage(chatId, text);
}

/** Event list */
function sendEventList(chatId, label, events) {
  if (!events.length) {
    return sendMessage(chatId,
      `<b>${label}</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `No events scheduled. Your calendar is clear.`
    );
  }

  const lines = events.map((e, i) => {
    const datePart = e.event_date && e.event_date.toISOString
      ? e.event_date.toISOString().split('T')[0]
      : String(e.event_date).split('T')[0];
    return (
      `<b>${i + 1}.  ${e.title}</b>\n` +
      `      🕐 ${formatTime(e.event_time)}  ·  📅 ${formatDate(datePart)}`
    );
  }).join('\n\n');

  return sendMessage(chatId,
    `<b>${label}</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    lines
  );
}

/** Confirm before creating event */
function sendConfirmationPrompt(chatId, event) {
  const text =
    `<b>Confirm New Event</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `<b>${event.title}</b>\n\n` +
    `  📅  ${formatDate(event.event_date)}\n` +
    `  🕐  ${formatTime(event.event_time)}\n` +
    `  🔔  Reminder ${event.reminder_minutes} min before\n\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n` +
    `Reply <b>yes</b> to confirm  ·  <b>no</b> to cancel`;

  return sendMessage(chatId, text);
}

async function verifyBotToken() {
  const b = getBot();
  const me = await b.getMe();
  console.log(`[Telegram] ✅ Bot verified: @${me.username}`);
  return me;
}

async function setWebhook(baseUrl) {
  const b = getBot();
  const webhookUrl = `${baseUrl}/webhook`;
  const result = await b.setWebHook(webhookUrl);
  if (result) {
    console.log(`[Telegram] ✅ Webhook set: ${webhookUrl}`);
  } else {
    throw new Error(`Failed to set webhook to ${webhookUrl}`);
  }
}

module.exports = {
  getBot,
  initBot,
  isLocalhost,
  sendMessage,
  sendEventConfirmation,
  sendReminder,
  sendEventList,
  sendConfirmationPrompt,
  sendConnectButton,
  sendReconnectButton,
  sendNotConnectedButton,
  verifyBotToken,
  setWebhook,
  formatDate,
  formatTime,
};
