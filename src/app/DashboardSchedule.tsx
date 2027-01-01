import Link from "next/link";
import { Chip, fmtDate } from "./Shell";
import {
  dashboardDate, dashboardMonthGrid, dashboardShowsInRange, dashboardShowsOnDate, dashboardView,
  dashboardWeek, shiftDashboardDate, shiftDashboardMonth, upcomingDashboardShows,
  activeDashboardShow, type DashboardShow, type DashboardView,
} from "@/lib/dashboard-schedule";
import "./dashboard-schedule.css";

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const monthLabel = (month: string) => new Date(month + "-01T12:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const dayLabel = (date: string) => new Date(date + "T12:00:00Z").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });
const calendarHref = (view: DashboardView, date: string) => "/calendar?" + new URLSearchParams({ view, date }).toString() + "#dashboard-calendar";

function ShowCard({ show }: { show: DashboardShow }) {
  return (
    <Link href={"/events/" + show.id} className="box ds-card" data-testid="dashboard-show">
      <div className="row"><h3>{show.name}</h3><span className="ds-status"><Chip s={show.status} /></span></div>
      <p className="ds-dates">{fmtDate(show.start_date)}{show.end_date !== show.start_date ? " – " + fmtDate(show.end_date) : ""}</p>
      <div className="ds-details">
        <span>Location</span><b>{[show.venue, show.city].filter(Boolean).join(", ") || "Not set"}</b>
        <span>Planner</span><b>{show.plannerName || "Not set"}</b>
        <span>Production</span><b>{show.productionName || "Not set"}</b>
        <span>Labor</span><b>{show.laborNames.join(", ") || "Not routed"}</b>
      </div>
      <span className="ds-more">Open show →</span>
    </Link>
  );
}

function ShowLinks({ shows }: { shows: DashboardShow[] }) {
  return <>{shows.map((show) => <Link className="ds-event" key={show.id} href={"/events/" + show.id} title={show.name}>{show.name}</Link>)}</>;
}

export default function DashboardSchedule({ shows, error, today, month, view, date, clockFallback }: {
  shows: DashboardShow[]; error: boolean; today: string; month?: string; view?: string; date?: string; clockFallback: boolean;
}) {
  const selected = dashboardDate(date, month, today);
  const selectedMonth = selected.slice(0, 7);
  const year = Number(selected.slice(0, 4));
  const currentView = dashboardView(view);
  const days = dashboardMonthGrid(selectedMonth);
  const week = dashboardWeek(selected);
  const upcoming = upcomingDashboardShows(shows, today);
  const past = shows.filter((s) => activeDashboardShow(s) && s.end_date < today)
    .sort((a, b) => b.start_date.localeCompare(a.start_date) || a.name.localeCompare(b.name));
  function step(direction: number) {
    if (currentView === "week") return shiftDashboardDate(selected, 7 * direction);
    const next = shiftDashboardMonth(selectedMonth, direction * (currentView === "year" ? 12 : 1));
    return next ? next + "-01" : null;
  }
  const previous = step(-1), next = step(1);
  const label = currentView === "year" ? String(year) : currentView === "month" ? monthLabel(selectedMonth)
    : currentView === "week" ? "Week of " + dayLabel(week[0]) : "Show agenda";

  return (
    <div className="ds-dashboard">
      <section id="dashboard-calendar" className="box sec ds-calendar" aria-labelledby="ds-calendar-title">
        <div className="bh ds-heading">
          <div><h2 id="ds-calendar-title">Calendar</h2><p className="small mut">Shows shared with you</p></div>
          <Link href="/history" className="btn sm" aria-label="History — past shows and notes">History</Link>
        </div>
        <nav className="ds-view-nav" aria-label="Calendar views">
          {([["year", "Year"], ["month", "Month"], ["week", "Week"], ["agenda", "Agenda"]] as [DashboardView, string][]).map(([key, name]) =>
            <Link key={key} href={calendarHref(key, selected)} aria-current={currentView === key ? "page" : undefined} className={currentView === key ? "ds-view-active" : ""}>{name}</Link>)}
        </nav>
        <div className="ds-month-nav">
          <strong aria-live="polite">{label}</strong>
          {currentView !== "agenda" && <>
            {previous && <Link href={calendarHref(currentView, previous)} aria-label="Previous period">‹</Link>}
            <Link className="ds-today-link" href={calendarHref(currentView, today)}>Today</Link>
            {next && <Link href={calendarHref(currentView, next)} aria-label="Next period">›</Link>}
          </>}
        </div>
        {clockFallback && <p className="small mut" role="status">The platform date is using the default time zone.</p>}
        {error ? <p className="flash err" role="alert">Couldn&apos;t load your shows. Refresh to try again.</p> : <>
          {currentView === "year" && <div className="ds-year">
            {Array.from({ length: 12 }, (_, m) => {
              const mon = String(year) + "-" + String(m + 1).padStart(2, "0");
              const grid = dashboardMonthGrid(mon);
              const inMonth = grid.filter((d) => d.startsWith(mon));
              const count = dashboardShowsInRange(shows, inMonth[0], inMonth[inMonth.length - 1]).length;
              return <Link key={mon} className="ds-mini" href={calendarHref("month", mon + "-01")}>
                <span className="ds-mini-heading"><b>{monthLabel(mon).replace(" " + year, "")}</b><span className="small mut">{count} {count === 1 ? "show" : "shows"}</span></span>
                <span className="ds-mini-grid">
                  {weekdays.map((d) => <span key={d} className="ds-mini-weekday">{d.slice(0, 1)}</span>)}
                  {grid.slice(0, Math.ceil((grid.indexOf(inMonth[inMonth.length - 1]) + 1) / 7) * 7).map((d) => {
                    const inRange = d.startsWith(mon);
                    const hasShow = inRange && dashboardShowsOnDate(shows, d).length > 0;
                    return <span key={d} className={"ds-mini-day" + (hasShow ? " ds-has-show" : "") + (d === today ? " ds-mini-today" : "")}>{inRange ? Number(d.slice(8)) : ""}</span>;
                  })}
                </span>
              </Link>;
            })}
          </div>}
          {currentView === "month" && <div className="ds-grid-wrap">
            <table className="ds-grid">
              <caption className="ds-sr">{monthLabel(selectedMonth)} show calendar</caption>
              <thead><tr>{weekdays.map((day) => <th key={day} scope="col"><abbr title={day}>{day.slice(0, 3)}</abbr></th>)}</tr></thead>
              <tbody>{Array.from({ length: 6 }, (_, w) => (
                <tr key={w}>{days.slice(w * 7, w * 7 + 7).map((d) => {
                  const matches = dashboardShowsOnDate(shows, d);
                  return <td key={d} className={(d.slice(0, 7) !== selectedMonth ? "ds-out " : "") + (d === today ? "ds-current" : "")}>
                    <span className="ds-date" aria-current={d === today ? "date" : undefined}>{Number(d.slice(8))}</span>
                    <ShowLinks shows={matches.slice(0, 3)} />
                    {matches.length > 3 && <details className="ds-overflow"><summary className="ds-more">+{matches.length - 3} more</summary><ShowLinks shows={matches.slice(3)} /></details>}
                  </td>;
                })}</tr>
              ))}</tbody>
            </table>
          </div>}
          {currentView === "week" && <div className="ds-week">
            {week.map((d) => {
              const matches = dashboardShowsOnDate(shows, d);
              return <section key={d} className={"ds-week-day" + (d === today ? " ds-current" : "")}>
                <h3>{dayLabel(d)}</h3>
                {matches.length ? <ShowLinks shows={matches} /> : <p className="small mut">No shows</p>}
              </section>;
            })}
          </div>}
          {currentView === "agenda" && <div id="upcoming-shows">
            <h3>Upcoming shows</h3>
            {upcoming.length ? <div className="ds-cards">{upcoming.map((show) => <ShowCard key={show.id} show={show} />)}</div>
              : <div className="empty">No upcoming shows are shared with you yet.</div>}
            {past.length > 0 && <details className="ds-past"><summary>Past shows ({past.length})</summary>
              <div className="ds-cards">{past.map((show) => <ShowCard key={show.id} show={show} />)}</div>
            </details>}
          </div>}
        </>}
      </section>
      {currentView !== "agenda" && <section id="upcoming-shows" className="sec" aria-labelledby="ds-upcoming-title">
        <div className="bh"><h2 id="ds-upcoming-title">Upcoming shows</h2></div>
        {error ? <p className="flash err" role="alert">Couldn&apos;t load upcoming shows.</p> : upcoming.length === 0 ? <div className="empty">No upcoming shows are shared with you yet.</div> : (
          <div className="ds-cards">{upcoming.map((show) => <ShowCard key={show.id} show={show} />)}</div>
        )}
      </section>}
    </div>
  );
}
