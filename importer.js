import { Resolver } from 'node:dns/promises';
import { isUtf8 } from 'node:buffer';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';
import { parentPort, Worker, workerData } from 'node:worker_threads';
import ipaddr from 'ipaddr.js';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const MAX_PARAGRAPHS = 60;
const MAX_LINKS = 500;
const MAX_LINK_HOSTS = 24;
const MAX_IMPORTS = 4;
let activeImports = 0;

const invalidUrl = 'Use a public http:// or https:// article URL without credentials or custom ports.';
const unreadable = 'No readable article found. This page may require JavaScript, a login or a subscription. Try a public article or paste its text.';
const tooLarge = 'That page is too large to import. Try a shorter article or paste its text.';

function failure(message, status = 422) {
  return Object.assign(new Error(message), { status });
}

const globalIPv6 = ipaddr.parseCIDR('2000::/3');
// Some development networks synthesize DNS in the benchmarking range.
// Only the featured sources may use it, with normal HTTPS identity checks.
const proxyRange = ipaddr.parseCIDR('198.18.0.0/15');
const proxyOrigins = new Set([
  'https://www.nasa.gov', 'https://data.giss.nasa.gov', 'https://www.noaa.gov',
  'https://www.ncei.noaa.gov', 'https://climate.copernicus.eu', 'https://www.metoffice.gov.uk',
]);

function publicAddress(address) {
  // Azure's platform endpoint looks like an ordinary public IPv4 address.
  if (!isIP(address) || address.includes('%') || address === '168.63.129.16') return false;
  const ip = ipaddr.parse(address);
  return ip.range() === 'unicast' && (ip.kind() === 'ipv4' || ip.match(globalIPv6));
}

function hostname(url) {
  return url.hostname.replace(/^\[|\]$/g, '');
}

function webUrl(input, base) {
  if (typeof input !== 'string' || !input.trim() || input.length > 4096) return null;
  const raw = input.trim();
  if (!base && !/^https?:\/\//i.test(raw)) return null;
  if (/[\u0000-\u001f\\]/.test(raw) || /^(?:https?:)?\/\/[^/?#]*@/i.test(raw)) return null;
  const url = URL.parse(raw, base);
  if (!url || !['http:', 'https:'].includes(url.protocol) ||
      url.username || url.password || url.port || url.href.length > 4096) return null;
  const host = hostname(url).replace(/\.$/, '');
  if (isIP(host)) return publicAddress(host) ? url : null;
  if (!host.includes('.') || host.length > 253 ||
      host.split('.').some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      /\.(?:localhost|local|internal|invalid|test|example|onion|arpa)$/.test(host)) return null;
  return url;
}

async function resolveDestination(url, signal) {
  const host = hostname(url);
  if (isIP(host)) return publicAddress(host) ? host : null;
  signal.throwIfAborted();
  const resolver = new Resolver({ timeout: 1800, tries: 1 });
  const cancel = () => resolver.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const answers = await Promise.allSettled([resolver.resolve4(host), resolver.resolve6(host)]);
    signal.throwIfAborted();
    const addresses = answers.flatMap(answer => answer.status === 'fulfilled' ? answer.value : []);
    if (!addresses.length) throw failure('Could not resolve that site. Check the URL and try again.', 502);
    if (addresses.every(ip => isIP(ip) === 4 && ipaddr.parse(ip).match(proxyRange))) {
      if (proxyOrigins.has(url.origin)) return addresses[0];
      throw failure('This network uses proxy addresses. Try pasting the article text instead.');
    }
    return addresses.every(publicAddress) ? addresses[0] : null;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}

function request(url, address, signal) {
  // Keep the original Host, TLS SNI and certificate checks, but prohibit a
  // second DNS lookup or reuse of a connection from another import.
  const transport = url.protocol === 'https:' ? https : http;
  const family = isIP(address);
  return new Promise((resolve, reject) => {
    transport.get(url, {
      agent: false,
      family,
      autoSelectFamily: false,
      lookup: (_host, _options, done) => done(null, address, family),
      signal,
      maxHeaderSize: 32 * 1024,
      headers: {
        Accept: 'text/html, application/xhtml+xml',
        'Accept-Encoding': 'identity',
        'User-Agent': 'VeriChain/1.0 (article reader)',
      },
    }, resolve).on('error', reject);
  });
}

async function download(input, signal) {
  let url = webUrl(input);
  const checkedOrigins = new Set();
  for (let hops = 0; ; hops++) {
    if (!url) throw failure(invalidUrl, 400);
    url.hash = '';
    const address = await resolveDestination(url, signal);
    if (!address) throw failure(invalidUrl, 400);
    checkedOrigins.add(url.origin);
    const response = await request(url, address, signal);
    try {
      const { statusCode, headers } = response;
      if ([301, 302, 303, 307, 308].includes(statusCode)) {
        if (hops >= MAX_REDIRECTS) throw failure('Too many redirects. Try the direct article URL.');
        url = webUrl(headers.location, url);
        continue;
      }
      if ([401, 402, 403, 429].includes(statusCode)) {
        throw failure('The site blocked access or requires a subscription. Try a public article or paste its text.');
      }
      if (statusCode !== 200) throw failure(`Could not load that article (HTTP ${statusCode}). Check the URL.`, 502);
      const type = headers['content-type'] || '';
      if (!/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(type) ||
          (headers['content-encoding'] && headers['content-encoding'] !== 'identity')) {
        throw failure('Unsupported page format. Use a public HTML article or paste its text.');
      }
      if (Number(headers['content-length']) > MAX_BYTES) throw failure(tooLarge);
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response) {
        bytes += chunk.length;
        if (bytes > MAX_BYTES) throw failure(tooLarge);
        chunks.push(chunk);
      }
      return { url: url.href, checkedOrigins, buffer: Buffer.concat(chunks), type };
    } finally {
      response.destroy();
    }
  }
}

function clean(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function articleSchema(document) {
  for (const node of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      const data = JSON.parse(node.textContent);
      const entries = [data].flat().flatMap(item => [item, item?.['@graph']].flat());
      const article = entries.find(item =>
        [item?.['@type']].flat().some(type => typeof type === 'string' && /(?:Article|BlogPosting)$/i.test(type)));
      if (article) return article;
    } catch {
      // Malformed optional metadata should not discard readable content.
    }
  }
  return {};
}

function metadata(document, schema) {
  const meta = key => clean(document.querySelector(`meta[property="${key}" i], meta[name="${key}" i]`)?.content);
  const title = meta('og:title') || clean(schema.headline) || clean(document.querySelector('h1')?.textContent) ||
    meta('twitter:title') || clean(document.title);
  const publisher = meta('og:site_name') || clean(schema.publisher?.name) ||
    clean(schema.publisher) || meta('publisher');
  const dates = [
    meta('article:published_time'), clean(schema.datePublished), meta('datePublished'), meta('parsely-pub-date'),
    meta('pubdate'), meta('date'), document.querySelector('[itemprop="datePublished"]')?.content,
    document.querySelector('article time[datetime], time[pubdate], time[itemprop="datePublished"]')?.dateTime,
  ];
  // Preserve the publisher's calendar date rather than shifting it to UTC.
  let date = '';
  for (const value of dates) {
    const day = value?.match(/^\d{4}-\d{2}-\d{2}(?=$|[T\s])/i)?.[0];
    if (day && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day)) {
      date = day;
      break;
    }
  }
  const site = publisher || '';
  const cleaned = site
    ? title.replace(new RegExp(`\\s*[|–—-]\\s*${site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i'), '')
    : title;
  return { title: (cleaned.trim() || title).slice(0, 500), publisher: publisher.slice(0, 200), date };
}

// Record spans while walking the DOM, not by searching for anchor text later:
// two adjacent links can share a label, and nested tags may split a word.
function paragraph(node, base, page) {
  let text = '';
  let space = false;
  const links = [];
  function visit(element) {
    if (element.nodeType === 3) {
      const content = clean(element.data);
      if (!content) {
        if (element.data) space = true;
        return;
      }
      if (text && (space || /^\s/.test(element.data))) text += ' ';
      text += content;
      space = /\s$/.test(element.data);
      return;
    }
    if (element.localName === 'br') space = true;
    let start = text.length;
    for (const child of element.childNodes) visit(child);
    if (element.localName !== 'a') return;
    const href = element.getAttribute('href')?.trim();
    if (!href || href.startsWith('#')) return;
    const url = webUrl(href, base);
    if (!url || url.href.split('#')[0] === page) return;
    if (text[start] === ' ') start++;
    const label = text.slice(start);
    if (!label) return;
    const description = clean(element.title);
    const title = description.length > label.length ? description : label;
    links.push({ url: url.href, title, start, end: text.length });
  }
  visit(node);
  return { text, links };
}

const articleBody = '[itemprop="articleBody"], .article-body, .article-content, .story-body, .entry-content, .post-content, [data-testid="article-body"]';
const clutter = /(?:^|[\s_-])(?:ads?|advertisement|banner|breadcrumb|byline|caption|comments?|cookie|footer|newsletter|paywall|promo|recommendations?|related|share|sharing|sidebar|signup|social|subscribe|subscription|toolbar)(?:$|[\s_-])/i;
const boilerplate = /^(?:advertisement|read more|related stories|sign (?:in|up)|log in|subscribe(?:$| now| to)|already a subscriber|(?:please )?enable javascript|accept (?:all )?cookies|this (?:content|article) is (?:only )?(?:available to|for) subscribers|lee esta nota|read this (?:story|article|press release)|this (?:article|page|story) is (?:also )?available in)\b/i;

function extract(document, url) {
  const schema = articleSchema(document);
  const base = document.baseURI;
  const junk = `script, style, template, noscript, svg, iframe, nav, footer, aside, form,
    button, dialog, figure, [hidden], [aria-hidden="true"], [role="navigation"],
    [role="banner"], [role="complementary"]`;
  for (const node of document.querySelectorAll(junk)) node.remove();
  for (const node of document.querySelectorAll('[id], [class], [style]')) {
    if (clutter.test(`${node.id} ${node.className}`) ||
        /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(node.getAttribute('style') || '')) node.remove();
  }
  const details = metadata(document, schema);
  for (const node of document.querySelectorAll('header, h1, h2, h3, h4, h5, h6')) node.remove();

  // Prefer explicit article bodies over the rest of a page, then choose
  // the largest story if there are several sibling articles.
  const groups = new Map();
  for (const node of document.querySelectorAll('p, [role="paragraph"]:not(:has(p))')) {
    const body = node.parentElement.closest(articleBody);
    const article = node.closest('article');
    const main = node.closest('main, [role="main"]');
    const owner = body || article || main || document;
    if (!groups.has(owner)) {
      groups.set(owner, { rank: body ? 3 : article ? 2 : main ? 1 : 0, length: 0, links: 0, paragraphs: [] });
    }
    const group = groups.get(owner);
    if (group.ended || group.paragraphs.length >= MAX_PARAGRAPHS) continue;
    const item = paragraph(node, base, url);
    if (!item.text || boilerplate.test(item.text)) continue;
    // News releases often append press contacts after this marker.
    if (/^-+\s*end\s*-+$/i.test(item.text)) {
      group.ended = true;
      continue;
    }
    group.length += item.text.length;
    group.links += item.links.length;
    group.paragraphs.push(item);
  }
  const [best] = [...groups.values()].filter(group => group.length)
    .sort((a, b) => b.rank - a.rank || b.length - a.length);
  if (!best) throw failure(unreadable);
  if (best.links > MAX_LINKS || best.length > 150_000) throw failure(tooLarge);
  return { ...details, url, paragraphs: best.paragraphs };
}

// DOM parsing is synchronous. Isolate it so a complex page cannot block the
// HTTP server or prevent the same import deadline from stopping the parser.
if (workerData?.parseArticle) {
  const { JSDOM, VirtualConsole } = await import('jsdom');
  const { buffer, type, url } = workerData.parseArticle;
  const utf8 = !/charset\s*=/i.test(type) && isUtf8(buffer);
  const dom = new JSDOM(utf8 ? Buffer.from(buffer).toString('utf8') : buffer, {
    url,
    contentType: type.replace(/^application\/xhtml\+xml/i, 'text/html'),
    virtualConsole: new VirtualConsole(),
    // Keep jsdom's defaults: no script execution or subresource loading.
  });
  parentPort.postMessage(extract(dom.window.document, url));
}

async function parseArticle({ url, buffer, type }, signal) {
  signal.throwIfAborted();
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { parseArticle: { url, buffer, type } },
    resourceLimits: { maxOldGenerationSizeMb: 128 },
    execArgv: [],
  });
  const stop = () => worker.terminate();
  signal.addEventListener('abort', stop, { once: true });
  try {
    return await new Promise((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', error => reject(failure(error.message === tooLarge ? tooLarge : unreadable)));
      worker.once('exit', () => reject(failure(unreadable)));
    });
  } finally {
    signal.removeEventListener('abort', stop);
    await stop();
  }
}

async function filterLinks(paragraphs, checkedOrigins, signal) {
  // Verify external origins once, without fetching the linked resources. A
  // missing DNS answer removes only the link, never the visible text.
  const origins = new Set();
  for (const { links } of paragraphs) {
    for (const link of links) {
      const { origin } = new URL(link.url);
      if (!checkedOrigins.has(origin) && origins.size < MAX_LINK_HOSTS) origins.add(origin);
    }
  }
  const pending = [...origins];
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(2200)]);
  async function worker() {
    while (pending.length && !deadline.aborted) {
      const origin = pending.shift();
      if (await resolveDestination(new URL(origin), deadline).catch(() => null)) checkedOrigins.add(origin);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));
  for (const item of paragraphs) {
    item.links = item.links.filter(link => checkedOrigins.has(new URL(link.url).origin));
  }
}

export async function importArticle(url) {
  if (activeImports >= MAX_IMPORTS) throw failure('Too many articles loading. Try again shortly.', 429);
  activeImports++;
  const signal = AbortSignal.timeout(18_000);
  try {
    const page = await download(url, signal);
    const article = await parseArticle(page, signal);
    await filterLinks(article.paragraphs, page.checkedOrigins, signal);
    signal.throwIfAborted();
    return article;
  } catch (error) {
    if (signal.aborted) throw failure('The article took too long to load. Try another URL.', 504);
    if (error.status) throw error;
    throw failure('Could not read that page. Try a public article or paste its text.', 502);
  } finally {
    activeImports--;
  }
}
