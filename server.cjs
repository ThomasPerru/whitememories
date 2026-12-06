/* Node.js 22+; no third-party runtime dependencies. */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const catalog = require('./public/js/catalog.js');
const products = new Map(catalog.map(p => [p.id, p]));
const PUBLIC = path.resolve(__dirname, 'public');
const MAX_BODY = 24 * 1024;
const MIME = { '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'application/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8','.xml':'application/xml; charset=utf-8' };
const themes = { history: "Исторические", cinema: "Кино", mono: "Чёрно-белые", retro: "Ретро", fairy: "Сказочные", business: "Деловые", restore: "Реставрация",  '':'Уточнить', family:'Семейная фотография', kids:'Детская сказка', couple:'Для двоих', portrait:'Индивидуальный портрет', pet:'Питомец', holiday:'Праздничная фотосессия', other:'Другая идея' };
const deliveries = { digital:'Цифровые файлы онлайн', courier:'Доставка на такси по Новосибирску (отдельно)', discuss:'По согласованию' };
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const reject = message => { throw new HttpError(400, message); };
function textField(value, label, min, max) {
  if (typeof value !== 'string') reject(`Некорректное поле: ${label}.`);
  const text = value.trim();
  if (text.length < min || text.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) reject(`Проверьте поле: ${label}.`);
  return text;
}
function validateOrder(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) reject('Некорректная заявка.');
  const requestId = textField(body.requestId, 'идентификатор', 36, 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId)) reject('Некорректный идентификатор заявки.');
  const name = textField(body.name, 'имя', 2, 80); const contact = textField(body.contact, 'контакт', 5, 120);
  if (!(/^@[A-Za-z0-9_]{5,32}$/.test(contact) || (/^[+\d\s()\-]+$/.test(contact) && contact.replace(/\D/g,'').length >= 7 && contact.replace(/\D/g,'').length <= 15))) reject('Введите телефон или Telegram в формате @username.');
  const theme = textField(body.theme, 'тематика', 0, 20); if (!Object.hasOwn(themes, theme)) reject('Неизвестная тематика.');
  const delivery = textField(body.delivery, 'получение', 1, 20); if (!Object.hasOwn(deliveries, delivery)) reject('Некорректный способ получения.');
  const message = textField(body.message, 'пожелания', 0, 1200);
  const people = body.people === null || body.people === undefined ? null : body.people;
  if (people !== null && (!Number.isInteger(people) || people < 1 || people > 50)) reject('Количество участников — от 1 до 50.');
  if (body.consent !== true || body.rights !== true) reject('Необходимо подтвердить согласие и права на фотографии.');
  if (!Array.isArray(body.items) || body.items.length > products.size) reject('Некорректная корзина.');
  const seen = new Set(); let total = 0;
  const items = body.items.map(item => {
    if (!item || typeof item !== 'object' || !products.has(item.id) || seen.has(item.id) || !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 20) reject('Проверьте позиции и количество в корзине.');
    seen.add(item.id); const p = products.get(item.id); total += p.price * item.qty; return { id:p.id, name:p.name, qty:item.qty, price:p.price };
  });
  if (items.some(item => products.get(item.id).category !== 'digital') && body.localPrint !== true) reject('Подтвердите получение печати в Новосибирске.');
  if (items.some(item => products.get(item.id).category !== 'digital') && !items.some(item => products.get(item.id).category === 'digital')) {
    const p = products.get('digital-1'); items.unshift({id:p.id,name:p.name,qty:1,price:p.price}); total += p.price;
  }
  if (!items.length && message.length < 5) reject('Опишите идею или добавьте товар.');
  return { requestId, name, contact, theme, delivery, people, message, items, total };
}
function makeTelegramMessage(order, orderId) {
  const price = new Intl.NumberFormat('ru-RU');
  const lines = order.items.map(p => `• ${p.name} × ${p.qty} — ${price.format(p.price * p.qty)} ₽`);
  return [`WHITE MEMORIES — новая заявка ${orderId}`, `Имя: ${order.name}`, `Контакт: ${order.contact}`, `Тема: ${themes[order.theme]}`, `Участники: ${order.people ?? 'Уточнить'}`, `Получение: ${deliveries[order.delivery]}`, '', 'Позиции:', ...(lines.length ? lines : ['Индивидуальный запрос']), `Предварительно: ${price.format(order.total)} ₽, доставка и дополнительные работы отдельно`, '', `Пожелания: ${order.message || 'Обсудить'}`, '', 'Согласие и права на фото: подтверждены', 'Исходники не передавались. Связаться для согласования.'].join('\n');
}
function getConfig(env = process.env) {
  const token = env.TELEGRAM_BOT_TOKEN || ''; const chatId = env.TELEGRAM_CHAT_ID || '';
  const enabled = env.PUBLIC_ORDER_ENABLED === 'true' && /^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(token) && /^-?\d+$/.test(chatId);
  return { enabled, token, chatId, origin:(env.SITE_ORIGIN || '').replace(/\/$/,'') };
}
async function telegramSend(config, message, fetcher = fetch) {
  const response = await fetcher(`https://api.telegram.org/bot${config.token}/sendMessage`, { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({chat_id:config.chatId,text:message,protect_content:true}), signal:AbortSignal.timeout(10000) });
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.ok !== true) throw new Error('Telegram rejected order');
}
function headers(res) {
  res.setHeader('X-Content-Type-Options','nosniff'); res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options','DENY'); res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
}
function json(res, status, payload) { res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(payload)); }
async function readJson(req) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) throw new HttpError(415,'Ожидается JSON.');
  if (Number(req.headers['content-length'] || 0) > MAX_BODY) throw new HttpError(413,'Слишком большая заявка.');
  const parts=[]; let bytes=0;
  for await (const chunk of req) { bytes+=chunk.length; if (bytes>MAX_BODY) { throw new HttpError(413,'Слишком большая заявка.'); } parts.push(chunk); }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new HttpError(400,'Некорректный формат заявки.'); }
}
function checkOrigin(req, config) {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin=req.headers.origin;
  if (!origin) return false;
  if (config.origin) return origin === config.origin;
  try { const u=new URL(origin); return ['http:','https:'].includes(u.protocol) && u.host===req.headers.host; } catch { return false; }
}
function createServer({ config = getConfig(), send = message => telegramSend(config,message), now = Date.now } = {}) {
  // In-memory anti-spam and idempotency; use a durable queue and proxy-level rate limits in production.
  const hits = new Map(); const requests = new Map();
  function prune(map, ttl) { const time=now(); for (const [k,v] of map) if (time-v.time>ttl) map.delete(k); while(map.size>3000) map.delete(map.keys().next().value); }
  function rateLimit(key) { prune(hits,10*60*1000); const t=now(); const entry=hits.get(key); if (!entry || t-entry.time>10*60*1000) {hits.set(key,{time:t,count:1});return true;} return ++entry.count<=12; }
  const server=http.createServer(async(req,res)=>{
    headers(res);
    try {
      let pathname;
      try { pathname=decodeURIComponent(new URL(req.url,'http://local.invalid').pathname); } catch { throw new HttpError(400,'Некорректный адрес.'); }
      if (pathname==='/api/status') { if(req.method!=='GET') throw new HttpError(405,'Метод не поддерживается.'); return json(res,200,{ordersEnabled:config.enabled}); }
      if (pathname==='/api/orders') {
        if(req.method!=='POST') throw new HttpError(405,'Метод не поддерживается.');
        if(!config.enabled) throw new HttpError(503,'Приём заявок ещё не подключён.');
        if(!checkOrigin(req,config)) throw new HttpError(403,'Недопустимый источник запроса.');
        if(!rateLimit(req.socket.remoteAddress || 'unknown')) throw new HttpError(429,'Слишком много попыток. Попробуйте позже.');
        const order=validateOrder(await readJson(req));
        prune(requests,24*60*60*1000);
        const hash=crypto.createHash('sha256').update(JSON.stringify(order)).digest('hex');
        const existing=requests.get(order.requestId);
        if(existing) { if(existing.hash!==hash) throw new HttpError(409,'Идентификатор уже использован для другой заявки.'); if(existing.state==='done') return json(res,200,{ok:true,orderId:existing.orderId}); throw new HttpError(409,'Заявка уже обрабатывается.'); }
        const orderId=crypto.randomBytes(6).toString('hex').toUpperCase();
        const message=makeTelegramMessage(order,orderId);
        if(message.length>4000) throw new HttpError(400,'Заявка слишком длинная. Сократите пожелания или количество позиций.');
        requests.set(order.requestId,{time:now(),hash,orderId,state:'pending'});
        try { await send(message); requests.set(order.requestId,{time:now(),hash,orderId,state:'done'}); }
        catch { requests.delete(order.requestId); throw new HttpError(502,'Не получено подтверждение Telegram. Заявка могла не дойти; повторите позже.'); }
        return json(res,201,{ok:true,orderId});
      }
      if(pathname.startsWith('/api/')) throw new HttpError(404,'Не найдено.');
      if(!['GET','HEAD'].includes(req.method)) throw new HttpError(405,'Метод не поддерживается.');
      // Restrict static serving to the public tree and known file types.
      if(pathname.includes('\\') || pathname.includes('\0') || pathname.split('/').some(s=>s==='..'||s.startsWith('.'))) throw new HttpError(404,'Не найдено.');
      const file=path.resolve(PUBLIC,'.'+(pathname==='/'?'/index.html':pathname));
      if(!file.startsWith(PUBLIC+path.sep) || !MIME[path.extname(file)]) throw new HttpError(404,'Не найдено.');
      let stat; try { const real=await fs.promises.realpath(file); if(!real.startsWith(PUBLIC+path.sep)) throw new Error('outside'); stat=await fs.promises.stat(file); } catch { throw new HttpError(404,'Страница не найдена.'); }
      if(!stat.isFile()) throw new HttpError(404,'Страница не найдена.');
      res.writeHead(200,{'Content-Type':MIME[path.extname(file)],'Content-Length':stat.size,'Cache-Control':file.endsWith('.html')?'no-cache':pathname.includes('/assets/')?'public, max-age=86400':'no-cache'});
      if(req.method==='HEAD') return res.end();
      fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
    } catch (error) {
      if(res.headersSent || res.destroyed) return;
      const status=error.status || 500; const message=error.status ? error.message : 'Внутренняя ошибка сервера.';
      // Do not log request content or Telegram credentials.
      if(status>=500 && !error.status) console.error('Internal server error');
      if(req.url?.startsWith('/api/')) return json(res,status,{ok:false,message});
      res.writeHead(status,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}); res.end(message);
    }
  });
  server.requestTimeout=20000; server.headersTimeout=10000;
  return server;
}
if(require.main===module) {
  const config=getConfig(); const port=Number(process.env.PORT || 3000); const host=process.env.HOST || '127.0.0.1';
  if(!Number.isInteger(port)||port<1||port>65535) throw new Error('Invalid PORT');
  createServer({config}).listen(port,host,()=>console.log(`White Memories: http://${host}:${port} | ${config.enabled?'Telegram mode':'local demo (no submissions)'}`));
}
module.exports={createServer,validateOrder,makeTelegramMessage,getConfig,telegramSend};
