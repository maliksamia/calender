const express = require('express');
const router = express.Router();
const { handleMessage } = require('../handlers/conversation');

router.post('/', async (req, res) => {
  // Immediately respond 200 to Telegram (must be fast)
  res.sendStatus(200);

  const update = req.body;
  try {
    await handleMessage(update);
  } catch (err) {
    console.error('[Webhook] Unhandled error:', err.message);
  }
});

module.exports = router;
