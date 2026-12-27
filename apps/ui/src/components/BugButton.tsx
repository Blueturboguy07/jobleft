// The "Report a Bug" button (publik-report.js in public/, set up by publik-report-start.js).

import { useEffect, useRef } from 'react';

/** Names of screens and of setup steps only: never an id, a title or a search. */
const seen: string[] = [];
export function seePage(name: string): void {
  if (seen[seen.length - 1] !== name) seen.push(name);
  globalThis.PublikReport?.mount({ target: null, pages: seen.slice(-8) });
}

export function BugButton() {
  const place = useRef<HTMLSpanElement>(null);
  useEffect(() => globalThis.PublikReport?.mount({ target: place.current }), []);
  return <span ref={place} className="jl-bug" />;
}
