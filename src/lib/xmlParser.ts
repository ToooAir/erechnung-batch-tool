export type InvoiceFormat =
  | 'UBL'
  | 'CII'
  | 'ZUGFeRD (UBL)'
  | 'ZUGFeRD (CII)';

export interface InvoiceRow {
  fileName: string;
  format: InvoiceFormat;
  invoiceNumber: string;
  invoiceDate: string;
  sellerName: string;
  sellerTaxId: string;
  currency: string;
  netAmount: number;
  taxRate: number;
  taxAmount: number;
  grossAmount: number;
  iban: string;
}

export type XmlParseErrorCode =
  | 'EMPTY_XML'
  | 'INVALID_XML'
  | 'UNSUPPORTED_ROOT';

export type XmlParseResult =
  | { ok: true; rows: InvoiceRow[]; isCreditNote: boolean }
  | { ok: false; code: XmlParseErrorCode; message: string };

export interface ParseXmlOptions {
  fileName: string;
  fromPdf?: boolean;
}

interface XmlElement {
  localName: string;
  textContent: string;
  children: XmlElement[];
  getAttribute(name: string): string | null;
}

const SUPPORTED_ROOTS = new Set([
  'Invoice',
  'CreditNote',
  'CrossIndustryInvoice',
]);

// --- Minimal DOM Adapter (Native DOMParser in Browser, zero-dep fallback in Node) ---

function wrapDomElement(el: Element): XmlElement {
  const childElements: XmlElement[] = [];
  for (let i = 0; i < el.children.length; i += 1) {
    childElements.push(wrapDomElement(el.children[i]));
  }
  return {
    localName: el.localName,
    textContent: el.textContent ?? '',
    children: childElements,
    getAttribute: (name: string) => el.getAttribute(name),
  };
}

function decodeXmlEntities(input: string): string {
  return input.replace(
    /&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g,
    (_, entity: string) => {
      switch (entity) {
        case 'amp':
          return '&';
        case 'lt':
          return '<';
        case 'gt':
          return '>';
        case 'quot':
          return '"';
        case 'apos':
          return "'";
        default:
          if (entity.startsWith('#x')) {
            return String.fromCodePoint(parseInt(entity.slice(2), 16));
          }
          if (entity.startsWith('#')) {
            return String.fromCodePoint(parseInt(entity.slice(1), 10));
          }
          return `&${entity};`;
      }
    },
  );
}

function stripNamespacePrefix(tagName: string): string {
  const colonIdx = tagName.indexOf(':');
  return colonIdx >= 0 ? tagName.slice(colonIdx + 1) : tagName;
}

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex =
    /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(rawAttrs)) !== null) {
    const fullName = match[1];
    const value = decodeXmlEntities(match[2] ?? match[3] ?? '');
    attrs[fullName] = value;
    const local = stripNamespacePrefix(fullName);
    if (!(local in attrs)) {
      attrs[local] = value;
    }
  }
  return attrs;
}

interface MutableNode {
  tagName: string;
  localName: string;
  attributes: Record<string, string>;
  children: MutableNode[];
  textParts: string[];
}

function finalizeNode(node: MutableNode): XmlElement {
  const children = node.children.map(finalizeNode);
  const combinedText =
    children.length === 0
      ? node.textParts.join('')
      : node.textParts.join('') + children.map((c) => c.textContent).join('');
  return {
    localName: node.localName,
    textContent: combinedText,
    children,
    getAttribute: (name: string) =>
      name in node.attributes ? node.attributes[name] : null,
  };
}

function parseXmlFallback(xmlString: string): XmlElement | null {
  // Strip UTF-8 BOM, XML declaration, comments, and DOCTYPE
  const cleaned = xmlString
    .replace(/^\uFEFF/, '')
    .replace(/<\?[\s\S]*?\?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .trim();

  if (!cleaned.startsWith('<')) {
    return null;
  }

  const stack: MutableNode[] = [];
  let root: MutableNode | null = null;
  let pos = 0;
  const len = cleaned.length;

  while (pos < len) {
    const lt = cleaned.indexOf('<', pos);
    if (lt === -1) {
      const trailing = cleaned.slice(pos).trim();
      if (trailing.length > 0) return null;
      break;
    }

    if (lt > pos) {
      const text = cleaned.slice(pos, lt);
      if (stack.length > 0) {
        stack[stack.length - 1].textParts.push(decodeXmlEntities(text));
      } else if (text.trim().length > 0) {
        return null;
      }
    }

    // Handle CDATA sections
    if (cleaned.startsWith('<![CDATA[', lt)) {
      const endCdata = cleaned.indexOf(']]>', lt + 9);
      if (endCdata === -1 || stack.length === 0) return null;
      stack[stack.length - 1].textParts.push(cleaned.slice(lt + 9, endCdata));
      pos = endCdata + 3;
      continue;
    }

    const gt = cleaned.indexOf('>', lt + 1);
    if (gt === -1) return null;

    const rawTag = cleaned.slice(lt + 1, gt).trim();
    if (!rawTag) return null;

    // Closing tag
    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim();
      const top = stack.pop();
      if (!top || top.tagName !== closeName) {
        return null;
      }
      pos = gt + 1;
      continue;
    }

    const isSelfClosing = rawTag.endsWith('/');
    const tagBody = isSelfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const spaceIdx = tagBody.search(/\s/);
    const tagName = spaceIdx === -1 ? tagBody : tagBody.slice(0, spaceIdx);
    const rawAttrs = spaceIdx === -1 ? '' : tagBody.slice(spaceIdx + 1);

    if (!/^[A-Za-z_][\w:.-]*$/.test(tagName)) {
      return null;
    }

    const node: MutableNode = {
      tagName,
      localName: stripNamespacePrefix(tagName),
      attributes: rawAttrs ? parseAttributes(rawAttrs) : {},
      children: [],
      textParts: [],
    };

    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else if (root === null) {
      root = node;
    } else {
      // Multiple root elements -> invalid XML
      return null;
    }

    if (!isSelfClosing) {
      stack.push(node);
    }

    pos = gt + 1;
  }

  if (stack.length !== 0 || root === null) {
    return null;
  }

  return finalizeNode(root);
}

function parseXmlRoot(xmlString: string): XmlElement | null {
  const trimmed = xmlString.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;

  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(trimmed, 'application/xml');
    const root = doc.documentElement;
    if (!root || root.localName === 'parsererror') {
      return null;
    }
    if (doc.getElementsByTagName('parsererror').length > 0) {
      return null;
    }
    return wrapDomElement(root);
  }

  return parseXmlFallback(trimmed);
}

// --- Strict Parent-Child Traversal Helpers (localName only) ---

function directChild(parent: XmlElement | null, localName: string): XmlElement | null {
  if (!parent) return null;
  for (const child of parent.children) {
    if (child.localName === localName) {
      return child;
    }
  }
  return null;
}

function directChildren(parent: XmlElement | null, localName: string): XmlElement[] {
  if (!parent) return [];
  return parent.children.filter((child) => child.localName === localName);
}

function findPath(root: XmlElement | null, ...segments: string[]): XmlElement | null {
  let current: XmlElement | null = root;
  for (const seg of segments) {
    current = directChild(current, seg);
    if (!current) return null;
  }
  return current;
}

function findAllPath(root: XmlElement | null, ...segments: string[]): XmlElement[] {
  if (!root || segments.length === 0) return [];
  let current: XmlElement[] = [root];
  for (const seg of segments) {
    const next: XmlElement[] = [];
    for (const node of current) {
      for (const child of node.children) {
        if (child.localName === seg) {
          next.push(child);
        }
      }
    }
    current = next;
    if (current.length === 0) break;
  }
  return current;
}

function textAt(root: XmlElement | null, ...segments: string[]): string {
  const el = findPath(root, ...segments);
  return el ? el.textContent.trim() : '';
}

// --- Value Normalization Helpers ---

export function normalizeDate(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // UBL ISO format: YYYY-MM-DD
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[3]}.${isoMatch[2]}.${isoMatch[1]}`;
  }

  // CII format="102" (YYYYMMDD), format="203" (YYYYMMDDHHMM), format="204" (YYYYMMDDHHMMSS)
  const compactMatch = /^(\d{4})(\d{2})(\d{2})(?:\d{4,6})?$/.exec(trimmed);
  if (compactMatch) {
    return `${compactMatch[3]}.${compactMatch[2]}.${compactMatch[1]}`;
  }

  return trimmed;
}

function normalizeIban(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

function parseNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function round2(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100;
  return rounded === 0 ? 0 : rounded;
}

function applyCreditNoteSign(value: number, isCreditNote: boolean): number {
  const rounded = round2(value);
  if (!isCreditNote || rounded === 0) return rounded;
  return rounded > 0 ? -rounded : rounded;
}

// --- Format-Specific Parsers ---

interface TaxBreakdownItem {
  netAmount: number;
  taxRate: number;
  taxAmount: number;
}

function parseUbl(
  root: XmlElement,
  options: ParseXmlOptions,
): { rows: InvoiceRow[]; isCreditNote: boolean } {
  const typeCode =
    textAt(root, 'InvoiceTypeCode') || textAt(root, 'CreditNoteTypeCode');
  const isCreditNote = root.localName === 'CreditNote' || typeCode === '381';

  const format: InvoiceFormat = options.fromPdf ? 'ZUGFeRD (UBL)' : 'UBL';
  const invoiceNumber = textAt(root, 'ID');
  const invoiceDate = normalizeDate(textAt(root, 'IssueDate'));
  const currency = textAt(root, 'DocumentCurrencyCode');

  // Seller name: PartyName > Name and PartyLegalEntity > RegistrationName as mutual fallback
  const supplierParty = findPath(root, 'AccountingSupplierParty', 'Party');
  const sellerName =
    textAt(supplierParty, 'PartyName', 'Name') ||
    textAt(supplierParty, 'PartyLegalEntity', 'RegistrationName');

  // Seller tax ID: prefer VAT scheme, fallback to first PartyTaxScheme > CompanyID
  const taxSchemes = directChildren(supplierParty, 'PartyTaxScheme');
  let sellerTaxId = '';
  for (const scheme of taxSchemes) {
    const schemeId = textAt(scheme, 'TaxScheme', 'ID').toUpperCase();
    const companyId = textAt(scheme, 'CompanyID');
    if (companyId && schemeId === 'VAT') {
      sellerTaxId = companyId;
      break;
    }
    if (companyId && !sellerTaxId) {
      sellerTaxId = companyId;
    }
  }

  // IBAN: direct root > PaymentMeans > PayeeFinancialAccount > ID
  let iban = '';
  for (const pm of directChildren(root, 'PaymentMeans')) {
    const candidate = textAt(pm, 'PayeeFinancialAccount', 'ID');
    if (candidate) {
      iban = normalizeIban(candidate);
      break;
    }
  }

  // Header-level tax totals ONLY: root > TaxTotal > TaxSubtotal (never InvoiceLine)
  const rootTaxTotals = directChildren(root, 'TaxTotal');
  const subtotals: TaxBreakdownItem[] = [];
  for (const taxTotal of rootTaxTotals) {
    for (const subtotal of directChildren(taxTotal, 'TaxSubtotal')) {
      const net = parseNumber(textAt(subtotal, 'TaxableAmount')) ?? 0;
      const tax = parseNumber(textAt(subtotal, 'TaxAmount')) ?? 0;
      const rate = parseNumber(textAt(subtotal, 'TaxCategory', 'Percent')) ?? 0;
      subtotals.push({
        netAmount: net,
        taxRate: rate,
        taxAmount: tax,
      });
    }
  }

  // LegalMonetaryTotal (direct child of root)
  const monetaryTotal = directChild(root, 'LegalMonetaryTotal');
  const singleGross =
    parseNumber(textAt(monetaryTotal, 'TaxInclusiveAmount')) ??
    parseNumber(textAt(monetaryTotal, 'PayableAmount'));

  const base = {
    fileName: options.fileName,
    format,
    invoiceNumber,
    invoiceDate,
    sellerName,
    sellerTaxId,
    currency,
    iban,
  };

  if (subtotals.length === 0) {
    const net =
      parseNumber(textAt(monetaryTotal, 'TaxExclusiveAmount')) ??
      parseNumber(textAt(monetaryTotal, 'LineExtensionAmount')) ??
      0;
    const tax =
      parseNumber(textAt(rootTaxTotals[0] ?? null, 'TaxAmount')) ?? 0;
    const gross = singleGross ?? round2(net + tax);

    return {
      isCreditNote,
      rows: [
        {
          ...base,
          netAmount: applyCreditNoteSign(net, isCreditNote),
          taxRate: 0,
          taxAmount: applyCreditNoteSign(tax, isCreditNote),
          grossAmount: applyCreditNoteSign(gross, isCreditNote),
        },
      ],
    };
  }

  if (subtotals.length === 1) {
    const item = subtotals[0];
    const gross = singleGross ?? round2(item.netAmount + item.taxAmount);
    return {
      isCreditNote,
      rows: [
        {
          ...base,
          netAmount: applyCreditNoteSign(item.netAmount, isCreditNote),
          taxRate: item.taxRate,
          taxAmount: applyCreditNoteSign(item.taxAmount, isCreditNote),
          grossAmount: applyCreditNoteSign(gross, isCreditNote),
        },
      ],
    };
  }

  // Multi-tax breakdown: each row's Bruttobetrag = Netto + Steuer
  return {
    isCreditNote,
    rows: subtotals.map((item) => {
      const net = applyCreditNoteSign(item.netAmount, isCreditNote);
      const tax = applyCreditNoteSign(item.taxAmount, isCreditNote);
      const gross = round2(net + tax);
      return {
        ...base,
        netAmount: net,
        taxRate: item.taxRate,
        taxAmount: tax,
        grossAmount: gross,
      };
    }),
  };
}

function parseCii(
  root: XmlElement,
  options: ParseXmlOptions,
): { rows: InvoiceRow[]; isCreditNote: boolean } {
  const exchangedDoc = directChild(root, 'ExchangedDocument');
  const typeCode = textAt(exchangedDoc, 'TypeCode');
  const isCreditNote = typeCode === '381';

  const format: InvoiceFormat = options.fromPdf ? 'ZUGFeRD (CII)' : 'CII';
  const invoiceNumber = textAt(exchangedDoc, 'ID');
  const invoiceDate = normalizeDate(
    textAt(exchangedDoc, 'IssueDateTime', 'DateTimeString'),
  );

  const transaction = directChild(root, 'SupplyChainTradeTransaction');
  const sellerParty = findPath(
    transaction,
    'ApplicableHeaderTradeAgreement',
    'SellerTradeParty',
  );
  const sellerName = textAt(sellerParty, 'Name');

  // Prefer VA (USt-IdNr.), fallback FC (Steuernr.), fallback first ID
  const taxRegs = directChildren(sellerParty, 'SpecifiedTaxRegistration');
  let sellerTaxId = '';
  let fallbackFcId = '';
  let firstTaxId = '';
  for (const reg of taxRegs) {
    const idEl = directChild(reg, 'ID');
    if (!idEl) continue;
    const val = idEl.textContent.trim();
    if (!val) continue;
    const schemeId = (idEl.getAttribute('schemeID') ?? '').toUpperCase();
    if (schemeId === 'VA') {
      sellerTaxId = val;
      break;
    }
    if (schemeId === 'FC' && !fallbackFcId) {
      fallbackFcId = val;
    }
    if (!firstTaxId) {
      firstTaxId = val;
    }
  }
  sellerTaxId = sellerTaxId || fallbackFcId || firstTaxId;

  const settlement = directChild(transaction, 'ApplicableHeaderTradeSettlement');
  const currency = textAt(settlement, 'InvoiceCurrencyCode');

  // IBAN: ApplicableHeaderTradeSettlement > SpecifiedTradeSettlementPaymentMeans > PayeePartyCreditorFinancialAccount > IBANID
  let iban = '';
  for (const pm of directChildren(
    settlement,
    'SpecifiedTradeSettlementPaymentMeans',
  )) {
    const candidate = textAt(
      pm,
      'PayeePartyCreditorFinancialAccount',
      'IBANID',
    );
    if (candidate) {
      iban = normalizeIban(candidate);
      break;
    }
  }

  // Header-level tax breakdown ONLY: ApplicableHeaderTradeSettlement > ApplicableTradeTax
  // Never touches IncludedSupplyChainTradeLineItem!
  const headerTaxes = findAllPath(
    root,
    'SupplyChainTradeTransaction',
    'ApplicableHeaderTradeSettlement',
    'ApplicableTradeTax',
  );

  const taxes: TaxBreakdownItem[] = headerTaxes.map((taxEl) => ({
    netAmount: parseNumber(textAt(taxEl, 'BasisAmount')) ?? 0,
    taxRate: parseNumber(textAt(taxEl, 'RateApplicablePercent')) ?? 0,
    taxAmount: parseNumber(textAt(taxEl, 'CalculatedAmount')) ?? 0,
  }));

  const summation = directChild(
    settlement,
    'SpecifiedTradeSettlementHeaderMonetarySummation',
  );
  const singleGross =
    parseNumber(textAt(summation, 'GrandTotalAmount')) ??
    parseNumber(textAt(summation, 'DuePayableAmount'));

  const base = {
    fileName: options.fileName,
    format,
    invoiceNumber,
    invoiceDate,
    sellerName,
    sellerTaxId,
    currency,
    iban,
  };

  if (taxes.length === 0) {
    const net =
      parseNumber(textAt(summation, 'TaxBasisTotalAmount')) ??
      parseNumber(textAt(summation, 'LineTotalAmount')) ??
      0;
    const tax = parseNumber(textAt(summation, 'TaxTotalAmount')) ?? 0;
    const gross = singleGross ?? round2(net + tax);

    return {
      isCreditNote,
      rows: [
        {
          ...base,
          netAmount: applyCreditNoteSign(net, isCreditNote),
          taxRate: 0,
          taxAmount: applyCreditNoteSign(tax, isCreditNote),
          grossAmount: applyCreditNoteSign(gross, isCreditNote),
        },
      ],
    };
  }

  if (taxes.length === 1) {
    const item = taxes[0];
    const gross = singleGross ?? round2(item.netAmount + item.taxAmount);
    return {
      isCreditNote,
      rows: [
        {
          ...base,
          netAmount: applyCreditNoteSign(item.netAmount, isCreditNote),
          taxRate: item.taxRate,
          taxAmount: applyCreditNoteSign(item.taxAmount, isCreditNote),
          grossAmount: applyCreditNoteSign(gross, isCreditNote),
        },
      ],
    };
  }

  // Multi-tax breakdown: each row's Bruttobetrag = Netto + Steuer
  return {
    isCreditNote,
    rows: taxes.map((item) => {
      const net = applyCreditNoteSign(item.netAmount, isCreditNote);
      const tax = applyCreditNoteSign(item.taxAmount, isCreditNote);
      const gross = round2(net + tax);
      return {
        ...base,
        netAmount: net,
        taxRate: item.taxRate,
        taxAmount: tax,
        grossAmount: gross,
      };
    }),
  };
}

// --- Public API ---

export function isEInvoiceXml(xmlString: string): boolean {
  const root = parseXmlRoot(xmlString);
  return root !== null && SUPPORTED_ROOTS.has(root.localName);
}

export function parseInvoiceXml(
  xmlString: string,
  options: ParseXmlOptions,
): XmlParseResult {
  if (!xmlString || !xmlString.replace(/^\uFEFF/, '').trim()) {
    return {
      ok: false,
      code: 'EMPTY_XML',
      message: 'Die XML-Datei ist leer.',
    };
  }

  const root = parseXmlRoot(xmlString);
  if (!root) {
    return {
      ok: false,
      code: 'INVALID_XML',
      message: 'Ungültiges XML – Datei konnte nicht geparst werden.',
    };
  }

  if (root.localName === 'Invoice' || root.localName === 'CreditNote') {
    const parsed = parseUbl(root, options);
    return { ok: true, ...parsed };
  }

  if (root.localName === 'CrossIndustryInvoice') {
    const parsed = parseCii(root, options);
    return { ok: true, ...parsed };
  }

  return {
    ok: false,
    code: 'UNSUPPORTED_ROOT',
    message: `Kein unterstütztes E-Rechnungsformat (Root-Element: ${root.localName}).`,
  };
}
