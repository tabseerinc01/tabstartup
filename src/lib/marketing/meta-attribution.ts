import { hasMarketingConsent } from './cookie-consent';

export function captureMetaAttribution(): void {
  if (typeof window === 'undefined') return;
  if (!hasMarketingConsent()) return;

  try {
    const existing = document.cookie
      .split(';')
      .map(v => v.trim())
      .find(v => /^_fbp=fb\.1\.\d+\.\d+$/.test(v));

    if (!existing) {
      const random = crypto.getRandomValues(new Uint32Array(1))[0];
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      document.cookie =
        '_fbp=fb.1.' + Date.now() + '.' + random +
        '; Path=/; SameSite=Lax; Max-Age=7776000' + secure;
    }
  } catch {
    // Attribution must not interrupt navigation.
  }

  try {
    const clickId = new URLSearchParams(
      window.location.search
    ).get('fbclid');

    if (!clickId) return;

    if (
      clickId.length > 500 ||
      !/^[A-Za-z0-9_-]+$/.test(clickId)
    ) return;

    const secure =
      window.location.protocol === 'https:'
        ? '; Secure'
        : '';

    const value =
      'fb.1.' + Date.now() + '.' + clickId;

    document.cookie =
      '_fbc=' + value +
      '; Path=/; SameSite=Lax; Max-Age=7776000' +
      secure;
  } catch {
    // Attribution must not interrupt navigation.
  }
}
