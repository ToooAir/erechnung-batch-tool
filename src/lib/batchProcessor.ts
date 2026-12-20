import { extractXmlFromPdf } from './pdfExtractor';
import { parseInvoiceXml, type InvoiceRow } from './xmlParser';

export interface FileIssue {
  fileName: string;
  severity: 'warning' | 'error';
  message: string;
}

export interface BatchProcessResult {
  rows: InvoiceRow[];
  issues: FileIssue[];
  successFileCount: number;
}

export interface CurrencySummary {
  currency: string;
  net: number;
  tax: number;
  gross: number;
}

function round2(n: number): number {
  const r = Math.round((n + Number.EPSILON) * 100) / 100;
  return r === 0 ? 0 : r;
}

export async function processUploadedFiles(
  files: File[],
): Promise<BatchProcessResult> {
  const rows: InvoiceRow[] = [];
  const issues: FileIssue[] = [];
  let successFileCount = 0;

  for (const file of files) {
    const lowerName = file.name.toLowerCase();

    if (lowerName.endsWith('.xml')) {
      try {
        const text = await file.text();
        const parsed = parseInvoiceXml(text, {
          fileName: file.name,
          fromPdf: false,
        });
        if (parsed.ok) {
          rows.push(...parsed.rows);
          successFileCount += 1;
        } else {
          issues.push({
            fileName: file.name,
            severity: 'error',
            message: parsed.message,
          });
        }
      } catch {
        issues.push({
          fileName: file.name,
          severity: 'error',
          message: 'XML-Datei konnte nicht gelesen werden.',
        });
      }
      continue;
    }

    if (lowerName.endsWith('.pdf')) {
      try {
        const buffer = await file.arrayBuffer();
        const extracted = await extractXmlFromPdf(buffer);
        if (!extracted.ok) {
          issues.push({
            fileName: file.name,
            severity:
              extracted.code === 'NO_ATTACHMENTS' ||
              extracted.code === 'NO_EINVOICE_XML'
                ? 'warning'
                : 'error',
            message: extracted.message,
          });
          continue;
        }

        const parsed = parseInvoiceXml(extracted.xml, {
          fileName: file.name,
          fromPdf: true,
        });
        if (parsed.ok) {
          rows.push(...parsed.rows);
          successFileCount += 1;
        } else {
          issues.push({
            fileName: file.name,
            severity: 'error',
            message: parsed.message,
          });
        }
      } catch {
        issues.push({
          fileName: file.name,
          severity: 'error',
          message: 'PDF-Datei konnte nicht verarbeitet werden.',
        });
      }
      continue;
    }

    issues.push({
      fileName: file.name,
      severity: 'warning',
      message: 'Nicht unterstütztes Dateiformat – bitte nur .xml oder .pdf verwenden.',
    });
  }

  return { rows, issues, successFileCount };
}

export function summarizeByCurrency(rows: InvoiceRow[]): CurrencySummary[] {
  const map = new Map<string, CurrencySummary>();

  for (const row of rows) {
    const currency = row.currency || 'EUR';
    const current = map.get(currency) ?? {
      currency,
      net: 0,
      tax: 0,
      gross: 0,
    };
    current.net = round2(current.net + row.netAmount);
    current.tax = round2(current.tax + row.taxAmount);
    current.gross = round2(current.gross + row.grossAmount);
    map.set(currency, current);
  }

  return Array.from(map.values());
}
