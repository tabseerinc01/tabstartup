import 'server-only';

import {
  createHash,
  createHmac,
  timingSafeEqual,
} from 'node:crypto';

const TICKET_PATTERN = /^ticket_[a-f0-9]{64}$/;
const VERSION_PATTERN = /^[1-9][0-9]{0,2}$/;
const QR_PATTERN =
  /^TSQ([1-9][0-9]{0,2}):(ticket_[a-f0-9]{64}):([a-f0-9]{64})$/;

export function getActiveEventTicketQrVersion(): number {
  const raw =
    process.env.EVENT_TICKET_QR_ACTIVE_VERSION ?? '1';

  if (!VERSION_PATTERN.test(raw) || raw.trim() !== raw) {
    throw new Error('INVALID_QR_KEY_VERSION');
  }

  return Number(raw);
}

function getQrKey(version: number): Buffer {
  if (
    !Number.isInteger(version) ||
    version < 1 ||
    version > 999
  ) {
    throw new Error('INVALID_QR_KEY_VERSION');
  }

  const secret =
    process.env[`EVENT_TICKET_QR_SECRET_V${version}`];

  if (!secret || secret.length < 32) {
    throw new Error('EVENT_QR_SECRET_NOT_CONFIGURED');
  }

  return createHmac('sha256', secret)
    .update(`tabstartup:event-ticket-qr:v${version}`)
    .digest();
}

export function buildEventTicketQr(
  ticketId: string,
  version = getActiveEventTicketQrVersion()
): string {
  if (
    ticketId.length !== 71 ||
    !TICKET_PATTERN.test(ticketId)
  ) {
    throw new Error('INVALID_QR_TICKET_ID');
  }

  const signature = createHmac(
    'sha256',
    getQrKey(version)
  )
    .update(ticketId)
    .digest('hex');

  return `TSQ${version}:${ticketId}:${signature}`;
}

export function hashEventTicketQr(
  credential: string
): string {
  return createHash('sha256')
    .update(credential, 'utf8')
    .digest('hex');
}

export function parseEventTicketQr(
  credential: unknown
): { ticketId: string; keyVersion: number } | null {
  if (
    typeof credential !== 'string' ||
    credential.length > 160
  ) {
    return null;
  }

  const match = QR_PATTERN.exec(credential);

  if (!match || match[0] !== credential) {
    return null;
  }

  const keyVersion = Number(match[1]);
  const ticketId = match[2];

  if (!process.env[`EVENT_TICKET_QR_SECRET_V${keyVersion}`]) {
    return null;
  }

  const expected = buildEventTicketQr(
    ticketId,
    keyVersion
  );

  if (
    !timingSafeEqual(
      Buffer.from(credential, 'utf8'),
      Buffer.from(expected, 'utf8')
    )
  ) {
    return null;
  }

  return { ticketId, keyVersion };
}

export function verifyEventTicketQrHash(
  credential: string,
  storedHash: unknown
): boolean {
  if (
    typeof storedHash !== 'string' ||
    storedHash.length !== 64 ||
    !/^[a-f0-9]{64}$/.test(storedHash)
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(hashEventTicketQr(credential), 'hex'),
    Buffer.from(storedHash, 'hex')
  );
}
