import { useState } from 'react';
import type { ChannelView, PutEmail, SettingsView } from '../../../service/src/admin/admin.contract.js';
import { api, type FieldErrors } from '../api.js';
import { Field } from '../components/field.js';
import { time, type Worker } from '../words.js';
import { ChannelForm } from './channel-form.js';

type Values = Required<PutEmail>;

const EMPTY: Values = { host: '', port: 587, user: '', password: '', from: '' };
const PORTS: Record<PutEmail['port'], string> = { 587: '587 (STARTTLS)', 465: '465 (TLS)', 2525: '2525 (STARTTLS)' };
const NAMES = Object.keys(EMPTY) as (keyof Values)[];
const NEEDED: [keyof Values, string][] = [
  ['host', 'Enter the mail server.'],
  ['user', 'Enter the user.'],
  ['from', 'Enter the address emails come from.'],
];

interface EmailFormProps {
  saved: SettingsView['email']['saved'];
  channel: ChannelView;
  worker: Worker;
  // The confirmed one in the login, where a test goes.
  myAddress: string | null;
  reload: () => Promise<boolean>;
}

export function EmailForm({ saved, channel, worker, myAddress, reload }: EmailFormProps) {
  // Only what was typed. The rest is what is saved, also after a refresh.
  const [typed, setTyped] = useState<Partial<Values>>({});
  // What was saved after `over` was read, until the service is asked again:
  // every answer brings a new `channel`.
  const [sent, setSent] = useState<{ over: ChannelView; values: Partial<Values> } | null>(null);
  const newest = sent?.over === channel ? sent.values : saved && fromSaved(saved);
  const unchanged: Values = { ...EMPTY, ...newest };
  const values: Values = { ...unchanged, ...typed };
  const type = (change: Partial<Values>) => setTyped((old) => ({ ...old, ...change }));

  const check = (): FieldErrors => Object.fromEntries(NEEDED.filter(([name]) => !String(values[name]).trim()));

  const save = async () => {
    // A phone's keyboard likes to add a space.
    const account = { ...values, host: values.host.trim(), from: values.from.trim() };
    await api.saveEmail(account);
    // Nothing here keeps the password.
    setSent({ over: channel, values: { ...account, password: '' } });
    // Not what was typed since.
    setTyped((now) =>
      Object.fromEntries(Object.entries(now).filter(([name, value]) => value !== values[name as keyof Values])),
    );
    await reload();
  };

  const text = (name: 'host' | 'user' | 'password' | 'from') => ({
    name,
    value: values[name],
    onChange: (event: { target: HTMLInputElement }) => type({ [name]: event.target.value }),
    autoCapitalize: 'none',
    spellCheck: false,
  });

  return (
    <ChannelForm
      channel={{ ...channel, channel: 'email' }}
      worker={worker}
      isSaved={saved !== null}
      isChanged={NAMES.some((name) => values[name] !== unchanged[name])}
      noTest={
        myAddress ? null : 'A test goes only to the confirmed address in your own login, and your login has none.'
      }
      worked={(at) => `The test email was sent to ${myAddress} at ${time(at)}.`}
      check={check}
      save={save}
      reload={reload}
    >
      {(errors) => (
        <>
          <div className="pair">
            <Field label="Mail server" error={errors.host}>
              {(control) => <input {...control} {...text('host')} autoComplete="off" inputMode="url" />}
            </Field>
            <Field label="Port" error={errors.port}>
              {(control) => (
                <select
                  {...control}
                  name="port"
                  value={values.port}
                  onChange={(event) => type({ port: Number(event.target.value) as PutEmail['port'] })}
                >
                  {Object.entries(PORTS).map(([port, label]) => (
                    <option key={port} value={port}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
          <div className="pair">
            <Field label="User" error={errors.user}>
              {(control) => <input {...control} {...text('user')} autoComplete="off" />}
            </Field>
            <Field
              label="Password"
              error={errors.password}
              hint={saved !== null && 'Needed again if you change the server, port or user.'}
            >
              {(control) => (
                <input
                  {...control}
                  {...text('password')}
                  type="password"
                  autoComplete="new-password"
                  // Not beside an error, which says that it is needed.
                  placeholder={saved && !errors.password ? 'Saved. Leave empty to keep it' : undefined}
                />
              )}
            </Field>
          </div>
          <Field label="Emails come from" error={errors.from} hint="Each app puts its own name in front of it.">
            {(control) => <input {...control} {...text('from')} type="email" autoComplete="off" />}
          </Field>
        </>
      )}
    </ChannelForm>
  );
}

function fromSaved({ host, port, user, from }: NonNullable<EmailFormProps['saved']>): Partial<Values> {
  return { host, port: port as PutEmail['port'], user, from };
}
