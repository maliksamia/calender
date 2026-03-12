const chrono = require('chrono-node');

const TIME_WORDS = {
  morning: '09:00',
  afternoon: '14:00',
  evening: '18:00',
  night: '20:00',
  noon: '12:00',
  midnight: '00:00',
};

function padTime(h, m) {
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Parse natural language into event fields.
 * Returns { title, date (YYYY-MM-DD), time (HH:MM), reminderMinutes, missing: [] }
 */
function parseEventFromText(text, userTimezone = 'UTC') {
  const lowerText = text.toLowerCase();
  const missing = [];

  // Replace time-of-day words before chrono parsing
  let processedText = text;
  for (const [word, time] of Object.entries(TIME_WORDS)) {
    const regex = new RegExp(`\\b${word}\\b`, 'gi');
    processedText = processedText.replace(regex, time);
  }

  // Parse with chrono
  const now = new Date();
  const results = chrono.parse(processedText, now, { forwardDate: true });

  let date = null;
  let time = null;
  let hasExplicitTime = false;

  if (results.length > 0) {
    const parsed = results[0];
    const ref = parsed.start;

    if (ref.isCertain('year') || ref.isCertain('month') || ref.isCertain('day')) {
      const d = parsed.start.date();
      date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    if (ref.isCertain('hour') || ref.isCertain('meridiem')) {
      const d = parsed.start.date();
      time = padTime(d.getHours(), d.getMinutes());
      hasExplicitTime = true;
    } else if (ref.knownValues && ref.knownValues.hour !== undefined) {
      const d = parsed.start.date();
      time = padTime(d.getHours(), 0);
      hasExplicitTime = true;
    }
  }

  if (!date) missing.push('date');
  if (!time) missing.push('time');

  // Extract reminder minutes: "30 min reminder", "remind me 15 minutes before"
  let reminderMinutes = 30;
  const reminderMatch = text.match(/(?:remind(?:er)?(?:\s+me)?|reminder)\s+(\d+)\s*(?:min(?:utes?)?)/i)
    || text.match(/(\d+)\s*(?:min(?:utes?)?)(?:\s+before)?(?:\s+reminder)?/i);
  if (reminderMatch) {
    reminderMinutes = parseInt(reminderMatch[1]);
  }

  // Extract title: remove the parsed date/time string from text to get the title
  let title = text;
  if (results.length > 0) {
    title = text.slice(0, results[0].index).trim() +
            ' ' +
            text.slice(results[0].index + results[0].text.length).trim();
    title = title.trim();
  }

  // Clean up common prefixes
  title = title
    .replace(/^(schedule|add|create|set up|book|remind me(?: about)?|i have|we have|plan)\s+/i, '')
    .replace(/\s+/g, ' ')
    .replace(/^(a|an|the)\s+/i, '')
    .trim();

  if (!title) title = 'Untitled Event';

  return { title, date, time, reminderMinutes, missing };
}

/**
 * High-level intent detection from a message.
 * Returns { intent: 'create'|'list_today'|'list_tomorrow'|'list_week'|'delete'|'update'|'unknown', raw }
 */
function detectIntent(text) {
  const lower = text.toLowerCase().trim();

  if (/^\//.test(text)) return { intent: 'command', raw: text };
  if (/\b(delete|remove|cancel)\b/.test(lower)) return { intent: 'delete', raw: text };
  if (/\b(update|change|edit|reschedule|modify)\b/.test(lower)) return { intent: 'update', raw: text };
  if (/\btoday\b/.test(lower) && !/\b(at|on|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(lower)) {
    return { intent: 'list_today', raw: text };
  }
  if (/\btomorrow\b/.test(lower) && /\b(list|show|what)\b/.test(lower)) {
    return { intent: 'list_tomorrow', raw: text };
  }

  // If text has a date/time pattern, likely a create intent
  const hasDateOrTime = chrono.parse(text, new Date(), { forwardDate: true }).length > 0
    || Object.keys(TIME_WORDS).some(w => new RegExp(`\\b${w}\\b`, 'i').test(text))
    || /\d{1,2}[:h]\d{0,2}\s*(am|pm)?/i.test(text)
    || /\b(tomorrow|today|next|this)\b/i.test(text);

  if (hasDateOrTime) return { intent: 'create', raw: text };
  return { intent: 'unknown', raw: text };
}

module.exports = { parseEventFromText, detectIntent };
