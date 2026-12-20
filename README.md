**Live-Demo:** https://erechnung-batch.pages.dev — Verifiziert gegen 15 offizielle Testdateien aus der **KoSIT XRechnung Testsuite** & dem **ZUGFeRD Corpus** (100 % Lokal im Browser, kein Upload).

# E-Rechnung Sammel-Konverter

Ein minimalistisches, rein clientseitiges Browser-Tool, das mehrere deutsche E-Rechnungen gleichzeitig lokal im Browser ausliest und als fertige Excel- (`.xlsx`) oder CSV-Tabelle (`.csv`) exportiert.

> **Datenschutz by Design:** Kein Backend, kein Server-Upload, keine Cookies, kein Tracking, keine externen CDN-Skripte oder Schriftarten. Nach dem Laden funktioniert das Tool auch komplett **offline** (inkl. PDF.js-Worker).

## Unterstützte Formate & Funktionen
- **XRechnung (`.xml`)**: UBL 2.1 (`Invoice` & `CreditNote`) sowie UN/CEFACT CII (`CrossIndustryInvoice`), namespace-präfix-unabhängig via `localName` + strikte Pfad-Traversierung.
- **ZUGFeRD / Factur-X (`.pdf`)**: Direkte lokale Extraktion eingebetteter XML-Anhänge (`factur-x.xml`, `zugferd-invoice.xml`, `xrechnung.xml`) über `pdfjs-dist` (`getAttachments()`). Normale PDFs ohne XML werden als Hinweiszeile markiert und brechen den Batch nicht ab.
- **Mehrsteuersätze (z. B. 7 % + 19 %)**: Automatische Aufteilung in separate Steuerzeilen, sodass Spaltensummen (`Netto`, `Steuer`, `Brutto`) in Excel ohne Doppelzählung exakt aufgehen.
- **Gutschriften & Rechnungskorrekturen**: Automatische Negativ-Vorzeichen für `CreditNote` / `TypeCode 381` (bereits negative Beträge werden nicht doppelt negiert).
- **Export**:
  - **Excel (`.xlsx`)** via SheetJS mit nativen Zahlentypen (`t: 'n'`) für direkte `SUMME()`-Auswertung.
  - **Deutsches CSV (`.csv`)** mit UTF-8 BOM (`\uFEFF`), Semikolon (`;`), Dezimalkomma (`,`) und `CRLF`-Zeilenenden.

## Tech Stack
- **Vite** + **TypeScript** + **Tailwind CSS** + **Vitest**
- **pdfjs-dist** (lokal gebündelter Worker mit Offline-Blob-Cache)
- **xlsx** (SheetJS)
- Hosting: **Cloudflare Pages** (rein statisches Bundle)

## Lokal ausführen & testen
```bash
npm install
npm test        # 20 Unit- & Parser-Tests (UBL, CII, ZUGFeRD-PDF, Exporter)
npm run dev     # Lokaler Dev-Server
npm run build   # Typecheck + Produktions-Build nach dist/
npm run preview # Lokale Vorschau des Builds
```

## Deployment (Cloudflare Pages)
```bash
npm run build && npx wrangler@3 pages deploy dist --project-name=erechnung-batch
```
