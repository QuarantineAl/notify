import { type ReactNode, type Ref, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { LookupView, PersonLine } from '../../../service/src/admin/admin.contract.js';
import { api } from '../api.js';
import { Button } from '../components/button.js';
import { Icon, type IconName } from '../components/icon.js';
import { List } from '../components/list.js';
import { Notice } from '../components/notice.js';
import { Section } from '../components/section.js';
import type { Choices } from '../filters.js';
import { messageOf } from '../use-answer.js';
import { capital, dayOf, time, when } from '../words.js';
import { type Became, bellText, emailText, pushTexts, turnedOffText } from './person-words.js';

export type Found = Extract<LookupView, { found: 'one' }>;

interface PersonFoundProps {
  titleRef: Ref<HTMLHeadingElement>;
  app: Choices['apps'][number];
  view: Found;
  // Aborted once the next search starts: then nothing of this one counts.
  search: AbortSignal;
  // With older lines, or without the person when they are gone meanwhile.
  onView: (view: LookupView) => void;
}

// What one person was sent, and what is true for them now.
export function PersonFound({ titleRef, app, view, search, onView }: PersonFoundProps) {
  const lines = useRef<HTMLDivElement>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const showOlder = async () => {
    if (!view.next) return;
    setIsLoading(true);
    setProblem(null);
    try {
      // Their id, not what was entered: it is the same search only like that.
      const page = await api.findPerson(app.customerId, app.app, { person: view.id, before: view.next }, search);
      if (search.aborted) return;
      flushSync(() => onView(page.found === 'one' ? { ...page, lines: [...view.lines, ...page.lines] } : page));
      // The button is gone now: go on with the first of the new lines. Each
      // has a list inside it too.
      if (page.found === 'one' && !page.next) {
        lines.current?.querySelectorAll<HTMLElement>('.list > li')[view.lines.length]?.focus();
      }
    } catch (error) {
      if (!search.aborted) setProblem(messageOf(error));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="split person">
      <Section title="This person now">
        <Today app={app.app} view={view} />
      </Section>
      <Section title="Last 30 days" titleRef={titleRef}>
        {!view.lines.length && <p className="panel pad">Nothing was sent to them in the last 30 days.</p>}
        <div ref={lines} className="stack days">
          {byDay(view.lines).map(({ day, lines: own }) => (
            <div key={day} className="stack tight">
              <h3>{capital(day)}</h3>
              <List>
                {own.map((line, index) => (
                  // Against RCOMP-10: lines have no id, and two can be the same
                  // in everything. A row holds no state that could get mixed up.
                  <Line key={index} line={line} />
                ))}
              </List>
            </div>
          ))}
        </div>
        {problem && <Notice kind="bad">{problem}</Notice>}
        {view.next && (
          <Button busy={isLoading && 'Loading…'} onClick={() => void showOlder()}>
            Show older
          </Button>
        )}
        {view.lines.length > 0 && <Meanings />}
      </Section>
    </div>
  );
}

// In the reader's own days. The lines are in order already.
function byDay(lines: PersonLine[]): { day: string; lines: PersonLine[] }[] {
  const days = new Map<string, PersonLine[]>();
  for (const line of lines) {
    const day = dayOf(line.at);
    days.set(day, [...(days.get(day) ?? []), line]);
  }
  return [...days].map(([day, own]) => ({ day, lines: own }));
}

function Line({ line }: { line: PersonLine }) {
  return (
    <li tabIndex={-1}>
      <div className="name">
        <span>
          {line.kind === 'news' ? line.type : 'Daily email'}
          {/* '' can also mean that it is not known, so then nothing is said. */}
          {line.tenant && <span className="small"> in {line.tenant}</span>}
        </span>
      </div>
      <time className="small" dateTime={line.at}>
        {time(new Date(line.at))}
      </time>
      <ul className="whole facts">
        {line.kind === 'email' ? (
          <Fact icon="email" became={emailText(line.outcome, line.code)} />
        ) : (
          <>
            <Fact icon="bell" became={{ text: bellText(line.bell), isBad: false }} />
            {pushTexts(line.pushes).map((became) => (
              <Fact key={became.text} icon="push" became={became} />
            ))}
          </>
        )}
      </ul>
    </li>
  );
}

function Fact({ icon, became: { text, isBad } }: { icon: IconName; became: Became }) {
  return (
    <li className={isBad ? 'small bad' : 'small'}>
      <Icon name={isBad ? 'bad' : icon} />
      {text}
    </li>
  );
}

const PLATFORMS: Record<Found['phones'][number]['platform'], string> = { android: 'Android', ios: 'iPhone' };

// As it is today, not when something was sent.
function Today({ app, view: { id, phones, hasAddress, turnedOff } }: { app: string; view: Found }) {
  return (
    <dl className="panel pad today">
      <Row name="Id">
        <dd>
          <code className="id">{id}</code>
        </dd>
      </Row>
      {/* The form above may have another one chosen by now. */}
      <Row name="App">
        <dd>{app}</dd>
      </Row>
      <Row name="Phones">
        {phones.length ? (
          phones.map(({ platform, seenAt }, index) => (
            // They have no id here either.
            <dd key={index}>
              {PLATFORMS[platform]}, last seen {when(seenAt)}
            </dd>
          ))
        ) : (
          <dd>None, so no push can reach them</dd>
        )}
      </Row>
      <Row name="Email">
        <dd>{hasAddress ? 'notify has an address' : 'notify has no address'}</dd>
      </Row>
      <Row name="Turned off">
        {turnedOff.length ? (
          turnedOff.map((one) => <dd key={turnedOffText(one)}>{turnedOffText(one)}</dd>)
        ) : (
          <dd>Nothing</dd>
        )}
      </Row>
    </dl>
  );
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt className="small">{name}</dt>
      {children}
    </div>
  );
}

function Meanings() {
  return (
    <div className="notes">
      <details>
        <summary>What do these mean?</summary>
        <ul>
          <li>
            <b>Accepted</b> and <b>sent</b> don't prove that it arrived.
          </li>
          <li>
            <b>No push:</b> no phone was asked to show it. For example because they had none then or had turned it off,
            or because it was sent again after more than an hour.
          </li>
          <li>
            <b>Not in the bell:</b> it isn't there now. It may have been only for phones, or its app took it back, or
            newer news took its place.
          </li>
        </ul>
      </details>
    </div>
  );
}
