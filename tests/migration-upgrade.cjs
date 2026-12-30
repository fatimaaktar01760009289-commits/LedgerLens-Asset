const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {Client}=require('pg');

const baseUrl=process.env.DATABASE_URL;
if(!baseUrl)throw new Error('DATABASE_URL is required');
const upgradeUrl=new URL(baseUrl);
upgradeUrl.pathname='/ledgerlens_upgrade_test';
const adminUrl=new URL(baseUrl);
adminUrl.pathname='/postgres';

function runMigration(url,cutoff){
 const env={...process.env,DATABASE_URL:url};
 if(cutoff)env.MIGRATION_UP_TO=cutoff;else delete env.MIGRATION_UP_TO;
 const result=spawnSync(process.execPath,['dist/migrate.js'],{env,encoding:'utf8'});
 if(result.stdout)process.stdout.write(result.stdout);
 if(result.stderr)process.stderr.write(result.stderr);
 assert.equal(result.status,0,'Migration runner failed (cutoff='+String(cutoff)+'): '+result.stderr);
}

(async()=>{
 const admin=new Client({connectionString:adminUrl.toString()});
 let created=false;
 try{
  await admin.connect();
  await admin.query('DROP DATABASE IF EXISTS ledgerlens_upgrade_test WITH (FORCE)');
  await admin.query('CREATE DATABASE ledgerlens_upgrade_test');
  created=true;
 }finally{await admin.end()}

 try{
  // Reproduce a deployed database that has only the original base migration.
  runMigration(upgradeUrl.toString(),'20261230_initial');
  const legacy=new Client({connectionString:upgradeUrl.toString()});
  await legacy.connect();
  try{
   await legacy.query(
    'INSERT INTO "Organization" ("id","name","baseCurrency","createdAt","updatedAt") VALUES ($1,$2,$3,now(),now())',
    ['org_legacy_migration_test','Legacy upgrade fixture','USD']
   );
   await legacy.query(
    'INSERT INTO "BankTransaction" ("id","organizationId","fingerprint","date","description","amount","currency","status","rawData","createdAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,now())',
    ['bank_legacy_migration_test','org_legacy_migration_test','legacy-fingerprint-001',new Date('2026-12-01T00:00:00Z'),'Legacy canonical description','125.50','USD','UNMATCHED',JSON.stringify({accountNumber:'SENSITIVE-LEGACY-TEST',extraColumn:'must-be-redacted'})]
   );
  }finally{await legacy.end()}

  // Apply all newer migrations to the populated pre-feature database.
  runMigration(upgradeUrl.toString());
  const upgraded=new Client({connectionString:upgradeUrl.toString()});
  await upgraded.connect();
  try{
   const row=await upgraded.query('SELECT "description","amount","currency","rawData" FROM "BankTransaction" WHERE "id"=$1',['bank_legacy_migration_test']);
   assert.equal(row.rowCount,1);
   assert.equal(row.rows[0].description,'Legacy canonical description','Canonical transaction fields must survive the privacy migration');
   assert.equal(Number(row.rows[0].amount),125.5);
   assert.equal(row.rows[0].currency,'USD');
   assert.deepEqual(row.rows[0].rawData,{source:'LEGACY_RAW_DATA_REDACTED'});
   const history=await upgraded.query('SELECT "migration_name","finished_at" FROM "_prisma_migrations" ORDER BY "started_at"');
   assert.deepEqual(history.rows.map(x=>x.migration_name),[
    '20261230_initial',
    '20261230_organization_invites',
    '20261230_payment_reversal_history',
    '20261230_z_bank_rawdata_redaction'
   ]);
   assert.ok(history.rows.every(x=>x.finished_at),'All upgrade migrations must be recorded complete');
  }finally{await upgraded.end()}

  // Re-run all migrations to confirm upgrade-path idempotency.
  runMigration(upgradeUrl.toString());
  console.log('Legacy upgrade-path test passed: prior raw bank-row payload redacted, canonical fields retained, all schema migrations applied once and safely rerun.');
 }finally{
  if(created){
   const cleanup=new Client({connectionString:adminUrl.toString()});
   try{await cleanup.connect();await cleanup.query('DROP DATABASE IF EXISTS ledgerlens_upgrade_test WITH (FORCE)')}finally{await cleanup.end()}
  }
 }
})().catch(error=>{console.error(error);process.exit(1)});
