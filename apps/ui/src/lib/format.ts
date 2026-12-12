// How facts read on screen. Rule (INTERFACES 1.5): null means unknown. These helpers return null for an unknown
// fact, and the screen says it is not stated (NOT_STATED); they never print "$0", "0+ years", "undefined", "null" or "NaN".
// Pure functions: the unit tests run them under Node.

import {
  EXPERIENCE_LEVEL_LABELS, TRACKER_STATUS_LABELS, formatDollars, type EmploymentType, type ExperienceLevel, type Job, type JobSummary,
  type Pay, type PayPeriod, type Place, type WorkModel,
} from '@jobleft/contracts';

export { formatDollars };

const SYMBOL: Record<string, string> = { USD: '$', CAD: 'CA$', GBP: '£', EUR: '€', AUD: 'A$' };
const PERIOD_SHORT: Record<PayPeriod, string> = { hour: '/hr', day: '/day', week: '/wk', month: '/mo', year: '/yr' };
const PERIOD_WORD: Record<PayPeriod, string> = { hour: 'an hour', day: 'a day', week: 'a week', month: 'a month', year: 'a year' };

function num(v: number): string {
  if (!Number.isFinite(v)) return '';
  return v.toLocaleString('en-US', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
}

/**
 * "$88K" when that is exact to the hundred ("$88.5K"); otherwise the full number ("$88,550"). `yearly`: a yearly
 * figure is always in thousands to one decimal ("$141.8K"), so both ends of a range read alike (JL-feed-20); the
 * exact figures stay in payExactText.
 */
export function money(v: number, currency: string, compact = true, yearly = false): string {
  const sym = SYMBOL[currency] ?? `${currency} `;
  if (yearly && v >= 1000) return `${sym}${(Math.round(v / 100) / 10).toLocaleString('en-US', { maximumFractionDigits: 1 })}K`;
  if (compact && v >= 1000 && v % 100 === 0) {
    const k = v / 1000;
    return `${sym}${k.toLocaleString('en-US', { maximumFractionDigits: 1 })}K`;
  }
  return `${sym}${num(v)}`;
}

/** Pay as the posting states it: "$38.50/hr - $52/hr", "Up to $150K/yr", "From $20/hr". null when not stated. */
export function payText(pay: Pay | null | undefined): string | null {
  if (!pay) return null;
  // a zero or broken number is "not stated", never "$0"
  const min = typeof pay.min === 'number' && Number.isFinite(pay.min) && pay.min > 0 ? pay.min : null;
  const max = typeof pay.max === 'number' && Number.isFinite(pay.max) && pay.max > 0 ? pay.max : null;
  if (min === null && max === null) return null;
  const u = PERIOD_SHORT[pay.period] ?? '';
  // Both ends in one form (JL-tracker-22, JL-onboarding-25), never "$141,773/yr - $162K/yr": a yearly figure is always
  // in thousands to one decimal ("$141.8K/yr - $162K/yr", never cents), and payExactText keeps the exact figures (JL-feed-20).
  const f = (v: number) => `${money(v, pay.currency, pay.period === 'year', pay.period === 'year')}${u}`;
  if (min !== null && max !== null) return min === max ? f(min) : `${f(min)} - ${f(max)}`;
  if (min !== null) return `From ${f(min)}`;
  return `Up to ${f(max!)}`;
}

/** The exact yearly figures when payText rounded them ("Exactly $141,773 - $162,000 a year"); null otherwise. */
export function payExactText(pay: Pay | null | undefined): string | null {
  if (!pay || pay.period !== 'year') return null;
  const ok = (v: number | null) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
  const min = ok(pay.min), max = ok(pay.max);
  if ([min, max].every((v) => v === null || v % 100 === 0)) return null;
  const f = (v: number) => money(v, pay.currency, false);
  const range = min !== null && max !== null ? (min === max ? f(min) : `${f(min)} - ${f(max)}`) : min !== null ? `from ${f(min)}` : `up to ${f(max!)}`;
  return `Exactly ${range} a year`;
}

/** The yearly figure for hourly or monthly pay, marked as converted. null for yearly pay or no pay. */
export function payConvertedText(pay: Pay | null | undefined): string | null {
  if (!pay || pay.period === 'year') return null;
  const lo = typeof pay.annualMin === 'number' && Number.isFinite(pay.annualMin) && pay.annualMin > 0 ? pay.annualMin : null;
  const hi = typeof pay.annualMax === 'number' && Number.isFinite(pay.annualMax) && pay.annualMax > 0 ? pay.annualMax : null;
  if (lo === null && hi === null) return null;
  const f = (v: number) => money(v, pay.currency);
  const range = lo !== null && hi !== null
    ? (lo === hi ? f(lo) : `${f(lo)} - ${f(hi)}`)
    : lo !== null ? `from ${f(lo)}` : `up to ${f(hi!)}`;
  return `About ${range} a year if full-time (converted from pay ${PERIOD_WORD[pay.period]})`;
}

export function payNotes(pay: Pay | null | undefined): string[] {
  if (!pay) return [];
  const out: string[] = [];
  if (pay.ranges > 1) out.push(`The posting lists ${pay.ranges} pay ranges (for example by city or level).`);
  out.push(pay.source === 'board_field' ? "From the employer's pay field." : 'Read from the posting text.');
  return out;
}

const TYPE_LABELS: Record<EmploymentType, string> = { full_time: 'Full-time', part_time: 'Part-time', contract: 'Contract', internship: 'Internship', temporary: 'Temporary', other: 'Other type' };
const MODEL_LABELS: Record<WorkModel, string> = { onsite: 'Onsite', hybrid: 'Hybrid', remote: 'Remote' };

export function typeText(t: EmploymentType | null | undefined): string | null {
  return t ? TYPE_LABELS[t] ?? null : null;
}

export function workModelText(job: Pick<JobSummary, 'workModel' | 'remoteScope'>): string | null {
  if (!job.workModel) return null;
  const base = MODEL_LABELS[job.workModel] ?? null;
  if (job.workModel === 'remote' && job.remoteScope?.text) return job.remoteScope.text;
  return base;
}

export function levelsText(levels: ExperienceLevel[] | undefined): string | null {
  if (!levels || !levels.length) return null;
  const labels = levels.map((l) => EXPERIENCE_LEVEL_LABELS[l]).filter(Boolean);
  if (!labels.length) return null;
  if (labels.length === 1) return labels[0]!;
  // "Entry, Mid, Senior Level"
  const short = labels.map((l) => l.replace(/ Level$/, ''));
  return `${short.join(', ')}${labels.every((l) => l.endsWith(' Level')) ? ' Level' : ''}`;
}

export function yearsText(y: Job['yearsRequired'] | undefined): string | null {
  if (!y) return null;
  const { min, max } = y;
  if (min !== null && max !== null) return min === max ? `${min} years exp` : `${min}-${max} years exp`;
  if (min !== null) return min === 0 ? 'No minimum years' : `${min}+ years exp`;
  if (max !== null) return `Up to ${max} years exp`;
  return null;
}

/** The first place plus "+N more", and every place for a tooltip. */
export function placesText(places: Place[] | undefined): { first: string; more: number; all: string[] } | null {
  if (!places || !places.length) return null;
  const all = places.map((p) => p.text).filter((t) => t && t.trim());
  if (!all.length) return null;
  return { first: all[0]!, more: all.length - 1, all };
}

const MINUTE = 60_000, HOUR = 3_600_000, DAY = 86_400_000;

/** "3 hours ago", "2 days ago", "3 weeks ago"; an absolute date past 60 days or for a time in the future. */
export function ago(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = now - t;
  if (d < 0) return dateText(iso);
  if (d < MINUTE) return 'Just now';
  if (d < HOUR) { const m = Math.floor(d / MINUTE); return `${m} ${m === 1 ? 'minute' : 'minutes'} ago`; }
  if (d < DAY) { const h = Math.floor(d / HOUR); return `${h} ${h === 1 ? 'hour' : 'hours'} ago`; }
  if (d < 14 * DAY) { const n = Math.floor(d / DAY); return `${n} ${n === 1 ? 'day' : 'days'} ago`; }
  if (d < 60 * DAY) { const w = Math.floor(d / (7 * DAY)); return `${w} weeks ago`; }
  return dateText(iso);
}

/** Whole seconds until `iso` (0 once it passed), for a countdown that reads right from its first frame. */
export function secondsLeft(iso: string, now = Date.now()): number {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, Math.round((t - now) / 1000)) : 0;
}

/** "Sep 20, 2026" in the person's time zone. */
export function dateText(iso: string | null | undefined): string | null {
  if (!iso) return null;
  // a date without a time ("2026-09-24") is a calendar day, not a moment: no time-zone shift
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return calendarDate(iso);
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** "Sep 20, 2026, 3:04 PM CDT" in the person's time zone. */
export function dateTimeText(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
}

/** A calendar date "2026-09-25" shown as "Sep 25, 2026" without any time-zone shift. */
export function calendarDate(d: string | null | undefined): string | null {
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, day!)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

export function yearMonthText(ym: string | null | undefined): string | null {
  if (!ym) return null;
  const m = /^(\d{4})(?:-(\d{2}))?$/.exec(ym);
  if (!m) return null;
  if (!m[2]) return m[1]!;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function statusLabel(s: keyof typeof TRACKER_STATUS_LABELS | null | undefined): string | null {
  return s ? TRACKER_STATUS_LABELS[s] : null;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
}

/**
 * The sponsorship chip, worded the same on the card, the list's match reasons and the detail (JL-feed-22). A posting
 * that requires US citizenship or a clearance says so: that is stricter than "no visa sponsorship".
 */
export function sponsorChip(tag: 'likely_by_history' | 'post_says_yes' | 'post_says_no' | null, note?: string | null): { text: string; tip: string } | null {
  if (tag === 'likely_by_history') return { text: 'H-1B sponsor likely', tip: 'Based on past H-1B filings in US Department of Labor data. Past filings do not promise sponsorship for this role.' };
  if (tag === 'post_says_yes') return { text: 'Posting offers visa sponsorship', tip: 'The posting itself says it offers visa sponsorship.' };
  if (tag === 'post_says_no' && note && /citizenship/i.test(note)) return { text: 'US citizens only', tip: 'The posting itself says US citizenship is required. That is stricter than no visa sponsorship.' };
  if (tag === 'post_says_no' && note && /clearance/i.test(note)) return { text: 'Security clearance required', tip: 'The posting itself says a security clearance is required, so it cannot sponsor a visa.' };
  if (tag === 'post_says_no') return { text: NO_SPONSORSHIP, tip: 'The posting itself says it cannot sponsor a visa. This comes from the posting, not from missing data.' };
  return null;
}

/** The one wording of "the posting says it does not sponsor" (card, match reasons, detail). */
export const NO_SPONSORSHIP = 'Posting says no visa sponsorship';

/** True when search words have a letter or a digit (the search ignores text without any, JL-feed-18). */
export function searchable(q: string): boolean { return /[\p{L}\p{N}]/u.test(q); }

/** Search words as the results line quotes them: at most 80 characters (JL-feed-17). */
export function clipWords(q: string): string { const c = [...q]; return c.length <= 80 ? q : `${c.slice(0, 79).join('')}…`; }

/** Initials for a monogram tile: "Harbor Health, Inc." -> "HH". */
export function initials(name: string): string {
  const words = name.replace(/,?\s+(inc|llc|ltd|corp)\.?$/i, '').split(/[\s&-]+/).filter((w) => /^[\p{L}\p{N}]/u.test(w));
  const s = words.slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
  return s || '?';
}

/** A stable soft colour per company (no logo service is ever asked). */
export function monoColor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  const hues = [150, 190, 210, 260, 30, 45, 330, 110];
  return `hsl(${hues[h % hues.length]}, 70%, 88%)`;
}

/** Plain-text posting -> blocks (headings, paragraphs, bullet lists). Text only, never markup. */
export type Block = { kind: 'h'; text: string } | { kind: 'p'; text: string } | { kind: 'ul'; items: string[] };

export function textBlocks(text: string): Block[] {
  const out: Block[] = [];
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  let para: string[] = [];
  let list: string[] | null = null;
  const flushPara = () => { if (para.length) { out.push({ kind: 'p', text: para.join(' ') }); para = []; } };
  const flushList = () => { if (list && list.length) out.push({ kind: 'ul', items: list }); list = null; };
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { flushPara(); flushList(); continue; }
    const bullet = /^([-*•·]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) { flushPara(); (list ??= []).push(bullet[2]!); continue; }
    flushList();
    const isHeading = line.length <= 60 && !/[.!?,;]$/.test(line) && /^[A-Z]/.test(line) && line.split(/\s+/).length <= 7 && para.length === 0;
    if (isHeading) { out.push({ kind: 'h', text: line.replace(/:$/, '') }); continue; }
    para.push(line);
  }
  flushPara();
  flushList();
  return out;
}

/** What a card or the detail shows for a fact the posting does not state (JL-feed-10: unknown is said, not left out). */
export const NOT_STATED = {
  place: 'Place not stated', type: 'Job type not stated', pay: 'Pay not stated', workModel: 'Work model not stated',
  level: 'Level not stated', years: 'Years not stated',
} as const;

/** The host of the placeholder link of a job pasted without a link (server NO_LINK_HOST): it never loads. */
export const NO_LINK_HOST = 'jobleft.invalid';

/** A job's link to open or copy, or null when it has none (JL-feed-16: never the placeholder address). */
export function jobLink(u: string | null | undefined): string | null {
  const s = safeUrl(u);
  if (!s) return null;
  try { return new URL(s).hostname.toLowerCase() === NO_LINK_HOST ? null : s; } catch { return null; }
}

/** Keeps a URL only when it is an absolute http(s) link. */
export function safeUrl(u: string | null | undefined): string | null {
  return u && /^https?:\/\//i.test(u) ? u : null;
}

export function hostOf(u: string): string {
  try { return new URL(u).host; } catch { return u; }
}

/**
 * The fit index row of Settings > Data and backup in plain words (JL-settings-2): never the raw state code, and
 * numbers with thousands separators.
 */
export function fitIndexText(f: { state: 'ready' | 'indexing' | 'model_missing' | 'downloading' | 'failed'; model: string | null; modelBytes: number | null; indexed: number; waiting: number }): string {
  const n = (x: number) => x.toLocaleString('en-US');
  switch (f.state) {
    case 'ready': return `Ready${f.model ? ` (${f.model})` : ''}: ${n(f.indexed)} jobs indexed${f.waiting ? `, ${n(f.waiting)} waiting` : ''}.`;
    case 'indexing': return `Indexing: ${n(f.indexed)} of ${n(f.indexed + f.waiting)} jobs done.`;
    case 'downloading': return `Downloading the matching model${f.modelBytes ? ` (${(f.modelBytes / 1_048_576).toFixed(0)} MB)` : ''}. ${n(f.waiting)} jobs wait for it.`;
    case 'failed': return `Indexing stopped with an error: ${n(f.indexed)} jobs indexed, ${n(f.waiting)} waiting. jobleft ranks jobs with its own rules meanwhile.`;
    default: return `Not in use: the matching model is not installed, so jobleft ranks the ${n(f.waiting)} open jobs with its own rules. Nothing to do.`;
  }
}

/** What a screen reader says for a change's "keep" box: which change, in words, one name per change (JL-resume-13). */
export function changeName(c: { field: string; before: string; after: string }): string {
  const cut = (t: string) => { const x = t.replace(/\s+/g, ' ').trim(); return `"${x.length > 60 ? `${x.slice(0, 59)}…` : x}"`; };
  if (c.field === 'skills.order') return 'Keep the new order of your skills';
  if (c.field === 'skills.add') return `Keep: add ${c.after} to your skills`;
  if (c.field === 'skills.rename') return `Keep: write ${c.before} as ${c.after}`;
  if (c.field === 'bullets.order') return `Keep the new order of the bullets that start with ${cut(c.before.split('\n')[0] ?? '')}`;
  if (c.field === 'summary') return 'Keep the change to your summary';
  if (c.field === 'item') return `Keep your profile's facts for ${cut(c.before)}`;
  if (c.field.startsWith('bullets[')) return `Keep the change to the bullet ${cut(c.before)}`;
  return `Keep the change to ${cut(c.after)}`;
}

/**
 * Where keys are kept on this system: the macOS Keychain on a Mac, an encrypted file in the data folder elsewhere
 * (Windows). One sentence part for every screen, so no Windows screen names the macOS Keychain.
 */
export function secureStoreText(userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent): string {
  return /Mac|iPhone|iPad/.test(userAgent) ? 'the macOS Keychain' : 'an encrypted file in the data folder';
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * A month the person typed, as YYYY-MM: "2023-05", "202305", "2023/5", "05/2023", "5-2023", "May 2023", "may, 2023".
 * '' gives null (no date); text that is not a month gives undefined. Blind test r2: in the Mac app the month box is a
 * text box, and "2023-05", "202305" and "May 2023" all left it empty.
 */
export function parseMonthText(text: string): string | null | undefined {
  const t = text.trim().toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ');
  if (!t) return null;
  if (/^\d{4}$/.test(t)) { const y = Number(t); return y >= 1900 && y <= 2100 ? t : undefined; } // a year alone, as a school's dates often are
  const ok = (y: number, m: number) => (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 ? `${y}-${String(m).padStart(2, '0')}` : undefined);
  let x = /^(\d{4})\s*[-/ ]?\s*(\d{1,2})$/.exec(t);
  if (x) return ok(Number(x[1]), Number(x[2]));
  x = /^(\d{1,2})\s*[-/ ]\s*(\d{4})$/.exec(t);
  if (x) return ok(Number(x[2]), Number(x[1]));
  x = /^([a-z]+)\s*(?:-|\/)?\s*(\d{4})$/.exec(t);
  if (x) { const m = MONTHS.indexOf(x[1]!.slice(0, 3)); return m >= 0 && (x[1]!.length === 3 || 'january february march april may june july august september october november december sept'.split(' ').includes(x[1]!)) ? ok(Number(x[2]), m + 1) : undefined; }
  return undefined;
}
