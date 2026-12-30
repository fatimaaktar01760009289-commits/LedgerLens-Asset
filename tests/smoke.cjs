const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const scripts = [...html.matchAll(/<script>([\\s\\S]*?)<\\/script>/gi)];
assert.equal(scripts.length, 1, 'Expected one inline application script');
new vm.Script(scripts[0][1], { filename: 'index.html:inline-script' });

const requiredIds = [
  'dashboard', 'invoices', 'transactions', 'reconcile', 'reports',
  'invoiceForm', 'csvFile', 'jsonFile', 'invoiceTable', 'transactionTable',
  'matches', 'backup', 'restoreBtn', 'clearData', 'savePrefs'
];
for (const id of requiredIds) {
  assert.match(html, new RegExp('id=["\\']' + id + '["\\']'), 'Missing required UI element: ' + id);
}

assert.match(html, /localStorage/);
assert.match(html, /function parseCSV/);
assert.match(html, /function suggest/);
assert.match(html, /function backup/);
assert.match(html, /function status/);
assert.match(html, /replace\\(\/\[&<>"'\\]\/g/);
assert.doesNotMatch(html, /<script[^>]+src=/i, 'Unexpected external script dependency');
assert.doesNotMatch(html, /fetch\\s*\\(/, 'Unexpected network fetch in local-first app');

console.log('LedgerLens source checks passed.');
