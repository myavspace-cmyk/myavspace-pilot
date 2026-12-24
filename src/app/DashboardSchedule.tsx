import Link from "next/link";
import { Chip, fmtDate } from "./Shell";
import { dashboardMonth, dashboardMonthGrid, dashboardShowsOnDate, shiftDashboardMonth, upcomingDashboardShows, type DashboardShow } from "@/lib/dashboard-schedule";
import "./dashboard-schedule.css";

const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const monthLabel = (month: string) => new Date(month + "-01T12:00:00Z").toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

export default function DashboardSchedule({ shows, error, today, month, clockFallback }: {
  shows: DashboardShow[]; error: boolean; today: string; month?: string; clockFallback: boolean;
}) {
  const selected = dashboardMonth(month, today);
  const previous = shiftDashboardMonth(selected, -1), next = shiftDashboardMonth(selected, 1);
  const days = dashboardMonthGrid(selected);
  const upcoming = upcomingDashboardShows(shows, today);
  return (
    <div className="ds-dashboard">
      <section id="dashboard-calendar" className="box sec ds-calendar" aria-labelledby="ds-calendar-title">
        <div className="bh ds-heading">
          <div><h2 id="ds-calendar-title">Calendar</h2><p className="small mut">Shows shared with you</p></div>
        </div>
        <div className="ds-month-nav">
          {previous ? <Link href={"/?month=" + previous} aria-label="Previous month">‹</Link> : <span />}
          <strong aria-live="polite">{monthLabel(selected)}</strong>
          {next ? <Link href={"/?month=" + next} aria-label="Next month">›</Link> : <span />}
          {selected !== today.slice(0, 7) && <Link className="ds-today-link" href="/">Today</Link>}
        </div>
        {clockFallback && <p className="small mut" role="status">The platform date is using the default time zone.</p>}
        {error ? <p className="flash err" role="alert">Couldn&apos;t load your shows. Refresh to try again.</p> : (
          <div className="ds-grid-wrap">
            <table className="ds-grid">
              <caption className="ds-sr">{monthLabel(selected)} show calendar</caption>
              <thead><tr>{weekdays.map((day) => <th key={day} scope="col"><abbr title={day}>{day.slice(0, 3)}</abbr></th>)}</tr></thead>
              <tbody>{Array.from({ length: 6 }, (_, week) => (
                <tr key={week}>{days.slice(week * 7, week * 7 + 7).map((date) => {
                  const matches = dashboardShowsOnDate(shows, date);
                  return <td key={date} className={(date.slice(0, 7) !== selected ? "ds-out " : "") + (date === today ? "ds-current" : "")}>
                    <span className="ds-date" aria-current={date === today ? "date" : undefined}>{Number(date.slice(8))}</span>
                    {matches.slice(0, 3).map((show) => <Link className="ds-event" key={show.id} href={"/events/" + show.id} title={show.name}>{show.name}</Link>)}
                    {matches.length > 3 && <details className="ds-overflow"><summary className="ds-more">+{matches.length - 3} more</summary>
                      {matches.slice(3).map((show) => <Link className="ds-event" key={show.id} href={"/events/" + show.id}>{show.name}</Link>)}
                    </details>}
                  </td>;
                })}</tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
      <section id="upcoming-shows" className="sec" aria-labelledby="ds-upcoming-title">
        <div className="bh"><h2 id="ds-upcoming-title">Upcoming shows</h2></div>
        {error ? <p className="flash err" role="alert">Couldn&apos;t load upcoming shows.</p> : upcoming.length === 0 ? <div className="empty">No upcoming shows are shared with you yet.</div> : (
          <div className="ds-cards">{upcoming.map((show) => (
            <Link key={show.id} href={"/events/" + show.id} className="box ds-card" data-testid="dashboard-show">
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
          ))}</div>
        )}
      </section>
    </div>
  );
}
