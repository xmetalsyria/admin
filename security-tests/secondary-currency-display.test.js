import assert from 'node:assert/strict';
import test from 'node:test';
import helpers from '../js/mob-admin-helpers.js';

test('secondary currency input formatting truncates fractional digits without changing conversion precision', () => {
    assert.equal(helpers.formatSecondaryCurrencyAmount(475200.22), '475,200');
    assert.equal(helpers.formatSecondaryCurrencyAmount(50000), '50,000');
    assert.equal(helpers.formatSecondaryCurrencyAmount(-475200.22), '-475,200');
    assert.equal(helpers.formatSecondaryCurrencyAmount('invalid'), null);
    assert.equal(helpers.convertCurrencyToPrimary(15000, 'secondary', 15000), 1);
});

test('secondary currency display rounds converted totals to the nearest whole unit', () => {
    assert.equal(helpers.formatSecondaryCurrencyDisplayAmount(475200.22), '475,200');
    assert.equal(helpers.formatSecondaryCurrencyDisplayAmount(475200.82), '475,201');
    assert.equal(helpers.formatSecondaryCurrencyDisplayAmount(24999.9999995), '25,000');
    assert.equal(helpers.formatSecondaryCurrencyDisplayAmount('invalid'), null);

    const unitPrice = helpers.convertCurrencyToPrimary(25000, 'secondary', 1001);
    const subtotal = helpers.calculateInvoiceTotals([{ quantity: 1, unitPrice }]).subtotal;
    assert.equal(subtotal * 1001, 24999.999999975);
    assert.equal(helpers.formatSecondaryCurrencyDisplayAmount(subtotal * 1001), '25,000');
});

test('historical sales use the exchange rate saved with each sale', () => {
    const contribution = helpers.dailyProfitContribution({
        quantity: 1,
        unitPrice: 1,
        profit: 0.5,
        exchangeRateAtSale: 15000,
        secondaryCurrencyEnabledAtSale: true
    });

    assert.equal(contribution.salesPrimary, 1);
    assert.equal(contribution.salesSecondary, 15000);
    assert.equal(contribution.profitSecondary, 7500);
});
