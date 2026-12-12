import 'server-only';

function readCookie(
  request: Request,
  name: string
): string | undefined {
  const matches = (request.headers.get('cookie') || '')
    .split(';')
    .map(value => value.trim())
    .filter(value => value.startsWith(name + '='));

  if (matches.length !== 1) return undefined;

  return matches[0].slice(name.length + 1);
}

export function readMetaRequestContext(request: Request) {
  const consent = readCookie(
    request,
    'tabstartup_marketing_consent'
  );

  const match = consent?.match(/^v2\.granted\.(\d{13})$/);

  if (!match) return null;

  const age = Date.now() - Number(match[1]);

  if (
    !Number.isFinite(age) ||
    age < 0 ||
    age >= 180 * 24 * 60 * 60 * 1000
  ) {
    return null;
  }

  return {
    userAgent:
      request.headers.get('user-agent')?.slice(0, 512)
      || undefined,
    fbp: readCookie(request, '_fbp'),
    fbc: readCookie(request, '_fbc'),
  };
}
