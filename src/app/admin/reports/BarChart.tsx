import { bucketLabel, fmtN } from "@/lib/reports";

// One-series bar chart drawn as SVG on the server. One color (no legend needed), recessive grid, the total and peak written out,
// a tooltip on every bar (title), and the numbers as a table underneath for screen readers and copying.
export default function BarChart({ title, values, buckets, grain, unit }: { title: string; values: number[]; buckets: string[]; grain: string; unit?: string }) {
  const W = 560, H = 190, padL = 50, padB = 30, padT = 12;
  const max = Math.max(...values, 0);
  const top = max <= 4 ? 4 : Math.ceil(max / 4) * 4;
  const n = values.length || 1;
  const slot = (W - padL) / n;
  const bw = Math.max(2, Math.min(28, slot - 2));
  const y = (v: number) => padT + (H - padT - padB) * (1 - v / top);
  const sum = values.reduce((a, b) => a + b, 0);
  const every = Math.ceil(n / 7);
  return (
    <figure className="rpt-card" data-testid="rpt-chart">
      <figcaption><span>{title}</span><b>{fmtN(sum, unit)}</b></figcaption>
      {sum === 0 ? <div className="rpt-empty">None in this period</div> : <>
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${title}: ${fmtN(sum, unit)} in total, highest ${fmtN(max, unit)} in one ${grain}`}>
          {[0, 0.5, 1].map((p) => <g key={p}><line x1={padL} x2={W} y1={y(top * p)} y2={y(top * p)} className="rpt-grid" />
            <text x={padL - 6} y={y(top * p) + 4} className="rpt-ax" textAnchor="end">{fmtN(top * p)}</text></g>)}
          {values.map((v, i) => {
            const x = padL + i * slot + (slot - bw) / 2; const h = Math.max(0, y(0) - y(v));
            return <g key={i} className="rpt-bar"><rect x={padL + i * slot} y={padT} width={slot} height={H - padT - padB} className="rpt-hit" />
              {v > 0 && <path d={`M${x},${y(0)} v${-Math.max(h - 3, 0)} q0,-3 3,-3 h${bw - 6} q3,0 3,3 v${Math.max(h - 3, 0)} z`} className="rpt-fill" />}
              <title>{`${grain === "week" ? "Week of " : ""}${bucketLabel(buckets[i], grain)}: ${fmtN(v, unit)}`}</title></g>;
          })}
          {buckets.map((b, i) => i % every === 0 ? <text key={b} x={padL + i * slot + slot / 2} y={H - 4} className="rpt-ax" textAnchor="middle">{bucketLabel(b, grain)}</text> : null)}
        </svg>
        <details className="rpt-table"><summary className="small">Show numbers</summary>
          <table className="sc-table small"><thead><tr><th>{grain === "week" ? "Week of" : "Month"}</th><th>{title}</th></tr></thead>
            <tbody>{values.map((v, i) => <tr key={i}><td>{bucketLabel(buckets[i], grain)}</td><td>{fmtN(v, unit)}</td></tr>)}</tbody></table></details>
      </>}
    </figure>
  );
}
