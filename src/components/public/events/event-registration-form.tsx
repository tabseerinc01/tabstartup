'use client';

import { isValidWhatsAppContact } from '@/lib/phone-number';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';

import Link from 'next/link';

import {
  useRouter,
} from 'next/navigation';

import {
  onAuthStateChanged,
  type User,
} from 'firebase/auth';

import { useAuth } from '@/firebase';

import type {
  PublicEventDetails,
  PublicEventTicket,
} from '@/services/public-event.service';

type Currency = 'USD' | 'BDT';

type Participant = {
  fullName: string;
  email: string;
  phone: string;
  whatsappNumber: string;
  organization: string;
  designation: string;
};

type RegistrationResponse = {
  orderId: string;
  eventId: string;
  status: string;
  paymentRequired: boolean;
  replayed: boolean;
};

type PromoQuote = {
  code: string;
  currency: Currency;
  quantity: number;
  originalUnitAmountMinor: number;
  originalTotalAmountMinor: number;
  discountAmountMinor: number;
  payableAmountMinor: number;
};

type AppliedPromo = {
  fingerprint: string;
  quote: PromoQuote;
};

type Attempt = {
  fingerprint: string;
  key: string;
};

const fieldClass =
  'w-full rounded-lg border bg-background px-3 py-2 text-sm';

const errorMessages: Record<string, string> = {
  PROMO_NOT_AVAILABLE:
    'This promo code is invalid, inactive or expired.',

  PROMO_TICKET_NOT_ELIGIBLE:
    'This promo code does not apply to the selected ticket.',

  PROMO_DISCOUNT_NOT_AVAILABLE:
    'This discount is unavailable for the selected currency.',

  PROMO_USAGE_LIMIT_EXCEEDED:
    'This promo code has insufficient remaining ticket usage.',

  PROMO_PRICE_CHANGED:
    'The discount has changed. Please apply the promo code again.',

  PROMO_REDEMPTION_CONFLICT:
    'The promo code could not be safely processed.',

  EMAIL_VERIFICATION_REQUIRED:
    'Please verify your account email before registering.',

  EVENT_POLICIES_CHANGED:
    'Event policies have changed. Reload the page and review them.',

  TICKET_PRICE_CHANGED:
    'Ticket pricing has changed. Reload the page before continuing.',

  INSUFFICIENT_TICKET_INVENTORY:
    'There are not enough tickets available.',

  REGISTRATION_NOT_OPEN:
    'Registration is currently closed.',

  TICKET_UNAVAILABLE:
    'This ticket is no longer available.',

  REGISTRATION_RATE_LIMIT_EXCEEDED:
    'Too many requests. Please try again later.',

  REGISTRATION_REQUEST_CONFLICT:
    'Your previous request could not be safely retried.',

  ACCOUNT_ACCESS_DENIED:
    'Your account cannot complete this registration.',

  GUEST_REGISTRATION_DISABLED:
    'Please sign in to register for this event.',

  UNAUTHENTICATED:
    'Your session has expired. Please sign in or reload the page.',

  INVALID_REGISTRATION_INPUT:
    'Please review your registration information.',

  REGISTRATION_TEMPORARILY_UNAVAILABLE:
    'Registration is temporarily unavailable.',

  PAYMENT_PROVIDER_UNAVAILABLE:
    'bKash payment is temporarily unavailable. Please try again later. No payment is required until your order is created.',

  PAYMENT_UNAVAILABLE:
    'Payment is unavailable for this registration.',

  PAYMENT_SERVICE_UNAVAILABLE:
    'The payment service is temporarily unavailable. Please try again later.',
};

function emptyParticipant(): Participant {
  return {
    fullName: '',
    email: '',
    phone: '',
    whatsappNumber: '',
    organization: '',
    designation: '',
  };
}

function formatMoney(
  amountMinor: number,
  currency: Currency
): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
  }).format(amountMinor / 100);
}

async function readApiResponse<T>(
  response: Response
): Promise<T> {
  const body = await response.json();

  if (
    !response.ok ||
    body?.success !== true
  ) {
    throw new Error(
      typeof body?.error === 'string'
        ? body.error
        : 'REGISTRATION_SERVICE_UNAVAILABLE'
    );
  }

  return body.data as T;
}

export function EventRegistrationForm({
  event,
  tickets,
  initialTicketId,
}: {
  event: PublicEventDetails;
  tickets: PublicEventTicket[];
  initialTicketId: string | null;
}) {
  const router = useRouter();

  const auth = useAuth();

  const initialTicket =
    tickets.find(
      ticket => ticket.ticketTypeId === initialTicketId
    ) ?? tickets[0];

  const [ticketId, setTicketId] = useState(
    initialTicket.ticketTypeId
  );

  const [currency, setCurrency] =
    useState<Currency>('BDT');

  const [quantity, setQuantity] =
    useState(1);

  const [participants, setParticipants] =
    useState<Participant[]>([
      emptyParticipant(),
    ]);

  const [purchaserEmail, setPurchaserEmail] =
    useState('');

  const [registerForSomeoneElse, setRegisterForSomeoneElse] =
    useState(false);

  const usePurchaserEmail =
    quantity === 1 && !registerForSomeoneElse;

  const [acceptedTerms, setAcceptedTerms] =
    useState(false);

  const [user, setUser] =
    useState<User | null>(null);

  const [authReady, setAuthReady] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState('');

  const [promoCode, setPromoCode] = useState('');

  const [appliedPromo, setAppliedPromo] =
    useState<AppliedPromo | null>(null);

  const [promoBusy, setPromoBusy] = useState(false);

  const [promoError, setPromoError] = useState('');

  const promoLock = useRef(false);

  const submitLock = useRef(false);

  const attempt = useRef<Attempt | null>(null);

  useEffect(() => {
    return onAuthStateChanged(auth, current => {
      setUser(current);

      if (current?.email) {
        setPurchaserEmail(current.email);
      }

      setAuthReady(true);
    });
  }, [auth]);

  const ticket =
    tickets.find(
      item => item.ticketTypeId === ticketId
    ) ?? initialTicket;

  const isFree =
    ticket.pricingType === 'free';

  const maxQuantity = Math.min(
    event.maxTicketsPerOrder,
    ticket.maxPerOrder,
    20
  );

  const unitAmountMinor = isFree
    ? 0
    : currency === 'USD'
      ? ticket.price.usdAmountMinor
      : ticket.price.bdtAmountMinor;

  const totalAmountMinor =
    unitAmountMinor * quantity;

  const promoFingerprint = JSON.stringify({
    eventSlug: event.slug,
    ticketTypeId: ticket.ticketTypeId,
    currency,
    quantity,
    unitAmountMinor,
    actor: user?.uid ?? 'guest',
    code: promoCode.trim().toUpperCase(),
  });

  const validPromo =
    !isFree &&
    appliedPromo?.fingerprint === promoFingerprint
      ? appliedPromo.quote
      : null;

  const discountAmountMinor =
    validPromo?.discountAmountMinor ?? 0;

  const payableAmountMinor =
    totalAmountMinor - discountAmountMinor;

  const promoNeedsValidation =
    !isFree &&
    promoCode.trim() !== '' &&
    validPromo === null;

  function invalidatePromoQuote() {
    setAppliedPromo(null);
    setPromoError('');
    setError('');
  }

  function changeQuantity(value: number) {
    invalidatePromoQuote();
    const next = Math.max(
      1,
      Math.min(value, maxQuantity)
    );

    setQuantity(next);

    setParticipants(previous =>
      Array.from(
        { length: next },
        (_, index) =>
          previous[index] ?? emptyParticipant()
      )
    );
  }

  function changeTicket(value: string) {
    const next = tickets.find(
      item => item.ticketTypeId === value
    );

    if (!next) return;

    invalidatePromoQuote();

    if (next.pricingType === 'free') {
      setPromoCode('');
    }

    setTicketId(value);

    const nextQuantity = Math.min(
      quantity,
      next.maxPerOrder,
      event.maxTicketsPerOrder
    );

    setQuantity(nextQuantity);

    setParticipants(previous =>
      previous.slice(0, nextQuantity)
    );
  }

  function changeCurrency(value: Currency) {
    invalidatePromoQuote();
    setCurrency(value);
  }

  function updateParticipant(
    index: number,
    field: keyof Participant,
    value: string
  ) {
    setParticipants(previous =>
      previous.map((participant, i) =>
        i === index
          ? { ...participant, [field]: value }
          : participant
      )
    );
  }

  async function getRegistrationHeaders(): Promise<
    Record<string, string>
  > {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  const currentUser =
    auth.currentUser;

  if (currentUser !== user) {
    throw new Error('UNAUTHENTICATED');
  }

  if (user) {
    if (!user.emailVerified || !user.email) {
      throw new Error('EMAIL_VERIFICATION_REQUIRED');
    }

    headers.Authorization =
      `Bearer ${await user.getIdToken()}`;
  } else {
    const guestResponse = await fetch(
      '/api/events/guest-session',
      {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
      }
    );

    await readApiResponse(guestResponse);
  }


    return headers;
  }

  async function applyPromo() {
    if (
      promoLock.current ||
      submitLock.current ||
      !authReady ||
      isFree
    ) {
      return;
    }

    const code = promoCode.trim().toUpperCase();

    setPromoError('');
    setAppliedPromo(null);

    if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) {
      setPromoError('Enter a valid promo code.');
      return;
    }

    if (!user && !event.allowGuestRegistration) {
      setPromoError(
        errorMessages.GUEST_REGISTRATION_DISABLED
      );
      return;
    }

    promoLock.current = true;
    setPromoBusy(true);

    try {
      const headers = await getRegistrationHeaders();

      const response = await fetch(
        '/api/events/promos/validate',
        {
          method: 'POST',
          headers,
          credentials: 'same-origin',
          cache: 'no-store',
          body: JSON.stringify({
            eventSlug: event.slug,
            ticketTypeId: ticket.ticketTypeId,
            quantity,
            currency,
            expectedUnitAmountMinor: unitAmountMinor,
            promoCode: code,
          }),
        }
      );

      const quote =
        await readApiResponse<PromoQuote>(response);

      if (
        !quote ||
        quote.code !== code ||
        quote.currency !== currency ||
        quote.quantity !== quantity ||
        quote.originalUnitAmountMinor !== unitAmountMinor ||
        quote.originalTotalAmountMinor !== totalAmountMinor ||
        !Number.isSafeInteger(quote.discountAmountMinor) ||
        !Number.isSafeInteger(quote.payableAmountMinor) ||
        quote.discountAmountMinor <= 0 ||
        quote.discountAmountMinor > totalAmountMinor ||
        quote.payableAmountMinor < 0 ||
        quote.payableAmountMinor !==
          totalAmountMinor - quote.discountAmountMinor
      ) {
        throw new Error('INVALID_PROMO_QUOTE');
      }

      if (auth.currentUser !== user) {
        throw new Error('UNAUTHENTICATED');
      }

      setAppliedPromo({
        fingerprint: promoFingerprint,
        quote,
      });
    } catch (failure) {
      const code =
        failure instanceof Error
          ? failure.message
          : '';

      setPromoError(
        errorMessages[code] ??
        'Unable to validate the promo code. Please try again.'
      );
    } finally {
      promoLock.current = false;
      setPromoBusy(false);
    }
  }

  function removePromo() {
    if (promoLock.current || submitLock.current) {
      return;
    }

    setPromoCode('');
    setAppliedPromo(null);
    setPromoError('');
  }

  async function submit(
    submitEvent: FormEvent<HTMLFormElement>
  ) {
    submitEvent.preventDefault();

    if (
      submitLock.current ||
      promoLock.current ||
      !authReady ||
      !acceptedTerms
    ) {
      return;
    }

    if (!user && !event.allowGuestRegistration) {
      setError(errorMessages.GUEST_REGISTRATION_DISABLED);
      return;
    }

    if (
      !Number.isSafeInteger(totalAmountMinor) ||
      totalAmountMinor < 0
    ) {
      setError('Invalid ticket amount.');
      return;
    }

    if (promoNeedsValidation) {
      setError(
        'Apply or remove the promo code before continuing.'
      );
      return;
    }

    if (
      !Number.isSafeInteger(payableAmountMinor) ||
      payableAmountMinor < 0 ||
      payableAmountMinor > totalAmountMinor
    ) {
      setError('Invalid payable amount.');
      return;
    }

    const invalidContactIndex = participants.findIndex(
      item => !isValidWhatsAppContact(item.whatsappNumber)
    );

    if (invalidContactIndex !== -1) {
      setError(
        'Please enter a valid WhatsApp number for participant ' +
        (invalidContactIndex + 1) +
        '. Example: 01712345678 or +8801712345678.'
      );
      return;
    }

    submitLock.current = true;

    setBusy(true);
    setError('');

    try {
      const headers = await getRegistrationHeaders();

      const payload = {
        eventSlug: event.slug,
        ticketTypeId: ticket.ticketTypeId,
        quantity,
        currency: isFree ? null : currency,

        purchaserEmail:
          user?.email ?? purchaserEmail.trim(),

        participants: participants.map(item => ({
          fullName: item.fullName.trim(),
          email: usePurchaserEmail
            ? (user?.email ?? purchaserEmail.trim())
            : item.email.trim(),
          phone: item.phone.trim() || null,
          whatsappNumber: item.whatsappNumber.trim(),
          organization:
            item.organization.trim() || null,
          designation:
            item.designation.trim() || null,
        })),

        acceptedTerms: true,

        termsHash: event.termsHash,

        refundPolicyHash:
          event.refundPolicyHash,

        expectedUnitAmountMinor:
          unitAmountMinor,

        ...(validPromo !== null
          ? {
              promoCode: validPromo.code,
              expectedPayableAmountMinor:
                validPromo.payableAmountMinor,
            }
          : {}),
      };

      const fingerprint = JSON.stringify({
        actor: user?.uid ?? 'guest',
        payload,
      });

      if (
        !attempt.current ||
        attempt.current.fingerprint !== fingerprint
      ) {
        attempt.current = {
          fingerprint,
          key: crypto.randomUUID(),
        };
      }

      const response = await fetch(
        '/api/events/registrations',
        {
          method: 'POST',
          headers,
          credentials: 'same-origin',
          cache: 'no-store',

          body: JSON.stringify({
            ...payload,
            idempotencyKey: attempt.current.key,
          }),
        }
      );

      const result =
        await readApiResponse<RegistrationResponse>(
          response
        );

      if (
        typeof result.orderId !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(result.orderId) ||
        result.eventId !== event.eventId
      ) {
        throw new Error(
          'REGISTRATION_SERVICE_UNAVAILABLE'
        );
      }

      router.replace(
        `/events/orders/${encodeURIComponent(result.orderId)}`
      );
    } catch (failure) {
      const code =
        failure instanceof Error
          ? failure.message
          : '';

      setError(
        code === 'EMAIL_VERIFICATION_REQUIRED'
          ? 'Please verify your account email before registering.'
          : errorMessages[code] ??
            'Registration could not be completed. Please retry without changing your details.'
      );

      submitLock.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <fieldset
        disabled={busy || promoBusy || !authReady}
        className="grid gap-6 lg:grid-cols-[1fr_340px]"
      >
        <div className="space-y-6">
          <section className="space-y-4 rounded-2xl border bg-card p-6">
            <h2 className="text-xl font-semibold">
              Select tickets
            </h2>

            <label className="block space-y-2">
              <span className="text-sm font-medium">
                Ticket category
              </span>

              <select
                className={fieldClass}
                value={ticketId}
                onChange={e =>
                  changeTicket(e.target.value)
                }
              >
                {tickets.map(item => (
                  <option
                    key={item.ticketTypeId}
                    value={item.ticketTypeId}
                  >
                    {item.name} — {item.attendanceMode}
                  </option>
                ))}
              </select>
            </label>

            {ticket.description && (
              <p className="text-sm text-muted-foreground">
                {ticket.description}
              </p>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block space-y-2">
                <span className="text-sm font-medium">
                  Quantity
                </span>

                <select
                  className={fieldClass}
                  value={quantity}
                  onChange={e =>
                    changeQuantity(Number(e.target.value))
                  }
                >
                  {Array.from(
                    { length: maxQuantity },
                    (_, index) => index + 1
                  ).map(value => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>

              {!isFree && (
                <label className="block space-y-2">
                  <span className="text-sm font-medium">
                    Currency
                  </span>

                  <select
                    className={fieldClass}
                    value={currency}
                    onChange={e =>
                      changeCurrency(
                        e.target.value as Currency
                      )
                    }
                  >
                    {/* USD disabled for bKash-first launch. */}
                    <option value="BDT">BDT</option>
                  </select>
                </label>
              )}
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border bg-card p-6">
            <h2 className="text-xl font-semibold">
              Purchaser information
            </h2>

            {!authReady ? (
              <p className="text-sm">Loading account...</p>
            ) : user ? (
              <p className="text-sm text-muted-foreground">
                Signed in as {user.email}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">
                {event.allowGuestRegistration
                  ? 'Continue as a guest or sign in.'
                  : 'You must sign in to register.'}

                {' '}

                <Link
                  href="/login"
                  className="text-primary hover:underline"
                >
                  Sign in
                </Link>
              </p>
            )}

            <label className="block space-y-2">
              <span className="text-sm font-medium">
                {usePurchaserEmail ? 'Email address' : 'Purchaser email'}
              </span>

              <input
                type="email"
                required
                maxLength={254}
                className={fieldClass}
                value={purchaserEmail}
                readOnly={Boolean(user)}
                onChange={e =>
                  setPurchaserEmail(e.target.value)
                }
              />
            </label>
          </section>

          {quantity === 1 && (
            <label className="flex items-center gap-3 rounded-xl border bg-card p-4 text-sm">
              <input
                type="checkbox"
                checked={registerForSomeoneElse}
                onChange={e =>
                  setRegisterForSomeoneElse(e.target.checked)
                }
              />
              I am registering for someone else
            </label>
          )}

          {participants.map((participant, index) => (
            <section
              key={index}
              className="space-y-4 rounded-2xl border bg-card p-6"
            >
              <h2 className="text-lg font-semibold">
                Participant {index + 1}
              </h2>

              {([
                ['fullName', 'Full name', 'text', 150, true],
                ['email', 'Email address', 'email', 254, true],
                ['phone', 'Mobile number (optional)', 'tel', 40, false],
                ['whatsappNumber', 'WhatsApp number (required)', 'tel', 40, true],
                ['organization', 'Organization (optional)', 'text', 200, false],
                ['designation', 'Designation (optional)', 'text', 150, false],
              ] as const).filter(
                ([field]) => field !== 'email' || !usePurchaserEmail
              ).map(
                ([field, label, type, maxLength, required]) => (
                  <label
                    key={field}
                    className="block space-y-2"
                  >
                    <span className="text-sm font-medium">
                      {label}
                    </span>

                    <input
                      className={fieldClass}
                      type={type}
                      required={required}
                      maxLength={maxLength}
                      placeholder={
                        field === 'whatsappNumber'
                          ? '01712345678 or +8801712345678'
                          : undefined
                      }
                      value={participant[field]}
                      onChange={e =>
                        updateParticipant(
                          index,
                          field,
                          e.target.value
                        )
                      }
                    />
                  </label>
                )
              )}
            </section>
          ))}

          <section className="space-y-4 rounded-2xl border bg-card p-6">
            <h2 className="text-lg font-semibold">
              Event policies
            </h2>

            <details className="rounded-lg border p-4">
              <summary className="cursor-pointer font-medium">
                Terms & Conditions
              </summary>

              <p className="mt-3 whitespace-pre-wrap break-words text-sm">
                {event.terms || 'No additional event terms.'}
              </p>
            </details>

            <details className="rounded-lg border p-4">
              <summary className="cursor-pointer font-medium">
                Refund Policy
              </summary>

              <p className="mt-3 whitespace-pre-wrap break-words text-sm">
                {event.refundPolicy || 'No additional refund policy.'}
              </p>
            </details>

            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                required
                checked={acceptedTerms}
                onChange={e =>
                  setAcceptedTerms(e.target.checked)
                }
                className="mt-1"
              />

              <span>
                I accept the event Terms & Conditions
                and Refund Policy.
              </span>
            </label>
          </section>
        </div>

        <aside>
          <section className="space-y-5 rounded-2xl border bg-card p-6 lg:sticky lg:top-24">
            <h2 className="text-xl font-semibold">
              Order summary
            </h2>

            <div>
              <p className="font-medium">{ticket.name}</p>

              <p className="text-sm text-muted-foreground">
                {quantity} ticket(s)
              </p>
            </div>

            <div className="flex justify-between text-sm">
              <span>Unit price</span>

              <span>
                {isFree
                  ? 'Free'
                  : formatMoney(unitAmountMinor, currency)}
              </span>
            </div>

            {!isFree && (
              <div className="space-y-3 border-t pt-4">
                <label
                  htmlFor="event-promo-code"
                  className="text-sm font-medium"
                >
                  Promo Code (Optional)
                </label>

                <div className="flex gap-2">
                  <input
                    id="event-promo-code"
                    type="text"
                    className={fieldClass + ' min-w-0 uppercase'}
                    placeholder="Enter promo code"
                    maxLength={32}
                    autoComplete="off"
                    spellCheck={false}
                    value={promoCode}
                    readOnly={validPromo !== null}
                    onChange={e => {
                      setPromoCode(e.target.value.toUpperCase());
                      setAppliedPromo(null);
                      setPromoError('');
                      setError('');
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();

                        if (!validPromo && promoCode.trim()) {
                          void applyPromo();
                        }
                      }
                    }}
                  />

                  {validPromo === null && (
                    <button
                      type="button"
                      disabled={
                        busy ||
                        promoBusy ||
                        !authReady ||
                        !promoCode.trim()
                      }
                      onClick={() => void applyPromo()}
                      className="shrink-0 rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50"
                    >
                      {promoBusy ? 'Checking...' : 'Apply'}
                    </button>
                  )}
                </div>

                {promoCode.trim() !== '' && (
                  <button
                    type="button"
                    disabled={busy || promoBusy}
                    onClick={() => {
                      removePromo();
                      setError('');
                    }}
                    className="text-sm text-muted-foreground underline"
                  >
                    Remove promo code
                  </button>
                )}

                {validPromo !== null && (
                  <p
                    role="status"
                    className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700"
                  >
                    Promo code applied successfully.
                    {' '}
                    You save {formatMoney(discountAmountMinor, currency)}.
                  </p>
                )}

                {promoError && (
                  <p
                    role="alert"
                    className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive"
                  >
                    {promoError}
                  </p>
                )}

                {promoNeedsValidation && !promoError && !promoBusy && (
                  <p className="text-xs text-muted-foreground">
                    Apply or remove the promo code before continuing.
                  </p>
                )}
              </div>
            )}

            {payableAmountMinor > 0 && (
              <div className="flex justify-between text-sm">
                <span>Payment method</span>

                <span className="font-medium">
                  {currency === 'USD' ? 'TabEdge' : 'bKash'}
                </span>
              </div>
            )}

            {validPromo !== null && (
              <div className="space-y-3 border-t pt-4 text-sm">
                <div className="flex justify-between gap-3">
                  <span>Original subtotal</span>
                  <span>
                    {formatMoney(totalAmountMinor, currency)}
                  </span>
                </div>

                <div className="flex justify-between gap-3 text-green-700">
                  <span>Promo discount ({validPromo.code})</span>
                  <span>
                    -{formatMoney(discountAmountMinor, currency)}
                  </span>
                </div>
              </div>
            )}

            <div className="flex justify-between border-t pt-4 font-semibold">
              <span>Total payable</span>

              <span>
                {isFree
                  ? 'Free'
                  : formatMoney(payableAmountMinor, currency)}
              </span>
            </div>

            {validPromo !== null && payableAmountMinor === 0 && (
              <p
                role="status"
                className="rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-700"
              >
                Your promo discount covers the full ticket price.
                No payment is required.
              </p>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-destructive/30 p-3 text-sm text-destructive"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={
                busy ||
                promoBusy ||
                promoNeedsValidation ||
                !authReady ||
                !acceptedTerms ||
                (!user && !event.allowGuestRegistration)
              }
              className="w-full rounded-lg bg-primary px-4 py-3 font-medium text-primary-foreground disabled:opacity-50"
            >
              {busy
                ? 'Processing...'
                : payableAmountMinor === 0
                  ? 'Confirm registration'
                  : 'Continue to payment'}
            </button>

            <p className="text-xs text-muted-foreground">
              Ticket availability and pricing are verified
              securely before your order is created.
            </p>
          </section>
        </aside>
      </fieldset>
    </form>
  );
}
