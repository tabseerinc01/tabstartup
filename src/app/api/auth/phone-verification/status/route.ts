import {
  otpApiResponse,
  requireOtpApiToken,
} from '@/services/email/email-otp-api.service';

import {
  getPhoneVerificationStatus,
} from '@/services/phone/phone-verification-status.service';

import {
  phoneOtpApiError,
} from '@/services/phone/phone-otp-api.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const token = requireOtpApiToken(request);

    const result =
      await getPhoneVerificationStatus(token);

    return otpApiResponse({
      success: true,
      ...result,
    });

  } catch (error) {
    return phoneOtpApiError(error);
  }
}
