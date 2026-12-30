// GET /publik-step: did this person see the step "Found a bug? Have an idea?". POST /publik-step: they did.
// The caller has checked the Host, the Origin and the launch token.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { ApiFailure } from '../errors.ts';
import type { Kv } from '../services/kv.ts';
import { sendError, sendJson } from './respond.ts';

export const STEP_PATH = '/publik-step';

export function handleStep(req: IncomingMessage, res: ServerResponse, method: string, kv: Kv | null): void {
  if (method !== 'GET' && method !== 'POST') { sendError(req, res, new ApiFailure('not_found', 'There is nothing here.')); return; }
  if (method === 'POST') kv?.set('feedback_step_seen', true);
  // while a restore swaps the data, the step waits for the next start
  sendJson(req, res, 200, { seen: kv ? kv.get<boolean>('feedback_step_seen') === true : true });
}
