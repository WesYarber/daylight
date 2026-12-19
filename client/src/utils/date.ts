export function toDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseDateStr(str: string): Date {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

export function startOfWeek(date: Date, weekStartsOn = 0): Date {
  const d = new Date(date);
  const diff = (d.getDay() - weekStartsOn + 7) % 7;
  d.setDate(d.getDate() - diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function formatHeaderDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
}

export function formatClock(date: Date, timeFormat: '12h' | '24h' = '12h'): string {
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: timeFormat !== '24h'
  });
}

export function formatTimeShort(hhmm: string, timeFormat: '12h' | '24h' = '12h'): string {
  if (!hhmm) return '';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr || 0);
  if (timeFormat === '24h') {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${h12} ${suffix}` : `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatTimeRange(
  start: string,
  end: string,
  allDay: boolean,
  timeFormat: '12h' | '24h' = '12h'
): string {
  if (allDay || !start) return 'All day';
  if (!end) return formatTimeShort(start, timeFormat);
  if (timeFormat === '24h') return `${start} – ${end}`;

  const [h1, m1] = start.split(':').map(Number);
  const [h2, m2] = end.split(':').map(Number);
  const s1 = h1 >= 12 ? 'PM' : 'AM';
  const s2 = h2 >= 12 ? 'PM' : 'AM';
  const h12_1 = h1 % 12 === 0 ? 12 : h1 % 12;
  const h12_2 = h2 % 12 === 0 ? 12 : h2 % 12;
  const t1 = m1 ? `${h12_1}:${String(m1).padStart(2, '0')}` : `${h12_1}`;
  const t2 = m2 ? `${h12_2}:${String(m2).padStart(2, '0')}` : `${h12_2}`;
  if (s1 === s2) return `${t1} - ${t2} ${s2}`;
  return `${t1} ${s1} - ${t2} ${s2}`;
}

export function timeToMinutes(hhmm: string): number {
  if (!hhmm) return 9 * 60;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + (m || 0);
}
