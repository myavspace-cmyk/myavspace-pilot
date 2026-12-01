export default function Flash({ msg, err }: { msg?: string; err?: string }) {
  return <>
    {err && <p className="flash err" role="alert">{err}</p>}
    {msg && <p className="flash ok" role="status">{msg}</p>}
  </>;
}
