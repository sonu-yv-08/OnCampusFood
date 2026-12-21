'use strict';

const SECRET_KEY_RE =
  /pass(word)?|secret|token|apikey|api_key|authorization|cookie|private[_-]?key|refresh[_-]?token|access[_-]?token|client[_-]?secret|master[_-]?key|card[_-]?number|cvv|cvc|csc|expiry|track[_-]?data|\bpin\b|\bpan\b|salt|working[_-]?key|webhook[_-]?secret|jwt|dsn|smtp_pass/i;

const PII_KEY_RE =
  /upi|phone|whatsapp|mobile|deliveryaddress|address|email|verificationphoto|profilephoto|hosteltower|roomnumber/i;

const TOKEN_VALUE_PATTERNS = [
  /ya29\.[a-zA-Z0-9._-]+/g,
  /1\/\/[a-zA-Z0-9._-]+/g,
  /Bearer\s+[a-zA-Z0-9._~+/-]+=*/gi,
  /eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{5,}/g,
  /GOCSPX-[a-zA-Z0-9_-]+/g,
  /AIza[a-zA-Z0-9_-]{20,}/g,
  /standard_[a-f0-9]{20,}/gi
];

const EMAIL_IN_TEXT_RE = /\b([a-zA-Z0-9._%+-])([a-zA-Z0-9._%+-]*)@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})\b/g;
const PHONE_IN_TEXT_RE = /\b(?:\+?91[\s-]?)?[6-9]\d{9}\b/g;

function maskEmail(email) {
  const clean = String(email || '').trim();
  const at = clean.indexOf('@');
  if (at <= 0) return '';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  return `${local[0]}***@${domain}`;
}

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return '******';
  return `${'*'.repeat(Math.max(4, digits.length - 4))}${digits.slice(-4)}`;
}

function sanitizeLogText(raw, maxLen = 400) {
  let text = String(raw ?? '');
  for (const re of TOKEN_VALUE_PATTERNS) {
    text = text.replace(re, '[REDACTED_CREDENTIAL]');
  }
  text = text.replace(EMAIL_IN_TEXT_RE, (_, first, _rest, domain) => `${first}***@${domain}`);
  text = text.replace(PHONE_IN_TEXT_RE, (m) => maskPhone(m));
  text = text.replace(/[\r\n]+/g, ' ').trim();
  if (text.length > maxLen) {
    return `${text.slice(0, maxLen)}…`;
  }
  return text;
}

function redactObject(value, depth = 0, seen = new WeakSet()) {
  if (depth > 5) return '[MAX_DEPTH]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return sanitizeLogText(value, 300);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value !== 'object') return String(value).slice(0, 120);

  if (seen.has(value)) return '[CIRCULAR]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.slice(0, 30).map((item) => redactObject(item, depth + 1, seen));
  }

  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
      continue;
    }
    if (PII_KEY_RE.test(k)) {
      const lower = k.toLowerCase();
      if (lower.includes('email')) {
        out[k] = maskEmail(v);
      } else if (lower.includes('phone') || lower.includes('whatsapp') || lower.includes('mobile')) {
        out[k] = maskPhone(v);
      } else {
        out[k] = '[REDACTED_PII]';
      }
      continue;
    }
    out[k] = redactObject(v, depth + 1, seen);
  }
  return out;
}

/**
 * Neutralize spreadsheet formula injection (CSV Injection / CWE-1236) and format RFC-4180 cell.
 */
function csvCell(val) {
  let str = val === null || val === undefined ? '' : String(val);
  str = str.replace(/\r?\n/g, ' ');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => csvCell(row[h])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

function escapeDriveQueryValue(val) {
  return String(val || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

module.exports = {
  maskEmail,
  maskPhone,
  sanitizeLogText,
  redactObject,
  csvCell,
  toCsv,
  escapeDriveQueryValue
};
