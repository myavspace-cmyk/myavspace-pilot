export default function GroupIcon({ title, color, url, size = 40 }: { title: string; color: string; url?: string; size?: number }) {
  return <span className="grp-ico" aria-hidden="true" style={{ background: color, width: size, height: size }}>
    {/* eslint-disable-next-line @next/next/no-img-element -- short-lived private link */}
    {url ? <img src={url} alt="" /> : title.slice(0, 1).toUpperCase()}</span>;
}
