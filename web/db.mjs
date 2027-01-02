import pg from 'pg';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const db = new pg.Pool({
  ssl: process.env.DB_CA_FILE ? {ca: readFileSync(process.env.DB_CA_FILE,'utf8'),rejectUnauthorized:true} : undefined,
  max: Number(process.env.POOL_SIZE || 12), connectionTimeoutMillis: 3000, statement_timeout: 5000,
  idle_in_transaction_session_timeout: 8000
});
db.on('error', error => console.error({event:'db-pool', code:error.code}));

export async function transaction(work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
}

export const digest = value => createHash('sha256').update(value).digest('hex');
export function fail(statusCode, message) {
  throw Object.assign(new Error(message), { statusCode, safe:true });
}

// Atomic buckets are shared by gateway replicas. No raw usernames or IPs in the keys.
export async function limit(key, maximum, seconds, client=db) {
  const { rowCount } = await client.query(
    'INSERT INTO limits AS l VALUES ($1,1,now()+make_interval(secs=>$2)) ' +
    'ON CONFLICT (key) DO UPDATE SET hits=CASE WHEN l.expires<=now() THEN 1 ELSE l.hits+1 END, ' +
    'expires=CASE WHEN l.expires<=now() THEN excluded.expires ELSE l.expires END ' +
    'WHERE l.expires<=now() OR l.hits<$3 RETURNING hits',
    [digest(key), seconds, maximum]);
  if (!rowCount) {
    const {rows:[bucket]}=await client.query('SELECT ceil(extract(epoch FROM expires-now())) AS wait FROM limits WHERE key=$1',[digest(key)]);
    const retry=Math.max(1,Number(bucket?.wait || seconds));
    const wait=retry<60 ? retry+' seconds' : Math.ceil(retry/60)+' min';
    const reason=key.startsWith('day:')?'Daily AI allowance used':key==='global'?'Shared AI allowance used':'Too many requests';
    throw Object.assign(Error(reason+'. Retry in '+wait+'.'),{statusCode:429,safe:true,retry});
  }
}

export async function initialize() {
  await transaction(async c => {
    await c.query('SELECT pg_advisory_xact_lock(300981)');
    await c.query(readFileSync(new URL('schema.sql',import.meta.url),'utf8'));
    const guides = JSON.parse(readFileSync(new URL('guides.json',import.meta.url),'utf8'));
    for (const {sku,title,paise,stops} of guides) {
      await c.query('INSERT INTO guides VALUES ($1,$2,$3,$4) ON CONFLICT (sku) DO UPDATE SET title=excluded.title,paise=excluded.paise,stops=excluded.stops',
        [sku,title,paise,JSON.stringify(stops)]);
      await c.query('DELETE FROM guide_passages WHERE sku=$1',[sku]);
      await c.query(`INSERT INTO guide_passages(sku,ordinal,passage)
        SELECT sku,idx,concat_ws(' ',sku,title,s->>'name',s->>'area',s->>'theme',s->>'note',
          CASE WHEN s->>'usd'='0' THEN 'free' ELSE '' END)
        FROM guides CROSS JOIN LATERAL jsonb_array_elements(stops) WITH ORDINALITY AS a(s,idx)
        WHERE sku=$1`,[sku]);
    }
  });
  setInterval(async () => {
    try {
      await db.query("DELETE FROM agent_runs WHERE state IN ('done','failed','cancelled') AND created<now()-interval '24 hours'");
      await db.query('DELETE FROM login_codes WHERE expires<=now()');
      await db.query('DELETE FROM checkout_codes WHERE expires<=now()');
      await db.query('DELETE FROM sessions WHERE expires<=now()');
      await db.query('DELETE FROM limits WHERE expires<=now()');
    } catch { console.error({event:'expiration-cleanup-failed'}); }
  }, 900_000).unref();
}
