import { type RefObject, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { HistoryPage as Page } from '../../../service/src/admin/admin.contract.js';
import { api } from '../api.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { Button } from '../components/button.js';
import { List } from '../components/list.js';
import { Notice } from '../components/notice.js';
import { PageTitle } from '../components/page-title.js';
import { Section } from '../components/section.js';
import { type Answer, messageOf, useAnswer } from '../use-answer.js';
import { capital, historyText, when } from '../words.js';

const askForAll = (signal: AbortSignal) => api.history({}, signal);

// What was done to all customers.
export function HistoryPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  const newest = useAnswer(askForAll);
  return (
    <>
      <PageTitle page="History" ref={heading}>
        History
      </PageTitle>
      <section aria-label="Changes">
        <Entries newest={newest} title={heading} />
      </section>
    </>
  );
}

// What was done to one customer. `newest`: its first page.
export function CustomerHistory({ customerId, newest }: { customerId: string; newest: Answer<Page> }) {
  const title = useRef<HTMLHeadingElement>(null);
  return (
    <Section title="History" titleRef={title}>
      <Entries customerId={customerId} newest={newest} title={title} />
    </Section>
  );
}

interface EntriesProps {
  customerId?: string;
  newest: Answer<Page>;
  title: RefObject<HTMLHeadingElement | null>;
}

function Entries({ customerId, newest, title }: EntriesProps) {
  // The pages after `of`. With a new first page they no longer follow it.
  const [older, setOlder] = useState<{ of: Page; pages: Page[] } | null>(null);
  const rows = useRef<HTMLUListElement>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const first = newest.data;
  const pages = first ? [first, ...(older?.of === first ? older.pages : [])] : [];
  const entries = pages.flatMap((page) => page.entries);
  const next = pages.at(-1)?.next ?? null;

  const showOlder = async () => {
    if (!first || next === null) return;
    setBusy(true);
    setProblem(null);
    try {
      const page = await api.history({ customer: customerId, before: next });
      flushSync(() => setOlder({ of: first, pages: [...pages.slice(1), page] }));
      // The button is gone now: go on with the first of the new rows.
      if (page.next === null) (rows.current?.children[entries.length] as HTMLElement | undefined)?.focus();
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <AnswerProblem answer={newest} title={title} />
      {first && !entries.length && (
        <p className="panel pad">Nothing yet. What is added, changed, tested or removed on this page is listed here.</p>
      )}
      {entries.length > 0 && (
        <List ref={rows}>
          {entries.map((entry, index) => (
            // Against RCOMP-10: entries have no id, and two can be the same in
            // everything. A row holds no state that could get mixed up.
            <li key={index} tabIndex={-1}>
              <span className="whole">{historyText(entry)}</span>
              <span className="detail small">
                {!customerId && entry.customer ? `${entry.customer.name}, ${when(entry.at)}` : capital(when(entry.at))},{' '}
                {entry.email ?? 'a login without an address'}
              </span>
            </li>
          ))}
        </List>
      )}
      {problem && <Notice kind="bad">{problem}</Notice>}
      {next !== null && (
        <Button busy={busy && 'Loading…'} onClick={() => void showOlder()}>
          Show older
        </Button>
      )}
    </>
  );
}
