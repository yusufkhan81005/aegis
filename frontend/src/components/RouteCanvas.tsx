import { currentLocation, DEMO_ROUTE } from "../lib/signals";
import type { SimState } from "../store/sim";

interface RouteCanvasProps {
  route?: [number, number][] | null;
  sim: SimState;
  className?: string;
}

const W = 340;
const H = 190;
const PAD = 26;

/** Lightweight synthetic route drawing. No maps, tiles, or real location data are used. */
export function RouteCanvas({ route, sim, className }: RouteCanvasProps) {
  const points = route && route.length > 1 ? route : DEMO_ROUTE;
  const current = currentLocation(points, sim);
  const index = Math.min(Math.max(sim.position_index, 0), points.length - 1);
  const onRoute = points[index];

  const all = [...points, [current.lat, current.lng] as [number, number]];
  const lats = all.map((p) => p[0]);
  const lngs = all.map((p) => p[1]);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const padLat = Math.max((maxLat - minLat) * 0.25, 0.0008);
  const padLng = Math.max((maxLng - minLng) * 0.25, 0.0008);
  const latSpan = maxLat - minLat + padLat * 2;
  const lngSpan = maxLng - minLng + padLng * 2;

  const project = (lat: number, lng: number): [number, number] => {
    const x = PAD + ((lng - (minLng - padLng)) / lngSpan) * (W - PAD * 2);
    const y = H - PAD - ((lat - (minLat - padLat)) / latSpan) * (H - PAD * 2);
    return [x, y];
  };

  const pathPoints = points.map(([lat, lng]) => project(lat, lng));
  const pathD = pathPoints.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
  const [cx, cy] = project(current.lat, current.lng);
  const [ox, oy] = project(onRoute[0], onRoute[1]);
  const start = pathPoints[0];
  const end = pathPoints[pathPoints.length - 1];
  const deviated = sim.route_deviation_meters > 0;

  return (
    <div className={className}>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Synthetic journey route with simulated position">
        <defs>
          <pattern id="grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth="1" />
          </pattern>
          <radialGradient id="pulse" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgba(129,140,248,0.55)" />
            <stop offset="100%" stopColor="rgba(129,140,248,0)" />
          </radialGradient>
        </defs>
        <rect x="0" y="0" width={W} height={H} rx="14" fill="#0b1220" />
        <rect x="0" y="0" width={W} height={H} rx="14" fill="url(#grid)" />
        <rect x="0.5" y="0.5" width={W - 1} height={H - 1} rx="14" fill="none" stroke="rgba(148,163,184,0.2)" />

        {/* planned route */}
        <path d={pathD} fill="none" stroke="#475569" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" opacity="0.7" />
        <path d={pathD} fill="none" stroke="#a5b4fc" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="6 6" />

        {/* points along the route */}
        {pathPoints.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i === index ? 4 : 2.5} fill={i === index ? "#c7d2fe" : "#64748b"} />
        ))}
        <text x={Math.min(Math.max(start[0] - 8, 6), W - 46)} y={Math.min(start[1] + 18, H - 8)} fontSize="9" fill="#94a3b8">
          Start
        </text>
        <text x={Math.min(Math.max(end[0] - 10, 6), W - 40)} y={Math.max(end[1] - 10, 14)} fontSize="9" fill="#94a3b8">
          End
        </text>

        {/* deviation line */}
        {deviated && (
          <>
            <line x1={ox} y1={oy} x2={cx} y2={cy} stroke="#fb7185" strokeWidth="2" strokeDasharray="4 4" />
            <rect x="10" y="10" width="92" height="19" rx="6" fill="#450a0a" opacity="0.9" />
            <text x="18" y="23" fontSize="9" fill="#fecdd3">
              {Math.round(sim.route_deviation_meters)} m off route
            </text>
          </>
        )}

        {/* simulated current position */}
        <circle cx={cx} cy={cy} r="22" fill="url(#pulse)" />
        <circle cx={cx} cy={cy} r="6.5" fill={deviated ? "#fb7185" : "#818cf8"} stroke="#e2e8f0" strokeWidth="2" />
      </svg>
      <p className="mt-1.5 text-[11px] text-slate-500">
        Synthetic route drawing only — no map tiles, GPS or real people. Simulated position: {current.lat.toFixed(4)}, {current.lng.toFixed(4)}
      </p>
    </div>
  );
}
