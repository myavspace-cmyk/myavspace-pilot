import Link from "next/link";

type Props = {
  call: string | null;
  hours: number | undefined;
  rate: string | null;
  location: string | null;
  eventHref: string;
};

// Keep the shift summary usable on narrow screens without changing booking or attendance permissions.
export default function ShiftDetails({ call, hours, rate, location, eventHref }: Props) {
  return (
    <details className="shift-details" data-testid="shift-details">
      <summary>Shift details</summary>
      <dl className="shift-details-facts">
        <div><dt>Call time</dt><dd>{call ?? "Not provided"}</dd></div>
        <div><dt>Scheduled hours</dt><dd>{hours == null ? "Not provided" : `${hours} h`}</dd></div>
        <div><dt>Rate</dt><dd>{rate ?? "Not provided"}</dd></div>
        <div><dt>Location</dt><dd>{location ?? "Not provided"}</dd></div>
      </dl>
      <div className="row shift-details-links">
        {eventHref.startsWith("/events/") && <Link href={eventHref}>View show</Link>}
        {location && <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location)}`} target="_blank" rel="noreferrer">Open in Maps</a>}
      </div>
    </details>
  );
}
