// String formats used by the schema. The generated validator imports them,
// so the CLI and the web page accept exactly the same values.

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function date(value) {
  const match = DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return month >= 1 && month <= 12 && day >= 1 && day <= (month === 2 && leap ? 29 : DAYS[month]);
}

// Lenient on purpose: store links often carry unencoded Cyrillic, which RFC 3986 rejects.
export function uri(value) {
  if (!/^[a-z][a-z0-9+.-]*:\/\/\S+$/i.test(value)) return false;
  try {
    return Boolean(new URL(value).host);
  } catch {
    return false;
  }
}

// Same count as JSON Schema: code points, not UTF-16 units.
export const ucs2length = (value) => [...value].length;
