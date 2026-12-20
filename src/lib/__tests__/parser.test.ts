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
