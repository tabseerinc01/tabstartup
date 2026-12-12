import 'server-only';
import { createHash } from 'node:crypto';
import { getFirebaseAdmin } from '@/firebase/admin';

async function claimMetaEventDelivery(
  name: string,
  eventId: string
): Promise<boolean> {
  const { adminDb } = getFirebaseAdmin();

  const key = createHash('sha256')
    .update(name + ':' + eventId)
    .digest('hex');

  const ref = adminDb
    .collection('metaEventDeliveries')
    .doc(key);

  return adminDb.runTransaction(async tx => {
    const snapshot = await tx.get(ref);

    if (snapshot.exists) return false;

    tx.create(ref, {
      eventName: name,
      status: 'claimed',
      createdAt: new Date(),
    });

    return true;
  });
}

export type MetaEventName =
  | 'PageView'
  | 'ViewContent'
  | 'CompleteRegistration'
  ;

type MetaEventInput = {
  name: MetaEventName;
  eventId: string;
  eventTime: number;
  sourceUrl: string;
  marketingConsent: boolean;
  userAgent?: string;
  fbp?: string;
  fbc?: string;
  registrationType?: 'account' | 'event';
};

export async function sendMetaEvent(
  input: MetaEventInput
): Promise<boolean> {
  const skip = (reason: string): false => {
    console.warn('[META_CAPI_SKIP]', {
      event: input.name,
      reason,
    });
    return false;
  };

  if (process.env.META_CAPI_ENABLED !== 'true') return skip('disabled');
  if (input.marketingConsent !== true) return skip('consent_missing');

  // META_TEST_MODE_PUBLIC_TRACKING_BLOCK
  // Never send ordinary visitor events in test mode.
  if (process.env.META_TEST_EVENT_CODE) return skip('test_mode_active');


  const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
  const token = process.env.META_CAPI_ACCESS_TOKEN;
  const version = process.env.META_GRAPH_API_VERSION;

  if (!pixelId || !/^\d{10,20}$/.test(pixelId)) return skip('invalid_pixel_id');
  if (!token || !version || !/^v\d+\.\d+$/.test(version)) {
    return skip('invalid_api_config');
  }

  const allowedEvents = new Set(
    (process.env.META_CAPI_ALLOWED_EVENTS || '')
      .split(',')
      .map(value => value.trim())
  );

  if (!allowedEvents.has(input.name)) return skip('event_not_allowed');

  if (!input.eventId || input.eventId.length > 100) return false;

  const now = Math.floor(Date.now() / 1000);

  if (!Number.isInteger(input.eventTime)) return false;
  if (input.eventTime > now || input.eventTime < now - 604800) {
    return false;
  }

  try {
    const url = new URL(input.sourceUrl);

    if (url.origin !== 'https://tabstartup.com') return false;
    if (url.search || url.hash) return false;

    if (
      url.pathname !== '/' &&
      url.pathname !== '/signup' &&
      url.pathname !== '/events' &&
      !/^\/events\/[a-z0-9-]+$/.test(url.pathname)
    ) return false;

    const userData: Record<string, string> = {};

    if (input.userAgent) {
      userData.client_user_agent = input.userAgent;
    }

    if (input.fbp && /^fb\.1\.\d+\.\d+$/.test(input.fbp)) {
      userData.fbp = input.fbp;
    }

    if (input.fbc && /^fb\.1\.\d+\.[A-Za-z0-9_-]+$/.test(input.fbc)) {
      userData.fbc = input.fbc;
    }

    if (!userData.client_user_agent ||
      (!userData.fbp && !userData.fbc)) return skip('matching_data_missing');

    if (
      (
        input.name === 'CompleteRegistration'
      ) &&
      !await claimMetaEventDelivery(
        input.name,
        input.eventId
      )
    ) return false;

    const response = await fetch(
      `https://graph.facebook.com/${version}/${pixelId}/events`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...(process.env.META_TEST_EVENT_CODE
            ? {
                test_event_code:
                  process.env.META_TEST_EVENT_CODE,
              }
            : {}),
          data: [{
            event_name: input.name,
            event_time: input.eventTime,
            event_id: input.eventId,
            action_source: 'website',
            event_source_url: url.href,
            user_data: userData,
            ...(input.name === 'CompleteRegistration' &&
                input.registrationType
              ? {
                  custom_data: {
                    content_name:
                      input.registrationType === 'account'
                        ? 'Account Registration'
                        : 'Event Registration',
                  },
                }
              : {}),
          }],
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      }
    );

    const result = await response.json();

    console.info('[META_CAPI_RESULT]', {
      event: input.name,
      registrationType: input.registrationType,
      httpStatus: response.status,
      eventsReceived: result.events_received ?? 0,
      errorCode: result.error?.code ?? null,
      errorSubcode: result.error?.error_subcode ?? null,
    });

    return response.ok && result.events_received === 1;
  } catch {
    return skip('delivery_exception');
  }
}
