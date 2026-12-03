import { NextResponse } from 'next/server';
import {
  requirePortalAccess,
} from '@/services/account-authorization.service';
import { syncPublicProfile } from '@/services/public-profile.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  const authorization = request.headers.get('authorization');

  if (!authorization?.startsWith('Bearer ')) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 }
    );
  }

  const token = authorization.slice(7).trim();

  if (!token) {
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401 }
    );
  }

  try {
    let uid: string;

    try {
      const account = await requirePortalAccess(token, 'startup');
      uid = account.uid;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : '';

      if (message === 'UNAUTHENTICATED') {
        return NextResponse.json(
          { error: 'UNAUTHORIZED' },
          { status: 401 }
        );
      }

      if ([
        'ACCOUNT_ACTIVATION_REQUIRED',
        'INVALID_ACCOUNT_ACTIVATION',
        'ACCOUNT_SUSPENDED',
        'ACCOUNT_UNPROVISIONED',
        'STARTUP_PROFILE_REQUIRED',
        'INVALID_STARTUP_PROFILE',
        'INVALID_ACCOUNT_IDENTITY',
        'PORTAL_ACCESS_DENIED',
      ].includes(message)) {
        return NextResponse.json(
          { error: message },
          { status: 403 }
        );
      }

      throw error;
    }

    const result = await syncPublicProfile(uid);

    return NextResponse.json({
      success: true,
      status: result.status,
    });
  } catch {
    console.error('Public profile synchronization failed');

    return NextResponse.json(
      { error: 'Profile synchronization failed' },
      { status: 500 }
    );
  }
}
