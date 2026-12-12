import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';

import {
  requireEventApiToken,
  eventApiFailure,
} from '@/lib/event-admin-api';

import {
  requireEventAdmin,
} from '@/services/event-authorization.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function result(data: object, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'Vary': 'Authorization',
    },
  });
}

export async function POST(request: Request) {
  try {
    const idToken = requireEventApiToken(request);

    await requireEventAdmin(
      idToken,
      'event:view_analytics'
    );
  } catch (error) {
    return eventApiFailure(error);
  }

  if (
    request.headers.get('origin') !==
      'https://tabstartup.com' ||
    request.headers.get('X-Meta-Test') !==
      'confirm'
  ) {
    return result({ error: 'TEST_NOT_AUTHORIZED' }, 403);
  }

  if (
    process.env.META_CAPI_ENABLED !== 'false' ||
    process.env.NEXT_PUBLIC_META_CAPI_ENABLED !== 'false'
  ) {
    return result({ error: 'LIVE_TRACKING_NOT_DISABLED' }, 409);
  }

  const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
  const token = process.env.META_CAPI_ACCESS_TOKEN;
  const version = process.env.META_GRAPH_API_VERSION;
  const testCode = process.env.META_TEST_EVENT_CODE;

  if (
    pixelId !== '2486000315263568' ||
    !token ||
    !version ||
    !/^v\d+\.\d+$/.test(version) ||
    !testCode ||
    !/^TEST\d+$/.test(testCode)
  ) {
    return result({ error: 'TEST_CONFIG_INVALID' }, 503);
  }

  try {
    const response = await fetch(
      `https://graph.facebook.com/${version}/${pixelId}/events`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          test_event_code: testCode,
          data: [{
            event_name: 'PageView',
            event_time: Math.floor(Date.now() / 1000),
            event_id: 'test-' + randomUUID(),
            action_source: 'website',
            event_source_url: 'https://tabstartup.com/',
            user_data: {
              client_user_agent: 'TabStartup-CAPI-Test',
   fbp: 'fb.1.' + Date.now() + '.' +
     Math.floor(Math.random() * 4294967296),
            },
          }],
        }),
        cache: 'no-store',
        signal: AbortSignal.timeout(10000),
      }
    );

    const data = await response.json();

    return result({
      success:
        response.ok && data.events_received === 1,
      metaHttpStatus: response.status,
      eventsReceived: data.events_received ?? 0,
      errorCode: data.error?.code ?? null,
      errorSubcode: data.error?.error_subcode ?? null,
    });
  } catch {
    return result({ error: 'META_CONNECTION_FAILED' }, 502);
  }
}
