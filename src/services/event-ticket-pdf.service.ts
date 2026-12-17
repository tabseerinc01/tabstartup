import 'server-only';

import {
  buildEventTicketQr,
} from '@/lib/event-ticket-qr';

import path from 'node:path';

import PdfPrinter from 'pdfmake';

import type {
  TDocumentDefinitions,
  Content,
} from 'pdfmake/interfaces';

import { isEventTicketNumberCompatible } from '@/lib/event-ticket-number';

export interface EventTicketPdfInput {
  ticketId: string;
  eventTitle: string;
  startsAtMs: number;
  endsAtMs: number;
  timezone: string;
  venue: string | null;

  participantName: string;
  ticketName: string;
  ticketNumber: string;

  attendanceMode: 'online' | 'offline';

  currency: 'BDT' | 'USD' | null;
  unitAmountMinor: number;

  status: 'issued' | 'checked_in';

  issuedAtMs: number;
  qrKeyVersion?: number;
}

function formatDate(
  milliseconds: number,
  timezone: string
): string {
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'full',
    timeStyle: 'short',
    timeZone: timezone,
  }).format(milliseconds);
}

function formatAmount(
  amountMinor: number,
  currency: EventTicketPdfInput['currency']
): string {
  if (currency === null) {
    return 'Free';
  }

  return (
    currency + ' ' +
    (amountMinor / 100).toFixed(2)
  );
}

function validateText(
  value: unknown,
  maximum: number
): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maximum &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}

function validateTimestamp(
  value: number
): boolean {
  return (
    Number.isSafeInteger(value) &&
    value > 0 &&
    value <= 253402300799999
  );
}

function validateInput(
  input: EventTicketPdfInput
): void {
  if (
    !validateText(input.eventTitle, 300) ||
    !validateText(input.participantName, 200) ||
    !validateText(input.ticketName, 200) ||
    !isEventTicketNumberCompatible(
      input.ticketId,
      input.ticketNumber
    ) ||
    !validateText(input.timezone, 100) ||
    (
      input.venue !== null &&
      !validateText(input.venue, 1500)
    ) ||
    !validateTimestamp(input.startsAtMs) ||
    !validateTimestamp(input.endsAtMs) ||
    !validateTimestamp(input.issuedAtMs) ||
    input.endsAtMs <= input.startsAtMs ||
    (
      input.attendanceMode !== 'online' &&
      input.attendanceMode !== 'offline'
    ) ||
    (
      input.attendanceMode === 'offline' &&
      input.venue === null
    ) ||
    (
      input.status !== 'issued' &&
      input.status !== 'checked_in'
    ) ||
    !Number.isSafeInteger(input.unitAmountMinor) ||
    input.unitAmountMinor < 0 ||
    (
      input.currency !== null &&
      input.currency !== 'BDT' &&
      input.currency !== 'USD'
    ) ||
    (
      input.currency === null &&
      input.unitAmountMinor !== 0
    )
  ) {
    throw new Error('INVALID_TICKET_PDF_INPUT');
  }
}

export async function generateEventTicketPdf(
  input: EventTicketPdfInput
): Promise<Buffer> {
  validateInput(input);

  const ticketId = input.ticketId;

  const qrCredential =
    input.attendanceMode !== 'offline' ||
    input.qrKeyVersion === undefined
      ? null
      : buildEventTicketQr(ticketId, input.qrKeyVersion);

  const fontPath = path.join(
    process.cwd(),
    'src/assets/pdf-fonts/NotoSansBengali.ttf'
  );

  const logoPath = path.join(
    process.cwd(),
    'public/brand/tabstartup-logo.png'
  );

  const printer = new PdfPrinter({
    TicketFont: {
      normal: fontPath,
      bold: fontPath,
      italics: fontPath,
      bolditalics: fontPath,
    },
  });

  const document: TDocumentDefinitions = {
    pageSize: 'A5',

    pageMargins: [24, 18, 24, 26],

    info: {
      title: 'TabStartup Event Admission Ticket',
      author: 'TabStartup',
      subject: 'Event registration confirmation',
      creationDate: new Date(input.issuedAtMs),
    },

    defaultStyle: {
      font: 'TicketFont',
      fontSize: 10,
      color: '#172033',
      lineHeight: 1.0,
    },

    content: [
      {
        image: logoPath,
        fit: [125, 32],
        margin: [0, 0, 0, 6],
      },

      {
        text: 'OFFICIAL EVENT ADMISSION TICKET',
        fontSize: 9,
        color: '#475569',
        margin: [0, 0, 0, 4],
      },

      {
        text: input.eventTitle,
        fontSize: 17,
        color: '#173B80',
        margin: [0, 0, 0, 5],
      },

      {
        text:
          input.status === 'checked_in'
            ? 'CHECKED IN'
            : 'REGISTRATION CONFIRMED',
        color: '#15803D',
        fontSize: 11,
        margin: [0, 0, 0, 7],
      },

      {
        table: {
          widths: ['*'],
          body: [[{
            stack: [
              {
                text: 'Event starts',
                style: 'label',
              },
              {
                text: formatDate(
                  input.startsAtMs,
                  input.timezone
                ),
                margin: [0, 2, 0, 4],
              },
              {
                text: 'Event ends',
                style: 'label',
              },
              {
                text: formatDate(
                  input.endsAtMs,
                  input.timezone
                ),
                margin: [0, 2, 0, 4],
              },
              {
                text: 'Timezone: ' + input.timezone,
                fontSize: 9,
                margin: [0, 0, 0, 4],
              },
              {
                text: 'Venue / attendance',
                style: 'label',
              },
              {
                text:
                  input.attendanceMode === 'online'
                    ? 'Online event'
                    : input.venue!,
                margin: [0, 2, 0, 0],
              },
            ],
            fillColor: '#F1F5F9',
            margin: [6, 5, 6, 5],
          }]],
        },
        layout: 'noBorders',
        margin: [0, 0, 0, 7],
      },

      {
        text: 'Participant',
        style: 'label',
      },

      {
        text: input.participantName,
        fontSize: 14,
        margin: [0, 3, 0, 6],
      },

      {
        columns: [
          {
            width: '*',
            stack: [
              {
                text: 'Ticket category',
                style: 'label',
              },
              {
                text: input.ticketName,
                margin: [0, 3, 0, 0],
              },
            ],
          },
          {
            width: '*',
            stack: [
              {
                text: 'Registration fee',
                style: 'label',
              },
              {
                text: formatAmount(
                  input.unitAmountMinor,
                  input.currency
                ),
                margin: [0, 3, 0, 0],
              },
            ],
          },
        ],
        columnGap: 12,
        margin: [0, 0, 0, 7],
      },

      ...(qrCredential !== null ? [{
        columns: [
          {
            width: 104,
            qr: qrCredential,
            fit: 96,
            foreground: '#000000',
            background: '#FFFFFF',
          },
          {
            width: '*',
            stack: [
              {
                text: 'SCAN FOR CHECK-IN',
                fontSize: 11,
                color: '#173B80',
                margin: [0, 8, 0, 6],
              },
              {
                text: 'Present this QR code at the event entrance.',
                fontSize: 9,
                color: '#475569',
              },
              {
                text: 'Valid for one admission only.',
                fontSize: 9,
                margin: [0, 5, 0, 0],
              },
            ],
          },
        ],
        columnGap: 12,
        margin: [0, 0, 0, 6] as [number, number, number, number],
      } satisfies Content] : []),

      {
        text: 'Unique ticket number',
        style: 'label',
      },

      {
        text: input.ticketNumber.length === 12
          ? input.ticketNumber
          : [
              input.ticketNumber.slice(0, 35),
              input.ticketNumber.slice(35),
            ].join('\n'),
        fontSize: input.ticketNumber.length === 12 ? 18 : 10,
        bold: input.ticketNumber.length === 12,
        color: '#173B80',
        margin: [0, 3, 0, 5],
      },

      {
        text: 'Issued: ' + formatDate(
          input.issuedAtMs,
          input.timezone
        ),
        fontSize: 8,
        color: '#64748B',
        margin: [0, 0, 0, 5],
      },

      {
        text:
          'This ticket is non-transferable and valid ' +
          'only for the named participant. ' +
          'Identity and registration status may be verified. ' +
          'Each ticket permits one admission only.',
        fontSize: 9,
        color: '#475569',
      },
    ],

    styles: {
      label: {
        fontSize: 9,
        color: '#64748B',
      },
    },

    footer: {
      text: 'Organized by TabStartup | tabstartup.com',
      alignment: 'center',
      fontSize: 8,
      color: '#64748B',
      margin: [20, 10, 20, 0],
    },
  };

  return new Promise<Buffer>(
    (resolve, reject) => {
      const chunks: Buffer[] = [];

      const pdf = printer.createPdfKitDocument(
        document
      );

      pdf.on('data', chunk => {
        chunks.push(Buffer.from(chunk));
      });

      pdf.on('error', reject);

      pdf.on('end', () => {
        resolve(Buffer.concat(chunks));
      });

      pdf.end();
    }
  );
}
