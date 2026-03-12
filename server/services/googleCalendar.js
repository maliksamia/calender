const { google } = require('googleapis');
const { updateTokens, updateAccessToken } = require('../db/users');
require('dotenv').config();

function createOAuthClient() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
}

function getAuthUrl(telegramId) {
  const oauth2Client = createOAuthClient();
  const scopes = ['https://www.googleapis.com/auth/calendar'];
  return oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: scopes,
    state: String(telegramId), // pass telegram_id through OAuth state
  });
}

async function exchangeCodeForTokens(code) {
  const oauth2Client = createOAuthClient();
  const { tokens } = await oauth2Client.getToken(code);
  return tokens;
}

async function getAuthenticatedClient(user) {
  const oauth2Client = createOAuthClient();
  oauth2Client.setCredentials({
    access_token: user.google_access_token,
    refresh_token: user.google_refresh_token,
    expiry_date: user.token_expiry ? new Date(user.token_expiry).getTime() : null,
  });

  // Auto-refresh if expired
  const expiryDate = user.token_expiry ? new Date(user.token_expiry).getTime() : 0;
  if (expiryDate < Date.now() + 60000) {
    try {
      const { credentials } = await oauth2Client.refreshAccessToken();
      oauth2Client.setCredentials(credentials);
      await updateAccessToken(
        user.telegram_id,
        credentials.access_token,
        new Date(credentials.expiry_date)
      );
      console.log(`[GCal] ♻️ Token refreshed for user ${user.telegram_id}`);
    } catch (err) {
      console.error(`[GCal] Token refresh failed for user ${user.telegram_id}:`, err.message);
      throw new Error('TOKEN_REFRESH_FAILED');
    }
  }

  return google.calendar({ version: 'v3', auth: oauth2Client });
}

async function createEvent(user, { title, eventDate, eventTime, duration = 60, reminderMinutes = 30 }) {
  const calendar = await getAuthenticatedClient(user);

  const startDateTime = new Date(`${eventDate}T${eventTime}:00`);
  const endDateTime = new Date(startDateTime.getTime() + duration * 60000);

  const resource = {
    summary: title,
    start: {
      dateTime: startDateTime.toISOString(),
      timeZone: user.timezone || 'UTC',
    },
    end: {
      dateTime: endDateTime.toISOString(),
      timeZone: user.timezone || 'UTC',
    },
    reminders: {
      useDefault: false,
      overrides: [{ method: 'popup', minutes: reminderMinutes }],
    },
  };

  const resp = await calendar.events.insert({ calendarId: 'primary', resource });
  return resp.data;
}

async function listEvents(user, timeMin, timeMax) {
  const calendar = await getAuthenticatedClient(user);
  const resp = await calendar.events.list({
    calendarId: 'primary',
    timeMin: new Date(timeMin).toISOString(),
    timeMax: new Date(timeMax).toISOString(),
    singleEvents: true,
    orderBy: 'startTime',
  });
  return resp.data.items || [];
}

async function deleteEvent(user, googleEventId) {
  const calendar = await getAuthenticatedClient(user);
  await calendar.events.delete({ calendarId: 'primary', eventId: googleEventId });
}

async function updateEvent(user, googleEventId, updates) {
  const calendar = await getAuthenticatedClient(user);
  const existing = await calendar.events.get({ calendarId: 'primary', eventId: googleEventId });
  const resource = { ...existing.data, ...updates };
  const resp = await calendar.events.update({
    calendarId: 'primary',
    eventId: googleEventId,
    resource,
  });
  return resp.data;
}

module.exports = {
  getAuthUrl,
  exchangeCodeForTokens,
  createEvent,
  listEvents,
  deleteEvent,
  updateEvent,
};
