import {
  AXIS_LABEL_GAP,
  type ChartFrame,
  chartLayout,
  type ChartSeries,
  chartSummary,
  latestValueText,
  withAxisLabelRoom,
} from '../lib/ui/line-chart-rules.ts';

interface LineChartProps {
  title: string;
  series: readonly ChartSeries[];
  formatX: (x: number) => string;
  formatY: (y: number) => string;
  minYStep?: number;
}

const BASE_FRAME: ChartFrame = { width: 320, height: 180, left: 44, right: 16, top: 12, bottom: 24 };
const DOT_RADIUS = 3;

export function LineChart({ title, series, formatX, formatY, minYStep }: LineChartProps) {
  const yLabels = chartLayout(series, BASE_FRAME, { minYStep }).yTicks.map((tick) => formatY(tick.value));
  const frame = withAxisLabelRoom(BASE_FRAME, yLabels);
  const layout = chartLayout(series, frame, { minYStep });
  return (
    <figure className="line-chart">
      <svg
        viewBox={`0 0 ${frame.width} ${frame.height}`}
        role="img"
        aria-label={`${title}. ${chartSummary(series, formatY)}`}
      >
        {layout.yTicks.map((tick, index) => (
          <g key={tick.value} className="line-chart-grid">
            <line x1={frame.left} x2={frame.width - frame.right} y1={tick.y} y2={tick.y} />
            <text x={frame.left - AXIS_LABEL_GAP} y={tick.y} textAnchor="end" dominantBaseline="middle">
              {yLabels[index]}
            </text>
          </g>
        ))}
        {layout.xTicks.map((tick, index) => (
          <text
            key={tick.value}
            className="line-chart-axis"
            x={tick.x}
            y={frame.height - 6}
            textAnchor={layout.xTicks.length === 1 ? 'middle' : index === 0 ? 'start' : 'end'}
          >
            {formatX(tick.value)}
          </text>
        ))}
        {layout.series.map((line, index) => (
          <g key={line.name} className={`line-chart-series series-${index}`}>
            <path d={line.path} />
            {line.dots.map((dot, dotIndex) => (
              <circle key={dotIndex} cx={dot.cx} cy={dot.cy} r={DOT_RADIUS} />
            ))}
          </g>
        ))}
      </svg>
      <figcaption>
        <ul className="line-chart-legend">
          {series.map((line, index) => {
            const latest = latestValueText(line, formatY);
            return (
              <li key={line.name}>
                <span className={`line-chart-swatch series-${index}`} aria-hidden="true" />
                {line.name}
                {latest && <strong>{latest}</strong>}
              </li>
            );
          })}
        </ul>
      </figcaption>
    </figure>
  );
}
