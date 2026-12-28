(function (global) {
    'use strict';

    function finiteNumber(value) {
        if (value === null || value === undefined || (typeof value === 'string' && !value.trim())) return null;
        var text = String(value).trim();
        if (text.indexOf(',') !== -1) {
            if (!/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d*)?$/.test(text)) return null;
            text = text.replace(/,/g, '');
        }
        var parsed = Number(text);
        return Number.isFinite(parsed) ? parsed : null;
    }

    function timestampValue(value) {
        if (value && typeof value.toMillis === 'function') return value.toMillis();
        if (value && typeof value.seconds === 'number') return value.seconds * 1000;
        if (value instanceof Date) return value.getTime();
        var number = finiteNumber(value);
        return number === null ? null : number;
    }

    function startOfDay(date) {
        var value = date instanceof Date ? date : new Date(date);
        return new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
    }

    function dayKey(timestamp) {
        var date = new Date(timestamp);
        if (!Number.isFinite(date.getTime())) return null;
        return date.getFullYear() + '-' +
            String(date.getMonth() + 1).padStart(2, '0') + '-' +
            String(date.getDate()).padStart(2, '0');
    }

    function invoiceDiscount(sale) {
        var total = finiteNumber(sale && sale.totalAmount);
        var gross = finiteNumber(sale && sale.grossAmount);
        if (gross === null) {
            gross = (Array.isArray(sale && sale.invoiceItems) ? sale.invoiceItems : []).reduce(function (sum, line) {
                var quantity = finiteNumber(line.quantity);
                var price = finiteNumber(line.unitPrice);
                return sum + (quantity === null || price === null ? 0 : quantity * price);
            }, 0);
        }
        var amount = finiteNumber(sale && sale.discountAmount);
        var discountMode = sale && (sale.discountMode || (sale.discount && sale.discount.mode));
        var discountValue = sale && sale.discountValue;
        if (discountMode === 'percentage') {
            var percentage = finiteNumber(discountValue);
            if (percentage === null && sale.discount) percentage = finiteNumber(sale.discount.value);
            amount = percentage === null ? 0 : gross * Math.max(0, Math.min(100, percentage)) / 100;
        } else if (discountMode === 'amount') {
            amount = finiteNumber(discountValue);
            if (amount === null && sale.discount) amount = finiteNumber(sale.discount.amount);
        } else if (amount === null) {
            amount = 0;
        }
        amount = Math.max(0, Math.min(gross, finiteNumber(amount) || 0));
        if (total !== null && gross >= 0) amount = Math.max(0, Math.min(gross, gross - total));
        return { gross: gross, amount: amount, net: Math.max(0, gross - amount) };
    }

    function expandSale(sale, detailLines) {
        if (!sale || typeof sale !== 'object' || sale.status === 'cancelled' || sale.status === 'canceled') return [];
        var saleTimestamp = timestampValue(sale.timestamp);
        if (!saleTimestamp || sale.type === 'invoice-counter' || sale.type === 'operation-counter') return [];
        if (sale.type === 'invoice') {
            var lines = Array.isArray(detailLines) && detailLines.length
                ? detailLines
                : (Array.isArray(sale.invoiceItems) ? sale.invoiceItems : []);
            var discount = invoiceDiscount(Object.assign({}, sale, { invoiceItems: lines }));
            var gross = discount.gross;
            return lines.map(function (line) {
                var quantity = finiteNumber(line.quantity) || 0;
                var unitPrice = finiteNumber(line.unitPrice) || 0;
                var cost = finiteNumber(line.purchasePriceAtTime);
                var lineGross = quantity * unitPrice;
                var discountShare = gross > 0 ? discount.amount * lineGross / gross : 0;
                var revenue = lineGross - discountShare;
                var profit = cost === null ? null : revenue - quantity * cost;
                return {
                    saleId: String(sale.saleId || sale.id || ''),
                    type: 'invoice',
                    timestamp: saleTimestamp,
                    itemId: String(line.itemId || line.productId || ''),
                    itemName: String(line.itemName || line.name || 'منتج غير مسمى'),
                    categoryId: line.categoryId || '',
                    quantity: quantity,
                    unitPrice: unitPrice,
                    revenue: revenue,
                    cost: cost === null ? null : quantity * cost,
                    profit: profit
                };
            });
        }
        var quantity = finiteNumber(sale.quantity) || 0;
        var unitPrice = finiteNumber(sale.unitPrice) || 0;
        var cost = finiteNumber(sale.purchasePriceAtTime);
        var revenue = finiteNumber(sale.totalAmount);
        if (revenue === null) revenue = quantity * unitPrice;
        var profit = finiteNumber(sale.profit);
        if (profit === null && cost !== null) profit = revenue - quantity * cost;
        return [{
            saleId: String(sale.saleId || sale.id || ''),
            type: 'sale',
            timestamp: saleTimestamp,
            itemId: String(sale.itemId || ''),
            itemName: String(sale.itemName || 'منتج غير مسمى'),
            categoryId: sale.categoryId || '',
            quantity: quantity,
            unitPrice: unitPrice,
            revenue: revenue,
            cost: cost === null ? null : quantity * cost,
            profit: profit
        }];
    }

    function rangeForPeriod(period, now) {
        var end = new Date(now);
        end.setHours(23, 59, 59, 999);
        var start = new Date(end);
        if (period === 'today') start = new Date(end.getFullYear(), end.getMonth(), end.getDate());
        else if (period === 'week') {
            start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 6);
        } else if (period === 'month') {
            start = new Date(end.getFullYear(), end.getMonth(), 1);
        } else if (period === 'year') {
            start = new Date(end.getFullYear(), 0, 1);
        } else if (period === 'all') {
            start = new Date(0);
        }
        return { start: start.getTime(), end: end.getTime() };
    }

    function productRows(lines) {
        var map = Object.create(null);
        lines.forEach(function (line) {
            var key = line.itemId || line.itemName;
            if (!map[key]) map[key] = {
                itemId: line.itemId,
                itemName: line.itemName,
                categoryId: line.categoryId,
                quantity: 0,
                revenue: 0,
                profit: 0,
                transactions: 0,
                hasProfit: true,
                saleIds: Object.create(null)
            };
            var row = map[key];
            row.quantity += finiteNumber(line.quantity) || 0;
            row.revenue += finiteNumber(line.revenue) || 0;
            if (finiteNumber(line.profit) === null) row.hasProfit = false;
            else row.profit += line.profit;
            row.saleIds[line.saleId] = true;
        });
        return Object.keys(map).map(function (key) {
            var row = map[key];
            row.transactions = Object.keys(row.saleIds).length;
            row.margin = row.revenue && row.hasProfit ? row.profit / row.revenue * 100 : null;
            row.averagePrice = row.quantity ? row.revenue / row.quantity : 0;
            return row;
        });
    }

    function dailyRows(lines) {
        var map = Object.create(null);
        lines.forEach(function (line) {
            var key = dayKey(line.timestamp);
            if (!key) return;
            if (!map[key]) map[key] = { key: key, timestamp: startOfDay(line.timestamp), quantity: 0, revenue: 0, profit: 0, transactions: 0, saleIds: Object.create(null), hasProfit: true };
            map[key].quantity += finiteNumber(line.quantity) || 0;
            map[key].revenue += finiteNumber(line.revenue) || 0;
            if (finiteNumber(line.profit) === null) map[key].hasProfit = false;
            else map[key].profit += line.profit;
            map[key].saleIds[line.saleId] = true;
        });
        return Object.keys(map).sort().map(function (key) {
            var row = map[key];
            row.transactions = Object.keys(row.saleIds).length;
            row.margin = row.revenue && row.hasProfit ? row.profit / row.revenue * 100 : null;
            return row;
        });
    }

    function totals(lines) {
        var result = { quantity: 0, revenue: 0, profit: 0, transactions: 0, profitKnown: true, missingProfitCount: 0, saleIds: Object.create(null) };
        lines.forEach(function (line) {
            result.quantity += finiteNumber(line.quantity) || 0;
            result.revenue += finiteNumber(line.revenue) || 0;
            if (finiteNumber(line.profit) === null) {
                result.profitKnown = false;
                result.missingProfitCount += 1;
            }
            else result.profit += line.profit;
            result.saleIds[line.saleId] = true;
        });
        result.transactions = Object.keys(result.saleIds).length;
        result.margin = result.revenue && result.profitKnown ? result.profit / result.revenue * 100 : null;
        return result;
    }

    function inventoryMetrics(items) {
        var result = {
            productCount: 0,
            availableProductCount: 0,
            outOfStockProductCount: 0,
            unitCount: 0,
            capital: 0,
            retailValue: 0,
            potentialProfit: 0,
            productsMissingCost: 0,
            productsMissingSalePrice: 0,
            productsMissingQuantity: 0
        };
        (Array.isArray(items) ? items : []).forEach(function (item) {
            if (!item || typeof item !== 'object') return;
            result.productCount += 1;
            var quantity = finiteNumber(item.quantity);
            if (quantity === null || quantity < 0) {
                result.productsMissingQuantity += 1;
                return;
            }
            result.unitCount += quantity;
            if (quantity > 0) result.availableProductCount += 1;
            else result.outOfStockProductCount += 1;
            if (quantity <= 0) return;

            var purchasePrice = finiteNumber(item.purchasePrice);
            var salePrice = finiteNumber(item.salePrice);
            if (purchasePrice === null || purchasePrice < 0) result.productsMissingCost += 1;
            else result.capital += purchasePrice * quantity;
            if (salePrice === null || salePrice < 0) result.productsMissingSalePrice += 1;
            else result.retailValue += salePrice * quantity;
            if (purchasePrice !== null && purchasePrice >= 0 && salePrice !== null && salePrice >= 0) {
                result.potentialProfit += (salePrice - purchasePrice) * quantity;
            }
        });
        result.capitalComplete = result.productsMissingCost === 0 && result.productsMissingQuantity === 0;
        result.retailValueComplete = result.productsMissingSalePrice === 0 && result.productsMissingQuantity === 0;
        result.potentialProfitComplete = result.capitalComplete && result.retailValueComplete;
        return result;
    }

    function compareTotals(current, previous) {
        function percent(currentValue, previousValue) {
            if (!previousValue) return currentValue ? 100 : 0;
            return (currentValue - previousValue) / Math.abs(previousValue) * 100;
        }
        return {
            revenue: percent(current.revenue, previous.revenue),
            profit: current.profitKnown && previous.profitKnown ? percent(current.profit, previous.profit) : null,
            quantity: percent(current.quantity, previous.quantity),
            transactions: percent(current.transactions, previous.transactions)
        };
    }

    global.XMetalReportsHelpers = {
        finiteNumber: finiteNumber,
        timestampValue: timestampValue,
        dayKey: dayKey,
        startOfDay: startOfDay,
        invoiceDiscount: invoiceDiscount,
        expandSale: expandSale,
        rangeForPeriod: rangeForPeriod,
        productRows: productRows,
        dailyRows: dailyRows,
        totals: totals,
        compareTotals: compareTotals,
        inventoryMetrics: inventoryMetrics
    };
})(typeof window !== 'undefined' ? window : globalThis);
