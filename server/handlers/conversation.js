const { findByTelegramId, upsertUser } = require('../db/users');
const { createEvent: createDbEvent, updateEvent: updateDbEvent } = require('../db/events');
const { enqueueReminder } = require('../db/reminders');
const { createEvent: createGCalEvent, getAuthUrl, updateEvent: updateGCalEvent } = require('../services/googleCalendar');
const {
  sendMessage,
  sendConfirmationPrompt,
  sendEventConfirmation,
  sendNotConnectedButton,
  sendReconnectButton,
  formatDate,
  formatTime,
} = require('../services/telegram');
const { parseEventFromText, detectIntent } = require('../services/nlp');
const { getState, setState, clearState } = require('./state');
const { routeCommand } = require('./commands');

// Rate limiting: telegram_id → [timestamps]
const rateLimitMap = new Map();

function isRateLimited(telegramId) {
  const now = Date.now();
  const window = 60000; // 1 minute
  const max = 30;
  const history = (rateLimitMap.get(String(telegramId)) || []).filter(t => now - t < window);
  history.push(now);
  rateLimitMap.set(String(telegramId), history);
  return history.length > max;
}

async function handleMessage(update) {
  const msg = update.message || update.edited_message;
  if (!msg || !msg.text) return;

  const chatId = msg.chat.id;
  const telegramId = msg.from.id;
  const username = msg.from.username || msg.from.first_name || 'User';
  const text = msg.text.trim();

  if (isRateLimited(telegramId)) {
    return sendMessage(chatId, '⚠️ You\'re sending messages too fast. Please wait a moment.');
  }

  try {
    // Ensure user exists in DB
    await upsertUser(telegramId, username);
    const user = await findByTelegramId(telegramId);

    // ── Commands ───────────────────────────────────────────────────────────
    if (text.startsWith('/')) {
      return routeCommand(chatId, telegramId, username, text);
    }

    // ── Check Google Auth ──────────────────────────────────────────────────
    if (!user.google_access_token) {
      const authUrl = getAuthUrl(telegramId);
      return sendNotConnectedButton(chatId, authUrl);
    }

    // ── Conversation State Machine ─────────────────────────────────────────
    const state = getState(telegramId);

    // Step: waiting for user to confirm event creation
    if (state.step === 'awaiting_confirm') {
      const lower = text.toLowerCase();
      if (['yes', 'y', 'sure', 'ok', 'yep', 'yeah', 'confirm', '✅'].includes(lower)) {
        return await finalizeEventCreation(chatId, telegramId, user, state.pending);
      } else if (['no', 'n', 'cancel', 'nope', 'nah', '❌'].includes(lower)) {
        clearState(telegramId);
        return sendMessage(chatId, '❌ Event creation cancelled.');
      } else {
        return sendMessage(chatId, '❓ Please reply <b>yes</b> to confirm or <b>no</b> to cancel.');
      }
    }

    // Step: waiting for time clarification
    if (state.step === 'awaiting_time') {
      const supplemented = state.pending.title + ' ' + text;
      const parsed = parseEventFromText(supplemented, user.timezone);
      if (!parsed.time) {
        return sendMessage(chatId, '⏰ I still need a time. Try: <i>"3 PM"</i> or <i>"14:30"</i>');
      }
      const pending = { ...state.pending, time: parsed.time };
      if (pending.missing && pending.missing.includes('date') && !pending.date) {
        setState(telegramId, { step: 'awaiting_date', pending });
        return sendMessage(chatId, `📅 What date is this for?`);
      }
      return await promptConfirm(chatId, telegramId, pending);
    }

    // Step: waiting for date clarification
    if (state.step === 'awaiting_date') {
      const supplemented = state.pending.title + ' ' + text;
      const parsed = parseEventFromText(supplemented, user.timezone);
      if (!parsed.date) {
        return sendMessage(chatId, '📅 I still need a date. Try: <i>"tomorrow"</i>, <i>"next Friday"</i>, or <i>"March 20"</i>');
      }
      const pending = { ...state.pending, date: parsed.date };
      return await promptConfirm(chatId, telegramId, pending);
    }

    // Step: user is updating an existing event with new natural language details
    if (state.step === 'awaiting_update') {
      if (['cancel', 'no', 'stop', 'nevermind'].includes(text.toLowerCase())) {
        clearState(telegramId);
        return sendMessage(chatId, '✅ Update cancelled. Event kept as is.');
      }

      const parsed = parseEventFromText(text, user.timezone);

      // Build only the fields that were successfully parsed
      const dbUpdates = {};
      const calUpdates = {};

      if (!parsed.missing.includes('date')) {
        dbUpdates.eventDate = parsed.date;
        calUpdates.start = { dateTime: `${parsed.date}T${parsed.time || '09:00'}:00`, timeZone: user.timezone || 'UTC' };
        calUpdates.end   = { dateTime: `${parsed.date}T${parsed.time || '09:00'}:00`, timeZone: user.timezone || 'UTC' };
      }
      if (!parsed.missing.includes('time')) {
        dbUpdates.eventTime = parsed.time;
        if (calUpdates.start) {
          // fix the time portion in start/end if both were set
          calUpdates.start.dateTime = `${parsed.date || dbUpdates.eventDate}T${parsed.time}:00`;
          calUpdates.end.dateTime   = `${parsed.date || dbUpdates.eventDate}T${parsed.time}:00`;
        }
      }
      if (parsed.title && parsed.title !== 'Untitled Event') {
        dbUpdates.title = parsed.title;
        calUpdates.summary = parsed.title;
      }

      if (!Object.keys(dbUpdates).length) {
        return sendMessage(chatId,
          `⏰ I couldn't parse the new details. Try:
<i>"Team Meeting on Friday at 4 PM"</i>`);
      }

      // Update DB
      const updated = await updateDbEvent(state.pending.eventId, dbUpdates);

      // Update Google Calendar
      if (state.pending.googleEventId && user.google_access_token && Object.keys(calUpdates).length) {
        try {
          await updateGCalEvent(user, state.pending.googleEventId, calUpdates);
        } catch (err) {
          console.warn('[Conversation] GCal update failed:', err.message);
        }
      }

      clearState(telegramId);

      if (!updated) return sendMessage(chatId, '❌ Could not update the event. Please try again.');

      const datePart = updated.event_date.toISOString
        ? updated.event_date.toISOString().split('T')[0]
        : String(updated.event_date).split('T')[0];

      return sendMessage(chatId,
        `✅ <b>Event Updated!</b>

` +
        `📌 <b>${updated.title}</b>
` +
        `📅 ${formatDate(datePart)}
` +
        `⏰ ${formatTime(updated.event_time)}`
      );
    }

    const { intent } = detectIntent(text);

    if (intent === 'create') {
      const parsed = parseEventFromText(text, user.timezone);

      if (parsed.missing.includes('date') && parsed.missing.includes('time')) {
        setState(telegramId, { step: 'awaiting_time', pending: { title: parsed.title, reminderMinutes: parsed.reminder_minutes } });
        return sendMessage(chatId, `⏰ What time should I schedule <b>${parsed.title}</b>?`);
      }
      if (parsed.missing.includes('date')) {
        setState(telegramId, { step: 'awaiting_date', pending: { title: parsed.title, time: parsed.time, reminderMinutes: parsed.reminderMinutes } });
        return sendMessage(chatId, `📅 What date is <b>${parsed.title}</b> on?`);
      }
      if (parsed.missing.includes('time')) {
        setState(telegramId, { step: 'awaiting_time', pending: { title: parsed.title, date: parsed.date, reminderMinutes: parsed.reminderMinutes } });
        return sendMessage(chatId, `⏰ What time should I schedule <b>${parsed.title}</b>?`);
      }

      return await promptConfirm(chatId, telegramId, {
        title: parsed.title,
        date: parsed.date,
        time: parsed.time,
        reminderMinutes: parsed.reminderMinutes,
      });
    }

    if (intent === 'list_today') return routeCommand(chatId, telegramId, username, '/today');
    if (intent === 'list_tomorrow') return routeCommand(chatId, telegramId, username, '/tomorrow');
    if (intent === 'delete') {
      const keyword = text.replace(/\b(delete|remove|cancel)\b/gi, '').trim();
      return routeCommand(chatId, telegramId, username, `/delete ${keyword}`);
    }

    // Unknown intent
    return sendMessage(chatId,
      `🤔 I didn't quite catch that. Try something like:\n` +
      `<i>"Team meeting tomorrow at 3 PM"</i>\n\n` +
      `Or use /help for available commands.`
    );

  } catch (err) {
    console.error(`[Conversation] Error for user ${telegramId}:`, err.message);
    if (err.message === 'TOKEN_REFRESH_FAILED') {
      const authUrl = getAuthUrl(telegramId);
      return sendReconnectButton(chatId, authUrl);
    }
    return sendMessage(chatId, `😕 I'm having trouble right now, please try again in a moment.`);
  }
}

async function promptConfirm(chatId, telegramId, pending) {
  setState(telegramId, { step: 'awaiting_confirm', pending });
  const reminderMinutes = pending.reminderMinutes || 30;
  return sendConfirmationPrompt(chatId, {
    title: pending.title,
    event_date: pending.date,
    event_time: pending.time,
    reminder_minutes: reminderMinutes,
  });
}

async function finalizeEventCreation(chatId, telegramId, user, pending) {
  try {
    clearState(telegramId);

    const eventData = {
      title: pending.title,
      eventDate: pending.date,
      eventTime: pending.time + ':00',
      reminderMinutes: pending.reminderMinutes || user.reminder_default_minutes || 30,
    };

    // Google Calendar
    let googleEventId = null;
    try {
      const gEvent = await createGCalEvent(user, eventData);
      googleEventId = gEvent.id;
    } catch (err) {
      console.error('[Conversation] Google Calendar create failed:', err.message);
      // Retry once after 5s
      await new Promise(r => setTimeout(r, 5000));
      try {
        const gEvent = await createGCalEvent(user, eventData);
        googleEventId = gEvent.id;
      } catch (err2) {
        console.error('[Conversation] Google Calendar create retry failed:', err2.message);
        await sendMessage(chatId, '⚠️ Couldn\'t add to Google Calendar, but I\'ve saved it locally.');
      }
    }

    // Save to DB
    const dbEvent = await createDbEvent(user.id, telegramId, {
      ...eventData,
      googleEventId,
    });

    // Enqueue reminder
    const [datePart] = dbEvent.event_date.toISOString ? [dbEvent.event_date.toISOString().split('T')[0]] : [String(dbEvent.event_date).split('T')[0]];
    const eventStart = new Date(`${datePart}T${dbEvent.event_time}`);
    const scheduledFor = new Date(eventStart.getTime() - eventData.reminderMinutes * 60000);
    if (scheduledFor > new Date()) {
      await enqueueReminder(dbEvent.id, scheduledFor);
    }

    return sendEventConfirmation(chatId, dbEvent);
  } catch (err) {
    console.error('[Conversation] finalizeEventCreation error:', err.message);
    return sendMessage(chatId, '😕 Failed to create your event. Please try again.');
  }
}

module.exports = { handleMessage };
