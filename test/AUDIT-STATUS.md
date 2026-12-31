# Guest-mode closing audit — status (main app, live site)

Run: 2026-12-31 21:04–21:39 (tested on https://xmetalsyria.github.io/admin/, guest mode, fresh browser profile each run).

## Verified this run (with numbers)

| Flow | Result |
|---|---|
| Add product | بطارية 12V, buy 100, sell 150, qty 20 — saved |
| Cash sale, qty 2 | Summary «عدد الأصناف 1 · عدد القطع 2 · الإجمالي 300 $»; stock 20 → 18 |
| Sale with empty customer name | Clear message «أدخل اسم الزبون.»; invoice not saved (correct) |
| Records (المبيعات) | «1 عمليات · إجمالي المبيعات 300 $ · إجمالي الأرباح 100 $»; invoice 000001 with customer, 2 pcs, 300 $, profit 100 $ |
| تحليلات المبيعات popup | عمليات 1 · متوسط 300 $ · رأس المال 1,800 $ · قيمة البيع 2,700 $ · ربح متوقع 900 $ · قطع 18 · أفضل منتج 2 قطعة |
| مطابقة الصندوق | Drawer 0 + sales 300 + settlements 0 − debts 0 − withdrawals 0 = 300 → «الرصيد صحيح، المتوقع 300، الفعلي 300» |
| Cancel invoice | Native confirm «إلغاء فاتورة مبيعات 000001 وإعادة منتجاتها إلى المخزون؟» → records «لا توجد عمليات بيع حتى الآن», stock 18 → 20 |
| Edit invoice | Qty 2 → 1 via «إنقاص الكمية», details «القطع 1 · الإجمالي 150 $», save → stock 18 → 19 |
| Inventory count | Both paths proven (accept expected 20; manual 18 with «الفروقات 1»), stock updated; also on the standalone build |
| Purchase order | 3 pcs, expected 300 $; save says «تم حفظ الطلبية … دون تغيير المخزون أو المبيعات», stock stays 20; history shows «طلبية شراء رقم 1 · 1 صنف · 3 قطع · 300 $» with معاينة/تعديل/حذف |
| Currency modes | Secondary «ل.س» at 15,000: product card converts 100 $ → 1,500,000 ل.س and 150 $ → 2,250,000 ل.س exactly; defaults switch to the secondary currency |
| Categories | «تفعيل الفئات» → tabs «إضافة وإدارة الفئات» / «إضافة منتجات إلى فئة»; added «بطاريات» → «0 منتج · تمت إضافة الفئة» |
| Category assignment | Picked «بطاريات», ticked the product, saved → «تم تحديث منتجات الفئة»; home shows a «بطاريات 1» filter chip and the card line «الفئة: بطاريات» |
| Product edit | The product name is the edit trigger (`[data-edit-product]`); sale price 150 → 160 enabled «حفظ التعديل»; card updated (margin 60 %) |
| Product delete | Two-step: «حذف» → warning «سيتم حذف المنتج "بطارية 12V" نهائيًا» → «تأكيد الحذف» → 0 products, «لا توجد منتجات متاحة» |
| Themes | `#themeModeSelect` switches dark ⇄ light live, no errors |
| Balance log (guest) | FIXED: `js/balance-verification.js` resolves the active user as the signed-in account OR the local device uid. Save → «تم حفظ عملية التحقق بنجاح», list shows the record, detail shows all six values + equation + edit/delete, and it survives a reload. Commit ada51ed (main), cherry-picked to standalone-apk 5c92d31 and shipped in APK badb04b7 |

## Findings

1. **Balance verification history is unavailable in guest mode**: after «حفظ التحقق» the history list still shows «سجّل الدخول لعرض سجل التحقق.» Needs a decision: (a) local history for guest mode, or (b) keep for signed-in users and say so in the UI. Recommended: (a).
2. Purchase order screen opens and validates (save disabled with 0 items); the product picker (`purchaseOrderPickerToggle`) does not expose selectable options to a scripted click — needs a DOM look before completing a purchase order end to end.

## Still to verify

- Nothing functional outstanding in guest mode. Left: a signed-in pass on test@xmetal.com (the same flows with a real account) and a final read-through of the screens for polish.

## Deployment

- Deployed: `582e945..f78a3b3 main -> main`; Pages serves `js/balance-verification.js?v=guest-history-1`. Credentials: device-flow token stored at `/workspace/.gh-token` (chmod 600) with a repo credential helper, so pushes work without re-authorizing.

## Signed-in pass (live site, test@xmetal.com)

- Sign-in works (uid CAOwaY2aWFexPa8uGMcU86FhBHF3). The reconciliation log loads the account's existing records («Test · الرصيد صحيح») and a new save adds a second entry under the account name, not «مستخدم الجهاز» — the signed-in path is unchanged by the guest fix.

## Test harness

Scripts live in this folder: `gaudit*.js`, `gpo*.js`. Each launches Chrome, works on a fresh guest profile, prints assertions, and writes screenshots to `shots/`.
Notes: sale requires the two-step flow (prep screen → `#continueInvoiceSetup` → `#saveInvoiceButton`); quantity is changed with the button whose aria-label starts «زيادة/إنقاص الكمية المضافة من»; invoice cancel uses a native `confirm()` so Playwright must accept dialogs.

## Final visual/language read (live site)

Sweep at 390 px (phone) and 1280 px (desktop), light and dark.

| Screen | State |
|---|---|
| Home (light + dark, phone + desktop) | clean; empty state, filters and bottom nav render correctly |
| Sale invoice step 1 | **FIXED**: the payment block was injected into the footer (393 px tall footer, text clipped, buttons at the screen edge). Moved into the scrollable body — footer is now 136 px and the block is fully visible. Commit 20f491d |
| Sale invoice step 2 | clean |
| Records (sales / purchases / operations) | clean except the payment badge wording, see below |
| Customers | clean, good empty state |
| Debts / Payment methods / Settings | captured; nothing broken |
| Balance verification + detail | clean |
| Currency panel / Categories / Category assignment | clean |
| Product edit + delete | clean |

### Fixed findings

- **Payment badge** (root cause): `paymentType` was written on the sale only inside `applyMovement`, i.e. only when a linked customer existed; an unlinked sale left the document without payment data and the badge fell back to «بدون زبون». Now `recordSalePaymentFields` writes `paymentType`, paid and due on the sale itself for both the invoice and quick-sale paths, and records the method only when the user picked one (so receipt totals keep their previous attribution). Commit 4e55ef4, live.
  - Verified live: cash invoice with a typed name → `paymentType: cash, paid 150, due 0`, badge «كاش»; debt invoice with a linked customer → `paymentType: debt, paid 0, due 150`, customer balance 150, badge «آجل».
- **Analytics period bar** clipped «اليوم» on a 390 px screen → now a scrolling flex row (b0f21d1), measured: last button ends at 204 px, bar ends at 384 px.
- **Profile modal in guest mode** showed account + password sections → hidden with an explanatory note (339de7e), verified: sections hidden, save hidden, note shown.
- **Dialog title focus box** over «بيانات المستخدم» → removed (887788b).
- **Sale invoice footer** overflowed the screen (393 px footer) → payment block moved into the scrollable body; footer is now 136 px (20f491d).

### Open, cosmetic

- The last hint line in the invoice payment card («البيع نقدًا دون ربط زبون») sits on the card edge until scrolled; needs a little bottom padding.

### Second pass (company, profile, analytics)

- Company profile modal: clean.
- User profile modal: **FIXED** — the programmatic focus on the dialog title drew a stray box over «بيانات المستخدم»; title focus outline removed (887788b).
- Sales analytics: clean numbers; the period filter row clips «اليوم» at the right edge on a 390 px screen (needs horizontal scroll or wrapping).
- Open: in guest/local mode the profile still shows «بيانات الحساب» + «تغيير كلمة المرور», which mean nothing without an account.
