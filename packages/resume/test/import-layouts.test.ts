// Blind test round r2 (Dec 2026): the resume reader must read every job of the test resume and of three more layouts
// exactly. "blind-r2-jordan-reyes.pdf" is the file every session uploaded (a text file printed to PDF in Monaco; long
// lines wrap at the page edge inside words: "June 2023 - Prese" / "nt"). Before the fix it read 5 jobs from 3, with
// "- Prese" as a title, "y" as an employer, "(title not read)" entries that took the real bullets, and equal start
// and end months. The layout files come from test/fixtures/src/make-layout-fixtures.ts (people in layouts.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProfileInput } from '@jobleft/contracts';
import { dateWrapJoiner } from '../src/import/dates.ts';
import { importInProcess } from '../src/import/index.ts';
import { nameCase } from '../src/import/parse.ts';
import { DANA, ELENA, MARCUS, PRIYA, type LayoutPerson } from './fixtures/src/layouts.ts';
import { read } from './helpers.ts';

const JORDAN_REYES: LayoutPerson = {
  name: 'Jordan A. Reyes',
  email: 'jordan.reyes.work@example.com',
  phone: '(512) 555-0147',
  city: 'Austin', region: 'Texas',
  summary: 'Customer success specialist with 4 years of experience in software companies. I help new customers set up the product and I reduce the time to first value.',
  jobs: [
    {
      title: 'Customer Onboarding Specialist', company: 'Brightlane Software', location: 'Austin, TX', start: '', end: '', startYm: '2023-06', endYm: null, current: true,
      bullets: [
        'Led the setup of 120 new business accounts each year.',
        'Cut the average setup time from 21 days to 12 days with a new checklist and weekly calls.',
        'Wrote 35 help articles. Support tickets from new customers went down by 18 percent.',
        'Trained 6 new team members.',
      ],
    },
    {
      title: 'Customer Support Associate', company: 'Maple Grid Inc.', location: 'Dallas, TX', start: '', end: '', startYm: '2021-08', endYm: '2023-05', current: false,
      bullets: [
        'Answered 40 to 60 customer chats each day with a 94 percent satisfaction score.',
        'Found the 10 most common problems and worked with engineers to fix 7 of them.',
        'Built a spreadsheet report that the team used each Monday.',
      ],
    },
    {
      title: 'Front Desk Lead', company: 'Lone Star Fitness', location: 'College Station, TX', start: '', end: '', startYm: '2019-05', endYm: '2021-07', current: false,
      bullets: ['Managed the schedule for 9 part-time staff.', 'Signed up 300 new members in two years.'],
    },
  ],
  education: { school: 'Texas A&M University', degree: 'Bachelor of Business Administration', major: 'Management', start: '', end: '', startYm: '2017', endYm: '2021', extra: null },
  skills: ['Customer onboarding', 'Zendesk', 'Salesforce', 'Excel', 'SQL (basic)', 'Spanish (conversational)'],
};

function assertPerson(p: ProfileInput, want: LayoutPerson, label: string): void {
  assert.equal([p.personal.firstName, p.personal.middleName, p.personal.lastName].filter(Boolean).join(' '), nameCase(want.name), `${label}: name`);
  assert.equal(p.personal.email, want.email, `${label}: email`);
  assert.equal(p.personal.phone, want.phone, `${label}: phone`);
  assert.deepEqual([p.personal.city, p.personal.region], [want.city, want.region], `${label}: city`);
  assert.equal(p.summary, want.summary, `${label}: summary`);
  assert.deepEqual(
    p.work.map((w) => [w.title, w.company, w.location, w.startDate, w.endDate, w.current]),
    want.jobs.map((j) => [j.title, j.company, j.location, j.startYm, j.endYm, j.current]),
    `${label}: one entry per real job, each with its own dates`,
  );
  want.jobs.forEach((j, i) => assert.deepEqual(p.work[i]!.bullets, j.bullets, `${label}: bullets of job ${i + 1} stay with job ${i + 1}, whole`));
  const e = p.education[0]!;
  assert.equal(p.education.length, 1, `${label}: schools`);
  assert.deepEqual([e.school, e.degree, e.major, e.startDate, e.endDate], [want.education.school, want.education.degree, want.education.major, want.education.startYm, want.education.endYm], `${label}: education`);
  assert.deepEqual(p.skills.map((s) => s.name), want.skills, `${label}: skills`);
  const all = JSON.stringify(p);
  assert.doesNotMatch(all, /not read\)/, `${label}: no placeholder text`);
}

for (const [file, want, label] of [
  ['blind-r2-jordan-reyes.pdf', JORDAN_REYES, 'blind test resume (fixed-pitch text print, wraps inside words)'],
  ['layout-text-print.pdf', DANA, 'another text print (wraps inside "Septemb" / "er 2020" and "2016 - 2" / "020")'],
  ['layout-two-column.pdf', PRIYA, 'two columns, dates under the title'],
  ['layout-dates-right.pdf', MARCUS, 'dates flush right, serif font'],
  ['layout-dates-under.pdf', ELENA, 'dates under the title, a job with no bullets'],
] as const) {
  test(`import reads every job of the ${label}`, async () => {
    const r = await importInProcess(read(file), file, 'application/pdf');
    assert.equal(r.report.outcome, 'ok', r.report.warnings.join(' | '));
    assert.ok(!r.report.warnings.some((w) => /could not tell|no dates|not read|before any job/.test(w)), r.report.warnings.join(' | '));
    assert.equal(r.report.counts.jobs, want.jobs.length);
    assertPerson(r.proposedProfile, want, label);
    // Every job lasts longer than one month: no start date equals its end date.
    for (const w of r.proposedProfile.work) assert.notEqual(w.startDate, w.endDate, `${label}: ${w.company} start = end`);
  });
}

test('a date range cut by a line break is joined; other line pairs are not', () => {
  assert.equal(dateWrapJoiner('June 2023 - Prese', 'nt'), '');
  assert.equal(dateWrapJoiner('August 2021 - Ma', 'y 2023'), '');
  assert.equal(dateWrapJoiner('May 2019 - July', '2021'), ' ');
  assert.equal(dateWrapJoiner('2016 - 2', '020'), '');
  assert.equal(dateWrapJoiner('Septemb', 'er 2020 - December 2021'), '');
  assert.equal(dateWrapJoiner('January', '2022 - Present'), ' ');
  assert.equal(dateWrapJoiner('Jan 2020', '– Present'), ' ');
  assert.equal(dateWrapJoiner('Jun 2023 – Present', 'Led the team'), null, 'a whole range needs nothing');
  assert.equal(dateWrapJoiner('May 2021', '- 2021 sales grew by 20 percent'), null, 'a bullet that starts with a year is a bullet');
  assert.equal(dateWrapJoiner('Customer Support Associate', 'Maple Grid Inc.'), null);
  assert.equal(dateWrapJoiner('weekly cal', 'ls.'), null, 'not a date: the fixed-pitch rule joins it, not this one');
});

test('a name in capitals becomes a name; a written name stays as written', () => {
  assert.equal(nameCase('JORDAN A. REYES'), 'Jordan A. Reyes');
  assert.equal(nameCase("MARY-KATE O'NEIL"), "Mary-Kate O'Neil");
  assert.equal(nameCase('Jordan McKenzie'), 'Jordan McKenzie');
  assert.equal(nameCase('ANA de la CRUZ'), 'ANA de la CRUZ');
});

test('a job title or employer that cannot be read stays empty, never a placeholder', async () => {
  const text = 'Sam Example\nsam@example.com\n\nExperience\nJan 2020 - Dec 2021\n- Did the work.\n\nEducation\nSample State University, B.A. History, 2015 - 2019\n\nSkills\nExcel\n';
  const r = await importInProcess(new TextEncoder().encode(text), 'x.txt', 'text/plain');
  assert.equal(r.proposedProfile.work.length, 1);
  assert.equal(r.proposedProfile.work[0]!.company, '');
  assert.doesNotMatch(JSON.stringify(r.proposedProfile), /not read\)/);
  assert.ok(r.report.warnings.some((w) => /could not tell/.test(w)), 'the report still says which entry to check');
});

// Blind test r2 (Windows, 0.1.12 pre-release): jobleft's own PDF export of this person read "Customer Support
// Associate — Maple Grid Inc." as a bullet of the job above ("Inc." ends with a period), so the readability check
// listed "(no title)" at "(no employer)" for a resume that has none.
test('jobleft\'s own export: a heading that ends in "Inc." starts a job', async () => {
  const r = await importInProcess(read('blind-r2-jordan-export.pdf'), 'export.pdf', 'application/pdf');
  assert.deepEqual(r.proposedProfile.work.map((w) => [w.title, w.company, w.startDate, w.endDate, w.bullets.length]), [
    ['Customer Onboarding Specialist', 'Brightlane Software', '2023-06', null, 4],
    ['Customer Support Associate', 'Maple Grid Inc.', '2021-08', '2023-05', 3],
    ['Front Desk Lead', 'Lone Star Fitness', '2019-05', '2021-07', 2],
  ]);
  const { atsCheckPdf } = await import('../src/ats.ts');
  const ats = await atsCheckPdf(read('blind-r2-jordan-export.pdf'));
  assert.ok(!ats.findings.some((f) => f.id === 'entries-incomplete'), JSON.stringify(ats.findings));
});
