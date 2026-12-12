export const CONSENT_STORAGE_KEY = 'tabstartup_cookie_consent';
export const CONSENT_CHANGE_EVENT = 'tabstartup:consent-changed';
export const CONSENT_VERSION = 1;
export const CONSENT_COOKIE_NAME = 'tabstartup_marketing_consent';
export const CONSENT_MAX_AGE = 180 * 24 * 60 * 60;

let consentWriteFailed = false;

export type CookieConsent = {
  version: number;
  essential: true;
  marketing: boolean;
  updatedAt: string;
};

function readConsentCookie(): string | null {
  const matches = document.cookie
    .split(';')
    .map(value => value.trim())
    .filter(value =>
      value.startsWith(CONSENT_COOKIE_NAME + '=')
    );

  if (matches.length !== 1) return null;

  return matches[0].slice(CONSENT_COOKIE_NAME.length + 1);
}

export function readCookieConsent(): CookieConsent | null {
  if (typeof window === 'undefined') return null;
  if (consentWriteFailed) return null;

  try {
    const raw = window.localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;

    const value = JSON.parse(raw);

    if (
      !value ||
      value.version !== CONSENT_VERSION ||
      value.essential !== true ||
      typeof value.marketing !== 'boolean' ||
      typeof value.updatedAt !== 'string' ||
      !Number.isFinite(Date.parse(value.updatedAt))
    ) {
      return null;
    }

    const age = Date.now() - Date.parse(value.updatedAt);

    if (age < 0 || age >= CONSENT_MAX_AGE * 1000) {
      return null;
    }

    const expectedCookie =
      value.marketing ? 'v2.granted.' + Date.parse(value.updatedAt) : 'v1.denied';

    if (readConsentCookie() !== expectedCookie) {
      return null;
    }

    return value as CookieConsent;
  } catch {
    return null;
  }
}

export function hasMarketingConsent(): boolean {
  return readCookieConsent()?.marketing === true;
}

export function saveCookieConsent(
  marketing: boolean
): CookieConsent {
  const consent: CookieConsent = {
    version: CONSENT_VERSION,
    essential: true,
    marketing: marketing === true,
    updatedAt: new Date().toISOString(),
  };

  const secure =
    window.location.protocol === 'https:' ? '; Secure' : '';

  const cookieValue = marketing === true ? 'v2.granted.' + Date.parse(consent.updatedAt) : 'v1.denied';

  consentWriteFailed = true;

  try {
    document.cookie =
      CONSENT_COOKIE_NAME + '=' + cookieValue +
      '; Path=/; SameSite=Lax; Max-Age=' +
      CONSENT_MAX_AGE + secure;
    if (readConsentCookie() !== cookieValue) {
      throw new Error('Consent cookie could not be saved');
    }

    window.localStorage.setItem(
      CONSENT_STORAGE_KEY,
      JSON.stringify(consent)
    );
  } catch (error) {
    try {
      window.localStorage.removeItem(CONSENT_STORAGE_KEY);
    } catch {
      // Storage unavailable.
    }

    try {
      document.cookie =
        CONSENT_COOKIE_NAME + '=v1.denied' +
        '; Path=/; SameSite=Lax; Max-Age=' +
        CONSENT_MAX_AGE + secure;
    } catch {
      // Cookie storage unavailable.
    }

    window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT));
    throw error;
  }

  consentWriteFailed = false;

  window.dispatchEvent(new Event(CONSENT_CHANGE_EVENT));

  return consent;
}
