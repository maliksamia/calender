const { pool } = require('./connection');

const CREATE_USERS = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  telegram_id BIGINT UNIQUE NOT NULL,
  telegram_username TEXT,
  google_access_token TEXT,
  google_refresh_token TEXT,
  token_expiry TIMESTAMP,
  timezone TEXT DEFAULT 'UTC',
  reminder_default_minutes INT DEFAULT 30,
  created_at TIMESTAMP DEFAULT NOW()
);`;

const CREATE_EVENTS = `
CREATE TABLE IF NOT EXISTS events (
  id SERIAL PRIMARY KEY,
  user_id INT REFERENCES users(id) ON DELETE CASCADE,
  telegram_id BIGINT NOT NULL,
  google_event_id TEXT,
  title TEXT NOT NULL,
  event_date DATE NOT NULL,
  event_time TIME NOT NULL,
  reminder_minutes INT DEFAULT 30,
  reminder_sent BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP DEFAULT NOW()
);`;

const CREATE_REMINDER_QUEUE = `
CREATE TABLE IF NOT EXISTS reminder_queue (
  id SERIAL PRIMARY KEY,
  event_id INT REFERENCES events(id) ON DELETE CASCADE,
  scheduled_for TIMESTAMP NOT NULL,
  sent BOOLEAN DEFAULT FALSE,
  sent_at TIMESTAMP
);`;

async function initSchema() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(CREATE_USERS);
    console.log('[DB] ✅ Table: users ready');
    await client.query(CREATE_EVENTS);
    console.log('[DB] ✅ Table: events ready');
    await client.query(CREATE_REMINDER_QUEUE);
    console.log('[DB] ✅ Table: reminder_queue ready');
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { initSchema };
