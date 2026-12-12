import { after, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import {
  consumeEventRegistrationAttempt,
} from '@/services/event-registration-rate-limit.service';
import { sendMetaEvent } from '@/lib/marketing/meta-capi';
import { readMetaRequestContext } from '@/lib/marketing/meta-request';

export async function POST(request: Request) {
  const done = (reason = 'scheduled') => {
    console.info('[META_PAGE_VIEW]', { reason });
    return new NextResponse(null, { status: 204 });
  };

  if (process.env.META_CAPI_ENABLED !== 'true') {
    return done('disabled');
  }

  if (
    request.headers.get('origin') !==
      'https://tabstartup.com' ||
    request.headers.get('sec-fetch-site') !==
      'same-origin'
  ) return done('origin_check_failed');

  const tracking = readMetaRequestContext(request);

  if (!tracking) return done('consent_missing');

  try {
    const referer = request.headers.get('referer');

    if (!referer) return done('referer_missing');

    const url = new URL(referer);

    if (url.origin !== 'https://tabstartup.com') {
      return done('referer_origin_invalid');
    }

    const path = url.pathname;
    const eventDetails =
      new RegExp('^/events/[a-z0-9-]+$').test(path);

    if (
      path !== '/' &&
      path !== '/events' &&
      !eventDetails
    ) return done('path_not_allowed');

    await consumeEventRegistrationAttempt(
      request,
      'marketing_page_view'
    );

    const sourceUrl = url.origin + path;
    const eventTime = Math.floor(Date.now() / 1000);
    const suppliedEventId =
      request.headers.get('x-meta-event-id');

    const eventId =
      suppliedEventId &&
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i
        .test(suppliedEventId)
        ? suppliedEventId
        : randomUUID();

    after(async () => {
      await sendMetaEvent({
        name: 'PageView',
        eventId,
        eventTime,
        sourceUrl,
        marketingConsent: true,
        ...tracking,
      });

      if (eventDetails) {
        await sendMetaEvent({
          name: 'ViewContent',
          eventId: eventId + '-content',
          eventTime,
          sourceUrl,
          marketingConsent: true,
          ...tracking,
        });
      }
    });
  } catch {
    return done('request_processing_failed');
  }

  return done();
}
