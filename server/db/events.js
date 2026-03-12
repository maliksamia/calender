const { pool } = require('./connection');

async function createEvent(userId, telegramId, { googleEventId, title, eventDate, eventTime, reminderMinutes = 30 }) {
  const { rows } = await pool.query(
    `INSERT INTO events (user_id, telegram_id, google_event_id, title, event_date, event_time, reminder_minutes)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [userId, telegramId, googleEventId, title, eventDate, eventTime, reminderMinutes]
  );
  return rows[0];
}

async function getEventsForUser(telegramId, dateFrom, dateTo) {
  const { rows } = await pool.query(
    `SELECT * FROM events
     WHERE telegram_id = $1
       AND event_date >= $2
       AND event_date <= $3
     ORDER BY event_date ASC, event_time ASC`,
    [telegramId, dateFrom, dateTo]
  );
  return rows;
}

async function getEventByTitle(telegramId, title) {
  const { rows } = await pool.query(
    `SELECT * FROM events
     WHERE telegram_id = $1 AND LOWER(title) LIKE LOWER($2)
     ORDER BY event_date ASC
     LIMIT 1`,
    [telegramId, `%${title}%`]
  );
  return rows[0] || null;
}

async function deleteEvent(eventId) {
  await pool.query('DELETE FROM events WHERE id = $1', [eventId]);
}

async function updateEvent(eventId, updates) {
  const fields = [];
  const values = [];
  let idx = 1;

  if (updates.title) { fields.push(`title = $${idx++}`); values.push(updates.title); }
  if (updates.eventDate) { fields.push(`event_date = $${idx++}`); values.push(updates.eventDate); }
  if (updates.eventTime) { fields.push(`event_time = $${idx++}`); values.push(updates.eventTime); }
  if (updates.reminderMinutes !== undefined) { fields.push(`reminder_minutes = $${idx++}`); values.push(updates.reminderMinutes); }

  if (!fields.length) return null;

  values.push(eventId);
  const { rows } = await pool.query(
    `UPDATE events SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
    values
  );
  return rows[0];
}

module.exports = { createEvent, getEventsForUser, getEventByTitle, deleteEvent, updateEvent };
