const { pool } = require('./connection');

async function enqueueReminder(eventId, scheduledFor) {
  const { rows } = await pool.query(
    `INSERT INTO reminder_queue (event_id, scheduled_for)
     VALUES ($1, $2)
     RETURNING *`,
    [eventId, scheduledFor]
  );
  return rows[0];
}

async function getPendingReminders() {
  const { rows } = await pool.query(
    `SELECT rq.*, e.title, e.event_date, e.event_time, e.reminder_minutes,
            u.telegram_id, u.timezone
     FROM reminder_queue rq
     JOIN events e ON e.id = rq.event_id
     JOIN users u ON u.id = e.user_id
     WHERE rq.sent = FALSE
       AND rq.scheduled_for <= NOW()
     ORDER BY rq.scheduled_for ASC`
  );
  return rows;
}

async function markReminderSent(reminderId) {
  await pool.query(
    `UPDATE reminder_queue SET sent = TRUE, sent_at = NOW() WHERE id = $1`,
    [reminderId]
  );
}

module.exports = { enqueueReminder, getPendingReminders, markReminderSent };
