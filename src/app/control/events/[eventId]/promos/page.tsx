'use client';

import { useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

import {
  ArrowLeft,
  Loader2,
  Plus,
  RefreshCw,
} from 'lucide-react';

import { useUser } from '@/firebase';

import {
  eventAdminRequest,
  type AdminEventSummary,
} from '@/lib/event-admin-client';

import {
  type AdminEventPromo,
  type AdminPromoTicket,
  type PromoFormValues,
  defaultPromoFormValues,
  restorePromoForm,
  buildPromoPayload,
  promoErrorLabel,
} from '@/lib/event-promo-admin-client';

import {
  EventPromoForm,
} from '@/components/admin/events/event-promo-form';

import {
  EventPromoList,
} from '@/components/admin/events/event-promo-list';

export default function AdminEventPromosPage() {
  const { user } = useUser();
  const params = useParams<{ eventId: string }>();

  const eventId = params.eventId;

  const pagePath =
    '/control/events/' + encodeURIComponent(eventId);

  const endpoint =
    '/api/control/events/' + encodeURIComponent(eventId);

  const [event, setEvent] =
    useState<AdminEventSummary | null>(null);

  const [tickets, setTickets] =
    useState<AdminPromoTicket[]>([]);

  const [promos, setPromos] =
    useState<AdminEventPromo[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [formOpen, setFormOpen] = useState(false);

  const [editing, setEditing] =
    useState<AdminEventPromo | null>(null);

  const [values, setValues] =
    useState<PromoFormValues>(defaultPromoFormValues);

  const savingRef = useRef(false);

  useEffect(() => {
    if (!user) return;

    const controller = new AbortController();

    setLoading(true);
    setLoadError('');

    const options = { signal: controller.signal };

    Promise.all([
      eventAdminRequest<{ event: AdminEventSummary }>(
        user, endpoint, options
      ),
      eventAdminRequest<AdminPromoTicket[]>(
        user, endpoint + '/tickets', options
      ),
      eventAdminRequest<AdminEventPromo[]>(
        user, endpoint + '/promos', options
      ),
    ]).then(([managed, ticketList, promoList]) => {
      if (controller.signal.aborted) return;

      setEvent(managed.event);
      setTickets(ticketList);
      setPromos(promoList);
    }).catch(error => {
      if (!controller.signal.aborted) {
        setLoadError(promoErrorLabel(error));
      }
    }).finally(() => {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    });

    return () => controller.abort();
  }, [user, endpoint, refreshKey]);

  const editable =
    event?.status === 'published' &&
    event.endsAt > Date.now();

  function openCreate() {
    if (!editable || savingRef.current) return;

    setEditing(null);
    setValues(defaultPromoFormValues());
    setActionError('');
    setNotice('');
    setFormOpen(true);
  }

  function openEdit(promo: AdminEventPromo) {
    if (!editable || savingRef.current) return;

    setEditing(promo);
    setValues(restorePromoForm(promo));
    setActionError('');
    setNotice('');
    setFormOpen(true);
  }

  function closeForm() {
    if (savingRef.current) return;

    setFormOpen(false);
    setEditing(null);
    setActionError('');
  }

  async function savePromo() {
    if (!user || !editable || savingRef.current) return;

    savingRef.current = true;
    setSaving(true);
    setActionError('');
    setNotice('');

    try {
      const payload = buildPromoPayload(values);

      if (editing && payload.code !== editing.code) {
        throw new Error('Promo code cannot be changed.');
      }

      await eventAdminRequest<AdminEventPromo>(
        user,
        endpoint + '/promos',
        {
          method: editing ? 'PUT' : 'POST',
          body: payload,
          ...(editing
            ? { expectedUpdatedAtMs: editing.updatedAt }
            : {}),
        }
      );

      setNotice(
        editing
          ? 'Promo code updated successfully.'
          : 'Promo code created successfully.'
      );

      setFormOpen(false);
      setEditing(null);
      setRefreshKey(key => key + 1);
    } catch (error) {
      setActionError(promoErrorLabel(error));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <Link
        href={pagePath}
        className="inline-flex items-center gap-2 text-sm text-slate-600"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Event
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">
            Promo Codes
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            {event?.title ?? 'Event Promo Management'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={loading || saving || formOpen}
            onClick={() => setRefreshKey(key => key + 1)}
            className="inline-flex items-center gap-2 rounded-lg border bg-white px-4 py-2 text-sm disabled:opacity-50"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>

          {editable && !loadError && !loading && (
            <button
              type="button"
              disabled={saving || formOpen}
              onClick={openCreate}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Create Promo Code
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div role="status" className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-700">
          {notice}
        </div>
      )}

      {loadError && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border bg-white p-10 text-sm">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading promo codes...
        </div>
      ) : !loadError && event ? (
        <>
          {!editable && (
            <div className="rounded-lg border bg-slate-50 p-4 text-sm text-slate-600">
              Promo codes can only be created or edited
              for published events that have not ended.
            </div>
          )}

          {formOpen && editable && (
            <div className="space-y-3">
              {actionError && (
                <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  {actionError}
                </div>
              )}

              <EventPromoForm
                values={values}
                tickets={tickets}
                editing={editing !== null}
                saving={saving}
                onChange={setValues}
                onSubmit={savePromo}
                onCancel={closeForm}
              />
            </div>
          )}

          <EventPromoList
            promos={promos}
            tickets={tickets}
            timezone={event.timezone}
            editable={editable}
            busy={saving || formOpen}
            onEdit={openEdit}
          />
        </>
      ) : null}
    </div>
  );
}
