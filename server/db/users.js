const { pool } = require('./connection');

async function findByTelegramId(telegramId) {
  const { rows } = await pool.query(
    'SELECT * FROM users WHERE telegram_id = $1',
    [telegramId]
  );
  return rows[0] || null;
}

async function upsertUser(telegramId, username) {
  const { rows } = await pool.query(
    `INSERT INTO users (telegram_id, telegram_username)
     VALUES ($1, $2)
     ON CONFLICT (telegram_id) DO UPDATE SET telegram_username = EXCLUDED.telegram_username
     RETURNING *`,
    [telegramId, username || null]
  );
  return rows[0];
}

async function updateTokens(telegramId, accessToken, refreshToken, expiry) {
  const { rows } = await pool.query(
    `UPDATE users
     SET google_access_token = $1,
         google_refresh_token = $2,
         token_expiry = $3
     WHERE telegram_id = $4
     RETURNING *`,
    [accessToken, refreshToken, expiry, telegramId]
  );
  return rows[0];
}

async function updateTimezone(telegramId, timezone) {
  const { rows } = await pool.query(
    `UPDATE users SET timezone = $1 WHERE telegram_id = $2 RETURNING *`,
    [timezone, telegramId]
  );
  return rows[0];
}

async function updateAccessToken(telegramId, accessToken, expiry) {
  const { rows } = await pool.query(
    `UPDATE users SET google_access_token = $1, token_expiry = $2 WHERE telegram_id = $3 RETURNING *`,
    [accessToken, expiry, telegramId]
  );
  return rows[0];
}

module.exports = {
  findByTelegramId,
  upsertUser,
  updateTokens,
  updateTimezone,
  updateAccessToken,
};
