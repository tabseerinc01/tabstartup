import {
  recoverVerifiedAccountActivation,
} from '@/services/account-activation-recovery.service';

import {
  otpApiResponse,
  otpApiError,
  requireOtpApiToken,
  requireOtpApiEnabled,
  validateOtpSendRequest,
} from '@/services/email/email-otp-api.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  try {
    requireOtpApiEnabled();

    const idToken = requireOtpApiToken(request);

    await validateOtpSendRequest(request);

    const updated =
      await recoverVerifiedAccountActivation(idToken);

    return otpApiResponse({
      success: true,
      updated,
    });
  } catch (error) {
    return otpApiError(error);
  }
}
