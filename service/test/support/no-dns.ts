import dns from 'node:dns/promises';

// Saving a mail server looks its name up. In a test no name exists, unless
// it says so with fakeNetwork(): nothing here may depend on the real DNS.
dns.lookup = (async (host: string) => {
  if (host === 'localhost') return [{ address: '127.0.0.1', family: 4 }];
  throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
}) as unknown as typeof dns.lookup;
