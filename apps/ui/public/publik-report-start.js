// "Report a Bug": the settings of publik-report.js, for the app (index.html) and for the sign-in page.
// The report goes to the local service, which adds this computer's publik key and sends it to publikhq.com/api/report.
// errors: false, because an error text of the system can hold names, employers or parts of a resume.
(() => {
  const found = /(?:^#|&)token=([^&]+)/.exec(location.hash)
  const fromLink = found ? decodeURIComponent(found[1]) : null
  const token = () => fromLink || sessionStorage.getItem('jobleft.token') || ''
  // data-float: a page with no top bar, the button floats at the top right
  const float = document.currentScript.hasAttribute('data-float')
  PublikReport.mount({
    app: 'jobleft', errors: false, signedIn: true, ...(float ? {} : { target: null }),
    colors: { font: "'Inter Variable', Inter, -apple-system, 'Segoe UI', system-ui, sans-serif" },
    send: async report => {
      const answer = await fetch('/publik-report', { method: 'POST', body: PublikReport.form(report), headers: { 'x-jobleft-token': token() }, signal: AbortSignal.timeout(65_000) })
      return answer.json()
    },
  })
  // where the app keeps that the person saw the onboarding step: the port of this window can change at each start,
  // and localStorage with it
  const step = method => fetch('/publik-step', { method, headers: { 'x-jobleft-token': token() } })
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(`publik-step ${r.status}`))))
    .then(j => j.seen === true)
  window.publikStepStore = { get: () => step('GET'), set: () => step('POST') }
  // the version of the app, and the system (a Mac's web view hides both)
  fetch('/publik-report', { headers: { 'x-jobleft-token': token() } })
    .then(r => (r.ok ? r.json() : null))
    .then(i => { if (i) PublikReport.mount({ target: null, version: i.version, ...(i.os && { os: i.os }) }) })
    .catch(() => {})
})()
