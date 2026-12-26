// Prints the URL and visible text of the app window (WebView2 remote debugging).
let list = [];
try { list = await (await fetch('http://127.0.0.1:9222/json', { signal: AbortSignal.timeout(4000) })).json(); } catch { console.log(JSON.stringify({ pages: 0, text: '' })); process.exit(0); }
const pages = list.filter((t) => t.type === 'page');
if (!pages.length) { console.log(JSON.stringify({ pages: 0, text: '' })); process.exit(0); }
const ws = new WebSocket(pages[0].webSocketDebuggerUrl);
setTimeout(() => { console.log(JSON.stringify({ pages: pages.length, text: '(no answer)' })); process.exit(0); }, 8000);
ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: 'JSON.stringify([location.origin, document.body.innerText, [...document.querySelectorAll(".jl-banner")].map(e=>e.innerText).join(" ")])', returnByValue: true } }));
ws.onmessage = (m) => {
  const [origin, text, banner] = JSON.parse(JSON.parse(m.data).result.result.value);
  console.log(JSON.stringify({ pages: pages.length, origin, chars: text.length, banner, text: text.replace(/\s+/g, ' ').slice(0, 160) }));
  process.exit(0);
};
