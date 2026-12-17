import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = process.cwd();
const CHANNELS_PATH = path.join(ROOT, 'channels.json');
const ALERTS_PATH = path.join(ROOT, 'alerts.json');

const COUNTRY_RULES = [
  { id: 'germany', iso: 'DE', name: 'Almanya', re: /\b(almanya|germany|deutschland|idata\s*almanya)\b/i },
  { id: 'italy', iso: 'IT', name: 'İtalya', re: /\b(italya|italy|italia|idata\s*italya)\b/i },
  { id: 'france', iso: 'FR', name: 'Fransa', re: /\b(fransa|france)\b/i },
  { id: 'netherlands', iso: 'NL', name: 'Hollanda', re: /\b(hollanda|netherlands|holland)\b/i },
  { id: 'spain', iso: 'ES', name: 'İspanya', re: /\b(ispanya|spain|espana)\b/i },
  { id: 'greece', iso: 'GR', name: 'Yunanistan', re: /\b(yunanistan|greece|kosmos)\b/i },
  { id: 'switzerland', iso: 'CH', name: 'İsviçre', re: /\b(isvi[cç]re|switzerland|swiss)\b/i },
  { id: 'uk', iso: 'UK', name: 'İngiltere', re: /\b(ingiltere|birle[sş]ik\s*krall[ıi]k|united\s*kingdom)\b/i },
  { id: 'usa', iso: 'US', name: 'ABD', re: /\b(\babd\b|\busa\b|amerika|united\s*states|b1\/b2)\b/i },
  { id: 'canada', iso: 'CA', name: 'Kanada', re: /\b(kanada|canada|ircc)\b/i },
  { id: 'uae', iso: 'AE', name: 'BAE (Dubai)', re: /\b(\bbae\b|dubai|uae)\b/i }
];

const EXTRA_SCHENGEN = [
  ['NO', 'Norveç', /\b(norve[cç]|norway)\b/i],
  ['FI', 'Finlandiya', /\b(finlandiya|finland)\b/i],
  ['SI', 'Slovenya', /\b(slovenya|slovenia)\b/i],
  ['PL', 'Polonya', /\b(polonya|poland)\b/i],
  ['CZ', 'Çekya', /\b([cç]ekya|czech)\b/i],
  ['HU', 'Macaristan', /\b(macaristan|hungary)\b/i],
  ['AT', 'Avusturya', /\b(avusturya|austria)\b/i],
  ['BE', 'Belçika', /\b(bel[cç]ika|belgium)\b/i],
  ['PT', 'Portekiz', /\b(portekiz|portugal)\b/i],
  ['DK', 'Danimarka', /\b(danimarka|denmark)\b/i],
  ['SE', 'İsveç', /\b(isve[cç]|sweden)\b/i],
  ['LV', 'Letonya', /\b(letonya|latvia)\b/i],
  ['LT', 'Litvanya', /\b(litvanya|lithuania)\b/i],
  ['EE', 'Estonya', /\b(estonya|estonia)\b/i],
  ['MT', 'Malta', /\b(malta)\b/i],
  ['HR', 'Hırvatistan', /\b(h[ıi]rvatistan|croatia)\b/i],
  ['BG', 'Bulgaristan', /\b(bulgaristan|bulgaria)\b/i],
  ['LU', 'Lüksemburg', /\b(l[üu]ksemburg|luxembourg)\b/i]
];

const TR_CITY_RULES = [
  ['İstanbul', /\b(istanbul|i̇stanbul|beyo[gğ]lu|altunizade|harbiye|\bist\b)\b/i],
  ['Ankara', /\b(ankara|\besb\b)\b/i],
  ['İzmir', /\b(izmir|i̇zmir|\badb\b)\b/i],
  ['Antalya', /\b(antalya|\bayt\b)\b/i],
  ['Bursa', /\b(bursa)\b/i],
  ['Gaziantep', /\b(gaziantep|\bgzt\b)\b/i],
  ['Trabzon', /\b(trabzon|\btzx\b)\b/i],
  ['Edirne', /\b(edirne)\b/i]
];

const OTHER_CITY_RULES = [
  ['Londra', /\b(london|londra)\b/i],
  ['Manchester', /\b(manchester)\b/i],
  ['Edinburgh', /\b(edinburgh)\b/i],
  ['Dubai', /\b(dubai)\b/i],
  ['Abu Dabi', /\b(abu\s*dhabi)\b/i],
  ['New York', /\b(new\s*york)\b/i],
  ['Toronto', /\b(toronto)\b/i]
];

const CENTER_RULES = [
  ['VFS Global', /\bvfs\b/i],
  ['iDATA', /\bidata\b/i],
  ['BLS International', /\bbls\b/i],
  ['TLScontact', /\btls(contact)?\b/i],
  ['Kosmos', /\bkosmos\b/i]
];

function decodeHtml(str) {
  return str
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function extractEarliestDate(text) {
  const mIso = text.match(/\b(202[5-9]-\d{2}-\d{2})\b/);
  if (mIso) {
    const [y, m, d] = mIso[1].split('-');
    return `${d}.${m}.${y}`;
  }
  const mDot = text.match(/(?:slot|date|tarih|earliest|en\s*yak[ıi]n)[^0-9]{0,20}(\d{1,2}\.\d{1,2}(?:\.\d{2,4})?)/i);
  if (mDot) return mDot[1];
  const mAnyDot = text.match(/\b(\d{2}\.\d{2}(?:\.202[5-9])?)\b/);
  if (mAnyDot) return mAnyDot[1];
  return null;
}

function extractCategory(text) {
  if (/\b(touris[tm]|turistik|short\s*stay|k[ıi]sa\s*s[üu]reli)\b/i.test(text)) return 'Turistik / Kısa Süreli';
  if (/\b(business|ticari|i[sş])\b/i.test(text)) return 'Ticari / İş';
  if (/\b(family|aile|ziyaret|visit)\b/i.test(text)) return 'Aile / Ziyaret';
  if (/\b(student|study|[öo][gğ]renci|erasmus)\b/i.test(text)) return 'Öğrenci';
  if (/\b(work|[cç]al[ıi][sş]ma|blue\s*card|mavi\s*kart)\b/i.test(text)) return 'Çalışma';
  if (/\b(waitlist|bekleme\s*listesi)\b/i.test(text)) return 'Bekleme Listesi';
  return 'Genel Kategori';
}

function classifyMessage(text, ch) {
  let countryId = 'other';
  let countryName = null;
  let iso = 'EU';

  for (const r of COUNTRY_RULES) {
    if (r.re.test(text)) {
      countryId = r.id;
      countryName = r.name;
      iso = r.iso;
      break;
    }
  }
  if (!countryName) {
    for (const [code, name, re] of EXTRA_SCHENGEN) {
      if (re.test(text)) {
        countryName = name;
        iso = code;
        break;
      }
    }
  }
  if (!countryName) return null;

  let city = null;
  let isTurkeyCity = false;
  for (const [name, re] of TR_CITY_RULES) {
    if (re.test(text)) { city = name; isTurkeyCity = true; break; }
  }
  if (!city) {
    for (const [name, re] of OTHER_CITY_RULES) {
      if (re.test(text)) { city = name; break; }
    }
  }

  let center = null;
  for (const [name, re] of CENTER_RULES) {
    if (re.test(text)) { center = name; break; }
  }
  if (!center && /vfs/i.test(ch.username)) center = 'VFS Global';
  if (!center && /idata/i.test(ch.username)) center = 'iDATA';
  if (!center && /bls/i.test(ch.username)) center = 'BLS International';
  if (!center && /tls/i.test(ch.username)) center = 'TLScontact';

  const earliestDate = extractEarliestDate(text);
  const category = extractCategory(text);

  const isClosed = /\b(kapand[ıi]|dolu|kalmad[ıi]|closed|sold\s*out|no\s*slots?|unavailable|t[üu]kendi)\b/i.test(text);
  const isOpen = !!earliestDate || /\b(a[cç][ıi]ld[ıi]|m[üu]sait|bo[sş]\s*tarih|yeni\s*tarih|available|slot\s*open|appointments?\s*available|new\s*slots?|waitlist\s*open)\b/i.test(text);

  let status = 'info';
  if (isOpen && !isClosed) status = 'open';
  else if (isClosed) status = 'closed';

  // Only keep meaningful appointment signals (skip random chatter)
  if (status === 'info' && !/\b(randevu|slot|appointment|kota|bekleme\s*listesi|waitlist)\b/i.test(text)) {
    return null;
  }

  const isTurkey = isTurkeyCity || ch.region === 'TR' || /\b(t[üu]rkiye|turkey)\b/i.test(text);

  const summaryParts = [];
  if (city) summaryParts.push(city);
  summaryParts.push(category);
  if (earliestDate) summaryParts.push(`En yakın tarih: ${earliestDate}`);
  else if (status === 'open') summaryParts.push('Yeni randevu kotası tespit edildi');
  else if (status === 'closed') summaryParts.push('Açılan kota doldu');
  else summaryParts.push('Randevu takvimi hareketi');

  return {
    countryId,
    countryName,
    iso,
    city: city || (isTurkey ? 'Türkiye Geneli' : 'Uluslararası'),
    center: center || 'Resmi Başvuru Merkezi',
    category,
    earliestDate,
    status,
    isTurkey,
    summary: summaryParts.join(' · ')
  };
}

function parseTelegramHtml(html, ch) {
  const results = [];
  const blocks = html.split('class="tgme_widget_message_wrap');
  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i];
    const timeMatch = block.match(/datetime="([^"]+)"/);
    const textMatch = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    if (!textMatch) continue;

    const cleanText = decodeHtml(textMatch[1]);
    if (!cleanText || cleanText.length < 10) continue;

    const meta = classifyMessage(cleanText, ch);
    if (!meta) continue;

    const detectedAt = timeMatch ? timeMatch[1] : new Date().toISOString();
    results.push({ ...meta, detectedAt });
  }
  return results;
}

async function fetchChannel(ch) {
  const url = `https://t.me/s/${encodeURIComponent(ch.username)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Veasa-Radar/2.0 (+https://hbkoca58-lab.github.io/vizepusula/)' }
    });
    if (!res.ok) return { ok: false, items: [] };
    const html = await res.text();
    if (!html.includes('tgme_widget_message_wrap')) return { ok: true, items: [] };
    const items = parseTelegramHtml(html, ch);
    return { ok: true, items };
  } catch {
    return { ok: false, items: [] };
  } finally {
    clearTimeout(timeout);
  }
}

async function runPool(items, concurrency, fn) {
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = items[idx++];
      results.push(await fn(cur));
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker));
  return results;
}

async function main() {
  const config = JSON.parse(fs.readFileSync(CHANNELS_PATH, 'utf8'));
  const channels = Array.isArray(config.channels) ? config.channels : [];

  const fetched = await runPool(channels, 8, fetchChannel);
  let activeSources = 0;
  const rawItems = [];
  for (const r of fetched) {
    if (r.ok && r.items.length > 0) activeSources++;
    rawItems.push(...r.items);
  }

  // Deduplicate into clean radar entries (group by country+city+earliestDate+status within 30-min bucket)
  const grouped = new Map();
  for (const item of rawItems) {
    const ts = new Date(item.detectedAt).getTime() || Date.now();
    const bucket = Math.floor(ts / (30 * 60 * 1000));
    const key = `${item.countryName}|${item.city}|${item.earliestDate || ''}|${item.status}|${bucket}`;
    const existing = grouped.get(key);
    if (!existing) {
      const id = crypto.createHash('sha1').update(key).digest('hex').slice(0, 12);
      grouped.set(key, { id, ...item, confirmations: 1 });
    } else {
      existing.confirmations += 1;
      if (ts > new Date(existing.detectedAt).getTime()) {
        existing.detectedAt = item.detectedAt;
      }
    }
  }

  // Sort: Turkey items first when recent, then newest overall
  const alerts = [...grouped.values()]
    .sort((a, b) => new Date(b.detectedAt).getTime() - new Date(a.detectedAt).getTime())
    .slice(0, 50);

  const output = {
    updatedAt: new Date().toISOString(),
    stats: {
      totalSources: channels.length,
      activeSources,
      turkeyCount: alerts.filter(a => a.isTurkey).length,
      openCount: alerts.filter(a => a.status === 'open').length
    },
    alerts
  };

  fs.writeFileSync(ALERTS_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log(`Veasa Radar synced: ${alerts.length} processed signals from ${activeSources}/${channels.length} sources.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
