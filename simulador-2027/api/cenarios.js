/* Cenários compartilhados do Simulador de orçamento 2027.
   Guarda no banco Redis (Upstash) conectado ao projeto no Vercel. Só responde a quem abriu a página com a senha. */
const crypto = require('crypto');
const HASH = '757e9d6bf12f2578b0a7b0e8266e2f9d19e7a9551d5433b23fb8d5ffd13cbc61';
const CHAVE = 'simulador2027:cenarios', MAX = 300, LIMITE = 60000;

function banco() {
  const e = process.env;
  let url = e.KV_REST_API_URL || e.UPSTASH_REDIS_REST_URL, token = e.KV_REST_API_TOKEN || e.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) { /* banco conectado com um prefixo próprio */
    const k = Object.keys(e).find(n => /(KV_REST_API|REDIS_REST)_URL$/.test(n) && e[n.replace(/_URL$/, '_TOKEN')]);
    if (k) { url = e[k]; token = e[k.replace(/_URL$/, '_TOKEN')]; }
  }
  return url && token ? { url, token } : null;
}
async function redis(b, cmd) {
  const r = await fetch(b.url, { method: 'POST', headers: { Authorization: 'Bearer ' + b.token }, body: JSON.stringify(cmd) });
  const d = await r.json();
  if (!r.ok || d.error) throw new Error(d.error || 'redis ' + r.status);
  return d.result;
}
async function corpo(req) {
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  let s = '';
  for await (const c of req) { s += c; if (s.length > LIMITE) throw new SyntaxError('grande'); }
  return JSON.parse(s);
}
module.exports = async (req, res) => {
  const fim = (st, d) => { res.statusCode = st; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(d)); };
  const h = crypto.createHash('sha256').update(String(req.headers['x-sim-token'] || '')).digest();
  if (!crypto.timingSafeEqual(h, Buffer.from(HASH, 'hex'))) return fim(401, { erro: 'acesso não permitido' });
  const b = banco();
  if (!b) return fim(503, { erro: 'o banco ainda não foi conectado no Vercel' });
  try {
    if (req.method === 'GET') {
      const a = (await redis(b, ['HGETALL', CHAVE])) || [], out = [];
      for (let i = 1; i < a.length; i += 2) { try { out.push(JSON.parse(a[i])); } catch (e) {} }
      return fim(200, { cenarios: out });
    }
    if (req.method !== 'POST' && req.method !== 'DELETE') return fim(405, { erro: 'método não permitido' });
    let d; try { d = await corpo(req); } catch (e) { return fim(400, { erro: 'dados inválidos' }); }
    if (!d || typeof d.id !== 'string' || !/^[\w-]{1,40}$/.test(d.id)) return fim(400, { erro: 'dados inválidos' });
    if (req.method === 'DELETE') { await redis(b, ['HDEL', CHAVE, d.id]); return fim(200, { ok: true }); }
    if (typeof d.name !== 'string' || !d.st || typeof d.st !== 'object') return fim(400, { erro: 'dados inválidos' });
    const txt = JSON.stringify({ id: d.id, name: d.name.slice(0, 120), em: Number(d.em) || Date.now(), st: d.st });
    if (txt.length > LIMITE) return fim(413, { erro: 'cenário grande demais' });
    if ((await redis(b, ['HLEN', CHAVE])) >= MAX) return fim(409, { erro: 'limite de ' + MAX + ' cenários; exclua algum' });
    await redis(b, ['HSET', CHAVE, d.id, txt]);
    return fim(200, { ok: true });
  } catch (e) { console.error(e); return fim(502, { erro: 'o banco não respondeu' }); }
};
