"use client";

/**
 * Hand-rolled SVG bar chart for the admin dashboard — no chart library.
 * Renders bookings-per-day as amber→coral gradient bars with native <title>
 * tooltips (mirrors archive charts.js behavior).
 */

export type DayCount = { day: string; count: number };

export function BarChart({ data }: { data: DayCount[] }) {
  const W = 560;
  const H = 180;
  const padX = 10;
  const padTop = 18;
  const padBottom = 26;

  const max = Math.max(1, ...data.map((d) => d.count));
  const plotW = W - padX * 2;
  const plotH = H - padTop - padBottom;
  const n = data.length || 1;
  const slot = plotW / n;
  const barW = Math.max(6, slot * 0.58);

  const gridlines = [0.25, 0.5, 0.75, 1].map((f) => ({
    y: padTop + plotH * (1 - f),
    label: Math.round(max * f),
  }));

  return (
    <div className="overflow-x-auto">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full min-w-[480px]"
        role="img"
        aria-label="Bookings per day, last 14 days"
        data-testid="chart-bookings"
      >
        <defs>
          <linearGradient id="barGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f2a33c" />
            <stop offset="100%" stopColor="#ff6b4a" />
          </linearGradient>
        </defs>

        {gridlines.map((g) => (
          <g key={g.y}>
            <line
              x1={padX}
              x2={W - padX}
              y1={g.y}
              y2={g.y}
              stroke="#e8dcc8"
              strokeWidth="1"
              strokeDasharray="3 4"
            />
            <text x={W - padX} y={g.y - 3} textAnchor="end" fontSize="9" fill="#a8977f">
              {g.label}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const h = Math.max(2, (d.count / max) * plotH);
          const x = padX + i * slot + (slot - barW) / 2;
          const y = padTop + plotH - h;
          const short = d.day.slice(5).replace("-", "/");
          return (
            <g key={d.day}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={h}
                rx={4}
                fill="url(#barGrad)"
                className="transition-opacity hover:opacity-80"
              >
                <title>{`${d.day}: ${d.count} booking${d.count === 1 ? "" : "s"}`}</title>
              </rect>
              {d.count > 0 && (
                <text x={x + barW / 2} y={y - 4} textAnchor="middle" fontSize="9.5" fontWeight="600" fill="#7a6a58">
                  {d.count}
                </text>
              )}
              <text x={x + barW / 2} y={H - 9} textAnchor="middle" fontSize="9" fill="#a8977f">
                {short}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
