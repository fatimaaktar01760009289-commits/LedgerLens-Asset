const fs = require('node:fs');

const auditPath = process.argv[2] || 'npm-audit.json';
const sbomPath = process.argv[3] || 'ledgerlens-production-sbom.cdx.json';

const audit = JSON.parse(fs.readFileSync(auditPath, 'utf8'));
const sbom = JSON.parse(fs.readFileSync(sbomPath, 'utf8'));
const shipped = new Set(
  (sbom.components || []).map(component => component.name).filter(Boolean)
);

const productionFindings = [];
const nonProductionFindings = [];

for (const finding of Object.values(audit.vulnerabilities || {})) {
  const packages = (finding.nodes || []).filter(node =>
    [...shipped].some(name => node === 'node_modules/' + name ||
      node.endsWith('/node_modules/' + name))
  );
  const entry = {
    name: finding.name,
    severity: finding.severity,
    range: finding.range,
    nodes: finding.nodes || [],
    shippedSbomMatches: packages
  };
  if (packages.length) productionFindings.push(entry);
  else nonProductionFindings.push(entry);
}

console.log('Production SBOM components:', shipped.size);
console.log('Advisories matching shipped production packages:', JSON.stringify(productionFindings));
console.log('Advisories limited to development/build tooling or absent from production SBOM:', JSON.stringify(nonProductionFindings));

const blocking = productionFindings.filter(item =>
  item.severity === 'high' || item.severity === 'critical'
);
if (blocking.length) {
  console.error('Production dependency security gate failed.');
  process.exit(1);
}
console.log('Production dependency SBOM security gate passed.');
