import { z } from 'zod';
import { type AccountChannel, type AccountProvider, mailAccountSchema } from '../admin/admin.contract.js';
import type { Secret } from './secret-box.js';

interface Provider {
  channel: AccountChannel;
  // What is saved in the open. Also takes a request's body, and leaves out
  // what doesn't belong here.
  settings: z.ZodType<Record<string, unknown>>;
  // The name of its secret in a request.
  secretField: 'password' | 'accessToken';
  // Where it connects to, when the customer chooses that.
  serverFields: readonly string[];
  // When one of these changes, the secret must be entered again: nobody can
  // send a saved one to a server of their own.
  loginFields: readonly string[];
  secretNeeded: string;
  // What the secret is bound to.
  secretOf: (account: string, settings: unknown) => Secret;
}

// The page allows only the usual ports. Tests save the one of their fake server.
export const smtpSettings = mailAccountSchema.extend({ port: z.int().min(1).max(65535) });

// Everything that differs between what an account can be at.
export const PROVIDERS: Record<AccountProvider, Provider> = {
  smtp: {
    channel: 'email',
    settings: smtpSettings,
    secretField: 'password',
    serverFields: ['host', 'port'],
    loginFields: ['host', 'port', 'user'],
    secretNeeded: 'Needed again when the server, port or user changes, or when the saved one can not be opened',
    secretOf: (account, settings) => {
      const { host, user } = smtpSettings.parse(settings);
      return { name: 'mail-password', account, host, user };
    },
  },
  expo: {
    channel: 'push',
    settings: z.object({}),
    secretField: 'accessToken',
    serverFields: [],
    loginFields: [],
    secretNeeded: 'Needed again: the saved one can not be opened',
    secretOf: (account) => ({ name: 'expo-token', account }),
  },
};
