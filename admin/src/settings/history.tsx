import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { HistoryPage } from '../../../service/src/admin/admin.contract.js';
import { api } from '../api.js';
import { AnswerProblem } from '../components/answer-problem.js';
import { Button } from '../components/button.js';
import { List } from '../components/list.js';
import { Notice } from '../components/notice.js';
import { Section } from '../components/section.js';
import { type Answer, messageOf } from '../use-answer.js';
import { capital, historyText, when } from '../words.js';

export function History({ newest }: { newest: Answer<HistoryPage> }) {
  // The pages after `of`. With a new first page they no longer follow it.
  const [older, setOlder] = useState<{ of: HistoryPage; pages: HistoryPage[] } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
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
      const page = await api.olderHistory(next);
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
    <Section title="History" titleRef={title}>
      <AnswerProblem answer={newest} title={title} />
      {first && !entries.length && (
        <p className="panel pad">Nothing yet. What is saved, tested or removed on this page is listed here.</p>
      )}
      {entries.length > 0 && (
        <List ref={rows}>
          {entries.map((entry, index) => (
            // Entries have no id, and a row holds no state that could get mixed up.
            <li key={index} tabIndex={-1}>
              <span>{historyText(entry)}</span>
              <span className="detail small">
                {capital(when(entry.at))}, {entry.email ?? 'a login without an address'}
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
    </Section>
  );
}
