const cron = require('node-cron');
const { getPendingReminders, markReminderSent } = require('../db/reminders');
const { sendReminder } = require('./telegram');

let schedulerStarted = false;

async function runReminderCheck() {
  try {
    const pending = await getPendingReminders();
    if (!pending.length) return;

    console.log(`[Scheduler] 🔔 Processing ${pending.length} pending reminder(s)...`);

    for (const reminder of pending) {
      try {
        await sendReminder(reminder.telegram_id, reminder);
        await markReminderSent(reminder.id);
        console.log(`[Scheduler] ✅ Reminder sent for "${reminder.title}" → user ${reminder.telegram_id}`);
      } catch (err) {
        console.error(`[Scheduler] ❌ Failed to send reminder ${reminder.id}: ${err.message}`);
      }
    }
  } catch (err) {
    console.error('[Scheduler] ❌ Error during reminder check:', err.message);
  }
}

function startScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;

  // Run every 60 seconds
  cron.schedule('* * * * *', runReminderCheck);
  console.log('[Scheduler] ✅ Reminder scheduler started (every 60s)');
}

module.exports = { startScheduler, runReminderCheck };
