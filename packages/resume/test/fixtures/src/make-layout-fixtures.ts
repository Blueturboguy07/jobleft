// Builds the layout fixtures of the blind test round r2 (Dec 2026) into test/fixtures/:
//   layout-two-column.pdf   (headless Chrome: a sidebar beside the main part; dates under each job title)
//   layout-dates-right.pdf  (headless Chrome: a serif font, dates flush right on the employer line, "•" bullets)
//   layout-dates-under.pdf  (headless Chrome: title, employer, then a date line under them; a job with no bullets)
//   layout-text-print.pdf   (macOS cupsfilter: a plain-text resume printed to PDF in a fixed-pitch font, as the blind
//                            test's "Jordan Reyes Resume.pdf" was made; long lines wrap at the page edge)
// The people are in layouts.ts. Run on a Mac: node test/fixtures/src/make-layout-fixtures.ts
// Chrome runs headless (no window) with a throwaway profile, a mock keychain and background networking off; the pages
// load no network resource. cupsfilter is the command-line print filter; it opens no window.

import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DANA, ELENA, MARCUS, PRIYA, type LayoutPerson } from './layouts.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..');
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const page = (title: string, css: string, body: string) => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${body}</body></html>`;

function twoColumn(p: LayoutPerson): string {
  const e = p.education;
  const side = `<h2>Contact</h2><p>${esc(p.email)}</p><p>${esc(p.phone)}</p><p>${esc(p.city)}, ${esc(p.region)}</p>
<h2>Skills</h2>${p.skills.map((s) => `<p>${esc(s)}</p>`).join('')}
<h2>Education</h2><p><b>${esc(e.school)}</b></p><p>${esc(e.degree)} in ${esc(e.major)}</p><p>${esc(e.start)} – ${esc(e.end)}</p>`;
  const jobs = p.jobs.map((j) => `<div class="job"><p class="t">${esc(j.title)}</p><p>${esc(j.company)} · ${esc(j.location)}</p><p class="d">${esc(j.start)} – ${esc(j.end)}</p><ul>${j.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></div>`).join('');
  const main = `<h1>${esc(p.name)}</h1><h2>Summary</h2><p>${esc(p.summary)}</p><h2>Experience</h2>${jobs}`;
  const css = `@page{size:letter;margin:0.5in} body{font-family:Helvetica,Arial,sans-serif;font-size:10pt;margin:0;color:#1d1d1d}
.grid{display:grid;grid-template-columns:2.05in 1fr;gap:0.35in} .side{background:#f1f3f5;padding:8pt 10pt;min-height:9.5in}
h1{font-size:22pt;margin:0 0 6pt} h2{font-size:10.5pt;text-transform:uppercase;letter-spacing:1px;color:#2b5d8a;margin:12pt 0 4pt}
p{margin:0 0 2pt} .t{font-weight:bold;font-size:11pt;margin-top:6pt} .d{color:#666;font-size:9pt} ul{margin:3pt 0 6pt 14pt;padding:0} li{margin:0 0 2pt}`;
  return page(p.name, css, `<div class="grid"><div class="side">${side}</div><div>${main}</div></div>`);
}

function datesRight(p: LayoutPerson): string {
  const e = p.education;
  const row = (left: string, right: string) => `<div class="row"><span>${left}</span><span>${esc(right)}</span></div>`;
  const jobs = p.jobs.map((j) => `${row(`<b>${esc(j.company)}</b>, ${esc(j.location)}`, `${j.start} – ${j.end}`)}<p class="i">${esc(j.title)}</p><ul>${j.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>`).join('');
  const css = `@page{size:letter;margin:0.7in} body{font-family:Georgia,'Times New Roman',serif;font-size:10.5pt;margin:0;color:#111}
h1{font-size:20pt;text-align:center;margin:0;letter-spacing:2px} .c{text-align:center;margin:2pt 0 8pt}
h2{font-size:11pt;text-transform:uppercase;border-bottom:1px solid #000;margin:10pt 0 4pt;letter-spacing:1px}
.row{display:flex;justify-content:space-between} p{margin:0 0 2pt} .i{font-style:italic} ul{margin:2pt 0 6pt 18pt;padding:0;list-style:disc}`;
  const body = `<h1>${esc(p.name)}</h1><p class="c">${esc(p.city)}, ${esc(p.region)} • ${esc(p.email)} • ${esc(p.phone)}</p>
<h2>Profile</h2><p>${esc(p.summary)}</p><h2>Professional Experience</h2>${jobs}
<h2>Education</h2>${row(`<b>${esc(e.school)}</b>`, `${e.start} – ${e.end}`)}<p>${esc(e.degree)} in ${esc(e.major)}</p>
<h2>Skills</h2><p>Clinical: ${p.skills.slice(0, 4).map(esc).join(', ')}</p><p>Systems and languages: ${p.skills.slice(4).map(esc).join(', ')}</p>`;
  return page(p.name, css, body);
}

function datesUnder(p: LayoutPerson): string {
  const e = p.education;
  const jobs = p.jobs.map((j) => `<p class="t">${esc(j.title)}</p><p>${esc(j.company)} | ${esc(j.location)}</p><p>${esc(j.start)} – ${esc(j.end)}</p>${j.bullets.length ? `<ul>${j.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}`).join('');
  const css = `@page{size:letter;margin:0.75in} body{font-family:Arial,Helvetica,sans-serif;font-size:10.5pt;margin:0;color:#222}
h1{font-size:24pt;margin:0} .c{margin:2pt 0 10pt;color:#444} h2{font-size:12pt;margin:12pt 0 4pt;color:#7a2e8a}
p{margin:0 0 1pt} .t{font-weight:bold;margin-top:7pt} ul{margin:3pt 0 4pt 16pt;padding:0}`;
  const body = `<h1>${esc(p.name)}</h1><p class="c">${esc(p.email)} · ${esc(p.phone)} · ${esc(p.city)}, ${esc(p.region)}</p>
<h2>Summary</h2><p>${esc(p.summary)}</p><h2>Experience</h2>${jobs}
<h2>Education</h2><p class="t">${esc(e.school)}</p><p>${esc(e.degree)} in ${esc(e.major)}</p><p>${esc(e.start)} – ${esc(e.end)}</p>${e.extra ? `<p>${esc(e.extra)}</p>` : ''}
<h2>Skills</h2><p>${p.skills.map(esc).join(', ')}</p>`;
  return page(p.name, css, body);
}

function textResume(p: LayoutPerson): string {
  const e = p.education;
  const pad = (left: string, right: string) => `${left}${' '.repeat(Math.max(4, 72 - left.length))}${right}`;
  return [
    p.name, `${p.city}, ${p.region} | ${p.email} | ${p.phone}`, '', 'SUMMARY', p.summary, '', 'EXPERIENCE', '',
    ...p.jobs.flatMap((j) => [pad(`${j.title}, ${j.company}, ${j.location}`, `${j.start} - ${j.end}`), ...j.bullets.map((b) => `- ${b}`), '']),
    'EDUCATION', pad(`${e.degree} in ${e.major}, ${e.school}`, `${e.start} - ${e.end}`), '', 'SKILLS', p.skills.join(', '), '',
  ].join('\n');
}

async function chromePdf(html: string, file: string): Promise<void> {
  const tmp = mkdtempSync('/private/tmp/jl-layout-chrome-');
  try {
    const src = join(tmp, 'page.html');
    writeFileSync(src, html);
    await new Promise<void>((resolve, reject) => {
      const child = spawn(CHROME, [
        '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${join(tmp, 'profile')}`,
        '--use-mock-keychain', '--password-store=basic',
        '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-domain-reliability',
        '--no-pings', '--metrics-recording-only', '--disable-features=Translate,OptimizationHints,MediaRouter',
        '--no-pdf-header-footer', `--print-to-pdf=${join(out, file)}`, `file://${src}`,
      ], { stdio: ['ignore', 'ignore', 'pipe'] });
      let err = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`chrome timed out for ${file}`)); }, 60_000);
      child.stderr.on('data', (d: Buffer) => {
        err += d.toString();
        if (/bytes written to file/.test(err)) { clearTimeout(timer); child.kill('SIGKILL'); }
      });
      child.on('exit', () => { clearTimeout(timer); resolve(); });
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function textPdf(text: string, file: string): void {
  const tmp = mkdtempSync('/private/tmp/jl-layout-text-');
  try {
    const src = join(tmp, 'resume.txt');
    writeFileSync(src, text);
    const pdf = execFileSync('/usr/sbin/cupsfilter', ['-i', 'text/plain', '-m', 'application/pdf', src], { stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 16 * 1024 * 1024 });
    writeFileSync(join(out, file), pdf);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

await chromePdf(twoColumn(PRIYA), 'layout-two-column.pdf');
await chromePdf(datesRight(MARCUS), 'layout-dates-right.pdf');
await chromePdf(datesUnder(ELENA), 'layout-dates-under.pdf');
textPdf(textResume(DANA), 'layout-text-print.pdf');
console.log('wrote layout-two-column.pdf, layout-dates-right.pdf, layout-dates-under.pdf, layout-text-print.pdf');
