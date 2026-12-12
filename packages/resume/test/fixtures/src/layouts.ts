// Made-up people for the layout fixtures (blind test round r2, Dec 2026). No real person's data.
// One source of truth for the files make-layout-fixtures.ts writes and for the expected profiles in
// test/import-layouts.test.ts. The people are not software engineers on purpose: the reader must not depend on tech
// words. Dates use full and short month names, en dashes and "Present".

export interface LayoutJob {
  title: string; company: string; location: string; start: string; end: string;
  startYm: string; endYm: string | null; current: boolean; bullets: string[];
}
export interface LayoutPerson {
  name: string; email: string; phone: string; city: string; region: string; summary: string;
  jobs: LayoutJob[];
  education: { school: string; degree: string; major: string; start: string; end: string; startYm: string; endYm: string; extra: string | null };
  skills: string[];
}

/** Two columns: a sidebar (contact, skills, education) beside the main part; dates under each job title. */
export const PRIYA: LayoutPerson = {
  name: 'Priya Natarajan',
  email: 'priya.natarajan@example.com',
  phone: '(206) 555-0182',
  city: 'Seattle', region: 'WA',
  summary: 'Operations coordinator with 5 years of experience in logistics and customer support. I keep schedules, vendors and reports in order so that teams can ship on time.',
  jobs: [
    {
      title: 'Operations Coordinator', company: 'Harbor Freight Partners', location: 'Seattle, WA', start: 'March 2022', end: 'Present',
      startYm: '2022-03', endYm: null, current: true,
      bullets: [
        'Planned weekly delivery routes for 14 drivers and cut late deliveries by 22 percent in the first year.',
        'Ran the vendor onboarding checklist for 30 new suppliers and kept every contract file complete.',
        'Built a shared dashboard in Excel that the managers use in each Monday meeting.',
      ],
    },
    {
      title: 'Customer Support Specialist', company: 'Evergreen Home Goods', location: 'Tacoma, WA', start: 'June 2019', end: 'February 2022',
      startYm: '2019-06', endYm: '2022-02', current: false,
      bullets: [
        'Answered 50 to 70 calls and emails each day with a 96 percent satisfaction score.',
        'Wrote 20 help articles that cut repeat questions about returns by a third.',
      ],
    },
    {
      title: 'Shift Lead', company: 'Pike Street Coffee', location: 'Seattle, WA', start: 'August 2017', end: 'May 2019',
      startYm: '2017-08', endYm: '2019-05', current: false,
      bullets: ['Opened the store five days a week and trained 8 new baristas.'],
    },
  ],
  education: { school: 'University of Washington', degree: 'Bachelor of Arts', major: 'Communication', start: '2013', end: '2017', startYm: '2013', endYm: '2017', extra: null },
  skills: ['Scheduling', 'Vendor management', 'Excel', 'Zendesk', 'Customer service', 'Inventory control'],
};

/** One column, title and employer on the left, dates flush right on the same line; a serif font, "•" bullets. */
export const MARCUS: LayoutPerson = {
  name: 'Marcus Bell',
  email: 'marcus.bell.rn@example.com',
  phone: '(615) 555-0133',
  city: 'Nashville', region: 'TN',
  summary: 'Registered nurse with 6 years of experience on medical-surgical and cardiac units. Calm under pressure and clear with patients and families.',
  jobs: [
    {
      title: 'Registered Nurse', company: 'Cumberland Valley Medical Center', location: 'Nashville, TN', start: 'Jan 2021', end: 'Present',
      startYm: '2021-01', endYm: null, current: true,
      bullets: [
        'Cared for 5 to 6 patients each shift on a 32-bed cardiac step-down unit.',
        'Precepted 7 new graduate nurses through a 12-week orientation program and wrote the unit checklist they used.',
        'Led the unit fall-prevention project, which cut patient falls by 30 percent in one year.',
      ],
    },
    {
      title: 'Staff Nurse', company: 'Riverbend Community Hospital', location: 'Murfreesboro, TN', start: 'Jul 2018', end: 'Dec 2020',
      startYm: '2018-07', endYm: '2020-12', current: false,
      bullets: [
        'Worked rotating shifts on a 28-bed medical-surgical unit.',
        'Taught discharge plans to patients and families in English and Spanish.',
      ],
    },
    {
      title: 'Certified Nursing Assistant', company: 'Oak Hill Senior Living', location: 'Franklin, TN', start: 'Sep 2016', end: 'Jun 2018',
      startYm: '2016-09', endYm: '2018-06', current: false,
      bullets: ['Helped 12 residents each shift with daily care and recorded vital signs.'],
    },
  ],
  education: { school: 'Belmont University', degree: 'Bachelor of Science', major: 'Nursing', start: 'Aug 2014', end: 'May 2018', startYm: '2014-08', endYm: '2018-05', extra: null },
  skills: ['Patient care', 'Telemetry', 'BLS', 'ACLS', 'Epic', 'Spanish (conversational)'],
};

/** One column; each job is a title line, an employer line, then a date line under it; one older job has no bullets. */
export const ELENA: LayoutPerson = {
  name: 'Elena Ortiz',
  email: 'elena.ortiz.design@example.com',
  phone: '(480) 555-0164',
  city: 'Phoenix', region: 'AZ',
  summary: 'Instructional designer and former teacher. I turn subject experts into clear online courses that people finish.',
  jobs: [
    {
      title: 'Instructional Designer', company: 'Saguaro Learning Group', location: 'Phoenix, AZ', start: 'Apr 2023', end: 'Present',
      startYm: '2023-04', endYm: null, current: true,
      bullets: [
        'Designed 9 online courses for sales and support teams, with a 91 percent completion rate.',
        'Wrote video scripts and quizzes with subject experts in short, weekly review rounds.',
      ],
    },
    {
      title: 'Middle School Science Teacher', company: 'Desert View Middle School', location: 'Tempe, AZ', start: 'Aug 2017', end: 'Mar 2023',
      startYm: '2017-08', endYm: '2023-03', current: false,
      bullets: [
        'Taught science to 130 students each year in grades 7 and 8.',
        'Moved the school science labs to an online format in 2020 and trained 11 teachers to use it.',
      ],
    },
    {
      title: 'Camp Counselor', company: 'Mesa Parks and Recreation', location: 'Mesa, AZ', start: 'Jun 2015', end: 'Aug 2016',
      startYm: '2015-06', endYm: '2016-08', current: false,
      bullets: [],
    },
  ],
  education: { school: 'Arizona State University', degree: 'Bachelor of Science', major: 'Biology', start: 'Aug 2012', end: 'May 2016', startYm: '2012-08', endYm: '2016-05', extra: 'Minor: Education' },
  skills: ['Articulate Storyline', 'Instructional design', 'Video scripts', 'Canvas', 'Google Workspace', 'Public speaking'],
};

/**
 * A text file printed to PDF by macOS (cupsfilter, a fixed-pitch font), as the blind test's resume was made: long
 * lines wrap at the page edge, between words here ("January" / "2020 - Present").
 */
export const DANA: LayoutPerson = {
  name: 'DANA K. WHITFIELD',
  email: 'dana.whitfield@example.com',
  phone: '(312) 555-0119',
  city: 'Chicago', region: 'IL',
  summary: 'Account manager with 4 years of experience in software sales support and renewals.',
  jobs: [
    {
      title: 'Account Manager', company: 'Lakeshore Analytics', location: 'Chicago, IL', start: 'January 2022', end: 'Present',
      startYm: '2022-01', endYm: null, current: true,
      bullets: [
        'Managed 45 small business accounts worth $1.2 million in yearly revenue and renewed 92 percent of them.',
        'Ran quarterly reviews with each customer and logged every call in Salesforce.',
      ],
    },
    {
      title: 'Sales Development Representative', company: 'Prairie Software Inc.', location: 'Evanston, IL', start: 'September 2020', end: 'December 2021',
      startYm: '2020-09', endYm: '2021-12', current: false,
      bullets: ['Booked 15 to 20 first meetings each month for 3 account executives.'],
    },
  ],
  education: { school: 'DePaul University', degree: 'Bachelor of Science', major: 'Marketing', start: '2016', end: '2020', startYm: '2016', endYm: '2020', extra: null },
  skills: ['Salesforce', 'HubSpot', 'Account management', 'Renewals', 'Excel'],
};
