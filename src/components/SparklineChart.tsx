import React, { useId } from 'react';
import type { RatingPoint } from '../types/chess';

interface SparklineChartProps {
  points: RatingPoint[];
  height?: number;
  detailed?: boolean;
  showSecondaryLine?: boolean;
}

export const SparklineChart: React.FC<SparklineChartProps> = ({
  points,
  height = 56,
  detailed = false,
  showSecondaryLine = false,
}) => {
  const gradientId = useId();
  const safePoints =
    points.length >= 2
      ? points
      : [
          points[0] ?? { step: 0, rating: 650, accuracy: 68, label: 'Start' },
          {
            step: 1,
            rating: points[0]?.rating ?? 650,
            secondaryRating: points[0]?.secondaryRating,
            accuracy: points[0]?.accuracy ?? 68,
            label: 'Now',
          },
        ];

  const width = detailed ? 760 : 280;
  const padX = detailed ? 44 : 4;
  const padY = detailed ? 22 : 6;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const allValues = safePoints.flatMap((p) =>
    showSecondaryLine && typeof p.secondaryRating === 'number'
      ? [p.rating, p.secondaryRating]
      : [p.rating]
  );
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = Math.max(40, rawMax - rawMin);
  const minVal = Math.floor((rawMin - span * 0.15) / 10) * 10;
  const maxVal = Math.ceil((rawMax + span * 0.15) / 10) * 10;
  const range = Math.max(10, maxVal - minVal);

  const mapY = (val: number) => padY + innerH - ((val - minVal) / range) * innerH;

  const coords = safePoints.map((pt, idx) => {
    const x = padX + (idx / Math.max(1, safePoints.length - 1)) * innerW;
    const y = mapY(pt.rating);
    const y2 =
      showSecondaryLine && typeof pt.secondaryRating === 'number'
        ? mapY(pt.secondaryRating)
        : undefined;
    return { x, y, y2, pt };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');

  const secondaryPath = showSecondaryLine
    ? coords
        .filter((c) => typeof c.y2 === 'number')
        .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y2!.toFixed(1)}`)
        .join(' ')
    : '';

  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(
    padY + innerH
  ).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padY + innerH).toFixed(1)} Z`;

  const last = coords[coords.length - 1];
  const midVal = Math.round((minVal + maxVal) / 2);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="w-full overflow-visible"
      style={{ height: `${height}px` }}
      role="img"
      aria-label="Real-time challenge rating progression curve"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#F59E0B" stopOpacity="0.0" />
        </linearGradient>
      </defs>

      {detailed && (
        <g className="font-mono text-[11px] fill-[#94A3B8]">
          {[
            { val: maxVal, y: padY },
            { val: midVal, y: padY + innerH / 2 },
            { val: minVal, y: padY + innerH },
          ].map((tick) => (
            <g key={tick.val}>
              <line
                x1={padX}
                y1={tick.y}
                x2={width - padX}
                y2={tick.y}
                stroke="rgba(148,163,184,0.12)"
                strokeDasharray="3 4"
              />
              <text x={padX - 8} y={tick.y + 4} textAnchor="end">
                {tick.val}
              </text>
            </g>
          ))}
        </g>
      )}

      <path d={areaPath} fill={`url(#${gradientId})`} />

      {secondaryPath && (
        <path
          d={secondaryPath}
          fill="none"
          stroke="#10B981"
          strokeWidth={1.7}
          strokeDasharray="4 4"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.82}
        />
      )}

      <path
        d={linePath}
        fill="none"
        stroke="#F59E0B"
        strokeWidth={detailed ? 2.4 : 2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {detailed &&
        coords.length <= 25 &&
        coords.map((c, idx) => (
          <circle
            key={`${c.pt.label}-${idx}`}
            cx={c.x}
            cy={c.y}
            r={idx === coords.length - 1 ? 4.5 : 2.6}
            fill={idx === coords.length - 1 ? '#F8FAFC' : '#F59E0B'}
            stroke="#F59E0B"
            strokeWidth={idx === coords.length - 1 ? 2 : 1}
          />
        ))}

      {(!detailed || coords.length > 25) && (
        <circle
          cx={last.x}
          cy={last.y}
          r={detailed ? 4.5 : 3.2}
          fill="#F8FAFC"
          stroke="#F59E0B"
          strokeWidth={2}
        />
      )}

      {detailed && (
        <g className="font-mono text-[11px] fill-[#94A3B8]">
          <text x={padX} y={height - 3} textAnchor="start">
            {safePoints[0].label}
          </text>
          <text x={width - padX} y={height - 3} textAnchor="end">
            {safePoints[safePoints.length - 1].label}
          </text>
        </g>
      )}
    </svg>
  );
};
