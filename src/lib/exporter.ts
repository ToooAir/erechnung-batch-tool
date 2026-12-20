import * as XLSX from 'xlsx';
import type { InvoiceRow } from './xmlParser';

export const EXPORT_HEADERS = [
  'Dateiname',
  'Format',
  'Rechnungsnummer',
  'Rechnungsdatum',
  'Lieferant',
  'USt-IdNr. / Steuernr.',
  'Währung',
  'Nettobetrag',
  'Steuersatz (%)',
  'Steuerbetrag',
  'Bruttobetrag',
  'IBAN',
] as const;

const NUMERIC_COL_INDICES = new Set([7, 8, 9, 10]);

export function formatGermanDecimal(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const normalized = Object.is(safe, -0) ? 0 : safe;
  return normalized.toFixed(2).replace('.', ',');
}

function escapeCsvText(raw: string): string {
  const cleaned = raw.replace(/\r\n|\r|\n/g, ' ').trim();
  if (cleaned.includes(';') || cleaned.includes('"')) {
    return `"${cleaned.replace(/"/g, '""')}"`;
  }
  return cleaned;
}

/**
 * Generates a German-Excel / DATEV-compatible CSV string:
 * - UTF-8 BOM (\uFEFF)
 * - Semicolon (;) delimiter
 * - Comma (,) decimal separator with 2 fixed decimals
 * - CRLF (\r\n) line endings
 */
export function buildGermanCsv(rows: InvoiceRow[]): string {
  const headerLine = EXPORT_HEADERS.map((h) => escapeCsvText(h)).join(';');
  const dataLines = rows.map((row) =>
    [
      escapeCsvText(row.fileName),
      escapeCsvText(row.format),
      escapeCsvText(row.invoiceNumber),
      escapeCsvText(row.invoiceDate),
      escapeCsvText(row.sellerName),
      escapeCsvText(row.sellerTaxId),
      escapeCsvText(row.currency),
      formatGermanDecimal(row.netAmount),
      formatGermanDecimal(row.taxRate),
      formatGermanDecimal(row.taxAmount),
      formatGermanDecimal(row.grossAmount),
      escapeCsvText(row.iban),
    ].join(';'),
  );

  return `\uFEFF${[headerLine, ...dataLines].join('\r\n')}\r\n`;
}

/**
 * Builds a SheetJS workbook with strictly ordered 12 columns and native
 * numeric cells (t: 'n') for Nettobetrag, Steuersatz (%), Steuerbetrag, Bruttobetrag.
 */
export function buildWorkbook(rows: InvoiceRow[]): XLSX.WorkBook {
  const aoa: (string | number)[][] = [
    [...EXPORT_HEADERS],
    ...rows.map((row) => [
      row.fileName,
      row.format,
      row.invoiceNumber,
      row.invoiceDate,
      row.sellerName,
      row.sellerTaxId,
      row.currency,
      Number(row.netAmount),
      Number(row.taxRate),
      Number(row.taxAmount),
      Number(row.grossAmount),
      row.iban,
    ]),
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(aoa);

  // Enforce native numeric cell type (t: 'n') and 2-decimal format on numeric columns
  for (let r = 1; r <= rows.length; r += 1) {
    for (const c of NUMERIC_COL_INDICES) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = worksheet[addr];
      if (cell) {
        cell.t = 'n';
        cell.v = Number(cell.v);
        cell.z = '#,##0.00';
      }
    }
  }

  worksheet['!cols'] = [
    { wch: 28 }, // Dateiname
    { wch: 15 }, // Format
    { wch: 18 }, // Rechnungsnummer
    { wch: 15 }, // Rechnungsdatum
    { wch: 28 }, // Lieferant
    { wch: 20 }, // USt-IdNr. / Steuernr.
    { wch: 10 }, // Währung
    { wch: 14 }, // Nettobetrag
    { wch: 14 }, // Steuersatz (%)
    { wch: 14 }, // Steuerbetrag
    { wch: 14 }, // Bruttobetrag
    { wch: 26 }, // IBAN
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'E-Rechnungen');
  return workbook;
}

function getDateStamp(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportToXlsx(
  rows: InvoiceRow[],
  filename = `e-rechnungen-${getDateStamp()}.xlsx`,
): void {
  const workbook = buildWorkbook(rows);
  const buffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, filename);
}

export function exportToCsv(
  rows: InvoiceRow[],
  filename = `e-rechnungen-${getDateStamp()}.csv`,
): void {
  const csv = buildGermanCsv(rows);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, filename);
}
