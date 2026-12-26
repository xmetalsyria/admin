import assert from 'node:assert/strict';
import test from 'node:test';
import helpers from '../js/mob-admin-helpers.js';

test('secondary currency display truncates fractional digits without changing conversion precision', () => {
    assert.equal(helpers.formatSecondaryCurrencyAmount(475200.22), '475,200');
    assert.equal(helpers.formatSecondaryCurrencyAmount(50000), '50,000');
    assert.equal(helpers.formatSecondaryCurrencyAmount(-475200.22), '-475,200');
    assert.equal(helpers.formatSecondaryCurrencyAmount('invalid'), null);
    assert.equal(helpers.convertCurrencyToPrimary(15000, 'secondary', 15000), 1);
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
