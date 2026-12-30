import { type ComponentProps, type MouseEvent, type PointerEvent, type RefCallback, useId } from 'react';
import { BAR_GAP, type Bar, barsOf, scaleOf } from './scale.js';
import { dayName } from './number-words.js';

// In pixels.
const HEIGHT = 140;
// Half a line of the top number, and room for a stack's gap.
const ABOVE = 8;
const BELOW = 24;
const WIDEST_BAR = 24;
const DIGIT = 7;

interface PlotProps {
  box: RefCallback<HTMLDivElement>;
  // Of the box. 0: not known yet.
  width: number;
  bars: Bar[];
  // Whose numbers are said, as a place in `bars`.
  open: number | null;
  slider: ComponentProps<'input'>;
  // The mouse is over one, or over none any more.
  onPoint: (index: number | null) => void;
  // A click or a tap.
  onPick: (index: number) => void;
}

// The bars, for the mouse and the finger. A slider lies over them for the
// arrow keys and a screen reader; each of its steps is one bar. The pointer
// goes through it: it would jump to where its thumb fits, not to the bar.
export function Plot({ box, width, bars, open, slider, onPoint, onPick }: PlotProps) {
  const stripes = useId();
  const { top, ticks } = scaleOf(Math.max(...bars.map(({ sent, failed }) => sent + failed)));
  const left = Math.max(...ticks.map((tick) => tick.length)) * DIGIT + 8;
  const step = Math.max(0, width - left) / bars.length;
  const wide = Math.min(WIDEST_BAR, step - BAR_GAP);
  const base = ABOVE + HEIGHT;
  const middle = Math.floor((bars.length - 1) / 2);

  const under = (event: MouseEvent<SVGSVGElement>): number | null => {
    const index = Math.floor((event.clientX - event.currentTarget.getBoundingClientRect().left - left) / step);
    return index < 0 ? null : Math.min(bars.length - 1, index);
  };
  const point = (event: PointerEvent<SVGSVGElement>) => event.pointerType === 'mouse' && onPoint(under(event));
  const pick = (event: MouseEvent<SVGSVGElement>) => {
    const index = under(event);
    if (index !== null) onPick(index);
  };

  return (
    <div className="plot" ref={box}>
      {width > 0 && (
        <>
          <svg
            width={width}
            height={base + BELOW}
            aria-hidden="true"
            onPointerMove={point}
            onPointerLeave={() => onPoint(null)}
            onClick={pick}
          >
            <Stripes id={stripes} />
            {ticks.map((tick, index) => {
              const y = base - (index / 2) * HEIGHT;
              return (
                <g key={tick}>
                  <path className="grid" d={`M${left} ${y}H${width}`} />
                  <text x={left - 8} y={y + 4} textAnchor="end">
                    {tick}
                  </text>
                </g>
              );
            })}
            {open !== null && <rect className="open" x={left + open * step} y={ABOVE} width={step} height={HEIGHT} />}
            {bars.map((bar, index) => {
              const x = left + index * step + (step - wide) / 2;
              const high = barsOf(bar, top, HEIGHT);
              return (
                <g key={bar.to} className="bar">
                  <path className="sent" d={barPath(x, base, wide, high.sent, !high.failed)} />
                  <path
                    className="striped"
                    fill={`url(#${stripes})`}
                    d={barPath(x, base - high.sent - high.gap, wide, high.failed, true)}
                  />
                </g>
              );
            })}
            <text x={left} y={base + 18}>
              {dayName(bars[0]!.from)}
            </text>
            <text x={left + (middle + 0.5) * step} y={base + 18} textAnchor="middle">
              {dayName(bars[middle]!.from)}
            </text>
            <text x={width} y={base + 18} textAnchor="end">
              {dayName(bars.at(-1)!.to)}
            </text>
          </svg>
          <input
            {...slider}
            type="range"
            min={0}
            step={1}
            style={{ left, width: `calc(100% - ${left}px)`, top: ABOVE, height: HEIGHT }}
          />
        </>
      )}
    </div>
  );
}

// From `base` up, round only at its end.
function barPath(x: number, base: number, width: number, height: number, isEnd: boolean): string | undefined {
  if (!height) return undefined;
  const round = isEnd ? Math.min(4, width / 2, height) : 0;
  const up = height - round;
  return `M${x} ${base}v${-up}q0 ${-round} ${round} ${-round}h${width - 2 * round}q${round} 0 ${round} ${round}v${up}z`;
}

// Failed ones are striped, so that not only the color tells them apart.
function Stripes({ id }: { id: string }) {
  return (
    <defs>
      <pattern id={id} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect className="failed" width="4" height="4" />
        <rect className="stripe" width="1" height="4" />
      </pattern>
    </defs>
  );
}

// The same colors beside a word.
export function Swatch({ kind }: { kind: 'sent' | 'failed' }) {
  const stripes = useId();
  return (
    <svg className="swatch" width="12" height="12" aria-hidden="true">
      {kind === 'failed' && <Stripes id={stripes} />}
      <rect
        width="12"
        height="12"
        rx="3"
        {...(kind === 'failed' ? { fill: `url(#${stripes})` } : { className: 'sent' })}
      />
    </svg>
  );
}
