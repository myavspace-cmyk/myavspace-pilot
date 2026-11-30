export default function Flash({ msg, err }: { msg?: string; err?: string }) {
  return <>
    {err && <p className="alert" role="alert">{err}</p>}
    {msg && <p className="ok" role="status">{msg}</p>}
  </>;
}
