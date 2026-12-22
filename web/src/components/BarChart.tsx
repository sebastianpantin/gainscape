import { type ChartBar, barChartLayout, barChartSummary } from '../lib/ui/bar-chart-rules.ts';
import { AXIS_LABEL_GAP, type ChartFrame, withAxisLabelRoom } from '../lib/ui/line-chart-rules.ts';

interface BarChartProps {
  title: string;
  bars: readonly ChartBar[];
  formatValue: (value: number) => string;
  minYStep?: number;
}

const BASE_FRAME: ChartFrame = { width: 320, height: 180, left: 44, right: 16, top: 12, bottom: 24 };

export function BarChart({ title, bars, formatValue, minYStep }: BarChartProps) {
  const yLabels = barChartLayout(bars, BASE_FRAME, { minYStep }).yTicks.map((tick) => formatValue(tick.value));
  const frame = withAxisLabelRoom(BASE_FRAME, yLabels);
  const layout = barChartLayout(bars, frame, { minYStep });
  return (
    <figure className="line-chart">
      <svg
        viewBox={`0 0 ${frame.width} ${frame.height}`}
        role="img"
        aria-label={`${title}. ${barChartSummary(bars, formatValue)}`}
      >
        {layout.yTicks.map((tick, index) => (
          <g key={tick.value} className="line-chart-grid">
            <line x1={frame.left} x2={frame.width - frame.right} y1={tick.y} y2={tick.y} />
            <text x={frame.left - AXIS_LABEL_GAP} y={tick.y} textAnchor="end" dominantBaseline="middle">
              {yLabels[index]}
            </text>
          </g>
        ))}
        {layout.bars.map((bar, index) => (
          <rect key={index} className="bar-chart-bar" x={bar.x} y={bar.y} width={bar.width} height={bar.height} />
        ))}
        {layout.axisLabels.map((axisLabel, index) => (
          <text
            key={index}
            className="line-chart-axis"
            x={axisLabel.x}
            y={frame.height - 6}
            textAnchor={layout.axisLabels.length === 1 ? 'middle' : index === 0 ? 'start' : 'end'}
          >
            {axisLabel.label}
          </text>
        ))}
      </svg>
    </figure>
  );
}
