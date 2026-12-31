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

## Findings

1. **Balance verification history is unavailable in guest mode**: after «حفظ التحقق» the history list still shows «سجّل الدخول لعرض سجل التحقق.» Needs a decision: (a) local history for guest mode, or (b) keep for signed-in users and say so in the UI. Recommended: (a).
2. Purchase order screen opens and validates (save disabled with 0 items); the product picker (`purchaseOrderPickerToggle`) does not expose selectable options to a scripted click — needs a DOM look before completing a purchase order end to end.

## Still to verify

- Purchase order: add product → set qty/price → «حفظ الطلب» → appears in «سجل الطلبات»; confirm whether it moves stock or only records an order.
- Currency settings (add currency, switch primary, secondary sale price), categories (add/edit/assign), product edit and delete.
- Dark and light mode screenshots of the final screens.

## Test harness

Scripts live in this folder: `gaudit*.js`, `gpo*.js`. Each launches Chrome, works on a fresh guest profile, prints assertions, and writes screenshots to `shots/`.
Notes: sale requires the two-step flow (prep screen → `#continueInvoiceSetup` → `#saveInvoiceButton`); quantity is changed with the button whose aria-label starts «زيادة/إنقاص الكمية المضافة من»; invoice cancel uses a native `confirm()` so Playwright must accept dialogs.
