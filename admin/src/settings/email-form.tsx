import { useState } from 'react';
import type { ChannelView, PutEmail, SettingsView } from '../../../service/src/admin/admin.contract.js';
import { api, type FieldErrors } from '../api.js';
import { Field } from '../components/field.js';
import { time } from '../words.js';
import { ChannelForm } from './channel-form.js';

type Values = Required<PutEmail>;

const EMPTY: Values = { host: '', port: 587, user: '', password: '', from: '' };
const PORTS: Record<PutEmail['port'], string> = { 587: '587 (STARTTLS)', 465: '465 (TLS)', 2525: '2525 (STARTTLS)' };
const NEEDED: [keyof Values, string][] = [
  ['host', 'Enter the mail server.'],
  ['user', 'Enter the user.'],
  ['from', 'Enter the address emails come from.'],
];

interface EmailFormProps {
  saved: SettingsView['email']['saved'];
  channel: ChannelView;
  workerKnown: boolean;
  // The confirmed one in the login, where a test goes.
  myAddress: string | null;
  reload: () => Promise<boolean>;
}

export function EmailForm({ saved, channel, workerKnown, myAddress, reload }: EmailFormProps) {
  // Only what was typed. The rest is what is saved, also after a refresh.
  const [typed, setTyped] = useState<Partial<Values>>({});
  const values: Values = { ...EMPTY, ...(saved && fromSaved(saved)), ...typed };
  const type = (change: Partial<Values>) => setTyped((old) => ({ ...old, ...change }));

  const check = (): FieldErrors => Object.fromEntries(NEEDED.filter(([name]) => !String(values[name]).trim()));

  const save = async () => {
    // A phone's keyboard likes to add a space.
    await api.saveEmail({ ...values, host: values.host.trim(), from: values.from.trim() });
    // The password is saved, so nothing here keeps it.
    forgetSent(['password']);
    // The rest only once the new saved values are there to take over.
    if (await reload()) forgetSent(Object.keys(values));
  };

  // Not what was typed since.
  const forgetSent = (names: string[]) =>
    setTyped((now) =>
      Object.fromEntries(
        Object.entries(now).filter(([name, value]) => !names.includes(name) || value !== values[name as keyof Values]),
      ),
    );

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
      workerKnown={workerKnown}
      isSaved={saved !== null}
      isChanged={Object.keys(typed).length > 0}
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
                  placeholder={saved ? 'Saved. Leave empty to keep it' : undefined}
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
