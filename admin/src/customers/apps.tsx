import type { CustomerView } from '../../../service/src/admin/admin.contract.js';
import { formOf } from '../address.js';
import { Icon } from '../components/icon.js';
import { Link } from '../components/link.js';
import { Section } from '../components/section.js';
import { Table } from '../components/table.js';
import type { Rights } from '../rights.js';
import { CHANNEL_NAMES, CHANNELS, failureText } from '../words.js';

interface AppsProps {
  customer: CustomerView;
  rights: Rights;
}

export function Apps({ customer: { id, apps, accounts }, rights }: AppsProps) {
  const nameOf = (accountId: string | null) => accounts.find((account) => account.id === accountId)?.name;
  const hasOff = apps.some((app) => CHANNELS.some((channel) => !app.accounts[channel]));
  return (
    <Section
      title="Apps"
      aside={
        rights.own && (
          <Link className="button" href={formOf(id, 'new-app')}>
            Add an app
          </Link>
        )
      }
    >
      {apps.length ? (
        <Table
          heads={['App', ...CHANNELS.map((channel) => CHANNEL_NAMES[channel]), ...(rights.manage ? [''] : [])]}
          rows={apps.map(({ app, registered, bell, accounts: chosen }) => ({
            key: app,
            cells: [
              <>
                {app}
                {!registered && <span className="small block">Not connected yet. It connects when it starts.</span>}
                {bell.failure && (
                  <>
                    <span className="state bad block">
                      <Icon name="bad" />
                      The bell is failing
                    </span>
                    <span className="small block">{failureText(bell.failure, rights.reader)}</span>
                  </>
                )}
              </>,
              ...CHANNELS.map((channel) => nameOf(chosen[channel]) ?? <span className="mute">Off</span>),
              ...(rights.manage
                ? [
                    <Link className="button" href={formOf(id, `app/${app}`)}>
                      Edit <span className="unseen">{app}</span>
                    </Link>,
                  ]
                : []),
            ],
          }))}
        />
      ) : (
        <div className="panel pad">
          <p>
            <strong>No apps yet.</strong>{' '}
            {rights.own
              ? 'Add an app before its first start: until then notify refuses what it sends.'
              : "To add one, write to notify's team."}
          </p>
        </div>
      )}
      {hasOff && (
        <p className="small">
          Off: nothing is sent there until {rights.manage ? 'you choose an account' : 'an account is chosen'} for the
          app.
        </p>
      )}
    </Section>
  );
}
