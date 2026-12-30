import type { DashboardView, MeView } from '../../../service/src/admin/admin.contract.js';
import { listFor, pathOf } from '../address.js';
import { Link } from './link.js';

interface NoAppsProps {
  me: MeView;
  customers: DashboardView['choices']['customers'];
  // The chosen one.
  customerId: string | undefined;
}

export function noApps(customers: NoAppsProps['customers'], customerId: string | undefined): string {
  const customer = customers.find(({ id }) => id === customerId);
  return customer ? `${customer.name} has no apps yet` : 'No apps yet';
}

// Where nothing can have been sent yet, and what comes first.
export function NoApps({ me, customers, customerId }: NoAppsProps) {
  const customer = customers.find(({ id }) => id === customerId);
  return (
    <div className="panel pad headline">
      <p>
        <strong>{noApps(customers, customerId)}.</strong>{' '}
        {me.owner
          ? 'An app belongs to a customer. Once it sends its first news, you see here how it goes.'
          : "notify's team adds them. Once an app sends its first news, you see here how it goes."}
      </p>
      {me.owner && (
        <Link className="button main" href={customer ? pathOf(customer.id) : listFor(me)}>
          {customer ? `Open ${customer.name}` : 'Go to Customers'}
        </Link>
      )}
    </div>
  );
}
