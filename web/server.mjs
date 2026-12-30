import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';

const planner = process.env.PLANNER_URL || 'http://127.0.0.1:8081';
const files = new Map(['index.html','lake.jpg','kyoto.jpg','paris.jpg','rome.jpg'].map(
  name => ['/'+name, readFileSync(new URL(name,import.meta.url))]));
const counts = new Map();
createServer(async (req,res) => {
  const start = performance.now(), id = randomUUID();
  const send = (status,data,type='application/json') => {
    res.writeHead(status, {'Content-Type':type,'X-Request-Id':id,'X-Content-Type-Options':'nosniff'});
    res.end(data);
  };
  const path = req.url.split('?')[0];
  const chat = path === '/api/chat' && req.method === 'POST';
  if (chat) res.on('finish', () => {
    const status = res.statusCode;
    counts.set(status,(counts.get(status)||0)+1);
    console.log(JSON.stringify({id,status,ms:Math.round(performance.now()-start)}));
  });
  try {
    if (req.method === 'GET') {
      const asset = files.get(path === '/' ? '/index.html' : path);
      if (asset) return send(200,asset,path.endsWith('.jpg')?'image/jpeg':'text/html; charset=utf-8');
      if (path === '/healthz') return send(200,'{"ok":true}');
      if (path === '/metrics') return send(200,Array.from(counts,([code,n]) =>
        'triploom_chat_total{status="'+code+'"} '+n+'\n').join(''),'text/plain; version=0.0.4');
      if (path === '/readyz') {
        const r = await fetch(planner+'/readyz',{signal:AbortSignal.timeout(2000)});
        return send(r.status,await r.text());
      }
    }
    if (!chat) return send(404,'{}');
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) return send(413,'{"error":"Message too long."}');
      chunks.push(chunk);
    }
    const response = await fetch(planner+'/plan',{method:'POST',body:Buffer.concat(chunks),
      headers:{'Content-Type':'application/json','X-Request-Id':id},signal:AbortSignal.timeout(3500)});
    send(response.status,await response.text());
  } catch {
    send(503,'{"error":"Planner temporarily unavailable. Please retry."}');
  }
}).listen(8080,process.env.HOST || '127.0.0.1');
