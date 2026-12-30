import { type Ref, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { LookupView } from '../../../service/src/admin/admin.contract.js';
import { api, type FieldErrors } from '../api.js';
import { Button } from '../components/button.js';
import { Field } from '../components/field.js';
import { FormResult } from '../components/form-result.js';
import { List } from '../components/list.js';
import { Section } from '../components/section.js';
import { Select } from '../components/select.js';
import type { Choices } from '../filters.js';
import { useForm } from '../use-form.js';
import { counted, inWords, when } from '../words.js';
import { PersonFound } from './person-found.js';
import { groupPeople, type OneOfSeveral } from './person-words.js';

type App = Choices['apps'][number];
// Where was looked, and what came of it.
// `search`: tells it from the one before, and stops when the next one starts.
type Answer = { app: App; view: LookupView; search: AbortSignal; number: number };

interface FindPersonProps {
  titleRef: Ref<HTMLHeadingElement>;
  // Those the reader may look in.
  apps: App[];
  // The app of the page's filter.
  filtered: string | undefined;
  choices: Choices;
}

// What someone was sent, for whoever they ask why nothing came. What is entered
// stays in this form: it never gets into the address or any storage.
export function FindPerson({ titleRef, apps, filtered, choices }: FindPersonProps) {
  const [name, setName] = useState(filtered ?? '');
  const [typed, setTyped] = useState('');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const result = useRef<HTMLHeadingElement>(null);
  const form = useForm<string>('Nothing was looked up.');

  const app = apps.find((one) => one.app === name) ?? (apps.length === 1 ? apps[0] : undefined);
  const person = typed.trim();

  const check = (): FieldErrors => ({
    ...(!app && { app: 'Choose an app' }),
    ...(!person && { person: 'Enter an email address or an id' }),
  });

  // The newest search. What an older one still brings is of someone else.
  const newest = useRef<AbortController>(null);
  const number = useRef(0);
  const leave = () => {
    newest.current?.abort();
    setAnswer(null);
  };
  useEffect(() => () => newest.current?.abort(), []);

  const look = async (inApp: App, whom: string) => {
    newest.current?.abort();
    const search = new AbortController();
    newest.current = search;
    try {
      const view = await api.findPerson(inApp.customerId, inApp.app, { person: whom }, search.signal);
      if (search.signal.aborted) return null;
      flushSync(() => setAnswer({ app: inApp, view, search: search.signal, number: ++number.current }));
      // Whoever is not found is most likely entered again.
      if (view.found !== 'none') result.current?.focus();
    } catch (error) {
      if (!search.signal.aborted) throw error;
    }
    return null;
  };
  const find = () => {
    leave();
    return look(app!, person);
  };
  const choose = (next: string) => {
    // What was entered before the first app was chosen is for that one.
    if (app) {
      leave();
      setTyped('');
    }
    setName(next);
  };

  const view = answer?.view;
  return (
    <>
      <Section title="Find a person" titleRef={titleRef}>
        <form
          ref={form.ref}
          className="panel pad form"
          autoComplete="off"
          noValidate
          onSubmit={form.submit('find', check, find)}
        >
          <div className="pair">
            <Field label="App" error={form.errors.app}>
              {(control) => (
                <Select {...control} name="app" value={app?.app ?? ''} onChange={(event) => choose(event.target.value)}>
                  {!app && <option value="">Choose an app</option>}
                  {apps.map((one) => (
                    <option key={one.app} value={one.app}>
                      {optionOf(one, apps, choices)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Email address or person id" error={form.errors.person}>
              {(control) => (
                <input
                  {...control}
                  name="person"
                  inputMode="email"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  maxLength={320}
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="actions beside">
            <Button
              type="submit"
              look="main"
              busy={form.doing === 'find' && 'Looking…'}
              disabled={isBusyElse(form.doing)}
            >
              Find
            </Button>
            <p className="small">The history keeps that you looked someone up, not whom.</p>
          </div>
          <FormResult result={form.result}>{view?.found === 'none' && <Nobody app={answer!.app.app} />}</FormResult>
        </form>
      </Section>
      {view?.found === 'several' && (
        <Several
          titleRef={result}
          app={answer!.app.app}
          people={groupPeople(view.people)}
          doing={form.doing}
          onChoose={(id) => void form.run(id, () => look(answer!.app, id))}
        />
      )}
      {view?.found === 'one' && (
        <PersonFound
          // Nothing of the search before stays, also when it is the same person.
          key={answer!.number}
          titleRef={result}
          app={answer!.app}
          view={view}
          search={answer!.search}
          onView={(next: LookupView) => setAnswer({ ...answer!, view: next })}
        />
      )}
    </>
  );
}

const isBusyElse = (doing: string | null): boolean => doing !== null && doing !== 'find';

// With its customer, when there are several.
function optionOf({ app, customerId }: App, apps: App[], { customers }: Choices): string {
  const isOfOne = apps.every((one) => one.customerId === customerId);
  return isOfOne ? app : `${app}, ${customers.find(({ id }) => id === customerId)?.name}`;
}

// Which of these it is, notify can't tell.
function Nobody({ app }: { app: string }) {
  return (
    <div className="nobody">
      <p>
        <strong>Nobody found in {app}.</strong> That can mean:
      </p>
      <ul>
        <li>They were sent nothing in the last 30 days, or only in another app.</li>
        <li>There is a typing mistake. An id has to be exact, with its capital letters.</li>
        <li>They deleted their account.</li>
      </ul>
    </div>
  );
}

interface SeveralProps {
  titleRef: Ref<HTMLHeadingElement>;
  app: string;
  people: OneOfSeveral[];
  // Whose lines are on their way.
  doing: string | null;
  onChoose: (id: string) => void;
}

function Several({ titleRef, app, people, doing, onChoose }: SeveralProps) {
  return (
    <Section
      title={`${counted(people.length, 'person has', 'people have')} this address in ${app}`}
      titleRef={titleRef}
    >
      <p>Choose who is meant.</p>
      <List>
        {people.map(({ id, tenants, seenAt }) => (
          <li key={id}>
            <div>
              <code className="id">{id}</code>
              <span className="small block">
                Last seen {when(seenAt)}
                {tenants.length > 0 && `, in ${inWords(tenants)}`}
              </span>
            </div>
            <Button
              busy={doing === id && 'Looking…'}
              disabled={doing !== null && doing !== id}
              onClick={() => onChoose(id)}
            >
              <span>
                Show <span className="unseen">{id}</span>
              </span>
            </Button>
          </li>
        ))}
      </List>
    </Section>
  );
}
