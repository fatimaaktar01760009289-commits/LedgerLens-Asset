import "dotenv/config";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { Client } from "pg";

const databaseUrl=process.env.DATABASE_URL;
if(!databaseUrl)throw new Error("DATABASE_URL is required for migrations");

const client=new Client({
  connectionString:databaseUrl,
  ssl:process.env.DATABASE_SSL==="true"?{rejectUnauthorized:true}:undefined
});

const MIGRATION_LOCK_CLASS=1280067653;
const MIGRATION_LOCK_ID=1;

async function run(){
  await client.connect();
  let locked=false;
  try{
    await client.query("SELECT pg_advisory_lock($1,$2)",[MIGRATION_LOCK_CLASS,MIGRATION_LOCK_ID]);
    locked=true;
    await client.query(`
      CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
        "id" VARCHAR(36) NOT NULL,
        "checksum" VARCHAR(64) NOT NULL,
        "finished_at" TIMESTAMPTZ,
        "migration_name" VARCHAR(255) NOT NULL,
        "logs" TEXT,
        "rolled_back_at" TIMESTAMPTZ,
        "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "applied_steps_count" INTEGER NOT NULL DEFAULT 0,
        CONSTRAINT "_prisma_migrations_pkey" PRIMARY KEY ("id")
      )
    `);
    const root=path.join(process.cwd(),"prisma","migrations");
    const entries=(await readdir(root,{withFileTypes:true}))
      .filter(entry=>entry.isDirectory()&&!entry.name.startsWith("."))
      .map(entry=>entry.name)
      .sort();
    const stopAfter=process.env.MIGRATION_UP_TO;
    if(stopAfter&&process.env.NODE_ENV==="production")throw new Error("MIGRATION_UP_TO is a test-only option and is disabled in production.");
    if(stopAfter&&!entries.includes(stopAfter))throw new Error("MIGRATION_UP_TO does not match a migration directory: "+stopAfter);
    for(const migrationName of entries){
      const sqlPath=path.join(root,migrationName,"migration.sql");
      const sql=await readFile(sqlPath,"utf8");
      if(!sql.trim())throw new Error("Migration file is empty: "+migrationName);
      const checksum=createHash("sha256").update(sql).digest("hex");
      const prior=await client.query(
        'SELECT "checksum","finished_at","rolled_back_at" FROM "_prisma_migrations" WHERE "migration_name"=$1 ORDER BY "started_at" DESC LIMIT 1',
        [migrationName]
      );
      if(prior.rowCount){
        const row=prior.rows[0];
        if(!row.finished_at||row.rolled_back_at){
          throw new Error("Migration "+migrationName+" has an incomplete or rolled-back history row; operator recovery is required.");
        }
        if(row.checksum!==checksum){
          throw new Error("Applied migration "+migrationName+" was modified. Create a new migration instead of changing an applied file.");
        }
        console.log("Already applied:",migrationName);
        if(migrationName===stopAfter){console.log("Stopped at requested migration:",migrationName);break;}
        continue;
      }
      const migrationId=randomUUID();
      await client.query(
        'INSERT INTO "_prisma_migrations" ("id","checksum","migration_name","applied_steps_count") VALUES($1,$2,$3,0)',
        [migrationId,checksum,migrationName]
      );
      await client.query("BEGIN");
      try{
        await client.query(sql);
        await client.query(
          'UPDATE "_prisma_migrations" SET "finished_at"=now(),"applied_steps_count"=1 WHERE "id"=$1',
          [migrationId]
        );
        await client.query("COMMIT");
        console.log("Applied migration:",migrationName);
        if(migrationName===stopAfter){console.log("Stopped at requested migration:",migrationName);break;}
      }catch(error){
        await client.query("ROLLBACK");
        const message=error instanceof Error?error.message:String(error);
        await client.query('UPDATE "_prisma_migrations" SET "logs"=$2 WHERE "id"=$1',[migrationId,message.slice(0,12000)]);
        throw error;
      }
    }
    console.log("LedgerLens migrations are current.");
  }finally{
    if(locked){
      try{await client.query("SELECT pg_advisory_unlock($1,$2)",[MIGRATION_LOCK_CLASS,MIGRATION_LOCK_ID])}catch{}
    }
    await client.end();
  }
}

run().catch(error=>{
  console.error("Database migration failed:",error);
  process.exitCode=1;
});
