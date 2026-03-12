/**
 * In-memory conversation state per user.
 * State transitions:
 *   idle → awaiting_time → awaiting_date → awaiting_confirm → idle
 */

const states = new Map(); // telegramId → state object

function getState(telegramId) {
  return states.get(String(telegramId)) || { step: 'idle' };
}

function setState(telegramId, state) {
  states.set(String(telegramId), state);
}

function clearState(telegramId) {
  states.delete(String(telegramId));
}

module.exports = { getState, setState, clearState };
