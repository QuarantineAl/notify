import type {
  AccountProvider,
  AccountView,
  PostAccount,
  PutAccount,
} from '../../../service/src/admin/admin.contract.js';
import type { FieldErrors } from '../api.js';

type SmtpBody = Extract<PostAccount, { provider: 'smtp' }>;
type ExpoBody = Extract<PostAccount, { provider: 'expo' }>;

// What can be typed into the form of an account, for every provider.
export type AccountValues = Omit<SmtpBody, 'provider'> & Pick<ExpoBody, 'accessToken'>;

export const EMPTY: AccountValues = {
  name: '',
  host: '',
  port: 587,
  user: '',
  password: '',
  from: '',
  accessToken: '',
};
export const FIELDS = Object.keys(EMPTY) as (keyof AccountValues)[];

const NEW_NAMES: Record<AccountProvider, string> = { smtp: 'Mail server', expo: 'Expo' };

// What the form starts with. Never a secret: the service doesn't give any.
export function savedValues(account: AccountView | null, provider: AccountProvider): AccountValues {
  if (!account) return { ...EMPTY, name: NEW_NAMES[provider] };
  const { name, smtp } = account;
  return { ...EMPTY, name, ...(smtp && { ...smtp, port: smtp.port as SmtpBody['port'] }) };
}

// A phone's keyboard likes to add a space. In a password it may be meant.
export const tidy = (values: AccountValues): AccountValues => ({
  ...values,
  name: values.name.trim(),
  host: values.host.trim(),
  from: values.from.trim(),
  accessToken: values.accessToken.trim(),
});

const NEEDED: Record<AccountProvider, Partial<Record<keyof AccountValues, string>>> = {
  smtp: {
    name: 'Enter a name.',
    host: 'Enter the server.',
    user: 'Enter the user.',
    from: 'Enter the address emails come from.',
  },
  expo: { name: 'Enter a name.' },
};
const SECRET_NEEDED: Record<AccountProvider, FieldErrors> = {
  smtp: { password: 'Enter the password.' },
  expo: { accessToken: 'Enter the token.' },
};

// What is missing. Only the service knows whether a saved secret still fits.
export function missing(provider: AccountProvider, values: AccountValues, isNew: boolean): FieldErrors {
  const needed: FieldErrors = { ...NEEDED[provider], ...(isNew && SECRET_NEEDED[provider]) };
  return Object.fromEntries(
    Object.entries(needed).filter(([field]) => !String(values[field as keyof AccountValues]).trim()),
  );
}

export function newAccount(provider: AccountProvider, values: AccountValues): PostAccount {
  const { name, host, port, user, password, from, accessToken } = values;
  return provider === 'smtp' ? { provider, name, host, port, user, password, from } : { provider, name, accessToken };
}

// An empty secret means that the saved one stays.
export function changedAccount(provider: AccountProvider, values: AccountValues): PutAccount {
  const account = newAccount(provider, values);
  return account.provider === 'expo' && !account.accessToken ? { provider: 'expo', name: account.name } : account;
}
