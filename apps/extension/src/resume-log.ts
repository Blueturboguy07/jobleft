// The "Get resume" side panel: the live state and log of each resume run on this computer.
// A side panel stays open across tabs (a popup can't). It asks the native host "com.gift.get_resume" every 2 s.

interface Run {
  id: string; url: string; started: string; state: 'running' | 'done' | 'failed' | 'stopped';
  name: string; pdf: string | null; error: string | null; log: string;
}

const HOST = 'com.gift.get_resume';
const list = document.getElementById('runs') as HTMLDivElement;
const status = document.getElementById('status') as HTMLDivElement;
const open = new Set<string>();      // runs whose log is expanded
const pinnedBottom = new Map<string, boolean>();  // follow the end of the log unless the reader scrolled up
let firstLoad = true;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Array<Node | string | null>): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else e.setAttribute(k, v);
  }
  for (const k of kids) if (k !== null) e.append(typeof k === 'string' ? document.createTextNode(k) : k);
  return e;
}

function ask<T>(msg: object): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendNativeMessage(HOST, msg, (res: T) => {
      const err = chrome.runtime.lastError?.message;
      if (err) reject(new Error(err)); else resolve(res);
    });
  });
}

const WORDS: Record<Run['state'], string> = { running: 'working…', done: 'ready', failed: 'failed', stopped: 'stopped' };

function card(r: Run): HTMLElement {
  if (firstLoad && r.state === 'running') open.add(r.id);
  const badge = h('span', { class: `badge ${r.state}` }, WORDS[r.state]);
  const title = h('div', { class: 'title' }, r.name);
  const meta = h('div', { class: 'small muted' }, `${r.started.slice(11, 16)} · `, h('a', { href: r.url, target: '_blank', title: r.url }, new URL(r.url).hostname));
  const actions = h('div', { class: 'actions' });
  if (r.state === 'running') {
    const stop = h('button', {}, 'Stop');
    stop.addEventListener('click', async () => { stop.setAttribute('disabled', 'true'); await ask({ stop: r.id }); void refresh(); });
    actions.append(stop);
  }
  if (r.pdf) {
    const show = h('button', { class: 'primary' }, 'Show in Finder');
    show.addEventListener('click', () => void ask({ reveal: r.id }));
    actions.append(show);
  }
  const toggle = h('button', { class: 'link' }, open.has(r.id) ? 'Hide log' : 'Show log');
  toggle.addEventListener('click', () => { if (open.has(r.id)) open.delete(r.id); else open.add(r.id); void refresh(); });
  actions.append(toggle);
  const box = h('div', { class: `run ${r.state}` }, h('div', { class: 'row' }, title, badge), meta);
  if (r.error) box.append(h('div', { class: 'small err' }, r.error));
  box.append(actions);
  if (open.has(r.id)) {
    const pre = h('pre', { class: 'log' }, r.log || '(nothing yet)');
    pre.addEventListener('scroll', () => pinnedBottom.set(r.id, pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 8));
    box.append(pre);
  }
  return box;
}

async function refresh(): Promise<void> {
  let runs: Run[];
  try {
    const res = await ask<{ ok: boolean; runs: Run[] }>({ status: true });
    runs = res.runs ?? [];
    status.textContent = runs.some((r) => r.state === 'running') ? 'Updating every 2 seconds.' : '';
    status.className = 'small muted';
  } catch (e) {
    status.textContent = `The resume helper isn't reachable: ${(e as Error).message}`;
    status.className = 'small err';
    return;
  }
  // Keep each open log where the reader left it (or at the end, while it's following).
  const scroll = new Map<string, number>();
  list.querySelectorAll<HTMLElement>('.run').forEach((el, i) => {
    const pre = el.querySelector('pre');
    const id = runs[i]?.id;
    if (pre && id) scroll.set(id, pre.scrollTop);
  });
  list.replaceChildren(...(runs.length ? runs.map(card) : [h('p', { class: 'muted' }, 'No resumes yet. Press "Get resume" in the jobleft popup on a job page.')]));
  list.querySelectorAll<HTMLElement>('.run').forEach((el, i) => {
    const pre = el.querySelector('pre');
    const id = runs[i]?.id;
    if (!pre || !id) return;
    pre.scrollTop = pinnedBottom.get(id) === false ? (scroll.get(id) ?? 0) : pre.scrollHeight;
  });
  firstLoad = false;
}

document.getElementById('close')!.addEventListener('click', () => window.close());
document.getElementById('clear')!.addEventListener('click', async () => { await ask({ clear: true }); void refresh(); });
void refresh();
setInterval(() => void refresh(), 2000);
