import { motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";

export interface Point {
  x: string;
  y: number;
}

/** Health-style line chart: thin line, dots, quiet gridlines. `mini` hides axes. */
export function LineChart({ points, goal, height = 180, mini }: { points: Point[]; goal?: number | null; height?: number; mini?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height;
  const pad = mini ? { l: 4, r: 4, t: 8, b: 8 } : { l: 8, r: 40, t: 12, b: 24 };
  if (points.length < 2) return <div ref={ref} className="empty-row">{points.length ? "Log one more entry to see a trend" : "No entries yet"}</div>;
  const xs = points.map((p) => Date.parse(p.x));
  const ys = points.map((p) => p.y).concat(goal != null ? [goal] : []);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  let [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const padY = Math.max(0.5, (y1 - y0) * 0.12);
  y0 -= padY;
  y1 += padY;
  const sx = (x: number) => pad.l + ((x - x0) / Math.max(1, x1 - x0)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (1 - (y - y0) / Math.max(0.0001, y1 - y0)) * (H - pad.t - pad.b);
  const d = points.map((p, i) => `${i ? "L" : "M"}${sx(xs[i]).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
  const ticks = [y0 + (y1 - y0) * 0.15, y0 + (y1 - y0) * 0.5, y0 + (y1 - y0) * 0.85];
  const fmt = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <div ref={ref}>
    <svg className="chart" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Trend, latest ${points[points.length - 1].y}`}>
      {!mini &&
        ticks.map((t) => (
          <g key={t}>
            <line className="grid-line" x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} />
            <text className="axis" x={W - pad.r + 6} y={sy(t) + 4}>{Math.round(t)}</text>
          </g>
        ))}
      {goal != null && <line x1={pad.l} x2={W - pad.r} y1={sy(goal)} y2={sy(goal)} stroke="var(--green)" strokeWidth="1" strokeDasharray="3 4" />}
      <motion.path d={d} fill="none" stroke="var(--pink)" strokeWidth={mini ? 2 : 2} strokeLinejoin="round" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, ease: "easeOut" }} />
      {!mini && points.map((p, i) => <circle key={i} cx={sx(xs[i])} cy={sy(p.y)} r="3" fill="var(--pink)" />)}
      {mini && <circle cx={sx(xs[xs.length - 1])} cy={sy(points[points.length - 1].y)} r="3.5" fill="var(--pink)" />}
      {!mini && (
        <>
          <text className="axis" x={pad.l} y={H - 4}>{fmt(x0)}</text>
          <text className="axis" x={W - pad.r} y={H - 4} textAnchor="end">{fmt(x1)}</text>
        </>
      )}
    </svg>
    </div>
  );
}
