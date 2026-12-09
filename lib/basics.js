// Constants and date helpers (dates are local time, stored as YYYY-MM-DD)
// A uni day also means working from home
export const PLACES = { uni: 'Uni', office: 'Work', off: 'Off' };

// Singapore public holidays, from https://www.mom.gov.sg/employment-practices/public-holidays
// "(in lieu)" is the Monday off for a holiday on a Sunday. Add each new year here when MOM publishes it.
export const HOLIDAYS = {
  '2026-01-01': "New Year's Day",
  '2026-02-17': 'Chinese New Year',
  '2026-02-18': 'Chinese New Year',
  '2026-03-21': 'Hari Raya Puasa',
  '2026-04-03': 'Good Friday',
  '2026-05-01': 'Labour Day',
  '2026-05-27': 'Hari Raya Haji',
  '2026-05-31': 'Vesak Day',
  '2026-06-01': 'Vesak Day (in lieu)',
  '2026-08-09': 'National Day',
  '2026-08-10': 'National Day (in lieu)',
  '2026-11-08': 'Deepavali',
  '2026-11-09': 'Deepavali (in lieu)',
  '2026-12-25': 'Christmas Day',
  '2027-01-01': "New Year's Day",
  '2027-02-06': 'Chinese New Year',
  '2027-02-07': 'Chinese New Year',
  '2027-02-08': 'Chinese New Year (in lieu)',
  '2027-03-10': 'Hari Raya Puasa',
  '2027-03-26': 'Good Friday',
  '2027-05-01': 'Labour Day',
  '2027-05-17': 'Hari Raya Haji',
  '2027-05-20': 'Vesak Day',
  '2027-08-09': 'National Day',
  '2027-10-28': 'Deepavali',
  '2027-12-25': 'Christmas Day',
};
export const AREAS = { uni: 'Uni', work: 'Work', personal: 'Personal' };
export const KINDS = { task: 'Task', assignment: 'Assignment', exam: 'Exam', project: 'Project' };
export const EVENT_TYPES = { class: 'Class', meeting: 'Meeting', other: 'Other' };
export const PRIORITIES = { high: 'High', normal: 'Normal', low: 'Low' };
export const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

// ---------- Dates (always local time, stored as YYYY-MM-DD) ----------
export const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
export const today = () => iso(new Date());
export const mondayOf = (s) => addDays(s, -((parse(s).getDay() + 6) % 7));
export const daysUntil = (s) => Math.round((parse(s) - parse(today())) / 86400000);
export const fmt = (s, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  parse(s).toLocaleDateString(undefined, opts);
