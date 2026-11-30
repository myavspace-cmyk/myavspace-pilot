import Link from "next/link";
export default function NotFound() {
  return <main className="auth"><div className="card auth-card"><h1>Not found</h1><p className="muted">This page doesn&apos;t exist or isn&apos;t shared with you.</p><Link href="/">Back to shows</Link></div></main>;
}
