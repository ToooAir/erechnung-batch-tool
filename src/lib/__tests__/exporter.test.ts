import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildGermanCsv,
  buildWorkbook,
  EXPORT_HEADERS,
} from '../exporter';
import type { InvoiceRow } from '../xmlParser';

const SAMPLE_ROWS: InvoiceRow[] = [
  {
    fileName: 'rechnung-1.xml',
    format: 'UBL',
    invoiceNumber: 'RE-2026-001',
    invoiceDate: '20.12.2026',
    sellerName: 'Büro; "Süd"\nGmbH',
    sellerTaxId: 'DE123456789',
    currency: 'EUR',
    netAmount: 100,
    taxRate: 19,
    taxAmount: 19,
    grossAmount: 119,
    iban: 'DE89370400440532013000',
  },
  {
    fileName: 'gutschrift.pdf',
    format: 'ZUGFeRD (CII)',
    invoiceNumber: 'GS-2026-381',
    invoiceDate: '19.12.2026',
    sellerName: 'Müller & Söhne',
    sellerTaxId: 'DE987654321',
    currency: 'EUR',
    netAmount: -50,
    taxRate: 7,
    taxAmount: -3.5,
    grossAmount: -53.5,
    iban: 'DE44500105175407324931',
  },
];

describe('exporter - German CSV & SheetJS Excel', () => {
  it('builds German CSV with UTF-8 BOM, semicolon delimiter, comma decimals, CRLF, and escaped text', () => {
    const csv = buildGermanCsv(SAMPLE_ROWS);

    // Leading UTF-8 BOM
    expect(csv.startsWith('\uFEFF')).toBe(true);
    // CRLF line endings
    expect(csv.endsWith('\r\n')).toBe(true);

    const lines = csv.slice(1).split('\r\n').filter(Boolean);
    expect(lines).toHaveLength(3);

    // Strict 12-column header alignment
    expect(lines[0]).toBe(EXPORT_HEADERS.join(';'));

    // Row 1: sanitized newline, escaped quotes & semicolon, German 2-decimal numbers
    expect(lines[1]).toBe(
      'rechnung-1.xml;UBL;RE-2026-001;20.12.2026;"Büro; ""Süd"" GmbH";DE123456789;EUR;100,00;19,00;19,00;119,00;DE89370400440532013000',
    );

    // Row 2: negative credit note values with German decimal comma
    expect(lines[2]).toBe(
      'gutschrift.pdf;ZUGFeRD (CII);GS-2026-381;19.12.2026;Müller & Söhne;DE987654321;EUR;-50,00;7,00;-3,50;-53,50;DE44500105175407324931',
    );
  });

  it('builds SheetJS workbook with 12 BLUEPRINT headers and native numeric cells (t: "n")', () => {
    const wb = buildWorkbook(SAMPLE_ROWS);
    expect(wb.SheetNames).toContain('E-Rechnungen');

    const ws = wb.Sheets['E-Rechnungen'];
    // Verify all 12 header cells match BLUEPRINT.md
    EXPORT_HEADERS.forEach((expectedHeader, colIdx) => {
      const addr = XLSX.utils.encode_cell({ r: 0, c: colIdx });
      expect(ws[addr]?.v).toBe(expectedHeader);
    });

    // Verify numeric columns (7=Netto, 8=Steuersatz, 9=Steuer, 10=Brutto) have t === 'n'
    for (const rowIdx of [1, 2]) {
      for (const colIdx of [7, 8, 9, 10]) {
        const addr = XLSX.utils.encode_cell({ r: rowIdx, c: colIdx });
        expect(ws[addr]?.t).toBe('n');
        expect(typeof ws[addr]?.v).toBe('number');
      }
    }

    expect(ws[XLSX.utils.encode_cell({ r: 1, c: 10 })]?.v).toBe(119);
    expect(ws[XLSX.utils.encode_cell({ r: 2, c: 10 })]?.v).toBe(-53.5);
  });
});
