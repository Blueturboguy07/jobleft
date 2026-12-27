// GET /publik-report: the version and the system for the report page. POST /publik-report: send the report.
// The caller has checked the Host, the Origin and the launch token.

import { execFileSync } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ApiFailure } from '../errors.ts';
import { readCredential } from '../publik.ts';
import { APP_VERSION } from '../version.ts';
import { readBody } from './body.ts';
import { sendError, sendJson } from './respond.ts';
import { REPORT_BODY_LIMIT, forwardReport } from './report-forward.ts';

export const REPORT_PATH = '/publik-report';
const ORIGIN = process.env.PUBLIK_ORIGIN || 'https://publikhq.com'; // PUBLIK_ORIGIN: tests only

/** A Mac's web view does not say the version of macOS; elsewhere the page reads the system itself. */
function macSystem(): string | null {
  if (process.platform !== 'darwin') return null;
  try {
    return `macOS ${execFileSync('/usr/sbin/sysctl', ['-n', 'kern.osproductversion', 'hw.model'], { encoding: 'utf8' }).trim().replace('\n', ', ')}`;
  } catch {
    return null;
  }
}

export async function handleReport(req: IncomingMessage, res: ServerResponse, method: string): Promise<void> {
  if (method === 'GET') { sendJson(req, res, 200, { version: APP_VERSION, os: macSystem() }); return; }
  const type = req.headers['content-type'] ?? '';
  if (method !== 'POST' || !type.startsWith('multipart/form-data')) { sendError(req, res, new ApiFailure('not_found', 'There is nothing here.')); return; }
  let body: Buffer;
  try { body = await readBody(req, REPORT_BODY_LIMIT); } catch (e) {
    sendError(req, res, e instanceof ApiFailure ? e : new ApiFailure('bad_request', 'The report could not be read.'));
    return;
  }
  sendJson(req, res, 200, await forwardReport(body, type, readCredential()?.key ?? null, ORIGIN));
}
