const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

const html = fs.readFileSync('index.html', 'utf8');
const start = html.indexOf('<script>');
const end = html.indexOf('</script>', start);
assert.notEqual(start, -1, 'Application script is missing');
assert.notEqual(end, -1, 'Application script is not closed');
const source = html.slice(start + '<script>'.length, end);
new vm.Script(source, { filename: 'index.html:inline-script' });

const requiredIds = [
  'dashboard', 'invoices', 'transactions', 'reconcile', 'reports',
  'invoiceForm', 'csvFile', 'jsonFile', 'invoiceTable', 'transactionTable',
  'matches', 'backup', 'restoreBtn', 'clearData', 'savePrefs'
];
for (const id of requiredIds) {
  assert.ok(html.includes('id="' + id + '"'), 'Missing required UI element: ' + id);
}

assert.ok(html.includes('localStorage'), 'Expected browser-local persistence');
assert.ok(html.includes('function parseCSV'), 'Expected CSV import');
assert.ok(html.includes('function suggest'), 'Expected payment matching');
assert.ok(html.includes('function backup'), 'Expected JSON backup');
assert.ok(html.includes('function status'), 'Expected invoice status calculation');
assert.ok(html.includes("replace(/[&<>\\"']/g"), 'Expected HTML escaping');
assert.ok(!html.includes('<script src='), 'Unexpected external script dependency');
assert.ok(!/\\bfetch\\s*\\(/.test(source), 'Unexpected network fetch in local-first app');

console.log('LedgerLens source checks passed.');
