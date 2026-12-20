import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { isEInvoiceXml } from './xmlParser';

export type PdfExtractErrorCode =
  | 'INVALID_PDF'
  | 'NO_ATTACHMENTS'
  | 'NO_EINVOICE_XML';

export type PdfExtractResult =
  | { ok: true; xml: string; attachmentName: string }
  | { ok: false; code: PdfExtractErrorCode; message: string };

const PREFERRED_ATTACHMENT_NAMES = [
  'factur-x.xml',
  'zugferd-invoice.xml',
  'xrechnung.xml',
  'order-x.xml',
];

const NO_XML_MESSAGE =
  'Keine E-Rechnungsdaten (XML) im PDF gefunden – normales PDF?';

interface PdfAttachmentEntry {
  filename?: string;
  content?: Uint8Array;
}

interface PdfJsModule {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument: (params: Record<string, unknown>) => {
    promise: Promise<{
      getAttachments: () => Promise<Record<string, PdfAttachmentEntry> | null>;
      destroy: () => Promise<void>;
    }>;
  };
}

let pdfjsPromise: Promise<PdfJsModule> | null = null;

async function resolveLocalWorkerUrl(): Promise<string> {
  try {
    const res = await fetch(pdfWorkerUrl);
    if (res.ok) {
      const workerCode = await res.text();
      const blob = new Blob([workerCode], { type: 'text/javascript' });
      return URL.createObjectURL(blob);
    }
  } catch {
    // Fallback to direct Vite asset URL if offline or unavailable
  }
  return pdfWorkerUrl;
}

async function loadPdfJs(): Promise<PdfJsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = (async () => {
      const isBrowser = typeof window !== 'undefined';
      const mod = (await (isBrowser
        ? import('pdfjs-dist')
        : import('pdfjs-dist/legacy/build/pdf.mjs'))) as unknown as PdfJsModule;

      if (isBrowser && !mod.GlobalWorkerOptions.workerSrc) {
        mod.GlobalWorkerOptions.workerSrc = await resolveLocalWorkerUrl();
      }
      return mod;
    })();
  }
  return pdfjsPromise;
}

/**
 * Preloads pdfjs-dist and caches its worker as an in-memory blob URL
 * so PDF extraction continues working even after the browser goes offline.
 */
export function warmupPdfExtractor(): void {
  if (typeof window !== 'undefined') {
    void loadPdfJs();
  }
}

function rankAttachmentName(name: string): number {
  const lower = name.toLowerCase();
  const idx = PREFERRED_ATTACHMENT_NAMES.indexOf(lower);
  if (idx !== -1) return idx;
  if (lower.endsWith('.xml')) return PREFERRED_ATTACHMENT_NAMES.length;
  return PREFERRED_ATTACHMENT_NAMES.length + 1;
}

/**
 * Extracts embedded ZUGFeRD / Factur-X / XRechnung XML from a PDF buffer.
 * Never throws; returns a structured error code on failure.
 */
export async function extractXmlFromPdf(
  pdfData: ArrayBuffer | Uint8Array,
): Promise<PdfExtractResult> {
  const bytes =
    pdfData instanceof Uint8Array
      ? new Uint8Array(pdfData)
      : new Uint8Array(pdfData);

  if (bytes.byteLength === 0) {
    return {
      ok: false,
      code: 'INVALID_PDF',
      message: 'PDF-Datei ist leer oder beschädigt.',
    };
  }

  let pdfDoc: {
    getAttachments: () => Promise<Record<string, PdfAttachmentEntry> | null>;
    destroy: () => Promise<void>;
  } | null = null;

  try {
    const pdfjs = await loadPdfJs();
    const loadingTask = pdfjs.getDocument({
      data: bytes,
      isEvalSupported: false,
      useSystemFonts: true,
      verbosity: 0,
    });
    pdfDoc = await loadingTask.promise;

    const attachments = await pdfDoc.getAttachments();
    if (!attachments || Object.keys(attachments).length === 0) {
      return {
        ok: false,
        code: 'NO_ATTACHMENTS',
        message: NO_XML_MESSAGE,
      };
    }

    const candidates = Object.entries(attachments)
      .map(([key, entry]) => ({
        name: entry?.filename || key,
        content: entry?.content,
      }))
      .filter(
        (item): item is { name: string; content: Uint8Array } =>
          item.content instanceof Uint8Array &&
          item.name.toLowerCase().endsWith('.xml'),
      )
      .sort((a, b) => rankAttachmentName(a.name) - rankAttachmentName(b.name));

    if (candidates.length === 0) {
      return {
        ok: false,
        code: 'NO_EINVOICE_XML',
        message: NO_XML_MESSAGE,
      };
    }

    const decoder = new TextDecoder('utf-8');
    for (const candidate of candidates) {
      const xml = decoder.decode(candidate.content).replace(/^\uFEFF/, '');
      if (isEInvoiceXml(xml)) {
        return {
          ok: true,
          xml,
          attachmentName: candidate.name,
        };
      }
    }

    return {
      ok: false,
      code: 'NO_EINVOICE_XML',
      message: NO_XML_MESSAGE,
    };
  } catch {
    return {
      ok: false,
      code: 'INVALID_PDF',
      message:
        'PDF konnte nicht gelesen werden – beschädigte oder geschützte Datei?',
    };
  } finally {
    if (pdfDoc) {
      try {
        await pdfDoc.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}
