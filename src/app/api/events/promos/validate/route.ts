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
  consumeEventRegistrationAttempt,
} from '@/services/event-registration-rate-limit.service';

import {
  quoteEventPromo,
} from '@/services/event-promo-quote.service';

export const runtime = 'nodejs';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    requireRegistrationEnabled();

    assertRegistrationOrigin(request);

    await consumeEventRegistrationAttempt(
      request,
      'promo_validation'
    );

    const access = readRegistrationAccess(request);

    const input = await readRegistrationApiBody(request);

    const result = await quoteEventPromo(
      input,
      access
    );

    return registrationApiSuccess(result);
  } catch (error) {
    return eventPaymentApiFailure(error);
  }
}
