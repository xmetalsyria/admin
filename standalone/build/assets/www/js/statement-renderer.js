/* Statement (كشف حساب) image renderer.
 *
 * Deliberately shares the invoice renderer's geometry, branding, fonts, border
 * and footer so an exported statement and an exported invoice look like the
 * same document family. Only the title, the numbering label and the table
 * columns differ.
 */
(function (global) {
    'use strict';

    function internals() {
        var renderer = global.XMetalInvoiceRenderer;
        if (!renderer || !renderer.internals) throw new Error('محرك صورة الفاتورة غير محمّل.');
        return renderer.internals;
    }

    function statementNumberText(value) {
        var number = Number(value);
        return Number.isSafeInteger(number) && number > 0
            ? String(number).padStart(6, '0')
            : 'غير محدد';
    }

    function columns() {
        return [
            { title: 'م', width: 30, key: 'number' },
            { title: 'التاريخ', width: 126, key: 'date' },
            { title: 'البيان', width: 246, key: 'detail' },
            { title: 'المبلغ', width: 120, key: 'amount' },
            { title: 'طريقة الدفع', width: 96, key: 'method' },
            { title: 'الرصيد بعدها', width: 142, key: 'balance' }
        ];
    }

    function rowCounts(totalRows, tableTop) {
        var I = internals();
        var usable = 1080 - (tableTop === undefined ? I.TABLE_TOP - 32 : tableTop) - I.HEADER_HEIGHT;
        var perPage = Math.max(6, Math.floor(usable / I.ROW_HEIGHT));
        var pages = [];
        var remaining = Math.max(1, totalRows);
        while (remaining > 0) {
            pages.push(Math.min(perPage, remaining));
            remaining -= perPage;
        }
        return pages.length ? pages : [0];
    }

    function drawTable(context, rows, pageRowOffset, tableTop) {
        var I = internals();
        var cols = columns();
        var right = I.TABLE_RIGHT;
        cols.forEach(function (column) {
            var left = right - column.width;
            context.fillStyle = '#007d79';
            context.fillRect(left, tableTop, column.width, I.HEADER_HEIGHT);
            context.strokeStyle = '#000000';
            context.lineWidth = 1;
            context.strokeRect(left, tableTop, column.width, I.HEADER_HEIGHT);
            context.fillStyle = '#ffffff';
            context.font = '700 12px ' + I.FONT;
            context.textAlign = 'center';
            context.fillText(column.title, left + column.width / 2, tableTop + 27, column.width - 8);
            right = left;
        });

        rows.forEach(function (row, rowIndex) {
            var y = tableTop + I.HEADER_HEIGHT + rowIndex * I.ROW_HEIGHT;
            context.fillStyle = rowIndex % 2 === 0 ? '#f3f9f8' : '#f6f8fb';
            context.fillRect(I.TABLE_LEFT, y, I.TABLE_RIGHT - I.TABLE_LEFT, I.ROW_HEIGHT);
            context.strokeStyle = '#000000';
            context.lineWidth = 1;
            context.strokeRect(I.TABLE_LEFT, y, I.TABLE_RIGHT - I.TABLE_LEFT, I.ROW_HEIGHT);
            var cellRight = I.TABLE_RIGHT;
            cols.forEach(function (column) {
                var left = cellRight - column.width;
                context.strokeRect(left, y, column.width, I.ROW_HEIGHT);
                var value;
                if (column.key === 'number') value = String(pageRowOffset + rowIndex + 1);
                else if (column.key === 'date') value = row.date || '—';
                else if (column.key === 'detail') value = row.detail || '—';
                else if (column.key === 'amount') value = row.amount || '—';
                else if (column.key === 'method') value = row.method || '—';
                else value = row.balance || '—';
                context.fillStyle = '#203044';
                var maxWidth = column.width - 10;
                var fontSize = column.key === 'date' ? 10 : 11;
                var lines;
                do {
                    context.font = '700 ' + fontSize + 'px ' + I.FONT;
                    lines = I.wrapText(context, String(value), maxWidth);
                    if (lines.length <= 2 || fontSize === 8) break;
                    fontSize -= 1;
                } while (fontSize >= 8);
                context.textAlign = 'center';
                var lineHeight = fontSize + 3;
                var startY = y + I.ROW_HEIGHT / 2 - ((lines.length - 1) * lineHeight) / 2 + fontSize / 2;
                lines.slice(0, 2).forEach(function (line, index) {
                    context.fillText(line, left + column.width / 2, startY + index * lineHeight, maxWidth);
                });
                cellRight = left;
            });
        });
        return tableTop + I.HEADER_HEIGHT + rows.length * I.ROW_HEIGHT;
    }

    function drawSummary(context, statement, top) {
        var I = internals();
        var rows = Array.isArray(statement.summaryRows) ? statement.summaryRows : [];
        var boxWidth = 380;
        var right = I.TABLE_RIGHT;
        var left = right - boxWidth;
        var rowHeight = 26;
        var height = 14 + rows.length * rowHeight;
        context.fillStyle = '#eef6f5';
        context.fillRect(left, top, boxWidth, height);
        context.strokeStyle = '#007d79';
        context.lineWidth = 1.5;
        context.strokeRect(left, top, boxWidth, height);
        rows.forEach(function (row, index) {
            var y = top + 14 + index * rowHeight + 17;
            context.fillStyle = '#111111';
            context.font = '700 12px ' + I.FONT;
            context.textAlign = 'right';
            context.fillText(row.label, right - 10, y, boxWidth / 2);
            context.fillStyle = row.danger ? '#a64b37' : '#006e69';
            context.font = '800 12px ' + I.FONT;
            context.textAlign = 'left';
            context.fillText(row.value, left + 10, y, boxWidth / 2);
        });
        return top + height;
    }

    async function render(statement, imageScale, requestedPageIndex) {
        var I = internals();
        var scale = imageScale === 3 ? 3 : 1;
        if (document.fonts && document.fonts.ready) {
            await document.fonts.ready;
            await Promise.all([
                document.fonts.load('400 7px CairoLocal'),
                document.fonts.load('700 12px CairoLocal'),
                document.fonts.load('800 13px CairoLocal'),
                document.fonts.load('700 19px CairoLocal')
            ]);
        }
        var movements = Array.isArray(statement.movements) ? statement.movements : [];
        // Header height depends on whether the store branding block is present,
        // so the table starts below the date line instead of at a fixed offset.
        var probe = document.createElement('canvas').getContext('2d');
        var probeDivider = probe ? internals().drawBranding(probe, statement.companyProfileAtSale || {}) : null;
        var probeTitle = probeDivider === null ? 118 : Math.max(150, probeDivider + 40);
        var probeCustomer = probeDivider === null ? 138 : probeTitle + 34;
        var probeDate = probeCustomer + (probeDivider === null ? 24 : 30);
        var tableTopBase = Math.max(internals().TABLE_TOP - 32, probeDate + 26);
        var counts = rowCounts(movements.length, tableTopBase);
        var singlePage = Number.isSafeInteger(requestedPageIndex) && requestedPageIndex >= 0;
        var firstPageIndex = singlePage ? requestedPageIndex : 0;
        var lastPageIndex = singlePage ? Math.min(counts.length, requestedPageIndex + 1) : counts.length;
        var rowOffset = counts.slice(0, firstPageIndex).reduce(function (sum, count) { return sum + count; }, 0);
        var company = statement.companyProfileAtSale || {};
        var canvases = [];

        for (var pageIndex = firstPageIndex; pageIndex < lastPageIndex; pageIndex += 1) {
            var count = counts[pageIndex];
            var pageRows = movements.slice(rowOffset, rowOffset + count);
            var pageOffset = rowOffset;
            rowOffset += pageRows.length;

            var canvas = document.createElement('canvas');
            canvas.width = I.PAGE_WIDTH * scale;
            canvas.height = I.PAGE_HEIGHT * scale;
            var context = canvas.getContext('2d');
            if (!context) throw new Error('Canvas غير متاح لإنشاء صورة الكشف.');
            context.scale(scale, scale);
            context.direction = 'rtl';
            context.fillStyle = '#fbfcfc';
            context.fillRect(0, 0, I.PAGE_WIDTH, I.PAGE_HEIGHT);
            context.strokeStyle = '#c6a253';
            context.lineWidth = 2;
            context.strokeRect(20, 20, I.PAGE_WIDTH - 40, I.PAGE_HEIGHT - 40);

            var dividerY = I.drawBranding(context, company);
            var titleY = dividerY === null ? 118 : Math.max(150, dividerY + 40);
            context.textAlign = 'center';
            context.fillStyle = '#007d79';
            context.font = '700 19px ' + I.FONT;
            context.fillText('كشف حساب', I.PAGE_WIDTH / 2, titleY);

            var customerSegments = [
                { text: 'مقدم إلى الزبون: ', red: false },
                { text: statement.customerName || '—', red: true },
                { text: ' المحترم', red: false }
            ];
            if (statement.customerPhone) customerSegments.push({ text: ' | الهاتف: ', red: false }, { text: statement.customerPhone, red: true });
            if (statement.customerAddress) customerSegments.push({ text: ' | العنوان: ', red: false }, { text: statement.customerAddress, red: true });
            var customerY = dividerY === null ? 138 : titleY + 34;
            I.drawSegments(context, customerY, customerSegments);

            context.textAlign = 'left';
            context.fillStyle = '#a64b37';
            context.font = '700 13px ' + I.FONT;
            context.fillText('رقم الكشف: ' + statementNumberText(statement.statementNumber), I.TABLE_LEFT, titleY);
            context.textAlign = 'right';
            context.fillStyle = '#111111';
            context.font = '800 13px ' + I.FONT;
            context.fillText('صفحة ' + (pageIndex + 1) + ' من ' + counts.length, I.TABLE_RIGHT, titleY);

            var dateY = customerY + (dividerY === null ? 24 : 30);
            var issueDate = I.formatDateParts(statement.timestamp);
            var dateSegments = [
                { text: 'تاريخ الإصدار: ', red: false },
                { text: issueDate.date + ' | ', red: true },
                { text: 'الساعة ', red: false },
                { text: issueDate.time, red: true }
            ];
            var organizerName = String(statement.organizerName || '').trim();
            if (organizerName) dateSegments.push(
                { text: ' | منظم الكشف: ', red: false },
                { text: organizerName, red: true }
            );
            if (statement.scopeLabel) dateSegments.push(
                { text: ' | نوع الكشف: ', red: false },
                { text: statement.scopeLabel, red: true }
            );
            I.drawSegments(context, dateY, dateSegments);

            var tableTop = tableTopBase;
            var tableBottom = pageRows.length ? drawTable(context, pageRows, pageOffset, tableTop) : tableTop + I.HEADER_HEIGHT;
            var isLast = pageIndex === counts.length - 1;
            if (!isLast) {
                context.textAlign = 'center';
                context.fillStyle = '#006e69';
                context.font = '700 12px ' + I.FONT;
                context.fillText('يتبع جدول الحركات في الصفحة التالية', I.PAGE_WIDTH / 2, 1118, I.TABLE_RIGHT - I.TABLE_LEFT);
            } else {
                drawSummary(context, statement, Math.min(tableBottom + 12, 1000));
            }

            context.textAlign = 'center';
            context.fillStyle = '#111111';
            context.font = '800 14px ' + I.FONT;
            var note = String(statement.note || '').trim();
            if (note) context.fillText(note, I.PAGE_WIDTH / 2, 1144, I.TABLE_RIGHT - I.TABLE_LEFT);
            context.save();
            context.direction = 'rtl';
            context.textAlign = 'right';
            context.fillStyle = '#555555';
            context.font = '400 7px ' + I.FONT;
            context.fillText('تم التطوير بواسطة: Bosranos +963 9377 086 49', I.TABLE_RIGHT, 1161);
            context.restore();
            canvases.push(canvas);
        }
        return canvases;
    }

    function pageCount(statement) {
        return rowCounts(Array.isArray(statement && statement.movements) ? statement.movements.length : 0).length;
    }

    global.XMetalStatementRenderer = { render: render, pageCount: pageCount };
})(window);
