import Link from "next/link";
export default function NotFound() {
  return <div className="auth"><div className="box"><div className="logo"><i></i>MyAVSpace</div><h2 style={{ marginTop: 8 }}>Not found</h2><p className="mut" style={{ margin: "8px 0 14px" }}>This page doesn&apos;t exist or isn&apos;t shared with you.</p><Link className="btn" href="/">Back to shows</Link></div></div>;
}
