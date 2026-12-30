import type { CustomerView } from '../../../service/src/admin/admin.contract.js';
import { formOf } from '../address.js';
import { Icon } from '../components/icon.js';
import { Link } from '../components/link.js';
import { List } from '../components/list.js';
import { Section } from '../components/section.js';
import { State } from '../components/state.js';
import type { Rights } from '../rights.js';
import { accountDetail, type Worker } from '../words.js';

interface AccountsProps {
  customer: CustomerView;
  rights: Rights;
  worker: Worker;
}

export function Accounts({ customer: { id, accounts }, rights, worker }: AccountsProps) {
  return (
    <Section
      title="Accounts that send"
      aside={
        rights.manage && (
          <Link className="button" href={formOf(id, 'new-account')}>
            Add an account
          </Link>
        )
      }
    >
      {accounts.length ? (
        <List columns>
          {accounts.map((account) => (
            <li key={account.id}>
              <span className="name">
                <Icon name={account.channel} />
                <span>{account.name}</span>
              </span>
              <State state={account.state} worker={worker} />
              <span className="detail small">{accountDetail(account, worker, rights.reader)}</span>
              {rights.manage && (
                <Link className="button action" href={formOf(id, `account/${account.id}`)}>
                  Edit <span className="unseen">{account.name}</span>
                </Link>
              )}
            </li>
          ))}
        </List>
      ) : (
        <div className="panel pad">
          <p>
            <strong>No accounts yet.</strong> Without one, messages are only shown in the bell. Emails need a mail
            server, pushes an Expo account.
          </p>
        </div>
      )}
    </Section>
  );
}
