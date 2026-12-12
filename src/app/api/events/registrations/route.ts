import { createHash } from 'node:crypto';
import { after } from 'next/server';
import { sendMetaEvent } from '@/lib/marketing/meta-capi';
import { readMetaRequestContext } from '@/lib/marketing/meta-request';

import { NextRequest } from 'next/server';

import {
  assertRegistrationOrigin,
  readRegistrationAccess,
} from '@/lib/event-registration-access';

import {
  requireRegistrationEnabled,
  readRegistrationApiBody,
  registrationApiSuccess,
} from '@/lib/event-registration-api';

import {
  eventPaymentApiFailure,
} from '@/lib/event-payment-api';

import {
  createEventRegistration,
} from '@/services/event-registration.service';

import {
  consumeEventRegistrationAttempt,
} from '@/services/event-registration-rate-limit.service';

export const runtime = 'nodejs';

export const dynamic = 'force-dynamic';

export async function POST(
  request: NextRequest
) {
  try {
    requireRegistrationEnabled();

    assertRegistrationOrigin(request);

    await consumeEventRegistrationAttempt(
      request,
      'registration'
    );

    const access =
      readRegistrationAccess(request);

    const input =
      await readRegistrationApiBody(request);

    const result =
      await createEventRegistration(
        input,
        access
      );

    if (
      process.env.META_CAPI_ENABLED === 'true' &&
      !result.replayed
    ) {
      const tracking = readMetaRequestContext(request);
      const referer = request.headers.get('referer');

      if (tracking && referer) {
        try {
          const url = new URL(referer);

          if (
            url.origin === 'https://tabstartup.com' &&
            /^\/events\/[a-z0-9-]+\/register$/.test(url.pathname)
          ) {
            const sourceUrl =
              url.origin + url.pathname.replace(/\/register$/, '');

            const eventId = createHash('sha256')
              .update('event-registration:' + result.orderId)
              .digest('hex');

            const eventTime = Math.floor(Date.now() / 1000);

            after(async () => {
              await sendMetaEvent({
                name: 'CompleteRegistration',
                  registrationType: 'event',
                eventId,
                eventTime,
                sourceUrl,
                marketingConsent: true,
                ...tracking,
              });
            });
          }
        } catch {
          // Marketing tracking must not interrupt registration.
        }
      }
    }

    return registrationApiSuccess(
      result,
      result.replayed ? 200 : 201
    );
  } catch (error) {
    return eventPaymentApiFailure(error);
  }
}
