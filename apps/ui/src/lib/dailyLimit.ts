// publik's daily spending limit for this computer, in words (JL-network-19). publik refuses an AI step that would go
// over it even while balance is left; smaller steps may still fit. The words name only amounts publik reported.

import { formatDollars, type PublikWallet } from '@jobleft/contracts';

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function resetText(iso: string, now: number): string {
  const t = Date.parse(iso);
  const day = (x: number) => new Date(x).toDateString();
  const when = day(t) === day(now) ? 'today' : day(t) === day(now + 86_400_000) ? 'tomorrow' : new Date(t).toLocaleDateString('en-US', { weekday: 'long' });
  return `${when} at ${clock(iso)}${/T00:00:00(\.000)?Z$/.test(iso) ? ' (midnight UTC)' : ''}`;
}

/** true while a refusal for the daily limit is still in force (it was today and the limit has not started again). */
export function dailyLimitReached(w: PublikWallet | null | undefined, now: number = Date.now()): boolean {
  const d = w?.daily;
  return !!d?.reachedAt && Date.parse(d.resetsAt) > now;
}

/**
 * Used and left today in the same precision, so the two add up to the limit, and in the precision of the cost after
 * each step ("This step cost $0.111"): blind test r2 saw "Used today: $0.03 ($9.96 left today)" for a $10.00 limit.
 */
function sameScale(used: number, left: number): [string, string] {
  const sub = used % 10_000 !== 0 || left % 10_000 !== 0;
  const f = (m: number) => `$${(Math.round(m / 1_000) / 1_000).toLocaleString('en-US', { minimumFractionDigits: sub ? 3 : 2, maximumFractionDigits: sub ? 3 : 2 })}`;
  return [f(used), f(left)];
}

/** The limit for the balance card: what it is, how much is used and left today, and when it starts again. */
export function dailyLimitText(w: PublikWallet, now: number = Date.now()): { summary: string; reached: string | null } | null {
  const d = w.daily;
  if (!d) return null;
  const again = resetText(d.resetsAt, now);
  const summary = d.capMicros !== null
    ? `publik lets this computer spend up to ${formatDollars(d.capMicros)} a day on AI steps, even when more balance is left.${d.usedMicros !== null ? ` Used today on this computer: ${sameScale(d.usedMicros, Math.max(0, d.capMicros - d.usedMicros)).join(' (')} left today).` : ''} The limit starts again ${again}.`
    : `publik also limits how much this computer can spend on AI steps in one day, even when more balance is left. publik has not told jobleft the amount. The limit starts again ${again}.`;
  const reached = dailyLimitReached(w, now)
    ? `Today at ${clock(d.reachedAt!)} publik refused an AI step because it would go over this limit. Nothing was charged for it. Smaller steps may still run; steps that would go over it can run again ${again}.`
    : null;
  return { summary, reached };
}

/**
 * One plain line for a $0.00 balance (JL-v2-5). The line names no free amount: publik sets that rule, and a sum
 * written here went false when it changed (blind test r2: "$0.05" never arrived). The screen shows the line with the
 * top-up link publik returned
 * (the claim page while unlinked). An unlinked computer is told the balance is read again on its own: the person
 * who just linked it on publikhq.com must not take "$0.00" for "the link did not work". null when there is money.
 */
export function zeroBalanceText(w: PublikWallet): string | null {
  if (w.balanceMicros > 0) return null;
  return w.claimState === 'anonymous'
    ? `Your publik balance is ${formatDollars(0)}, so AI steps cannot run yet. Link this computer to your publik account, or add money at publik. Linked already? jobleft reads the balance again in a moment.`
    : `Your publik balance is ${formatDollars(0)}, so AI steps cannot run until you add money at publik.`;
}
