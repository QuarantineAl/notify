// The shapes of notify's API, as the service accepts them (design,
// Contract). The service checks everything again.

export type ParamValue = string | number | boolean;

// An app's types and the params of each, e.g.
//   type Types = { 'group.chat': { actor: string; group: string } }
export type TypeMap = Record<string, Record<string, ParamValue | undefined>>;

export type Recipient = { sub: string } | { contact: { email?: string; locale?: string } };

export interface Channels {
  inApp?: boolean;
  email?: false | 'immediate' | 'digest';
  push?: boolean;
}

export interface NotifyEvent {
  app: string;
  tenant?: string | null;
  type: string;
  recipients: Recipient[];
  idempotencyKey: string;
  collapseKey?: string;
  href: string;
  params: Record<string, ParamValue | undefined>;
  channels?: Channels;
  traceparent?: string;
}

export interface Accepted {
  eventId: string | null;
  duplicate: boolean;
}

// POST /v1/notifications/delete. All of what is given must match; it needs
// `hrefPrefix` or `collapseKey`.
export interface DeleteNotifications {
  // Links starting with this. End it with a / or /groups/1 also means
  // /groups/12.
  hrefPrefix?: string;
  collapseKey?: string;
  // Only those with these params, e.g. the name of who did it.
  params?: Record<string, ParamValue>;
}

// PUT /v1/types. `params` is a JSON Schema of a flat object, which
// z.toJSONSchema() writes for a z.object of strings (with .max()), numbers
// and booleans.
export interface TypeDefinition {
  type: string;
  params: Record<string, unknown>;
  pushParams?: string[];
  once?: boolean;
  channels?: { inApp: boolean; email: false | 'immediate' | 'digest'; push: boolean };
  templates: Record<
    string,
    {
      inApp: { title: string; body?: string };
      push?: { title: string; body?: string };
      email?: { subject: string; body: string };
    }
  >;
}

// What an app's email digest needs. Needed as soon as one type has
// `email: 'digest'`. Its lines are the types' in-app titles.
export interface AppEmail {
  // The sender's name.
  name: string;
  // The app's address, https:// and the host only. Links are this plus href.
  url: string;
  // The app's own list of notifications.
  inboxPath: string;
  // Per language, the default one included.
  templates: Record<
    string,
    { subject: string; intro: string; open: string; reason: string; unsubscribe: string; unsubscribed: string }
  >;
}

export interface TypesBody {
  defaultLocale: string;
  types: TypeDefinition[];
  email?: AppEmail;
}

// A public key, as a JWK with a kid.
export type PublicJwk = Record<string, unknown> & { kty: string; kid: string };
