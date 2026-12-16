'use client';

import {
  type PromoFormValues,
  type AdminPromoTicket,
  promoMoney,
} from '@/lib/event-promo-admin-client';

interface Props {
  values: PromoFormValues;
  tickets: AdminPromoTicket[];
  editing: boolean;
  saving: boolean;
  onChange: (values: PromoFormValues) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

const inputClass =
  'w-full rounded-lg border bg-white px-3 py-2 text-sm disabled:bg-slate-100';

export function EventPromoForm({
  values,
  tickets,
  editing,
  saving,
  onChange,
  onSubmit,
  onCancel,
}: Props) {
  const paidTickets = tickets.filter(
    item => item.ticketType.pricingType === 'paid'
  );

  function update<K extends keyof PromoFormValues>(
    key: K,
    value: PromoFormValues[K]
  ) {
    onChange({ ...values, [key]: value });
  }

  return (
    <form
      className="rounded-2xl border bg-white p-5"
      onSubmit={event => {
        event.preventDefault();
        if (!saving) onSubmit();
      }}
    >
      <h2 className="mb-5 text-lg font-semibold">
        {editing ? 'Edit Promo Code' : 'Create Promo Code'}
      </h2>

      <fieldset disabled={saving} className="space-y-5">
        <label className="block space-y-1">
          <span className="text-sm font-medium">Promo Code</span>
          <input
            className={inputClass}
            value={values.code}
            disabled={editing || saving}
            maxLength={32}
            required
            placeholder="WELCOME2027"
            onChange={e =>
              update('code', e.target.value.toUpperCase())
            }
          />
          <span className="text-xs text-slate-500">
            Code cannot be changed after creation.
          </span>
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-medium">Discount Type</span>
          <select
            className={inputClass}
            value={values.discountType}
            onChange={e =>
              update(
                'discountType',
                e.target.value === 'fixed'
                  ? 'fixed'
                  : 'percentage'
              )
            }
          >
            <option value="percentage">Percentage</option>
            <option value="fixed">Fixed Amount</option>
          </select>
        </label>

        {values.discountType === 'percentage' ? (
          <label className="block space-y-1">
            <span className="text-sm font-medium">
              Discount Percentage
            </span>
            <input
              className={inputClass}
              type="number"
              min="1"
              max="100"
              step="1"
              required
              value={values.percentage}
              onChange={e =>
                update('percentage', e.target.value)
              }
            />
          </label>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-sm font-medium">
                BDT Discount per Ticket
              </span>
              <input
                className={inputClass}
                type="number"
                min="0"
                step="0.01"
                value={values.bdtAmount}
                onChange={e =>
                  update('bdtAmount', e.target.value)
                }
              />
            </label>

            <label className="block space-y-1">
              <span className="text-sm font-medium">
                USD Discount per Ticket
              </span>
              <input
                className={inputClass}
                type="number"
                min="0"
                step="0.01"
                value={values.usdAmount}
                onChange={e =>
                  update('usdAmount', e.target.value)
                }
              />
              <span className="text-xs text-slate-500">
                USD payments are currently unavailable.
              </span>
            </label>
          </div>
        )}

        <div className="space-y-3">
          <h3 className="text-sm font-medium">
            Applicable Ticket Categories
          </h3>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={values.allTickets}
              onChange={e =>
                update('allTickets', e.target.checked)
              }
            />
            All paid ticket categories
          </label>

          {!values.allTickets && (
            <div className="space-y-2 rounded-lg border p-3">
              {paidTickets.length === 0 && (
                <p className="text-sm text-slate-500">
                  No paid ticket categories available.
                </p>
              )}

              {paidTickets.map(({ ticketType: ticket }) => (
                <label
                  key={ticket.ticketTypeId}
                  className="flex items-start gap-3 rounded-lg border p-3"
                >
                  <input
                    type="checkbox"
                    checked={values.ticketTypeIds.includes(
                      ticket.ticketTypeId
                    )}
                    onChange={e =>
                      update(
                        'ticketTypeIds',
                        e.target.checked
                          ? [...values.ticketTypeIds, ticket.ticketTypeId]
                          : values.ticketTypeIds.filter(
                              id => id !== ticket.ticketTypeId
                            )
                      )
                    }
                  />

                  <span className="text-sm">
                    <span className="block font-medium">
                      {ticket.name}
                    </span>
                    <span className="text-slate-500">
                      {promoMoney(ticket.price.bdtAmountMinor, 'BDT')}
                      {' / '}
                      {promoMoney(ticket.price.usdAmountMinor, 'USD')}
                      {' - '}
                      {ticket.status}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>

        <label className="block space-y-1">
          <span className="text-sm font-medium">
            Maximum Ticket Usage
          </span>
          <input
            className={inputClass}
            type="number"
            min="1"
            step="1"
            placeholder="Unlimited"
            value={values.maxUses}
            onChange={e =>
              update('maxUses', e.target.value)
            }
          />
          <span className="text-xs text-slate-500">
            Usage is counted per ticket, not per order.
            Leave empty for unlimited usage.
          </span>
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-sm font-medium">
              Start Date (Optional)
            </span>
            <input
              className={inputClass}
              type="datetime-local"
              value={values.startsAt}
              onChange={e =>
                update('startsAt', e.target.value)
              }
            />
          </label>

          <label className="block space-y-1">
            <span className="text-sm font-medium">
              Expiry Date (Optional)
            </span>
            <input
              className={inputClass}
              type="datetime-local"
              value={values.expiresAt}
              onChange={e =>
                update('expiresAt', e.target.value)
              }
            />
          </label>
        </div>

        <p className="text-xs text-slate-500">
          Dates use your browser's local timezone.
        </p>

        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={values.active}
            onChange={e =>
              update('active', e.target.checked)
            }
          />
          Active Promo Code
        </label>

        <div className="flex flex-wrap gap-3 border-t pt-4">
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {saving
              ? 'Saving...'
              : editing
                ? 'Save Changes'
                : 'Create Promo Code'}
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="rounded-lg border px-5 py-2 text-sm font-medium"
          >
            Cancel
          </button>
        </div>
      </fieldset>
    </form>
  );
}
