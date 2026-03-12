const { findByTelegramId, upsertUser, updateTimezone } = require('../db/users');
const { getEventsForUser, getEventByTitle, deleteEvent } = require('../db/events');
const { deleteEvent: deleteGCalEvent } = require('../services/googleCalendar');
const { getAuthUrl } = require('../services/googleCalendar');
const {
  sendMessage,
  sendEventList,
  sendConnectButton,
  formatDate,
  formatTime,
} = require('../services/telegram');
const { clearState, setState } = require('./state');

// ── Date helpers ───────────────────────────────────────────────────────────────
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function addDays(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

async function getUpcomingEvents(telegramId, days = 30) {
  const today = todayStr();
  const end = addDays(today, days);
  return getEventsForUser(telegramId, today, end);
}

// ── /start ─────────────────────────────────────────────────────────────────────
async function handleStart(chatId, telegramId, username) {
  await upsertUser(telegramId, username);
  const user = await findByTelegramId(telegramId);
  const authUrl = getAuthUrl(telegramId);

  if (user && user.google_access_token) {
    return sendMessage(chatId,
      `<b>CalBot — Smart Calendar Assistant</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `Welcome back, <b>${username || 'there'}</b>.\n\n` +
      `✅  Google Calendar is connected.\n\n` +
      `Create an event by typing naturally:\n` +
      `<i>"Team meeting tomorrow at 3 PM"</i>\n\n` +
      `Use /help to see all available commands.`
    );
  }
  return sendConnectButton(chatId, authUrl, username);
}

// ── /help ─────────────────────────────────────────────────────────────────────
async function handleHelp(chatId) {
  return sendMessage(chatId,
    `<b>CalBot — Command Reference</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `<b>Calendar</b>\n` +
    `  /today         View today's events\n` +
    `  /tomorrow      View tomorrow's events\n` +
    `  /events        View next 7 days\n\n` +
    `<b>Manage Events</b>\n` +
    `  /delete [name or #]    Delete an event\n` +
    `  /update [name or #]    Update an event\n\n` +
    `<b>Settings</b>\n` +
    `  /timezone [tz]    Set your timezone\n` +
    `  /start            Reconnect Google Calendar\n` +
    `  /help             Show this reference\n\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n` +
    `<i>Or simply type naturally:\n"Team meeting tomorrow at 3 PM"</i>`
  );
}

// ── /today ────────────────────────────────────────────────────────────────────
async function handleToday(chatId, telegramId) {
  const today = todayStr();
  const events = await getEventsForUser(telegramId, today, today);
  return sendEventList(chatId, 'Events — Today', events);
}

// ── /tomorrow ─────────────────────────────────────────────────────────────────
async function handleTomorrow(chatId, telegramId) {
  const today = todayStr();
  const tomorrow = addDays(today, 1);
  const events = await getEventsForUser(telegramId, tomorrow, tomorrow);
  return sendEventList(chatId, 'Events — Tomorrow', events);
}

// ── /events ───────────────────────────────────────────────────────────────────
async function handleEvents(chatId, telegramId) {
  const today = todayStr();
  const weekEnd = addDays(today, 7);
  const events = await getEventsForUser(telegramId, today, weekEnd);
  return sendEventList(chatId, 'Events — Next 7 Days', events);
}

// ── /delete [name or number] ──────────────────────────────────────────────────
async function handleDelete(chatId, telegramId, args) {
  if (!args) {
    return sendMessage(chatId,
      `<b>Delete an Event</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `Specify the event by name or number:\n\n` +
      `  <code>/delete 2</code>\n` +
      `  <code>/delete Team Meeting</code>\n\n` +
      `<i>Use /events to see your numbered list.</i>`
    );
  }

  const user = await findByTelegramId(telegramId);
  let event = null;

  const num = parseInt(args, 10);
  if (!isNaN(num) && num > 0) {
    const upcoming = await getUpcomingEvents(telegramId);
    if (num > upcoming.length) {
      return sendMessage(chatId,
        `<b>Event Not Found</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `There is no event #${num}. You have <b>${upcoming.length}</b> upcoming event(s).\n\n` +
        `<i>Use /events to view your list.</i>`
      );
    }
    event = upcoming[num - 1];
  } else {
    event = await getEventByTitle(telegramId, args);
    if (!event) {
      return sendMessage(chatId,
        `<b>Event Not Found</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `No event matched <b>"${args}"</b>.\n\n` +
        `<i>Use /events to view your list and delete by number.</i>`
      );
    }
  }

  if (event.google_event_id && user && user.google_access_token) {
    try {
      await deleteGCalEvent(user, event.google_event_id);
    } catch (err) {
      console.warn(`[Cmd] Google Calendar delete failed: ${err.message}`);
    }
  }

  await deleteEvent(event.id);
  return sendMessage(chatId,
    `<b>Event Deleted</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `<b>${event.title}</b> has been removed.\n\n` +
    `  📅  ${formatDate(event.event_date)}\n` +
    `  🕐  ${formatTime(event.event_time)}`
  );
}

// ── /update [name or number] ──────────────────────────────────────────────────
async function handleUpdate(chatId, telegramId, args) {
  if (!args) {
    return sendMessage(chatId,
      `<b>Update an Event</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `Specify the event by name or number:\n\n` +
      `  <code>/update 2</code>\n` +
      `  <code>/update Team Meeting</code>\n\n` +
      `<i>Use /events to see your numbered list.</i>`
    );
  }

  let event = null;
  const num = parseInt(args, 10);

  if (!isNaN(num) && num > 0) {
    const upcoming = await getUpcomingEvents(telegramId);
    if (num > upcoming.length) {
      return sendMessage(chatId,
        `<b>Event Not Found</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `There is no event #${num}. You have <b>${upcoming.length}</b> upcoming event(s).\n\n` +
        `<i>Use /events to view your list.</i>`
      );
    }
    event = upcoming[num - 1];
  } else {
    event = await getEventByTitle(telegramId, args);
    if (!event) {
      return sendMessage(chatId,
        `<b>Event Not Found</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `No event matched <b>"${args}"</b>.\n\n` +
        `<i>Use /events to view your list and update by number.</i>`
      );
    }
  }

  setState(telegramId, {
    step: 'awaiting_update',
    pending: { eventId: event.id, googleEventId: event.google_event_id }
  });

  return sendMessage(chatId,
    `<b>Update Event</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `<b>${event.title}</b>\n\n` +
    `  📅  ${formatDate(event.event_date)}\n` +
    `  🕐  ${formatTime(event.event_time)}\n\n` +
    `Send the updated details as a natural message:\n` +
    `<i>"Team Meeting on Friday at 4 PM"</i>\n\n` +
    `Or send <b>cancel</b> to keep it unchanged.`
  );
}

// ── /timezone [tz] ────────────────────────────────────────────────────────────
async function handleTimezone(chatId, telegramId, args) {
  if (!args) {
    return sendMessage(chatId,
      `<b>Set Timezone</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `Provide a valid IANA timezone:\n\n` +
      `  <code>/timezone Asia/Dhaka</code>\n` +
      `  <code>/timezone America/New_York</code>\n` +
      `  <code>/timezone Europe/London</code>`
    );
  }
  try {
    Intl.DateTimeFormat(undefined, { timeZone: args });
  } catch {
    return sendMessage(chatId,
      `<b>Invalid Timezone</b>\n` +
      `━━━━━━━━━━━━━━━━━━━━━\n\n` +
      `<b>"${args}"</b> is not a recognised timezone.\n\n` +
      `Valid examples:\n` +
      `  <code>Asia/Dhaka</code>\n` +
      `  <code>America/New_York</code>\n` +
      `  <code>Europe/London</code>`
    );
  }
  await updateTimezone(telegramId, args);
  return sendMessage(chatId,
    `<b>Timezone Updated</b>\n` +
    `━━━━━━━━━━━━━━━━━━━━━\n\n` +
    `Your timezone is now set to <b>${args}</b>.`
  );
}

// ── Router ────────────────────────────────────────────────────────────────────
async function routeCommand(chatId, telegramId, username, text) {
  clearState(telegramId);
  const parts = text.trim().split(/\s+/);
  const cmd = parts[0].replace(/^\//, '').split('@')[0].toLowerCase();
  const args = parts.slice(1).join(' ').trim();

  switch (cmd) {
    case 'start':    return handleStart(chatId, telegramId, username);
    case 'help':     return handleHelp(chatId);
    case 'today':    return handleToday(chatId, telegramId);
    case 'tomorrow': return handleTomorrow(chatId, telegramId);
    case 'events':   return handleEvents(chatId, telegramId);
    case 'delete':   return handleDelete(chatId, telegramId, args);
    case 'update':   return handleUpdate(chatId, telegramId, args);
    case 'timezone': return handleTimezone(chatId, telegramId, args);
    default:
      return sendMessage(chatId,
        `<b>Unknown Command</b>\n` +
        `━━━━━━━━━━━━━━━━━━━━━\n\n` +
        `Use /help to see all available commands.`
      );
  }
}

module.exports = { routeCommand, getUpcomingEvents };
