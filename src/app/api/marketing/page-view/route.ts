import { after, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import {
  consumeEventRegistrationAttempt,
} from '@/services/event-registration-rate-limit.service';
import { sendMetaEvent } from '@/lib/marketing/meta-capi';
import { readMetaRequestContext } from '@/lib/marketing/meta-request';

export async function POST(request: Request) {
  const done = () =>
    new NextResponse(null, { status: 204 });

  if (process.env.META_CAPI_ENABLED !== 'true') {
    return done();
  }

  if (
    request.headers.get('origin') !==
      'https://tabstartup.com' ||
    request.headers.get('sec-fetch-site') !==
      'same-origin'
  ) return done();

  const tracking = readMetaRequestContext(request);

  if (!tracking) return done();

  try {
    const referer = request.headers.get('referer');

    if (!referer) return done();

    const url = new URL(referer);

    if (url.origin !== 'https://tabstartup.com') {
      return done();
    }

    const path = url.pathname;
    const eventDetails =
      new RegExp('^/events/[a-z0-9-]+$').test(path);

    if (
      path !== '/' &&
      path !== '/events' &&
      !eventDetails
    ) return done();

    await consumeEventRegistrationAttempt(
      request,
      'marketing_page_view'
    );

    const sourceUrl = url.origin + path;
    const eventTime = Math.floor(Date.now() / 1000);
    const eventId = randomUUID();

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
    return done();
  }

  return done();
}
