import {
  listManagedEventPromos,
  saveManagedEventPromo,
} from '@/services/event-promo-management.service';

import {
  requireEventApiToken,
  requireEventRevision,
  readEventApiBody,
  eventApiSuccess,
  eventApiFailure,
} from '@/lib/event-admin-api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ eventId: string }>;
};

export async function GET(
  request: Request,
  context: RouteContext
) {
  try {
    const token = requireEventApiToken(request);
    const { eventId } = await context.params;

    return eventApiSuccess(
      await listManagedEventPromos(token, eventId)
    );
  } catch (error) {
    return eventApiFailure(error);
  }
}

export async function POST(
  request: Request,
  context: RouteContext
) {
  try {
    const token = requireEventApiToken(request);
    const { eventId } = await context.params;
    const input = await readEventApiBody(request);

    return eventApiSuccess(
      await saveManagedEventPromo(
        token, eventId, input, null
      ),
      201
    );
  } catch (error) {
    return eventApiFailure(error);
  }
}

export async function PUT(
  request: Request,
  context: RouteContext
) {
  try {
    const token = requireEventApiToken(request);
    const { eventId } = await context.params;
    const revision = requireEventRevision(request);
    const input = await readEventApiBody(request);

    return eventApiSuccess(
      await saveManagedEventPromo(
        token, eventId, input, revision
      )
    );
  } catch (error) {
    return eventApiFailure(error);
  }
}
