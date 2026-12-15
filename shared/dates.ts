// Date helpers that work on plain "YYYY-MM-DD" strings so server and browser agree.

export type ISODate = string;

const pad = (n: number) => String(n).padStart(2, "0");

/** Today's date in the given IANA time zone (defaults to the runtime's zone). */
export function todayIn(timeZone?: string, now: Date = new Date()): ISODate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function parseISO(d: ISODate): Date {
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

export function fmtISO(d: Date): ISODate {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function isISODate(s: unknown): s is ISODate {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parseISO(s).getTime());
}

export function addDays(d: ISODate, n: number): ISODate {
  const dt = parseISO(d);
  dt.setUTCDate(dt.getUTCDate() + n);
  return fmtISO(dt);
}

/** Add months, clamping to the end of shorter months (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(d: ISODate, n: number, anchorDay?: number): ISODate {
  const dt = parseISO(d);
  const day = anchorDay ?? dt.getUTCDate();
  const target = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + n, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return fmtISO(target);
}

export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((parseISO(a).getTime() - parseISO(b).getTime()) / 86400000);
}

export function weekday(d: ISODate): number {
  return parseISO(d).getUTCDay();
}

export function startOfWeek(d: ISODate): ISODate {
  return addDays(d, -weekday(d));
}

export function startOfMonth(d: ISODate): ISODate {
  return d.slice(0, 8) + "01";
}

export const RECURRENCES = [
  "none",
  "daily",
  "weekdays",
  "weekly",
  "biweekly",
  "semimonthly",
  "monthly",
  "bimonthly",
  "quarterly",
  "semiannual",
  "yearly",
] as const;
export type Recurrence = (typeof RECURRENCES)[number];

/** Next occurrence after `d` for a recurrence rule. Returns null for "none"/unknown. */
export function advance(d: ISODate, rule: string | undefined | null): ISODate | null {
  switch (rule) {
    case "daily":
      return addDays(d, 1);
    case "weekdays": {
      let n = addDays(d, 1);
      while (weekday(n) === 0 || weekday(n) === 6) n = addDays(n, 1);
      return n;
    }
    case "weekly":
      return addDays(d, 7);
    case "biweekly":
      return addDays(d, 14);
    case "semimonthly": {
      // 1st and 15th style: jump ~half a month.
      const day = parseISO(d).getUTCDate();
      return day < 15 ? d.slice(0, 8) + "15" : addMonths(d.slice(0, 8) + "01", 1);
    }
    case "monthly":
      return addMonths(d, 1);
    case "bimonthly":
      return addMonths(d, 2);
    case "quarterly":
      return addMonths(d, 3);
    case "semiannual":
      return addMonths(d, 6);
    case "yearly":
      return addMonths(d, 12);
    default: {
      const m = /^every:(\d+):(days|weeks|months)$/.exec(rule ?? "");
      if (!m) return null;
      const n = Number(m[1]);
      if (m[2] === "days") return addDays(d, n);
      if (m[2] === "weeks") return addDays(d, n * 7);
      return addMonths(d, n);
    }
  }
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];

/**
 * Parse loose human dates: "today", "tomorrow", "fri", "next friday", "in 3 days",
 * "Feb 1", "february 1st", "2/1", "2/1/2027", "2027-02-01". Future-biased: a month/day
 * that already passed this year rolls to next year.
 */
export function parseLooseDate(input: string, today: ISODate): ISODate | null {
  const s = input.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/,/g, "");
  if (!s) return null;
  if (isISODate(s)) return s;
  if (s === "today" || s === "tonight") return today;
  if (s === "tomorrow" || s === "tmrw") return addDays(today, 1);
  if (s === "yesterday") return addDays(today, -1);
  let m = /^in (\d+) (day|days|week|weeks|month|months)$/.exec(s);
  if (m) {
    const n = Number(m[1]);
    if (m[2].startsWith("day")) return addDays(today, n);
    if (m[2].startsWith("week")) return addDays(today, n * 7);
    return addMonths(today, n);
  }
  if (s === "next week") return addDays(today, 7);
  if (s === "next month") return addMonths(today, 1);
  m = /^(next |this )?(sun|mon|tue|wed|thu|fri|sat)[a-z]*$/.exec(s);
  if (m) {
    const target = DAYS.indexOf(m[2]);
    let delta = (target - weekday(today) + 7) % 7;
    if (delta === 0) delta = 7;
    return addDays(today, delta);
  }
  m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/.exec(s);
  if (m) return fromMDY(Number(m[1]), Number(m[2]), m[3], today);
  m = /^([a-z]{3,})\.? (\d{1,2})(?: (\d{4}))?$/.exec(s);
  if (m) {
    const mi = MONTHS.indexOf(m[1].slice(0, 3));
    if (mi >= 0) return fromMDY(mi + 1, Number(m[2]), m[3], today);
  }
  m = /^(\d{1,2}) ([a-z]{3,})(?: (\d{4}))?$/.exec(s);
  if (m) {
    const mi = MONTHS.indexOf(m[2].slice(0, 3));
    if (mi >= 0) return fromMDY(mi + 1, Number(m[1]), m[3], today);
  }
  return null;
}

function fromMDY(month: number, day: number, year: string | undefined, today: ISODate): ISODate | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  let y = year ? Number(year.length === 2 ? "20" + year : year) : Number(today.slice(0, 4));
  let d = `${y}-${pad(month)}-${pad(day)}`;
  if (!isISODate(d)) return null;
  if (!year && d < today) {
    y += 1;
    d = `${y}-${pad(month)}-${pad(day)}`;
  }
  return d;
}

export function friendlyDate(d: ISODate | null | undefined, today: ISODate): string {
  if (!d) return "";
  const n = diffDays(d, today);
  if (n === 0) return "Today";
  if (n === 1) return "Tomorrow";
  if (n === -1) return "Yesterday";
  const dt = parseISO(d);
  const label = dt.toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: n > 0 && n < 7 ? "short" : undefined,
    month: "short",
    day: "numeric",
    year: dt.getUTCFullYear() !== Number(today.slice(0, 4)) ? "numeric" : undefined,
  });
  return label;
}
