# E-Rechnung Batch Tool — 1 頁極簡施工藍圖（72h 硬上線）
> **核心定位**：`100% Lokal im Browser – kein Upload`（純前端德文單語靜態工具）

---

### 1. 技術選型與部署
- **基底框架**：`Vite` + `TypeScript` + `Tailwind CSS`（零伺服器依賴、純靜態打包，`Vitest` 跑解析單元測試）。
- **PDF 附件抽取**：`pdfjs-dist`（本地載入 worker，透過 `pdfDocument.getAttachments()` 直接攔截 `factur-x.xml`、`zugferd-invoice.xml` 或 `xrechnung.xml` 的 `Uint8Array` 並以 `TextDecoder('utf-8')` 轉字串）。
- **XML 雙標解析**：瀏覽器原生 `DOMParser`（不引進肥大 XML 套件，直接透過 `localName` 無視命名空間前綴提取 UBL 2.1 `Invoice`/`CreditNote` 與 CII `CrossIndustryInvoice`）。
- **匯出引擎**：
  - `.xlsx`：`xlsx`（SheetJS）將數值設為原生數字型態（`t: 'n'`），方便德國會計軟體與 Excel 直接加總。
  - `.csv`：原生字串組裝，強制加上 **UTF-8 BOM (`\uFEFF`)** 防德文變音字（ä/ö/ü/ß）亂碼，採用德式規範：**分號 `;` 分隔、逗號 `,` 作小數點**（如 `119,00`）。
- **Cloudflare Pages 上線指令**：
  ```bash
  npm run build && npx wrangler pages deploy dist --project-name=erechnung-batch
  ```

---

### 2. 核心欄位提取清單（12 欄）與多稅率展開邏輯
| # | 德文表頭（匯出欄位） | 內容說明 | UBL 2.1 對應節點 | CII (UN/CEFACT) 對應節點 |
|---|---|---|---|---|
| 1 | `Dateiname` | 原始檔名 | 檔案物件 `file.name` | 檔案物件 `file.name` |
| 2 | `Format` | 偵測格式 | `UBL` / `ZUGFeRD (UBL)` | `CII` / `ZUGFeRD (CII)` |
| 3 | `Rechnungsnummer` | 發票號碼 | `ID` | `ExchangedDocument/ID` |
| 4 | `Rechnungsdatum` | 發票日期 (正規化 `DD.MM.YYYY`) | `IssueDate` | `IssueDateTime/DateTimeString` |
| 5 | `Lieferant` | 賣方名稱 | `AccountingSupplierParty/.../Name` | `SellerTradeParty/Name` |
| 6 | `USt-IdNr. / Steuernr.` | 賣方稅號 | `PartyTaxScheme/CompanyID` | `SpecifiedTaxRegistration/ID` |
| 7 | `Währung` | 幣別 | `DocumentCurrencyCode` | `InvoiceCurrencyCode` |
| 8 | `Nettobetrag` | 該稅率未稅額 | `TaxSubtotal/TaxableAmount` | `ApplicableTradeTax/BasisAmount` |
| 9 | `Steuersatz (%)` | 稅率（如 `19` / `7` / `0`） | `TaxCategory/Percent` | `RateApplicablePercent` |
| 10 | `Steuerbetrag` | 該稅率稅額 | `TaxSubtotal/TaxAmount` | `ApplicableTradeTax/CalculatedAmount` |
| 11 | `Bruttobetrag` | 該列含稅額（或總額） | 單稅率取 `PayableAmount`，多稅率見下方邏輯 | 單稅率取 `GrandTotalAmount`，多稅率見下方邏輯 |
| 12 | `IBAN` | 賣方收款帳號 | `PayeeFinancialAccount/ID` | `PayeePartyCreditorFinancialAccount/IBANID` |

- **同張發票含 7% + 19% 雙（多）稅率展開規則**：
  以「**稅率分項列（Tax Breakdown Row）**」展開——若單張發票內有 2 組稅率（例如 19% 與 7%），自動拆為 **2 列**（共用相同發票號碼、日期、賣方與 IBAN），每列各自填入該稅率對應的 `Nettobetrag`、`Steuersatz`、`Steuerbetrag`，且 `Bruttobetrag` 為該列 `Netto + Steuer`；如此一來，使用者在 Excel 全選 `Netto` / `Steuer` / `Brutto` 整欄加總時，**總金額 100% 精準吻合、絕不重複計算整張發票總額**。

---

### 3. 3 天硬切排程（12/21 ～ 12/23 晚間封板）
- **Day 1（12/21）：解析核心與假檔自動化驗證**
  - 初始化 Vite + TS + Tailwind + Vitest 環境。
  - 完成 UBL 2.1（含 `CreditNote` 折讓單負號處理）與 CII 解析器、PDF 內嵌 XML 抽取器。
  - 寫腳本自動生成測試樣本（純 UBL XML、純 CII XML、含 7%+19% 雙稅率發票、內嵌 XML 的假 ZUGFeRD PDF、無 XML 的普通 PDF），單元測試全綠跑通。
- **Day 2（12/22）：德文極簡 UI 與一鍵匯出**
  - 單頁式德文拖拉區（支援一次拖入 50+ 份混合 `.xml` / `.pdf`），醒目標示 *„100% Lokal im Browser – Ihre Rechnungen verlassen niemals Ihr Gerät“*。
  - 即時預覽表格（顯示成功筆數、總金額加總、異常檔案紅字原因提示）。
  - 串接 `.xlsx` 與德式 `.csv`（`;` 分隔 + `,` 小數點 + BOM）雙按鈕一鍵下載。
- **Day 3（12/23）：部署封板與社群發布準備**
  - 真實邊界壓力測試（大批量拖入、Vite Worker 打包路徑實測）、部署上線至 Cloudflare Pages 免費網址。
  - 撰寫 1 篇符合 `r/selbststaendig` 社群調性、零商業推銷感、純粹解決「年底整理一堆 XRechnung/ZUGFeRD 給稅務師或記帳太痛苦」痛點的德文免費工具分享文。

---

### 4. 最容易踩雷的 3 個邊界案例與防呆做法
1. **XML 命名空間前綴五花八門（`cbc:`、`ubl:`、`ram:`、`rsm:` 甚至無前綴預設 Namespace）**
   - **防呆**：嚴禁使用寫死前綴的 `querySelector('ram\\:Name')`。統一封裝以節點 `node.localName` 比對的走訪輔助函式，徹底免疫各家開票軟體自訂的 Namespace Prefix。
2. **拖入一般掃描版 / 傳統 PDF（無內嵌 XML 附件）或非發票 XML（如內嵌了額外說明檔）**
   - **防呆**：`getAttachments()` 若回傳空值，或遍歷所有 `.xml` 附件後根節點皆非 `Invoice` / `CreditNote` / `CrossIndustryInvoice`，**絕不崩潰中斷整批任務**；在預覽表獨立標記為黃色警告列：*„Keine E-Rechnungsdaten (XML) im PDF gefunden – normales PDF?“*，其餘正常發票照常匯出。
3. **折讓單（Gutschrift / CreditNote，TypeCode `381`）與日期格式混亂（`20261220` vs `2026-12-20`）**
   - **防呆**：偵測根節點為 `CreditNote` 或 `TypeCode === '381'` 時，若原始金額為正數則自動轉為負值（避免會計加總把退款算成收入）；CII 常見的 `format="102"`（`YYYYMMDD`）與 UBL 的 `YYYY-MM-DD` 統一正規化為德國習慣的 `DD.MM.YYYY`。
