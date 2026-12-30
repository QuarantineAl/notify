import type { FieldErrors } from '../api.js';
import { Field } from '../components/field.js';
import { Select } from '../components/select.js';
import type { AccountValues } from './account-values.js';

const PORTS: Record<AccountValues['port'], string> = {
  587: '587 (STARTTLS)',
  465: '465 (TLS)',
  2525: '2525 (STARTTLS)',
};

export interface ProviderFieldsProps {
  values: AccountValues;
  errors: FieldErrors;
  // Whether a secret is saved that still works when nothing is typed.
  hasSecret: boolean;
  onType: (change: Partial<AccountValues>) => void;
}

export function SmtpFields({ values, errors, hasSecret, onType }: ProviderFieldsProps) {
  const text = (name: 'host' | 'user' | 'password' | 'from') => ({
    name,
    value: values[name],
    onChange: (event: { target: HTMLInputElement }) => onType({ [name]: event.target.value }),
    autoCapitalize: 'none',
    spellCheck: false,
  });
  return (
    <>
      <div className="pair">
        <Field label="Server" error={errors.host}>
          {(control) => <input {...control} {...text('host')} autoComplete="off" inputMode="url" />}
        </Field>
        <Field label="Port" error={errors.port}>
          {(control) => (
            <Select
              {...control}
              name="port"
              value={values.port}
              onChange={(event) => onType({ port: Number(event.target.value) as AccountValues['port'] })}
            >
              {Object.entries(PORTS).map(([port, label]) => (
                <option key={port} value={port}>
                  {label}
                </option>
              ))}
            </Select>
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
          hint={
            hasSecret
              ? 'Enter it again when you change the server, port or user.'
              : 'It is encrypted when you save it, and never shown again.'
          }
        >
          {(control) => (
            <input
              {...control}
              {...text('password')}
              type="password"
              autoComplete="new-password"
              // Not beside an error, which says that it is needed.
              placeholder={hasSecret && !errors.password ? 'Saved. Leave empty to keep it' : undefined}
            />
          )}
        </Field>
      </div>
      <Field label="Emails come from" error={errors.from} hint="Each app puts its own name in front of it.">
        {(control) => <input {...control} {...text('from')} type="email" autoComplete="off" />}
      </Field>
    </>
  );
}
