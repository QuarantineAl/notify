// The owner of notify.
export const ADMIN_ROLE = 'notify:admin';
// Someone of a customer. Alone it shows nothing: whose they are, and as what,
// is in the table members.
export const MEMBER_ROLE = 'notify:member';

// Whether Zitadel's claims give this role in the project. Zitadel names the
// project in the role claim when the token was asked with
// urn:zitadel:iam:org:projects:roles; the claim without an id holds the
// roles of the project the token is meant for.
export function hasRole(claims: Record<string, unknown>, projectId: string, role: string): boolean {
  return [`urn:zitadel:iam:org:project:${projectId}:roles`, 'urn:zitadel:iam:org:project:roles'].some((claim) => {
    const roles = claims[claim];
    return typeof roles === 'object' && roles !== null && Object.hasOwn(roles, role);
  });
}
