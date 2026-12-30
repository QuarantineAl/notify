import { type RefCallback, useCallback, useEffect, useId, useRef, useState } from 'react';
import type { Channel, DashboardView } from '../../../service/src/admin/admin.contract.js';
import { CHANNEL_NAMES, number } from '../words.js';
import { dayRange, waitingFor } from './number-words.js';
import { Plot, Swatch } from './plot.js';
import { type Bar, inWeeks, isTooNarrow } from './scale.js';

type Day = DashboardView['charts'][number]['days'][number];

interface ChartProps {
  channel: Channel;
  // Oldest first.
  days: Day[];
  // What became of those that did not fail.
  done: string;
  // Pushes that are neither: Expo has not answered yet.
  waiting: number;
}

// Bars for each day, or for each week where days would be too narrow, the
// failed ones on top. The line above says the numbers of all of them, or of
// the one under the mouse, the one that was tapped or the one of the arrow keys.
export function Chart({ channel, days, done, waiting }: ChartProps) {
  const id = useId();
  const name = CHANNEL_NAMES[channel];
  const card = useRef<HTMLElement>(null);
  const [width, box] = useWidth();
  const isByWeek = width > 0 && isTooNarrow(width, days.length);
  const single = days.map(({ day, sent, failed }): Bar => ({ from: day, to: day, sent, failed }));
  const bars = isByWeek ? inWeeks(single) : single;

  // Days, not places: turning a phone can make weeks of them. The slider and
  // the finger share one, so the arrow keys go on from where was tapped.
  const [at, setAt] = useState(days.at(-1)!.day);
  const [isPicked, setIsPicked] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [pointed, setPointed] = useState<number | null>(null);
  const place = bars.findIndex(({ to }) => at <= to);
  const open = pointed ?? (isPicked || isFocused ? place : null);
  const pick = (index: number) => {
    setIsPicked(!(isPicked && index === place));
    setAt(bars[index]!.to);
  };
  useEffect(() => {
    if (!isPicked) return;
    // A finger that scrolls lifts nothing: the browser cancels it before.
    const leave = ({ target }: Event) => {
      if (!card.current?.contains(target as Node)) setIsPicked(false);
    };
    document.addEventListener('pointerup', leave);
    return () => document.removeEventListener('pointerup', leave);
  }, [isPicked]);

  const sum = (what: 'sent' | 'failed') => days.reduce((total, one) => total + one[what], 0);
  const all: Bar = { from: days[0]!.day, to: days.at(-1)!.day, sent: sum('sent'), failed: sum('failed') };
  const isEmpty = !all.sent && !all.failed;
  const shown = open === null ? all : bars[open]!;

  return (
    <section className="panel pad chart" aria-labelledby={id} ref={card}>
      <div className="head">
        <h2 id={id}>{name}</h2>
        <span className={open === null ? 'days' : 'days open'}>
          {dayRange(shown.from, shown.to)}
          {open === null && isByWeek && ', by week'}
        </span>
      </div>
      {isEmpty ? (
        <p className="mute">{waiting ? waitingFor(waiting) : `No ${channel} was sent in these ${days.length} days.`}</p>
      ) : (
        <>
          <p className="legend">
            <span>
              <Swatch kind="sent" /> <b>{number(shown.sent)}</b> {done}
            </span>
            <span>
              <Swatch kind="failed" /> <b>{number(shown.failed)}</b> failed
            </span>
          </p>
          <Plot
            box={box}
            width={width}
            bars={bars}
            open={open}
            slider={{
              'aria-label': `${name}, ${isByWeek ? 'week by week' : 'day by day'}`,
              'aria-valuetext': sayBar(bars[place]!, done),
              max: bars.length - 1,
              value: place,
              onChange: (event) => {
                setAt(bars[Number(event.target.value)]!.to);
                setPointed(null);
              },
              onFocus: () => setIsFocused(true),
              onBlur: () => setIsFocused(false),
            }}
            onPoint={setPointed}
            onPick={pick}
          />
          <DayTable name={name} days={days} done={done} />
          {waiting > 0 && <p className="small">{waitingFor(waiting, 'more ')}</p>}
        </>
      )}
    </section>
  );
}

const sayBar = ({ from, to, sent, failed }: Bar, done: string): string =>
  `${dayRange(from, to)}: ${number(sent)} ${done}, ${number(failed)} failed`;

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
              <th scope="row">{dayRange(day, day)}</th>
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
// The box can come later than the card: with the first numbers.
function useWidth(): [width: number, box: RefCallback<HTMLDivElement>] {
  const [width, setWidth] = useState(0);
  const box = useCallback((element: HTMLDivElement) => {
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [width, box];
}
