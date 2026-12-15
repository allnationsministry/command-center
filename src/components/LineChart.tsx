import { motion } from "framer-motion";
import { useId } from "react";

export interface Point {
  x: string; // ISO date
  y: number;
}

export function LineChart({ points, goal, height = 160, unit = "" }: { points: Point[]; goal?: number | null; height?: number; unit?: string }) {
  const gid = useId().replace(/:/g, "");
  const W = 600;
  const H = height;
  const pad = { l: 34, r: 12, t: 12, b: 22 };
  if (points.length < 2)
    return <div className="empty">{points.length ? "Log one more entry to see the trend." : "No entries yet."}</div>;
  const xs = points.map((p) => Date.parse(p.x));
  const ys = points.map((p) => p.y).concat(goal != null ? [goal] : []);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  let [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const padY = Math.max(0.5, (y1 - y0) * 0.15);
  y0 -= padY;
  y1 += padY;
  const sx = (x: number) => pad.l + ((x - x0) / Math.max(1, x1 - x0)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (1 - (y - y0) / Math.max(0.0001, y1 - y0)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? "L" : "M"}${sx(xs[i]).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
  const area = `${d} L${sx(x1)},${H - pad.b} L${sx(x0)},${H - pad.b} Z`;
  const ticks = [y0 + (y1 - y0) * 0.2, y0 + (y1 - y0) * 0.5, y0 + (y1 - y0) * 0.8];
  const fmtDate = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const last = points[points.length - 1];

  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Trend, latest ${last.y}${unit}`}>
      <defs>
        <linearGradient id={`g${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0a84ff" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#0a84ff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} />
          <text className="axis" x={pad.l - 6} y={sy(t) + 3} textAnchor="end">{t.toFixed(t > 100 ? 0 : 1)}</text>
        </g>
      ))}
      {goal != null && (
        <g>
          <line x1={pad.l} x2={W - pad.r} y1={sy(goal)} y2={sy(goal)} stroke="#30d158" strokeDasharray="4 5" strokeOpacity="0.7" />
          <text className="axis" x={W - pad.r} y={sy(goal) - 4} textAnchor="end" style={{ fill: "#30d158" }}>goal {goal}</text>
        </g>
      )}
      <motion.path d={area} fill={`url(#g${gid})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6 }} />
      <motion.path d={d} fill="none" stroke="#0a84ff" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: "easeOut" }} style={{ filter: "drop-shadow(0 0 6px rgba(10,132,255,.6))" }} />
      <circle cx={sx(xs[xs.length - 1])} cy={sy(last.y)} r="4.5" fill="#fff" stroke="#0a84ff" strokeWidth="2.5" />
      <text className="axis" x={pad.l} y={H - 5}>{fmtDate(x0)}</text>
      <text className="axis" x={W - pad.r} y={H - 5} textAnchor="end">{fmtDate(x1)}</text>
    </svg>
  );
}
