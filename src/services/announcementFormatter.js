// Turns a plain-text announcement into a nicely formatted Discord message:
// headings (#, ##, ###), bold, italics, subtext (-#), bullets and fitting emojis.

const TITLE_EMOJI = [
  [/\b(update|patch|changelog|release|version|v\d)/i, '🛠️'],
  [/\b(maintenance|downtime|offline|restart|outage)/i, '🔧'],
  [/\b(giveaway|prize|raffle)/i, '🎁'],
  [/\b(event|party|tournament|contest|competition|night)/i, '🎉'],
  [/\b(rule|rules|ban|warning|policy)/i, '⚠️'],
  [/\b(welcome|new member|introduc)/i, '👋'],
  [/\b(urgent|important|attention|alert|emergency)/i, '🚨'],
  [/\b(vote|poll|survey)/i, '🗳️'],
  [/\b(live|stream|premiere)/i, '🔴'],
  [/\b(staff|mod|moderator|application|apply|recruit|hiring)/i, '🛡️'],
  [/\b(voice|vc)\b/i, '🎙️'],
  [/\b(reward|win|free|bonus)/i, '🏆'],
  [/\b(when|time|date|schedule|countdown)/i, '🕒'],
  [/\b(where|location|channel|link)/i, '📍'],
];

const BULLET_EMOJI = [
  [/\b(update|patch|fix|fixed|added|add|new|improve|changed)/i, '🛠️'],
  [/\b(maintenance|downtime|restart|offline)/i, '🔧'],
  [/\b(giveaway|prize|reward|win|free|bonus)/i, '🎁'],
  [/\b(event|party|tournament|contest)/i, '🎉'],
  [/\b(rule|ban|warn|no\s)/i, '⚠️'],
  [/\b(vote|poll)/i, '🗳️'],
  [/\b(voice|vc)\b/i, '🎙️'],
  [/\b(staff|mod|apply|application)/i, '🛡️'],
  [/\b(time|date|when|pm|am)\b/i, '🕒'],
  [/\b(where|channel|link|join)/i, '📍'],
];

const DEFAULTS = { title: '📢', header: '✨', sub: '🔸', bullet: '🔹' };

function pickEmoji(text, table, fallback) {
  for (const [pattern, emoji] of table) {
    if (pattern.test(text)) return emoji;
  }
  return fallback;
}

const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const DAY = '(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)';
const HIGHLIGHT = new RegExp(
  [
    `(${MONTH}\\.?\\s\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s\\d{4})?)`, // 1: date
    '(\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?)', // 2: numeric date
    '(\\d{1,2}(?::\\d{2})?\\s?(?:am|pm)\\b(?:\\s(?:UTC|GMT|EST|PST|CST|EDT|PDT|CET|BST))?|\\d{1,2}:\\d{2}\\b)', // 3: time
    '(\\b(?:today|tonight|tomorrow)\\b)', // 4: relative day
    `(\\b${DAY}\\b)`, // 5: weekday
    '(\\b[A-Z]{3,}\\b)', // 6: ALL CAPS word
  ].join('|'),
  'gi',
);

// Pieces we never touch: mentions/emoji tags, links, code, existing bold.
const PROTECTED = /(<[^>]+>|https?:\/\/\S+|`[^`]*`|\*\*[^*]+\*\*)/;

function highlight(text) {
  const parts = text.split(PROTECTED);
  const out = parts.map((part, i) => {
    if (i % 2 === 1) return part; // protected piece
    return part.replace(HIGHLIGHT, (match, date, numDate, time, rel, weekday, caps) => {
      if (caps) {
        return caps === caps.toUpperCase() ? `**${match}**` : match;
      }
      if (weekday && weekday[0] !== weekday[0].toUpperCase()) return match;
      return `**${match}**`;
    });
  }).join('');
  // "BIG NEWS" becomes one bold span instead of two.
  return out.replace(/\*\*([^*]+)\*\*\s\*\*([^*]+)\*\*/g, '**$1 $2**');
}

const ALREADY_MARKDOWN = /^(#{1,3}\s|-#\s|>\s|```)/;
const BULLET = /^\s*[-*•▪◦]\s+(.*)$/;
const NUMBERED = /^\s*(\d{1,2})[.)]\s+(.*)$/;
const NOTE = /^(note|ps|p\.s\.)\s*:?\s+/i;
const CLOSING = /^(thanks|thank you|see you|stay safe|cheers|good luck|have fun|love you)\b/i;

function isShort(line) {
  return line.length <= 50;
}

export function formatAnnouncement(raw, { author = null } = {}) {
  const text = String(raw ?? '').replace(/\r\n?/g, '\n').trim().replace(/\n{3,}/g, '\n\n');
  if (!text) return '';

  const lines = text.split('\n').map((l) => l.trimEnd());
  const lastContent = lines.map((l, i) => (l.trim() ? i : -1)).filter((i) => i >= 0).pop();
  const out = [];
  let titleDone = false;
  let prevBlank = true;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();

    if (!line) {
      out.push('');
      prevBlank = true;
      continue;
    }

    const nextLine = (lines[i + 1] || '').trim();
    let formatted;

    if (ALREADY_MARKDOWN.test(line) || line.includes('**')) {
      formatted = line;
      titleDone = true;
    } else if (!titleDone) {
      const title = line.replace(/[:.\s]+$/, '');
      formatted = `# ${pickEmoji(title, TITLE_EMOJI, DEFAULTS.title)} ${title}`;
      titleDone = true;
    } else if (NUMBERED.test(line)) {
      const [, num, body] = line.match(NUMBERED);
      formatted = `**${num}.** ${highlight(body)}`;
    } else if (BULLET.test(line)) {
      const body = line.match(BULLET)[1];
      formatted = `- ${pickEmoji(body, BULLET_EMOJI, DEFAULTS.bullet)} ${highlight(body)}`;
    } else if (NOTE.test(line)) {
      formatted = `-# *${line}*`;
    } else if (isShort(line) && line.endsWith(':')) {
      const header = line.slice(0, -1).trim();
      formatted = `## ${pickEmoji(header, TITLE_EMOJI, DEFAULTS.header)} ${header}`;
    } else if (prevBlank && isShort(line) && !/[.!?,;]$/.test(line) && nextLine) {
      formatted = `### ${pickEmoji(line, TITLE_EMOJI, DEFAULTS.sub)} ${line}`;
    } else if (i === lastContent && CLOSING.test(line)) {
      formatted = `*${line}*`;
    } else {
      formatted = highlight(line);
    }

    out.push(formatted);
    prevBlank = false;
  }

  let result = out.join('\n');
  if (author) {
    result += `\n\n-# 📣 Posted by ${author}`;
  }
  return result;
}
