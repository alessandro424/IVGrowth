// Lectura de Aircall y cálculo de métricas. Solo lectura: nunca escribe en Aircall.
const API = 'https://api.aircall.io/v1';
const TZ = process.env.TIMEZONE || 'Europe/Madrid';
const CONVERSATION_SECONDS = Number(process.env.CONVERSATION_SECONDS || 60);
const MEETING_TAGS = (process.env.MEETING_TAGS || 'Meeting booked')
  .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

function auth() {
  const id = process.env.AIRCALL_API_ID;
  const token = process.env.AIRCALL_API_TOKEN;
  if (!id || !token) throw new Error('Faltan AIRCALL_API_ID o AIRCALL_API_TOKEN en las variables de entorno');
  return 'Basic ' + Buffer.from(`${id}:${token}`).toString('base64');
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(path, tries = 3) {
  const res = await fetch(API + path, { headers: { Authorization: auth() } });
  if (res.status === 429 && tries > 0) { await sleep(2000); return get(path, tries - 1); }
  if (!res.ok) throw new Error(`Aircall ${res.status} en ${path.split('?')[0]}`);
  return res.json();
}

// ---- Zona horaria ----
function tzOffset(ts) {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(ts));
  const g = t => +p.find(x => x.type === t).value;
  return Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'), g('second')) - ts;
}
function midnight(daysAgo = 0) {
  const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date()).split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d - daysAgo);
  return Math.floor((utc - tzOffset(utc)) / 1000);
}
const hourOf = ts => +new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(new Date(ts * 1000));
const dayOf = ts => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts * 1000));

export const RANGES = {
  today: { label: 'Hoy', from: () => midnight(0), to: () => null },
  yesterday: { label: 'Ayer', from: () => midnight(1), to: () => midnight(0) },
  '7d': { label: 'Últimos 7 días', from: () => midnight(6), to: () => null },
};

async function fetchCalls(from, to) {
  const calls = [];
  let page = 1;
  while (page <= 60) {
    const q = `/calls?from=${from}${to ? `&to=${to}` : ''}&per_page=50&page=${page}&order=desc`;
    const d = await get(q);
    calls.push(...d.calls);
    if (!d.meta?.next_page_link) break;
    page++;
  }
  return calls;
}

function maskNumber(raw) {
  if (!raw) return '';
  const digits = raw.replace(/[^\d+]/g, '');
  return digits.length > 6 ? digits.slice(0, 3) + ' ••• ' + digits.slice(-4) : raw;
}

const talkSeconds = c => (c.answered_at && c.ended_at ? Math.max(0, c.ended_at - c.answered_at) : 0);
const isMeeting = c => (c.tags || []).some(t => MEETING_TAGS.includes(t.name.toLowerCase()));

function blank() {
  return { calls: 0, outbound: 0, inbound: 0, connected: 0, conversations: 0, talk: 0, meetings: 0, missedInbound: 0, tagged: 0, tags: {} };
}
function add(s, c) {
  const talk = talkSeconds(c);
  s.calls++;
  c.direction === 'inbound' ? s.inbound++ : s.outbound++;
  if (c.answered_at) s.connected++;
  if (talk >= CONVERSATION_SECONDS) s.conversations++;
  s.talk += talk;
  if (isMeeting(c)) s.meetings++;
  if (c.direction === 'inbound' && !c.answered_at && c.status === 'done') s.missedInbound++;
  if ((c.tags || []).length) s.tagged++;
  for (const t of c.tags || []) s.tags[t.name] = (s.tags[t.name] || 0) + 1;
}

const cache = new Map();

export async function getStats(rangeKey = 'today') {
  const range = RANGES[rangeKey] || RANGES.today;
  const ttl = rangeKey === 'today' ? 20_000 : 300_000;
  const hit = cache.get(rangeKey);
  if (hit && Date.now() - hit.at < ttl) return hit.data;

  const from = range.from();
  const to = range.to();
  const [calls, usersRes, tagsRes, availRes] = await Promise.all([
    fetchCalls(from, to),
    get('/users?per_page=50'),
    get('/tags?per_page=50'),
    get('/users/availabilities?per_page=50').catch(() => ({ users: [] })),
  ]);

  const avail = Object.fromEntries((availRes.users || []).map(u => [u.id, u.availability]));
  const total = blank();
  const byUser = new Map();
  const byNumber = new Map();
  const hours = Array.from({ length: 24 }, () => ({ calls: 0, connected: 0 }));
  const days = {};
  const missedReasons = {};
  const live = [];

  for (const u of usersRes.users) byUser.set(u.id, { id: u.id, name: u.name, availability: avail[u.id] || u.availability_status, live: false, ...blank() });

  for (const c of calls) {
    add(total, c);
    if (c.user) {
      if (!byUser.has(c.user.id)) byUser.set(c.user.id, { id: c.user.id, name: c.user.name, ...blank() });
      add(byUser.get(c.user.id), c);
    }
    const nKey = c.number?.id ?? 'sin-numero';
    if (!byNumber.has(nKey)) byNumber.set(nKey, { name: c.number?.name || 'Sin número', ...blank() });
    add(byNumber.get(nKey), c);

    const h = hourOf(c.started_at);
    hours[h].calls++;
    if (c.answered_at) hours[h].connected++;
    const d = dayOf(c.started_at);
    days[d] ??= { calls: 0, connected: 0, meetings: 0 };
    days[d].calls++;
    if (c.answered_at) days[d].connected++;
    if (isMeeting(c)) days[d].meetings++;
    if (c.missed_call_reason) missedReasons[c.missed_call_reason] = (missedReasons[c.missed_call_reason] || 0) + 1;

    if (c.status !== 'done') {
      live.push({ user: c.user?.name || '—', direction: c.direction, status: c.status, started_at: c.started_at, answered_at: c.answered_at });
      if (c.user && byUser.has(c.user.id)) byUser.get(c.user.id).live = true;
    }
  }

  const contactName = c => {
    const k = c.contact;
    if (!k) return '';
    return [k.first_name, k.last_name].filter(Boolean).join(' ') || k.company_name || '';
  };

  const data = {
    range: rangeKey,
    rangeLabel: range.label,
    from, to,
    timezone: TZ,
    generatedAt: Math.floor(Date.now() / 1000),
    conversationSeconds: CONVERSATION_SECONDS,
    dailyGoal: Number(process.env.DAILY_CALL_GOAL || 0),
    total,
    users: [...byUser.values()],
    numbers: [...byNumber.values()].filter(n => n.calls > 0).sort((a, b) => b.calls - a.calls),
    tagsCatalog: tagsRes.tags.map(t => ({ name: t.name, color: t.color })),
    hours,
    days,
    missedReasons,
    live,
    recent: calls.slice(0, 30).map(c => ({
      id: c.id,
      started_at: c.started_at,
      direction: c.direction,
      status: c.status,
      answered: !!c.answered_at,
      talk: talkSeconds(c),
      user: c.user?.name || '—',
      number: c.number?.name || '',
      contact: contactName(c) || maskNumber(c.raw_digits),
      tags: (c.tags || []).map(t => t.name),
      missed_reason: c.missed_call_reason,
    })),
  };
  cache.set(rangeKey, { at: Date.now(), data });
  return data;
}
