'use client';

const META_COOKIE_NAMES = ['_fbp', '_fbc'];

export function clearMetaMarketingCookies(): void {
  if (typeof window === 'undefined') return;

  const hostname = window.location.hostname;

  const secure =
    window.location.protocol === 'https:' ? '; Secure' : '';

  const domains = new Set<string>(['', hostname]);

  if (
    hostname === 'tabstartup.com' ||
    hostname.endsWith('.tabstartup.com')
  ) {
    domains.add('tabstartup.com');
    domains.add('.tabstartup.com');
  }

  for (const name of META_COOKIE_NAMES) {
    for (const domain of domains) {
      try {
        const domainAttribute =
          domain ? '; Domain=' + domain : '';

        document.cookie =
          name + '=; Path=/; Max-Age=0' +
          '; Expires=Thu, 01 Jan 1970 00:00:00 GMT' +
          '; SameSite=Lax' +
          domainAttribute +
          secure;
      } catch {
        // Cookie cleanup is best-effort.
      }
    }
  }
}
