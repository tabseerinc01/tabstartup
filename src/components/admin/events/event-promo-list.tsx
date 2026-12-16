'use client';

import {
  type AdminEventPromo,
  type AdminPromoTicket,
  promoMoney,
} from '@/lib/event-promo-admin-client';

import {
  formatEventDate,
} from '@/lib/event-admin-client';

interface Props {
  promos: AdminEventPromo[];
  tickets: AdminPromoTicket[];
  timezone: string;
  editable: boolean;
  busy: boolean;
  onEdit: (promo: AdminEventPromo) => void;
}

function promoStatus(promo: AdminEventPromo): string {
  const now = Date.now();

  if (!promo.active) return 'Inactive';

  if (
    promo.expiresAt !== null &&
    promo.expiresAt <= now
  ) {
    return 'Expired';
  }

  if (
    promo.startsAt !== null &&
    promo.startsAt > now
  ) {
    return 'Scheduled';
  }

  if (
    promo.maxUses !== null &&
    promo.reservedUses + promo.consumedUses >= promo.maxUses
  ) {
    return 'Usage Limit Reached';
  }

  return 'Active';
}

export function EventPromoList({
  promos,
  tickets,
  timezone,
  editable,
  busy,
  onEdit,
}: Props) {
  if (promos.length === 0) {
    return (
      <div className="rounded-2xl border bg-white p-10 text-center">
        <h3 className="font-semibold">
          No Promo Codes
        </h3>
        <p className="mt-2 text-sm text-slate-500">
          Promo codes created for this event will appear here.
        </p>
      </div>
    );
  }

  const ticketNames = new Map(
    tickets.map(({ ticketType }) => [
      ticketType.ticketTypeId,
      ticketType.name,
    ])
  );

  return (
    <div className="space-y-4">
      {promos.map(promo => {
        const status = promoStatus(promo);

        const remaining = promo.maxUses === null
          ? null
          : Math.max(
              0,
              promo.maxUses -
              promo.reservedUses -
              promo.consumedUses
            );

        const discount = promo.discount.type === 'percentage'
          ? promo.discount.percentage + '%'
          : [
              promoMoney(
                promo.discount.bdtAmountMinor,
                'BDT'
              ),
              promoMoney(
                promo.discount.usdAmountMinor,
                'USD'
              ),
            ].join(' / ');

        return (
          <section
            key={promo.promoCodeId}
            className="rounded-2xl border bg-white p-5"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold">
                  {promo.code}
                </h3>

                <p className="mt-1 text-sm text-slate-600">
                  {discount} discount per ticket
                </p>
              </div>

              <div className="flex items-center gap-3">
                <span className={
                  'rounded-full px-3 py-1 text-xs font-medium ' +
                  (status === 'Active'
                    ? 'bg-green-100 text-green-700'
                    : 'bg-slate-100 text-slate-700')
                }>
                  {status}
                </span>

                {editable && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onEdit(promo)}
                    className="rounded-lg border px-3 py-2 text-sm font-medium disabled:opacity-50"
                  >
                    Edit
                  </button>
                )}
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ['Usage Limit', promo.maxUses ?? 'Unlimited'],
                ['Reserved Tickets', promo.reservedUses],
                ['Consumed Tickets', promo.consumedUses],
                ['Remaining Usage', remaining ?? 'Unlimited'],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="rounded-lg bg-slate-50 p-3"
                >
                  <p className="text-xs text-slate-500">
                    {label}
                  </p>
                  <p className="mt-1 text-lg font-semibold">
                    {value}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border p-3">
                <p className="text-xs text-slate-500">
                  Reserved Discount
                </p>
                <p className="mt-1 font-semibold">
                  {promoMoney(
                    promo.reservedDiscountMinor.BDT,
                    'BDT'
                  )}
                  {' / '}
                  {promoMoney(
                    promo.reservedDiscountMinor.USD,
                    'USD'
                  )}
                </p>
              </div>

              <div className="rounded-lg border p-3">
                <p className="text-xs text-slate-500">
                  Total Consumed Discount
                </p>
                <p className="mt-1 font-semibold">
                  {promoMoney(
                    promo.consumedDiscountMinor.BDT,
                    'BDT'
                  )}
                  {' / '}
                  {promoMoney(
                    promo.consumedDiscountMinor.USD,
                    'USD'
                  )}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2 border-t pt-4 text-sm">
              <p>
                <span className="font-medium">
                  Applicable Tickets:
                </span>
                {' '}
                {promo.ticketTypeIds === null
                  ? 'All paid ticket categories'
                  : promo.ticketTypeIds.map(
                      id => ticketNames.get(id) ?? id
                    ).join(', ')}
              </p>

              <p>
                <span className="font-medium">
                  Starts:
                </span>
                {' '}
                {promo.startsAt === null
                  ? 'Immediately'
                  : formatEventDate(
                      promo.startsAt,
                      timezone
                    )}
              </p>

              <p>
                <span className="font-medium">
                  Expires:
                </span>
                {' '}
                {promo.expiresAt === null
                  ? 'No expiry date'
                  : formatEventDate(
                      promo.expiresAt,
                      timezone
                    )}
              </p>

              <p className="text-xs text-slate-500">
                Timezone: {timezone}
              </p>
            </div>
          </section>
        );
      })}
    </div>
  );
}
