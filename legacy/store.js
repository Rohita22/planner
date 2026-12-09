// All saving and loading lives here. To add cloud sync later, change only this file.
const Store = (() => {
  const KEY = 'planner.v1';

  const empty = () => ({
    // Default place for each weekday, 0 = Sunday
    week: ['off', 'uni', 'uni', 'office', 'office', 'office', 'off'],
    dayOverrides: {}, // { 'YYYY-MM-DD': 'uni' | 'office' | 'off' }
    events: [],
    tasks: [],
    notes: [],
    habits: [],
  });

  // Fill in anything missing so old or partial backups still load
  function normalise(raw) {
    const base = empty();
    if (!raw || typeof raw !== 'object') return base;
    for (const key of Object.keys(base)) {
      const value = raw[key];
      if (Array.isArray(base[key])) {
        if (Array.isArray(value)) base[key] = value.filter((v) => v !== null && v !== undefined);
      } else if (value && typeof value === 'object') {
        base[key] = value;
      }
    }
    if (base.week.length !== 7) base.week = empty().week;
    // Earlier versions also had 'remote' (now part of a uni day) and blank (now 'off')
    const place = (p) => ({ uni: 'uni', remote: 'uni', office: 'office' }[p] || 'off');
    base.week = base.week.map(place);
    base.dayOverrides = Object.fromEntries(Object.entries(base.dayOverrides).map(([d, p]) => [d, place(p)]));
    return base;
  }

  function load() {
    const text = localStorage.getItem(KEY);
    if (!text) return empty();
    try {
      return normalise(JSON.parse(text));
    } catch {
      // Keep the unreadable copy so the next save does not destroy it
      localStorage.setItem(KEY + '.corrupt', text);
      return empty();
    }
  }

  function save(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      alert('Could not save. Browser storage may be full or blocked.');
    }
  }

  function parseBackup(text) {
    const raw = JSON.parse(text);
    if (!raw || !Array.isArray(raw.events) || !Array.isArray(raw.tasks)) {
      throw new Error('Not a planner backup');
    }
    return normalise(raw);
  }

  return { KEY, load, save, parseBackup };
})();
