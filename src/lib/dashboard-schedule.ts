// Calendar dates are platform dates (YYYY-MM-DD), independent of the server time zone.
export type DashboardShow = {
  id: string; name: string; venue: string | null; city: string | null;
  start_date: string; end_date: string; status: string;
  plannerName: string | null; productionName: string | null; laborNames: string[];
};

export type DashboardView = "year" | "month" | "week" | "agenda";
const views: DashboardView[] = ["year", "month", "week", "agenda"];
const monthPattern = /^(19\d{2}|20\d{2}|2100)-(0[1-9]|1[0-2])$/;
const datePattern = /^(19\d{2}|20\d{2}|2100)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function dateAt(year: number, month: number, day: number) {
  return new Date(Date.UTC(year, month, day, 12));
}
function isoDate(d: Date) { return d.toISOString().slice(0, 10); }
export function validDashboardDate(value: string | undefined): value is string {
  if (!value || !datePattern.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  return isoDate(dateAt(y, m - 1, d)) === value;
}
export function dashboardView(value: string | undefined): DashboardView {
  return views.includes(value as DashboardView) ? value as DashboardView : "month";
}
export function dashboardMonth(value: string | undefined, today: string) {
  return value && monthPattern.test(value) ? value : today.slice(0, 7);
}
export function dashboardDate(value: string | undefined, month: string | undefined, today: string) {
  return validDashboardDate(value) ? value : month && monthPattern.test(month) ? month + "-01" : today;
}
export function shiftDashboardMonth(month: string, offset: number): string | null {
  if (!monthPattern.test(month)) return null;
  const [y, m] = month.split("-").map(Number);
  const next = isoDate(dateAt(y, m - 1 + offset, 1)).slice(0, 7);
  return monthPattern.test(next) ? next : null;
}
export function shiftDashboardDate(date: string, days: number): string | null {
  if (!validDashboardDate(date)) return null;
  const [y, m, d] = date.split("-").map(Number);
  const next = isoDate(dateAt(y, m - 1, d + days));
  return validDashboardDate(next) ? next : null;
}
export function dashboardMonthGrid(month: string): string[] {
  if (!monthPattern.test(month)) return [];
  const [y, m] = month.split("-").map(Number);
  const first = dateAt(y, m - 1, 1);
  return Array.from({ length: 42 }, (_, i) => isoDate(dateAt(y, m - 1, 1 - first.getUTCDay() + i)));
}
export function dashboardWeek(date: string): string[] {
  if (!validDashboardDate(date)) return [];
  const [y, m, d] = date.split("-").map(Number);
  const start = d - dateAt(y, m - 1, d).getUTCDay();
  return Array.from({ length: 7 }, (_, i) => isoDate(dateAt(y, m - 1, start + i)));
}
export function activeDashboardShow(show: DashboardShow) {
  return !["cancelled", "canceled"].includes(show.status.toLowerCase());
}
export function dashboardShowsOnDate(shows: DashboardShow[], date: string) {
  return shows.filter((s) => activeDashboardShow(s) && s.start_date <= date && s.end_date >= date)
    .sort((a, b) => a.name.localeCompare(b.name));
}
export function dashboardShowsInRange(shows: DashboardShow[], start: string, end: string) {
  return shows.filter((s) => activeDashboardShow(s) && s.start_date <= end && s.end_date >= start)
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.name.localeCompare(b.name));
}
export function upcomingDashboardShows(shows: DashboardShow[], today: string) {
  return shows.filter((s) => activeDashboardShow(s) && s.end_date >= today)
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || a.name.localeCompare(b.name));
}
