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

## Findings

1. **Balance verification history is unavailable in guest mode**: after «حفظ التحقق» the history list still shows «سجّل الدخول لعرض سجل التحقق.» Needs a decision: (a) local history for guest mode, or (b) keep for signed-in users and say so in the UI. Recommended: (a).
2. Purchase order screen opens and validates (save disabled with 0 items); the product picker (`purchaseOrderPickerToggle`) does not expose selectable options to a scripted click — needs a DOM look before completing a purchase order end to end.

## Still to verify

- Product edit and delete: clicking the product card body does not open an editor; find the control (pencil / long-press / «تعديل») and prove edit + delete with stock and ledger effects.
- Assign products to a category (tab «إضافة منتجات إلى فئة») and confirm the filter/count updates.
- Dark and light mode screenshots of the final screens.

## Test harness

Scripts live in this folder: `gaudit*.js`, `gpo*.js`. Each launches Chrome, works on a fresh guest profile, prints assertions, and writes screenshots to `shots/`.
Notes: sale requires the two-step flow (prep screen → `#continueInvoiceSetup` → `#saveInvoiceButton`); quantity is changed with the button whose aria-label starts «زيادة/إنقاص الكمية المضافة من»; invoice cancel uses a native `confirm()` so Playwright must accept dialogs.
