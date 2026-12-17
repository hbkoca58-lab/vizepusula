import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const CHANNELS_PATH = path.join(ROOT, 'channels.json');
const ALERTS_PATH = path.join(ROOT, 'alerts.json');

const COUNTRY_RULES = [
  { id: 'germany', name: 'Almanya', re: /\b(almanya|germany|deutschland|idata\s*almanya)\b/i },
  { id: 'italy', name: 'İtalya', re: /\b(italya|italy|italia|idata\s*italya)\b/i },
  { id: 'france', name: 'Fransa', re: /\b(fransa|france)\b/i },
  { id: 'netherlands', name: 'Hollanda', re: /\b(hollanda|netherlands|holland)\b/i },
  { id: 'spain', name: 'İspanya', re: /\b(ispanya|spain|espana|bls)\b/i },
  { id: 'greece', name: 'Yunanistan', re: /\b(yunanistan|greece|kosmos)\b/i },
  { id: 'switzerland', name: 'İsviçre', re: /\b(isvi[cç]re|switzerland|swiss)\b/i },
  { id: 'uk', name: 'İngiltere', re: /\b(ingiltere|birle[sş]ik\s*krall[ıi]k|\buk\b|united\s*kingdom|london)\b/i },
  { id: 'usa', name: 'ABD', re: /\b(\babd\b|\busa\b|amerika|united\s*states|b1\/b2)\b/i },
  { id: 'canada', name: 'Kanada', re: /\b(kanada|canada|ircc)\b/i },
  { id: 'uae', name: 'BAE (Dubai)', re: /\b(\bbae\b|dubai|uae)\b/i }
];

const EXTRA_SCHENGEN = /\b(norve[cç]|norway|finlandiya|finland|slovenya|slovenia|polonya|poland|[cç]ekya|czech|macaristan|hungary|avusturya|austria|bel[cç]ika|belgium|portekiz|portugal|danimarka|denmark|isve[cç]|sweden|letonya|latvia|litvanya|lithuania|estonya|estonia|malta|h[ıi]rvatistan|croatia|bulgaristan|bulgaria|romanya|romania|l[üu]ksemburg|luxembourg)\b/i;

const CITY_RULES = [
  ['İstanbul', /\b(istanbul|i̇stanbul|beyo[gğ]lu|altunizade|harbiye|\bist\b)\b/i],
  ['Ankara', /\b(ankara|\besb\b)\b/i],
  ['İzmir', /\b(izmir|i̇zmir|\badb\b)\b/i],
  ['Antalya', /\b(antalya|\bayt\b)\b/i],
  ['Bursa', /\b(bursa)\b/i],
  ['Gaziantep', /\b(gaziantep|\bgzt\b)\b/i],
  ['Trabzon', /\b(trabzon|\btzx\b)\b/i]
];

const CENTER_RULES = [
  ['VFS Global', /\bvfs\b/i],
  ['iDATA', /\bidata\b/i],
  ['BLS', /\bbls\b/i],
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
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function classifyMessage(text) {
  let countryId = 'other';
  let countryName = 'Diğer Schengen';
  for (const r of COUNTRY_RULES) {
    if (r.re.test(text)) {
      countryId = r.id;
      countryName = r.name;
      break;
    }
  }
  if (countryId === 'other') {
    const m = text.match(EXTRA_SCHENGEN);
    if (m) countryName = m[0].charAt(0).toUpperCase() + m[0].slice(1);
  }

  let city = null;
  for (const [name, re] of CITY_RULES) {
    if (re.test(text)) { city = name; break; }
  }

  let center = null;
  for (const [name, re] of CENTER_RULES) {
    if (re.test(text)) { center = name; break; }
  }

  const isClosed = /\b(kapand[ıi]|dolu|kalmad[ıi]|closed|sold\s*out|no\s*slots?|unavailable|t[üu]kendi)\b/i.test(text);
  const isOpen = /\b(a[cç][ıi]ld[ıi]|m[üu]sait|bo[sş]\s*tarih|yeni\s*tarih|available|slot\s*open|appointments?\s*available|new\s*slots?|earli?est\s*date|open\s*now)\b/i.test(text);
  const isVisaRelated = countryId !== 'other' || EXTRA_SCHENGEN.test(text) || !!center || /\b(randevu|vize|schengen|appointment|slot|visa)\b/i.test(text);

  let status = 'info';
  if (isOpen && !isClosed) status = 'open';
  else if (isClosed) status = 'closed';

  return { countryId, countryName, city, center, status, isVisaRelated };
}

function parseTelegramHtml(html, channel) {
  const alerts = [];
  const blocks = html.split('class="tgme_widget_message_wrap');
  for (let i = 1; i < blocks.length; i++) {
    const block = blocks[i];
    const postMatch = block.match(/data-post="([^"]+)"/);
    const timeMatch = block.match(/datetime="([^"]+)"/);
    const textMatch = block.match(/<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/);
    if (!textMatch) continue;

    const cleanText = decodeHtml(textMatch[1]);
    if (!cleanText || cleanText.length < 8) continue;

    const meta = classifyMessage(cleanText);
    if (!meta.isVisaRelated) continue;

    const postId = postMatch ? postMatch[1] : `${channel.username}/${i}`;
    const timestamp = timeMatch ? timeMatch[1] : new Date().toISOString();

    alerts.push({
      id: postId,
      channel: channel.username,
      channelLabel: channel.label || `@${channel.username}`,
      url: `https://t.me/${postId}`,
      timestamp,
      countryId: meta.countryId,
      countryName: meta.countryName,
      city: meta.city,
      center: meta.center,
      status: meta.status,
      text: cleanText.slice(0, 320)
    });
  }
  return alerts;
}

async function main() {
  const config = JSON.parse(fs.readFileSync(CHANNELS_PATH, 'utf8'));
  const channels = Array.isArray(config.channels) ? config.channels : [];
  const allAlerts = [];
  const channelStatuses = [];

  for (const ch of channels) {
    const url = `https://t.me/s/${encodeURIComponent(ch.username)}`;
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'VizePusula-FeedReader/1.0 (+https://hbkoca58-lab.github.io/vizepusula/)'
        }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const parsed = parseTelegramHtml(html, ch);
      allAlerts.push(...parsed);
      channelStatuses.push({
        username: ch.username,
        label: ch.label || `@${ch.username}`,
        ok: true,
        count: parsed.length
      });
    } catch (err) {
      channelStatuses.push({
        username: ch.username,
        label: ch.label || `@${ch.username}`,
        ok: false,
        error: String(err.message || err)
      });
    }
  }

  // Deduplicate by id and sort newest first
  const byId = new Map();
  for (const a of allAlerts) byId.set(a.id, a);
  const sorted = [...byId.values()]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 40);

  const output = {
    updatedAt: new Date().toISOString(),
    channels: channelStatuses,
    alerts: sorted
  };

  fs.writeFileSync(ALERTS_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log(`Synced ${sorted.length} alerts from ${channels.length} channels.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
