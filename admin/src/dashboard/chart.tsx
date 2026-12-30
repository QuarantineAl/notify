import { type PointerEvent, type ReactNode, type RefObject, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Channel, DashboardView } from '../../../service/src/admin/admin.contract.js';
import { CHANNEL_NAMES } from '../words.js';
import { dayName, dayRange, number } from './number-words.js';
import { barsOf, scaleOf } from './scale.js';

type Day = DashboardView['charts'][number]['days'][number];

// In pixels.
const HEIGHT = 140;
// Half a line of the top number, and room for a stack's gap.
const ABOVE = 8;
const BELOW = 24;
const WIDEST_BAR = 24;
const DIGIT = 7;

interface ChartProps {
  channel: Channel;
  // Oldest first.
  days: Day[];
  // What became of those that did not fail.
  done: string;
  // Below it.
  children?: ReactNode;
}

// Bars for each day, the failed ones on top. The line above says the numbers
// of all days, or of the day under the pointer, the finger or the arrow keys.
export function Chart({ channel, days, done, children }: ChartProps) {
  const id = useId();
  const name = CHANNEL_NAMES[channel];
  // Where the arrow keys are.
  const [at, setAt] = useState(days.length - 1);
  const [pointed, setPointed] = useState<number | null>(null);
  const [isFocused, setIsFocused] = useState(false);
  const open = pointed ?? (isFocused ? at : null);
  const day = open === null ? undefined : days[open];
  const sum = (what: 'sent' | 'failed') => days.reduce((total, one) => total + one[what], 0);
  const all = { sent: sum('sent'), failed: sum('failed') };
  const isEmpty = !all.sent && !all.failed;
  const { sent, failed } = day ?? all;

  return (
    <section className="panel pad chart" aria-labelledby={id}>
      <div className="head">
        <h2 id={id}>{name}</h2>
        <span className={day ? 'days open' : 'days'}>
          {day ? dayName(day.day) : dayRange(days[0]!.day, days.at(-1)!.day)}
        </span>
      </div>
      {isEmpty ? (
        <p className="mute">
          No {channel} was sent in these {days.length} days.
        </p>
      ) : (
        <>
          <p className="legend">
            <span>
              <Swatch kind="sent" /> <b>{number(sent)}</b> {done}
            </span>
            <span>
              <Swatch kind="failed" /> <b>{number(failed)}</b> failed
            </span>
          </p>
          <Plot
            days={days}
            open={open}
            slider={{
              'aria-label': `${name}, day by day`,
              'aria-valuetext': sayDay(days[at]!, done),
              max: days.length - 1,
              value: at,
              onChange: (event) => {
                setAt(Number(event.target.value));
                setPointed(null);
              },
              onFocus: () => setIsFocused(true),
              onBlur: () => setIsFocused(false),
            }}
            onPoint={setPointed}
          />
          <DayTable name={name} days={days} done={done} />
        </>
      )}
      {children && <p className="small">{children}</p>}
    </section>
  );
}

const sayDay = ({ day, sent, failed }: Day, done: string): string =>
  `${dayName(day)}: ${number(sent)} ${done}, ${number(failed)} failed`;

interface PlotProps {
  days: Day[];
  open: number | null;
  slider: React.ComponentProps<'input'>;
  onPoint: (index: number | null) => void;
}

// A slider lies over the bars: it brings the arrow keys, and a screen reader
// knows how to use it. Each of its steps is one day.
function Plot({ days, open, slider, onPoint }: PlotProps) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const stripes = useId();
  const { top, ticks } = scaleOf(Math.max(...days.map(({ sent, failed }) => sent + failed)));
  const left = Math.max(...ticks.map((tick) => tick.length)) * DIGIT + 8;
  const step = Math.max(0, width - left) / days.length;
  const gap = step > 6 ? 2 : step / 3;
  const bar = Math.min(WIDEST_BAR, step - gap);
  const base = ABOVE + HEIGHT;
  const middle = Math.floor((days.length - 1) / 2);

  // Also for touch: a finger on a slider moves it only by its thumb on an iPhone.
  const point = (event: PointerEvent<HTMLInputElement>) => {
    const index = Math.floor((event.clientX - event.currentTarget.getBoundingClientRect().left) / step);
    onPoint(Math.min(days.length - 1, Math.max(0, index)));
  };

  return (
    <div className="plot" ref={box}>
      {width > 0 && (
        <>
          <svg width={width} height={base + BELOW} aria-hidden="true">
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
            {days.map((day, index) => {
              const x = left + index * step + (step - bar) / 2;
              const high = barsOf(day, top, HEIGHT);
              return (
                <g key={day.day}>
                  <path className="sent" d={barPath(x, base, bar, high.sent, !high.failed)} />
                  <path fill={`url(#${stripes})`} d={barPath(x, base - high.sent - high.gap, bar, high.failed, true)} />
                </g>
              );
            })}
            <text x={left} y={base + 18}>
              {dayName(days[0]!.day)}
            </text>
            <text x={left + (middle + 0.5) * step} y={base + 18} textAnchor="middle">
              {dayName(days[middle]!.day)}
            </text>
            <text x={width} y={base + 18} textAnchor="end">
              {dayName(days.at(-1)!.day)}
            </text>
          </svg>
          <input
            {...slider}
            type="range"
            min={0}
            step={1}
            style={{ left, width: `calc(100% - ${left}px)`, top: ABOVE, height: HEIGHT }}
            onPointerDown={point}
            onPointerMove={point}
            // A finger that is lifted leaves the numbers of its day.
            onPointerLeave={(event) => event.pointerType === 'mouse' && onPoint(null)}
            onPointerCancel={() => onPoint(null)}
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

function Swatch({ kind }: { kind: 'sent' | 'failed' }) {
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

// The same for a screen reader, which can go through it as it likes.
function DayTable({ name, days, done }: { name: string; days: Day[]; done: string }) {
  return (
    <div className="unseen">
      <table>
        <caption>{name} per day</caption>
        <thead>
          <tr>
            <th scope="col">Day</th>
            <th scope="col">{done}</th>
            <th scope="col">failed</th>
          </tr>
        </thead>
        <tbody>
          {days.map(({ day, sent, failed }) => (
            <tr key={day}>
              <th scope="row">{dayName(day)}</th>
              <td>{number(sent)}</td>
              <td>{number(failed)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Real pixels, so that the text is as large in a wide chart as in a narrow one.
function useWidth(box: RefObject<HTMLDivElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = box.current!;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [box]);
  return width;
}
