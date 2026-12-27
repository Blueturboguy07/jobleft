// "Report a Bug": the report that the window built goes to publik as it is, with this computer's publik key when
// there is one. No other imports, so it is tested on its own (test/report.test.ts).

/** Three screenshots of at most 1600 px and the text fit well inside this. */
export const REPORT_BODY_LIMIT = 16 * 1_048_576;

export async function forwardReport(body: Uint8Array, contentType: string, key: string | null, origin: string): Promise<unknown> {
  const headers: Record<string, string> = { 'content-type': contentType, ...(key ? { authorization: `Bearer ${key}` } : {}) };
  try {
    const res = await fetch(`${origin}/api/report`, { method: 'POST', headers, body: body as Uint8Array<ArrayBuffer>, signal: AbortSignal.timeout(60_000) });
    return await res.json();
  } catch {
    // the page shows its own sentence, and the text of the person stays
    return { ok: false };
  }
}
