import './style.css';
import {
  processUploadedFiles,
  summarizeByCurrency,
  type FileIssue,
} from './lib/batchProcessor';
import { EXPORT_HEADERS, exportToCsv, exportToXlsx } from './lib/exporter';
import { SAMPLE_INVOICE_FILES } from './lib/sampleInvoices';
import { parseInvoiceXml, type InvoiceRow } from './lib/xmlParser';

interface AppState {
  rows: InvoiceRow[];
  issues: FileIssue[];
  successFileCount: number;
  isProcessing: boolean;
  isDragging: boolean;
}

const state: AppState = {
  rows: [],
  issues: [],
  successFileCount: 0,
  isProcessing: false,
  isDragging: false,
};

const deNumberFormat = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatDeAmount(value: number): string {
  const safe = Object.is(value, -0) ? 0 : value;
  return deNumberFormat.format(safe);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBadgeClass(format: InvoiceRow['format']): string {
  if (format.startsWith('ZUGFeRD')) {
    return 'bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-600/20';
  }
  if (format === 'UBL') {
    return 'bg-blue-50 text-blue-900 ring-1 ring-inset ring-blue-700/20';
  }
  return 'bg-slate-100 text-slate-800 ring-1 ring-inset ring-slate-600/20';
}

async function handleFiles(fileList: FileList | File[]): Promise<void> {
  const files = Array.from(fileList);
  if (files.length === 0) return;

  state.isProcessing = true;
  render();

  const result = await processUploadedFiles(files);
  state.rows.push(...result.rows);
  state.issues.push(...result.issues);
  state.successFileCount += result.successFileCount;
  state.isProcessing = false;
  render();
}

function loadSampleFiles(): void {
  const sampleRows: InvoiceRow[] = [];
  let loadedCount = 0;

  for (const sample of SAMPLE_INVOICE_FILES) {
    const parsed = parseInvoiceXml(sample.xml, {
      fileName: sample.fileName,
      fromPdf: false,
    });
    if (parsed.ok) {
      sampleRows.push(...parsed.rows);
      loadedCount += 1;
    }
  }

  state.rows.push(...sampleRows);
  state.successFileCount += loadedCount;
  render();
}

function clearAll(): void {
  state.rows = [];
  state.issues = [];
  state.successFileCount = 0;
  render();
}

function renderSummaryCards(): string {
  const summaries = summarizeByCurrency(state.rows);
  const currencyHtml =
    summaries.length === 0
      ? `<p class="mt-1 text-sm text-slate-500">Noch keine Beträge vorhanden</p>`
      : summaries
          .map(
            (s) => `
          <div class="mt-2 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
            <span class="inline-flex items-center rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">${escapeHtml(s.currency)}</span>
            <span class="text-slate-600">Netto: <strong class="font-semibold text-slate-900 tabular-nums">${formatDeAmount(s.net)}</strong></span>
            <span class="text-slate-600">Steuer: <strong class="font-semibold text-slate-900 tabular-nums">${formatDeAmount(s.tax)}</strong></span>
            <span class="text-slate-600">Brutto: <strong class="font-semibold text-blue-950 tabular-nums">${formatDeAmount(s.gross)}</strong></span>
          </div>`,
          )
          .join('');

  return `
    <section class="grid grid-cols-1 gap-4 md:grid-cols-12">
      <div class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:col-span-3">
        <div class="text-xs font-medium uppercase tracking-wide text-slate-500">Erfolgreich eingelesen</div>
        <div class="mt-1 flex items-baseline gap-2">
          <span class="text-2xl font-bold text-emerald-700 tabular-nums">${state.successFileCount}</span>
          <span class="text-sm text-slate-600">${state.successFileCount === 1 ? 'Datei' : 'Dateien'} (${state.rows.length} ${state.rows.length === 1 ? 'Zeile' : 'Zeilen'})</span>
        </div>
      </div>

      <div class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:col-span-3">
        <div class="text-xs font-medium uppercase tracking-wide text-slate-500">Warnungen / Hinweise</div>
        <div class="mt-1 flex items-baseline gap-2">
          <span class="text-2xl font-bold tabular-nums ${state.issues.length > 0 ? 'text-amber-600' : 'text-slate-400'}">${state.issues.length}</span>
          <span class="text-sm text-slate-600">${state.issues.length === 1 ? 'Datei übersprungen' : 'Dateien übersprungen'}</span>
        </div>
      </div>

      <div class="rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:col-span-6">
        <div class="text-xs font-medium uppercase tracking-wide text-slate-500">Summen nach Währung</div>
        ${currencyHtml}
      </div>
    </section>
  `;
}

function renderPreviewTable(): string {
  const hasContent = state.rows.length > 0 || state.issues.length > 0;

  if (!hasContent) {
    return `
      <section class="rounded-xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
        <p class="text-sm font-medium text-slate-700">Noch keine E-Rechnungen geladen.</p>
        <p class="mt-1 text-xs text-slate-500">
          Ziehen Sie Ihre <code>.xml</code>- oder ZUGFeRD-<code>.pdf</code>-Dateien in das Feld oben oder klicken Sie auf „Mit Beispieldateien testen“.
        </p>
      </section>
    `;
  }

  const headerCells = EXPORT_HEADERS.map((title, idx) => {
    const isNumeric = idx >= 7 && idx <= 10;
    return `<th scope="col" class="whitespace-nowrap px-3 py-3 text-xs font-semibold uppercase tracking-wide text-slate-600 ${isNumeric ? 'text-right' : 'text-left'}">${escapeHtml(title)}</th>`;
  }).join('');

  const issueRows = state.issues
    .map(
      (issue) => `
      <tr class="bg-amber-50/90 text-amber-950">
        <td class="whitespace-nowrap px-3 py-2.5 text-xs font-semibold text-amber-900">
          <span class="inline-flex items-center gap-1.5">
            <svg class="h-4 w-4 shrink-0 text-amber-600" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495ZM10 6a.75.75 0 0 1 .75.75v3.5a.75.75 0 0 1-1.5 0v-3.5A.75.75 0 0 1 10 6Zm0 9a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clip-rule="evenodd" />
            </svg>
            ${escapeHtml(issue.fileName)}
          </span>
        </td>
        <td colspan="11" class="px-3 py-2.5 text-xs font-medium text-amber-900">
          ${escapeHtml(issue.message)}
        </td>
      </tr>
    `,
    )
    .join('');

  const dataRows = state.rows
    .map((row) => {
      const negClass = row.grossAmount < 0 ? 'text-rose-700' : 'text-slate-900';
      return `
        <tr class="hover:bg-slate-50/80">
          <td class="max-w-[200px] truncate whitespace-nowrap px-3 py-2.5 text-xs text-slate-700" title="${escapeHtml(row.fileName)}">${escapeHtml(row.fileName)}</td>
          <td class="whitespace-nowrap px-3 py-2.5 text-xs">
            <span class="inline-flex rounded-md px-2 py-0.5 text-[11px] font-medium ${formatBadgeClass(row.format)}">${escapeHtml(row.format)}</span>
          </td>
          <td class="whitespace-nowrap px-3 py-2.5 text-xs font-medium text-slate-900">${escapeHtml(row.invoiceNumber)}</td>
          <td class="whitespace-nowrap px-3 py-2.5 text-xs text-slate-700 tabular-nums">${escapeHtml(row.invoiceDate)}</td>
          <td class="max-w-[220px] truncate whitespace-nowrap px-3 py-2.5 text-xs text-slate-900" title="${escapeHtml(row.sellerName)}">${escapeHtml(row.sellerName)}</td>
          <td class="whitespace-nowrap px-3 py-2.5 text-xs font-mono text-slate-600">${escapeHtml(row.sellerTaxId)}</td>
          <td class="whitespace-nowrap px-3 py-2.5 text-xs text-slate-700">${escapeHtml(row.currency)}</td>
          <td class="whitespace-nowrap px-3 py-2.5 text-right text-xs tabular-nums ${negClass}">${formatDeAmount(row.netAmount)}</td>
          <td class="whitespace-nowrap px-3 py-2.5 text-right text-xs text-slate-700 tabular-nums">${formatDeAmount(row.taxRate)}</td>
          <td class="whitespace-nowrap px-3 py-2.5 text-right text-xs tabular-nums ${negClass}">${formatDeAmount(row.taxAmount)}</td>
          <td class="whitespace-nowrap px-3 py-2.5 text-right text-xs font-semibold tabular-nums ${negClass}">${formatDeAmount(row.grossAmount)}</td>
          <td class="whitespace-nowrap px-3 py-2.5 text-xs font-mono text-slate-600">${escapeHtml(row.iban)}</td>
        </tr>
      `;
    })
    .join('');

  return `
    <section class="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div class="overflow-x-auto">
        <table class="min-w-full divide-y divide-slate-200">
          <thead class="bg-slate-50">
            <tr>${headerCells}</tr>
          </thead>
          <tbody class="divide-y divide-slate-100 bg-white">
            ${issueRows}
            ${dataRows}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function render(): void {
  const app = document.querySelector<HTMLDivElement>('#app');
  if (!app) return;

  const canExport = state.rows.length > 0 && !state.isProcessing;
  const hasAnything = state.rows.length > 0 || state.issues.length > 0;

  app.innerHTML = `
    <div class="min-h-screen bg-slate-50">
      <header class="border-b border-slate-200 bg-white">
        <div class="mx-auto flex max-w-7xl flex-col gap-3 px-4 py-6 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <div>
            <h1 class="text-2xl font-bold tracking-tight text-blue-950">
              E-Rechnung Sammel-Konverter
            </h1>
            <p class="mt-1 text-sm text-slate-600">
              XRechnung (UBL &amp; CII) sowie ZUGFeRD / Factur-X PDFs gesammelt in Excel oder CSV auswerten
            </p>
          </div>
          <div class="inline-flex items-center gap-2 self-start rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-900 shadow-sm lg:self-center">
            <svg class="h-4 w-4 shrink-0 text-emerald-600" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M10 1a4.5 4.5 0 0 0-4.5 4.5V9H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-.5V5.5A4.5 4.5 0 0 0 10 1Zm3 8V5.5a3 3 0 1 0-6 0V9h6Z" clip-rule="evenodd" />
            </svg>
            <span>100 % Lokal im Browser – Ihre Rechnungen verlassen niemals Ihr Gerät (Kein Server-Upload)</span>
          </div>
        </div>
      </header>

      <main class="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <!-- Upload & Sample Action Section -->
        <section class="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <label
            id="dropzone"
            for="file-input"
            class="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-9 text-center transition-colors lg:col-span-9 ${
              state.isDragging
                ? 'border-emerald-500 bg-emerald-50/70'
                : 'border-slate-300 bg-white hover:border-blue-900/50 hover:bg-slate-50/60'
            }"
          >
            <input
              id="file-input"
              type="file"
              accept=".xml,.pdf,application/xml,text/xml,application/pdf"
              multiple
              class="sr-only"
            />
            <svg class="h-10 w-10 text-blue-900" fill="none" viewBox="0 0 24 24" stroke-width="1.5" stroke="currentColor" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="M12 16.5V9.75m0 0 3 3m-3-3-3 3M6.75 19.5a4.5 4.5 0 0 1-1.41-8.775 5.25 5.25 0 0 1 10.233-2.33 3 3 0 0 1 3.758 3.848A3.752 3.752 0 0 1 18 19.5H6.75Z" />
            </svg>
            <p class="mt-3 text-base font-semibold text-blue-950">
              ${state.isProcessing ? 'Dateien werden lokal verarbeitet…' : 'E-Rechnungen hier ablegen oder Dateien auswählen'}
            </p>
            <p class="mt-1 text-xs text-slate-500">
              Mehrfachauswahl unterstützt: reine <strong>.xml</strong> (UBL 2.1 / CII) &amp; <strong>.pdf</strong> (ZUGFeRD / Factur-X)
            </p>
          </label>

          <div class="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-3">
            <div>
              <h2 class="text-sm font-semibold text-blue-950">Direkt ausprobieren</h2>
              <p class="mt-1 text-xs leading-relaxed text-slate-600">
                Keine Datei zur Hand? Laden Sie 3 Beispiel-Rechnungen (UBL, CII mit 7 % + 19 % sowie Gutschrift 381) zum sofortigen Testen.
              </p>
            </div>
            <button
              id="btn-load-samples"
              type="button"
              class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-blue-900/20 bg-blue-50 px-4 py-2.5 text-sm font-semibold text-blue-950 transition hover:bg-blue-100 focus:outline-none focus:ring-2 focus:ring-blue-900/30"
            >
              Mit Beispieldateien testen
            </button>
          </div>
        </section>

        <!-- Summary Bar -->
        ${renderSummaryCards()}

        <!-- Export & Action Buttons -->
        <section class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-3">
            <button
              id="btn-export-xlsx"
              type="button"
              ${canExport ? '' : 'disabled'}
              class="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/40 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Als Excel (.xlsx) herunterladen
            </button>
            <button
              id="btn-export-csv"
              type="button"
              ${canExport ? '' : 'disabled'}
              class="inline-flex items-center gap-2 rounded-lg bg-blue-950 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-900 focus:outline-none focus:ring-2 focus:ring-blue-900/40 disabled:cursor-not-allowed disabled:opacity-45"
            >
              Als DATEV/Excel-CSV (.csv) herunterladen
            </button>
          </div>
          <button
            id="btn-clear"
            type="button"
            ${hasAnything ? '' : 'disabled'}
            class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
          >
            Liste leeren
          </button>
        </section>

        <!-- Preview Table -->
        ${renderPreviewTable()}
      </main>

      <footer class="mx-auto max-w-7xl px-4 pb-10 pt-2 text-center text-xs text-slate-500 sm:px-6 lg:px-8">
        Verarbeitung erfolgt ausschließlich im Arbeitsspeicher Ihres Browsers (JavaScript / PDF.js / SheetJS). Keine Cookies, kein Tracking, keine Übertragung an Dritte.
      </footer>
    </div>
  `;

  bindEvents();
}

function bindEvents(): void {
  const fileInput = document.querySelector<HTMLInputElement>('#file-input');
  const dropzone = document.querySelector<HTMLLabelElement>('#dropzone');
  const sampleBtn =
    document.querySelector<HTMLButtonElement>('#btn-load-samples');
  const xlsxBtn = document.querySelector<HTMLButtonElement>('#btn-export-xlsx');
  const csvBtn = document.querySelector<HTMLButtonElement>('#btn-export-csv');
  const clearBtn = document.querySelector<HTMLButtonElement>('#btn-clear');

  fileInput?.addEventListener('change', (event) => {
    const input = event.currentTarget as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      void handleFiles(input.files);
      input.value = '';
    }
  });

  if (dropzone) {
    dropzone.addEventListener('dragover', (event) => {
      event.preventDefault();
      if (!state.isDragging) {
        state.isDragging = true;
        dropzone.classList.add('border-emerald-500', 'bg-emerald-50/70');
        dropzone.classList.remove('border-slate-300', 'bg-white');
      }
    });

    dropzone.addEventListener('dragleave', (event) => {
      event.preventDefault();
      state.isDragging = false;
      dropzone.classList.remove('border-emerald-500', 'bg-emerald-50/70');
      dropzone.classList.add('border-slate-300', 'bg-white');
    });

    dropzone.addEventListener('drop', (event) => {
      event.preventDefault();
      state.isDragging = false;
      const files = event.dataTransfer?.files;
      if (files && files.length > 0) {
        void handleFiles(files);
      } else {
        render();
      }
    });
  }

  sampleBtn?.addEventListener('click', () => {
    loadSampleFiles();
  });

  xlsxBtn?.addEventListener('click', () => {
    if (state.rows.length > 0) {
      exportToXlsx(state.rows);
    }
  });

  csvBtn?.addEventListener('click', () => {
    if (state.rows.length > 0) {
      exportToCsv(state.rows);
    }
  });

  clearBtn?.addEventListener('click', () => {
    clearAll();
  });
}

render();
