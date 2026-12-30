import { Field } from '../components/field.js';
import type { ProviderFieldsProps } from './smtp-fields.js';

export function ExpoFields({ values, errors, hasSecret, onType }: ProviderFieldsProps) {
  return (
    <Field
      label="Expo access token"
      error={errors.accessToken}
      hint="From expo.dev, under Access tokens. It is encrypted when you save it, and never shown again."
    >
      {(control) => (
        <input
          {...control}
          name="accessToken"
          type="password"
          autoComplete="new-password"
          placeholder={hasSecret && !errors.accessToken ? 'Saved. Leave empty to keep it' : undefined}
          value={values.accessToken}
          onChange={(event) => onType({ accessToken: event.target.value })}
        />
      )}
    </Field>
  );
}
