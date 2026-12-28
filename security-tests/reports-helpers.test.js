import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

const sourcePath = fileURLToPath(new URL('../js/reports-helpers.js', import.meta.url));
const source = await readFile(sourcePath, 'utf8');
const sandbox = { window: {}, Number, String, Math, Object, Array, Date };
runInNewContext(source, sandbox, { filename: sourcePath });
const helpers = sandbox.window.XMetalReportsHelpers;

test('expands direct sales into an accurate product revenue and profit line', () => {
    const lines = helpers.expandSale({
        saleId: 'sale-1',
        type: 'sale',
        timestamp: 1704067200000,
        itemId: 'item-1',
        itemName: 'قهوة',
        quantity: 3,
        unitPrice: 10,
        purchasePriceAtTime: 6,
        totalAmount: 30
    });
    assert.equal(lines.length, 1);
    assert.equal(lines[0].revenue, 30);
    assert.equal(lines[0].profit, 12);
    assert.equal(lines[0].quantity, 3);
});

test('expands invoices and distributes discount across product lines', () => {
    const lines = helpers.expandSale({
        saleId: 'invoice-1',
        type: 'invoice',
        timestamp: 1704067200000,
        totalAmount: 45,
        grossAmount: 50,
        discountAmount: 5
    }, [
        { itemId: 'a', itemName: 'أ', quantity: 2, unitPrice: 10, purchasePriceAtTime: 6 },
        { itemId: 'b', itemName: 'ب', quantity: 1, unitPrice: 30, purchasePriceAtTime: 20 }
    ]);
    assert.equal(lines[0].revenue, 18);
    assert.equal(lines[0].profit, 6);
    assert.equal(lines[1].revenue, 27);
    assert.equal(lines[1].profit, 7);
});

test('aggregates product rows and daily rows for professional summaries', () => {
    const expanded = [
        { saleId: '1', itemId: 'a', itemName: 'أ', timestamp: 1704067200000, quantity: 2, revenue: 20, profit: 8 },
        { saleId: '1', itemId: 'b', itemName: 'ب', timestamp: 1704067200000, quantity: 1, revenue: 15, profit: 5 },
        { saleId: '2', itemId: 'a', itemName: 'أ', timestamp: 1704153600000, quantity: 1, revenue: 10, profit: 4 }
    ];
    const products = helpers.productRows(expanded);
    const productA = products.find(function (row) { return row.itemId === 'a'; });
    assert.equal(productA.quantity, 3);
    assert.equal(productA.revenue, 30);
    assert.equal(productA.transactions, 2);
    assert.equal(productA.margin, 40);

    const daily = helpers.dailyRows(expanded);
    assert.equal(daily.length, 2);
    assert.equal(daily[0].revenue, 35);
    assert.equal(daily[1].revenue, 10);
});

test('period ranges and previous-period comparison are deterministic', () => {
    const now = new Date(2026, 11, 28, 12);
    const week = helpers.rangeForPeriod('week', now);
    assert.equal(new Date(week.start).getDate(), 22);
    assert.equal(new Date(week.end).getHours(), 23);
    const comparison = helpers.compareTotals(
        { revenue: 120, profit: 30, profitKnown: true, quantity: 12, transactions: 4 },
        { revenue: 100, profit: 20, profitKnown: true, quantity: 10, transactions: 5 }
    );
    assert.equal(comparison.revenue, 20);
    assert.equal(comparison.profit, 50);
    assert.equal(comparison.transactions, -20);
    assert.equal(helpers.compareTotals(
        { revenue: 120, profit: 30, profitKnown: false, quantity: 12, transactions: 4 },
        { revenue: 100, profit: 20, profitKnown: true, quantity: 10, transactions: 5 }
    ).profit, null);
    assert.equal(new Date(helpers.rangeForPeriod('all', now).start).getTime(), 0);
});

test('inventory valuation separates stock counts from incomplete cost and sale-price coverage', () => {
    const metrics = helpers.inventoryMetrics([
        { quantity: 3, purchasePrice: 4, salePrice: 7 },
        { quantity: 2, purchasePrice: null, salePrice: 10 },
        { quantity: 0, purchasePrice: 5, salePrice: 8 }
    ]);
    assert.equal(metrics.productCount, 3);
    assert.equal(metrics.availableProductCount, 2);
    assert.equal(metrics.outOfStockProductCount, 1);
    assert.equal(metrics.unitCount, 5);
    assert.equal(metrics.capital, 12);
    assert.equal(metrics.retailValue, 41);
    assert.equal(metrics.productsMissingCost, 1);
    assert.equal(metrics.capitalComplete, false);
    assert.equal(metrics.potentialProfitComplete, false);
});

test('profit totals and product margins are explicitly incomplete when any cost is unknown', () => {
    const lines = [
        { saleId: 'known', itemId: 'a', itemName: 'أ', timestamp: 1704067200000, quantity: 1, revenue: 10, profit: 4 },
        { saleId: 'unknown', itemId: 'a', itemName: 'أ', timestamp: 1704067200000, quantity: 1, revenue: 10, profit: null }
    ];
    const totals = helpers.totals(lines);
    const product = helpers.productRows(lines)[0];
    assert.equal(totals.profitKnown, false);
    assert.equal(totals.margin, null);
    assert.equal(product.hasProfit, false);
    assert.equal(product.margin, null);
});
