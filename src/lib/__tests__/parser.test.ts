import { describe, expect, it } from 'vitest';
import { extractXmlFromPdf } from '../pdfExtractor';
import { parseInvoiceXml } from '../xmlParser';

// --- Minimal Real PDF Builder for End-to-End pdfjs-dist getAttachments() Tests ---

function buildMinimalPdf(attachment?: { name: string; content: string }): Uint8Array {
  const objects: string[] = [];

  if (!attachment) {
    objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
    objects.push(
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\n',
    );
  } else {
    const xmlBytes = new TextEncoder().encode(attachment.content);
    const escapedName = attachment.name.replace(/[()\\]/g, '\\$&');
    objects.push(
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R /Names << /EmbeddedFiles 4 0 R >> >>\nendobj\n',
    );
    objects.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
    objects.push(
      '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] >>\nendobj\n',
    );
    objects.push(
      `4 0 obj\n<< /Names [(${escapedName}) 5 0 R] >>\nendobj\n`,
    );
    objects.push(
      `5 0 obj\n<< /Type /Filespec /F (${escapedName}) /UF (${escapedName}) /EF << /F 6 0 R >> >>\nendobj\n`,
    );
    objects.push(
      `6 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml /Length ${xmlBytes.byteLength} >>\nstream\n${attachment.content}\nendstream\nendobj\n`,
    );
  }

  const encoder = new TextEncoder();
  const header = '%PDF-1.7\n';
  let body = header;
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(encoder.encode(body).byteLength);
    body += obj;
  }

  const xrefOffset = encoder.encode(body).byteLength;
  let xref = `xref\n0 ${objects.length + 1}\n`;
  xref += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return encoder.encode(body + xref + trailer);
}

// --- Sample Fixtures ---

const UBL_SINGLE_TAX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<inv:Invoice xmlns:inv="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
             xmlns:c="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
             xmlns:a="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
  <c:ID>RE-2026-1001</c:ID>
  <c:IssueDate>2026-12-20</c:IssueDate>
  <c:InvoiceTypeCode>380</c:InvoiceTypeCode>
  <c:DocumentCurrencyCode>EUR</c:DocumentCurrencyCode>
  <a:AccountingSupplierParty>
    <a:Party>
      <a:PartyName>
        <c:Name>Musterlieferant GmbH</c:Name>
      </a:PartyName>
      <a:PartyTaxScheme>
        <c:CompanyID>DE123456789</c:CompanyID>
        <a:TaxScheme><c:ID>VAT</c:ID></a:TaxScheme>
      </a:PartyTaxScheme>
      <a:PartyLegalEntity>
        <c:RegistrationName>Musterlieferant Gesellschaft mbH</c:RegistrationName>
      </a:PartyLegalEntity>
    </a:Party>
  </a:AccountingSupplierParty>
  <a:PaymentMeans>
    <c:PaymentMeansCode>58</c:PaymentMeansCode>
    <a:PayeeFinancialAccount>
      <c:ID>DE89370400440532013000</c:ID>
    </a:PayeeFinancialAccount>
  </a:PaymentMeans>
  <a:TaxTotal>
    <c:TaxAmount currencyID="EUR">19.00</c:TaxAmount>
    <a:TaxSubtotal>
      <c:TaxableAmount currencyID="EUR">100.00</c:TaxableAmount>
      <c:TaxAmount currencyID="EUR">19.00</c:TaxAmount>
      <a:TaxCategory>
        <c:ID>S</c:ID>
        <c:Percent>19</c:Percent>
      </a:TaxCategory>
    </a:TaxSubtotal>
  </a:TaxTotal>
  <a:LegalMonetaryTotal>
    <c:TaxExclusiveAmount currencyID="EUR">100.00</c:TaxExclusiveAmount>
    <c:TaxInclusiveAmount currencyID="EUR">119.00</c:TaxInclusiveAmount>
    <c:PrepaidAmount currencyID="EUR">50.00</c:PrepaidAmount>
    <c:PayableAmount currencyID="EUR">69.00</c:PayableAmount>
  </a:LegalMonetaryTotal>
  <a:InvoiceLine>
    <c:ID>1</c:ID>
    <a:TaxTotal>
      <c:TaxAmount currencyID="EUR">999.00</c:TaxAmount>
      <a:TaxSubtotal>
        <c:TaxableAmount currencyID="EUR">9999.00</c:TaxableAmount>
        <c:TaxAmount currencyID="EUR">999.00</c:TaxAmount>
        <a:TaxCategory><c:Percent>99</c:Percent></a:TaxCategory>
      </a:TaxSubtotal>
    </a:TaxTotal>
  </a:InvoiceLine>
</inv:Invoice>`;

const UBL_FALLBACK_XML = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2">
  <ID>RE-2026-1002</ID>
  <IssueDate>2026-01-05</IssueDate>
  <DocumentCurrencyCode>EUR</DocumentCurrencyCode>
  <AccountingSupplierParty>
    <Party>
      <PartyLegalEntity>
        <RegistrationName>Fallback Consulting UG</RegistrationName>
      </PartyLegalEntity>
      <PartyTaxScheme>
        <CompanyID>12/345/67890</CompanyID>
        <TaxScheme><ID>FC</ID></TaxScheme>
      </PartyTaxScheme>
    </Party>
  </AccountingSupplierParty>
  <TaxTotal>
    <TaxSubtotal>
      <TaxableAmount>200.00</TaxableAmount>
      <TaxAmount>14.00</TaxAmount>
      <TaxCategory><Percent>7</Percent></TaxCategory>
    </TaxSubtotal>
  </TaxTotal>
  <LegalMonetaryTotal>
    <PayableAmount>214.00</PayableAmount>
  </LegalMonetaryTotal>
</Invoice>`;

const UBL_MULTI_TAX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
             xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
             xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
  <cbc:ID>RE-MIX-2026-01</cbc:ID>
  <cbc:IssueDate>2026-11-15</cbc:IssueDate>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyName><cbc:Name>Büro &amp; Kaffee OHG</cbc:Name></cac:PartyName>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE998877665</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:PaymentMeans>
    <cac:PayeeFinancialAccount><cbc:ID>DE02120300000000202051</cbc:ID></cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount>26.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount>100.00</cbc:TaxableAmount>
      <cbc:TaxAmount>19.00</cbc:TaxAmount>
      <cac:TaxCategory><cbc:Percent>19</cbc:Percent></cac:TaxCategory>
    </cac:TaxSubtotal>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount>100.00</cbc:TaxableAmount>
      <cbc:TaxAmount>7.00</cbc:TaxAmount>
      <cac:TaxCategory><cbc:Percent>7</cbc:Percent></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:TaxInclusiveAmount>226.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount>226.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
</ubl:Invoice>`;

const UBL_CREDIT_NOTE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<cn:CreditNote xmlns:cn="urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2"
               xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
               xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
  <cbc:ID>GS-2026-009</cbc:ID>
  <cbc:IssueDate>2026-12-18</cbc:IssueDate>
  <cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyName><cbc:Name>Cloud Hosting AG</cbc:Name></cac:PartyName>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE111222333</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:TaxTotal>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount>50.00</cbc:TaxableAmount>
      <cbc:TaxAmount>9.50</cbc:TaxAmount>
      <cac:TaxCategory><cbc:Percent>19</cbc:Percent></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:TaxInclusiveAmount>59.50</cbc:TaxInclusiveAmount>
  </cac:LegalMonetaryTotal>
</cn:CreditNote>`;

const CII_MULTI_TAX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
                          xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
                          xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>CII-2026-7788</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">20261220</udt:DateTimeString>
    </ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:CalculatedAmount>777.00</ram:CalculatedAmount>
          <ram:BasisAmount>7777.00</ram:BasisAmount>
          <ram:RateApplicablePercent>99</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Technik &amp; Bücher GmbH</ram:Name>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="FC">27/123/45678</ram:ID>
        </ram:SpecifiedTaxRegistration>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">DE555666777</ram:ID>
        </ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:PayeePartyCreditorFinancialAccount>
          <ram:IBANID>DE44500105175407324931</ram:IBANID>
        </ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>38.00</ram:CalculatedAmount>
        <ram:BasisAmount>200.00</ram:BasisAmount>
        <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>3.50</ram:CalculatedAmount>
        <ram:BasisAmount>50.00</ram:BasisAmount>
        <ram:RateApplicablePercent>7.00</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:GrandTotalAmount>291.50</ram:GrandTotalAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

const CII_CREDIT_NOTE_381_XML = `<?xml version="1.0" encoding="UTF-8"?>
<CrossIndustryInvoice>
  <ExchangedDocument>
    <ID>GS-CII-381</ID>
    <TypeCode>381</TypeCode>
    <IssueDateTime>
      <DateTimeString format="102">20261201</DateTimeString>
    </IssueDateTime>
  </ExchangedDocument>
  <SupplyChainTradeTransaction>
    <ApplicableHeaderTradeAgreement>
      <SellerTradeParty>
        <Name>Software Haus GmbH</Name>
        <SpecifiedTaxRegistration>
          <ID schemeID="VA">DE321654987</ID>
        </SpecifiedTaxRegistration>
      </SellerTradeParty>
    </ApplicableHeaderTradeAgreement>
    <ApplicableHeaderTradeSettlement>
      <InvoiceCurrencyCode>EUR</InvoiceCurrencyCode>
      <ApplicableTradeTax>
        <CalculatedAmount>19.00</CalculatedAmount>
        <BasisAmount>100.00</BasisAmount>
        <RateApplicablePercent>19</RateApplicablePercent>
      </ApplicableTradeTax>
      <SpecifiedTradeSettlementHeaderMonetarySummation>
        <GrandTotalAmount>119.00</GrandTotalAmount>
      </SpecifiedTradeSettlementHeaderMonetarySummation>
    </ApplicableHeaderTradeSettlement>
  </SupplyChainTradeTransaction>
</CrossIndustryInvoice>`;

// --- Test Suites ---

describe('xmlParser - UBL 2.1', () => {
  it('parses single-tax UBL with custom prefixes, ignores LineItem TaxTotal, and prefers TaxInclusiveAmount', () => {
    const result = parseInvoiceXml(UBL_SINGLE_TAX_XML, {
      fileName: 'rechnung-1001.xml',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.isCreditNote).toBe(false);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toEqual({
      fileName: 'rechnung-1001.xml',
      format: 'UBL',
      invoiceNumber: 'RE-2026-1001',
      invoiceDate: '20.12.2026',
      sellerName: 'Musterlieferant GmbH',
      sellerTaxId: 'DE123456789',
      currency: 'EUR',
      netAmount: 100,
      taxRate: 19,
      taxAmount: 19,
      grossAmount: 119, // TaxInclusiveAmount (119) preferred over PayableAmount (69)
      iban: 'DE89370400440532013000',
    });
  });

  it('falls back to RegistrationName for seller and PayableAmount for single-tax gross when TaxInclusiveAmount is absent', () => {
    const result = parseInvoiceXml(UBL_FALLBACK_XML, {
      fileName: 'fallback.xml',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].sellerName).toBe('Fallback Consulting UG');
    expect(result.rows[0].sellerTaxId).toBe('12/345/67890');
    expect(result.rows[0].grossAmount).toBe(214);
    expect(result.rows[0].invoiceDate).toBe('05.01.2026');
  });

  it('expands 7% + 19% dual-tax UBL invoice into two rows without double-counting totals', () => {
    const result = parseInvoiceXml(UBL_MULTI_TAX_XML, {
      fileName: 'mix.xml',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({
      invoiceNumber: 'RE-MIX-2026-01',
      sellerName: 'Büro & Kaffee OHG',
      taxRate: 19,
      netAmount: 100,
      taxAmount: 19,
      grossAmount: 119,
    });
    expect(result.rows[1]).toMatchObject({
      invoiceNumber: 'RE-MIX-2026-01',
      sellerName: 'Büro & Kaffee OHG',
      taxRate: 7,
      netAmount: 100,
      taxAmount: 7,
      grossAmount: 107,
    });

    const totalGross = result.rows.reduce((sum, r) => sum + r.grossAmount, 0);
    expect(totalGross).toBe(226);
  });

  it('converts UBL CreditNote positive amounts to negative while keeping taxRate positive', () => {
    const result = parseInvoiceXml(UBL_CREDIT_NOTE_XML, {
      fileName: 'gutschrift.xml',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.isCreditNote).toBe(true);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      invoiceNumber: 'GS-2026-009',
      netAmount: -50,
      taxRate: 19,
      taxAmount: -9.5,
      grossAmount: -59.5,
    });
  });
});

describe('xmlParser - CII (CrossIndustryInvoice)', () => {
  it('parses 7% + 19% dual-tax CII, ignores IncludedSupplyChainTradeLineItem tax, prefers VA tax ID', () => {
    const result = parseInvoiceXml(CII_MULTI_TAX_XML, {
      fileName: 'cii-mix.xml',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.isCreditNote).toBe(false);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual({
      fileName: 'cii-mix.xml',
      format: 'CII',
      invoiceNumber: 'CII-2026-7788',
      invoiceDate: '20.12.2026',
      sellerName: 'Technik & Bücher GmbH',
      sellerTaxId: 'DE555666777',
      currency: 'EUR',
      netAmount: 200,
      taxRate: 19,
      taxAmount: 38,
      grossAmount: 238,
      iban: 'DE44500105175407324931',
    });
    expect(result.rows[1]).toEqual({
      fileName: 'cii-mix.xml',
      format: 'CII',
      invoiceNumber: 'CII-2026-7788',
      invoiceDate: '20.12.2026',
      sellerName: 'Technik & Bücher GmbH',
      sellerTaxId: 'DE555666777',
      currency: 'EUR',
      netAmount: 50,
      taxRate: 7,
      taxAmount: 3.5,
      grossAmount: 53.5,
      iban: 'DE44500105175407324931',
    });

    const totalGross = result.rows.reduce((sum, r) => sum + r.grossAmount, 0);
    expect(totalGross).toBe(291.5);
  });

  it('converts CII CreditNote (TypeCode 381) amounts to negative', () => {
    const result = parseInvoiceXml(CII_CREDIT_NOTE_381_XML, {
      fileName: 'gutschrift-cii.xml',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.isCreditNote).toBe(true);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({
      format: 'CII',
      invoiceNumber: 'GS-CII-381',
      invoiceDate: '01.12.2026',
      netAmount: -100,
      taxRate: 19,
      taxAmount: -19,
      grossAmount: -119,
    });
  });
});

describe('xmlParser - malformed and unsupported inputs', () => {
  it('returns EMPTY_XML for blank input', () => {
    const res = parseInvoiceXml('   ', { fileName: 'empty.xml' });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('EMPTY_XML');
  });

  it('returns INVALID_XML for broken XML', () => {
    const res = parseInvoiceXml('<Invoice><ID>123</Broken></Invoice>', {
      fileName: 'broken.xml',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('INVALID_XML');
  });

  it('returns UNSUPPORTED_ROOT for non-invoice XML', () => {
    const res = parseInvoiceXml('<Order><ID>ORD-1</ID></Order>', {
      fileName: 'order.xml',
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe('UNSUPPORTED_ROOT');
  });
});

describe('pdfExtractor - ZUGFeRD / Factur-X and error handling', () => {
  it('extracts embedded factur-x.xml from a PDF and parses it as ZUGFeRD (CII)', async () => {
    const pdfBytes = buildMinimalPdf({
      name: 'factur-x.xml',
      content: CII_MULTI_TAX_XML,
    });

    const extracted = await extractXmlFromPdf(pdfBytes);
    expect(extracted.ok).toBe(true);
    if (!extracted.ok) return;

    expect(extracted.attachmentName).toBe('factur-x.xml');

    const parsed = parseInvoiceXml(extracted.xml, {
      fileName: 'rechnung-zugferd.pdf',
      fromPdf: true,
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].format).toBe('ZUGFeRD (CII)');
    expect(parsed.rows[0].invoiceNumber).toBe('CII-2026-7788');
  });

  it('returns NO_ATTACHMENTS without throwing for a normal PDF without XML', async () => {
    const plainPdf = buildMinimalPdf();
    const res = await extractXmlFromPdf(plainPdf);

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('NO_ATTACHMENTS');
      expect(res.message).toContain('Keine E-Rechnungsdaten');
    }
  });

  it('returns NO_EINVOICE_XML when PDF only contains unrelated XML attachment', async () => {
    const unrelatedPdf = buildMinimalPdf({
      name: 'notes.xml',
      content: '<?xml version="1.0"?><Notes><Text>Nur Info</Text></Notes>',
    });
    const res = await extractXmlFromPdf(unrelatedPdf);

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('NO_EINVOICE_XML');
    }
  });

  it('returns INVALID_PDF without throwing for corrupted bytes', async () => {
    const garbage = new TextEncoder().encode('NOT A REAL PDF FILE');
    const res = await extractXmlFromPdf(garbage);

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe('INVALID_PDF');
    }
  });
});

// --- Real-World German E-Rechnung Quirky Edge-Case Stress Tests (EN 16931 / KoSIT / ZUGFeRD 2.2) ---

describe('xmlParser - German real-world edge-case stress tests', () => {
  it('Variant 1: Kleinunternehmer (§ 19 UStG) without Percent tag and only Steuernummer (FC)', () => {
    const kleinunternehmerUbl = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
  <cbc:ID>KU-2026-0042</cbc:ID>
  <cbc:IssueDate>2026-12-10</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>Max Mustermann Webdesign</cbc:RegistrationName>
      </cac:PartyLegalEntity>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>143/123/45678</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount>
      <cbc:ID>DE89370400440532013000</cbc:ID>
    </cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">850.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>E</cbc:ID>
        <cbc:TaxExemptionReason>Kein Ausweis von Umsatzsteuer, da Kleinunternehmer gemäß § 19 UStG.</cbc:TaxExemptionReason>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">850.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">850.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">850.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">850.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
</Invoice>`;

    const res = parseInvoiceXml(kleinunternehmerUbl, {
      fileName: 'kleinunternehmer.xml',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toEqual({
      fileName: 'kleinunternehmer.xml',
      format: 'UBL',
      invoiceNumber: 'KU-2026-0042',
      invoiceDate: '10.12.2026',
      sellerName: 'Max Mustermann Webdesign',
      sellerTaxId: '143/123/45678',
      currency: 'EUR',
      netAmount: 850,
      taxRate: 0,
      taxAmount: 0,
      grossAmount: 850,
      iban: 'DE89370400440532013000',
    });
  });

  it('Variant 2: CII with multi-layer LineItem taxes, Skonto/AllowanceCharge, PrepaidAmount, format="203" date, and spaced IBAN', () => {
    const complexCii = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
                          xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
                          xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>SAP-2026/8841</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="203">202612201430</udt:DateTimeString>
    </ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>19</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeAllowanceCharge>
          <ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator>
          <ram:ActualAmount>10.00</ram:ActualAmount>
        </ram:SpecifiedTradeAllowanceCharge>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:TypeCode>VAT</ram:TypeCode>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>7</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Großhandel Südwest GmbH &amp; Co. KG</ram:Name>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">DE123456789</ram:ID>
        </ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount>
          <ram:IBANID>DE89 3704 0044 0532 0130 00</ram:IBANID>
        </ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>171.00</ram:CalculatedAmount>
        <ram:TypeCode>VAT</ram:TypeCode>
        <ram:BasisAmount>900.00</ram:BasisAmount>
        <ram:CategoryCode>S</ram:CategoryCode>
        <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradeAllowanceCharge>
        <ram:ChargeIndicator><udt:Indicator>false</udt:Indicator></ram:ChargeIndicator>
        <ram:ActualAmount>100.00</ram:ActualAmount>
        <ram:Reason>Mengenrabatt</ram:Reason>
      </ram:SpecifiedTradeAllowanceCharge>
      <ram:SpecifiedTradePaymentTerms>
        <ram:Description>#SKONTO#TAGE=14#PROZENT=2.00#</ram:Description>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>1000.00</ram:LineTotalAmount>
        <ram:AllowanceTotalAmount>100.00</ram:AllowanceTotalAmount>
        <ram:TaxBasisTotalAmount>900.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount currencyID="EUR">171.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>1071.00</ram:GrandTotalAmount>
        <ram:TotalPrepaidAmount>500.00</ram:TotalPrepaidAmount>
        <ram:DuePayableAmount>571.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

    const res = parseInvoiceXml(complexCii, { fileName: 'sap-skonto.xml' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toEqual({
      fileName: 'sap-skonto.xml',
      format: 'CII',
      invoiceNumber: 'SAP-2026/8841',
      invoiceDate: '20.12.2026',
      sellerName: 'Großhandel Südwest GmbH & Co. KG',
      sellerTaxId: 'DE123456789',
      currency: 'EUR',
      netAmount: 900,
      taxRate: 19,
      taxAmount: 171,
      grossAmount: 1071, // GrandTotalAmount preferred over DuePayableAmount (571)
      iban: 'DE89370400440532013000',
    });
  });

  it('Variant 3: UBL with special chars in ID, dual TaxTotal (BT-111 accounting currency), blank PartyName fallback, and 2nd PaymentMeans IBAN', () => {
    const specialUbl = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
             xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
             xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
  <cbc:ID>RE/2026-04#12 &amp; &quot;A&quot;</cbc:ID>
  <cbc:IssueDate>2026-12-19Z</cbc:IssueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>CHF</cbc:DocumentCurrencyCode>
  <cbc:TaxCurrencyCode>EUR</cbc:TaxCurrencyCode>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cac:PartyName>
        <cbc:Name>   </cbc:Name>
      </cac:PartyName>
      <cac:PartyTaxScheme>
        <cbc:CompanyID></cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>CHE-123.456.789 MWST</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity>
        <cbc:RegistrationName>Alpen Software AG</cbc:RegistrationName>
      </cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>48</cbc:PaymentMeansCode>
  </cac:PaymentMeans>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount>
      <cbc:ID>CH93 0076 2011 6238 5295 7</cbc:ID>
    </cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="CHF">8.10</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="CHF">100.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="CHF">8.10</cbc:TaxAmount>
      <cac:TaxCategory><cbc:Percent>8.1</cbc:Percent></cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">8.65</cbc:TaxAmount>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:TaxInclusiveAmount currencyID="CHF">108.10</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="CHF">108.10</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
</ubl:Invoice>`;

    const res = parseInvoiceXml(specialUbl, { fileName: 'chf-dual-taxtotal.xml' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]).toEqual({
      fileName: 'chf-dual-taxtotal.xml',
      format: 'UBL',
      invoiceNumber: 'RE/2026-04#12 & "A"',
      invoiceDate: '19.12.2026',
      sellerName: 'Alpen Software AG',
      sellerTaxId: 'CHE-123.456.789 MWST',
      currency: 'CHF',
      netAmount: 100,
      taxRate: 8.1,
      taxAmount: 8.1,
      grossAmount: 108.1,
      iban: 'CH9300762011623852957',
    });
  });

  it('Variant 4: CII CreditNote (381) with already-negative multi-tax amounts does not double-negate', () => {
    const negativeCreditCii = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
                          xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
                          xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocument>
    <ram:ID>ST-2026-005</ram:ID>
    <ram:TypeCode>381</ram:TypeCode>
    <ram:IssueDateTime>
      <udt:DateTimeString format="102">20261220</udt:DateTimeString>
    </ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:SellerTradeParty>
        <ram:Name>Lexware Demo GmbH</ram:Name>
        <ram:SpecifiedTaxRegistration>
          <ram:ID schemeID="VA">DE999888777</ram:ID>
        </ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>-19.00</ram:CalculatedAmount>
        <ram:BasisAmount>-100.00</ram:BasisAmount>
        <ram:RateApplicablePercent>19</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>-3.50</ram:CalculatedAmount>
        <ram:BasisAmount>-50.00</ram:BasisAmount>
        <ram:RateApplicablePercent>7</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:GrandTotalAmount>-172.50</ram:GrandTotalAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

    const res = parseInvoiceXml(negativeCreditCii, { fileName: 'storno-neg.xml' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.isCreditNote).toBe(true);
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]).toMatchObject({
      netAmount: -100,
      taxRate: 19,
      taxAmount: -19,
      grossAmount: -119,
    });
    expect(res.rows[1]).toMatchObject({
      netAmount: -50,
      taxRate: 7,
      taxAmount: -3.5,
      grossAmount: -53.5,
    });
  });
});
