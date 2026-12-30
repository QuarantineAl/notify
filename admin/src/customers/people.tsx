import type { CustomerView, MeView } from '../../../service/src/admin/admin.contract.js';
import { formOf } from '../address.js';
import { Link } from '../components/link.js';
import { List } from '../components/list.js';
import { Section } from '../components/section.js';
import { isLastOne, type Rights } from '../rights.js';
import { LAST_ONE, personName, ROLES, whyNoAddress } from '../words.js';

interface PeopleProps {
  me: MeView;
  customer: CustomerView;
  rights: Rights;
}

// Who may open this page for the customer.
export function People({ me, customer, rights }: PeopleProps) {
  const { id: customerId, people } = customer;
  return (
    <Section
      title="People"
      aside={
        rights.own && (
          <Link className="button" href={formOf(customerId, 'new-person')}>
            Add
          </Link>
        )
      }
    >
      {people.length ? (
        <List>
          {people.map((person) => {
            const { id, role } = person;
            const noAddress = whyNoAddress(person);
            const isStuck = rights.manage && isLastOne(me, customer, person);
            return (
              <li key={id}>
                <div>
                  <span className="name">{noAddress ?? person.email}</span>
                  {noAddress && <span className="small block">{id}</span>}
                  <span className="small block">
                    {id === me.id && 'You. '}
                    {ROLES[role].name}
                  </span>
                  {isStuck && <span className="small block">{LAST_ONE}</span>}
                </div>
                {rights.manage && !isStuck && (
                  <Link className="button" href={formOf(customerId, `person/${id}`)}>
                    Edit <span className="unseen">{personName(person)}</span>
                  </Link>
                )}
              </li>
            );
          })}
        </List>
      ) : (
        <p className="panel pad">
          <strong>Nobody yet.</strong> Whoever you add can open this page and sees only this customer.
        </p>
      )}
      {rights.manage && !rights.own && <p className="small">To add someone, write to notify's team.</p>}
    </Section>
  );
}
