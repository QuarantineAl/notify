// Whether this is a route on the app's own domain (events.contract.ts says why).
export function isAppPath(href: string): boolean {
  if (!href.startsWith('/') || href.startsWith('//')) return false;
  for (const char of href) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || char === '\\') return false;
  }
  return new URL(href, 'https://app.invalid').origin === 'https://app.invalid';
}
