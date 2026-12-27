import assert from 'node:assert/strict';
import { Resolver } from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import test from 'node:test';
import { importArticle } from '../importer.js';

const story = 'https://news.example.com/story';
const publicIP = '93.184.216.34';

// Stub the DNS and socket boundaries; the importer still handles URL parsing,
// redirects, streaming, real DOM parsing and link verification.
function offline(t, responses = [], records = () => [publicIP]) {
  const requests = [];
  t.mock.method(Resolver.prototype, 'resolve4', async host => records(host).filter(ip => !ip.includes(':')));
  t.mock.method(Resolver.prototype, 'resolve6', async host => records(host).filter(ip => ip.includes(':')));
  for (const transport of [http, https]) {
    t.mock.method(transport, 'get', (url, options, send) => {
      const request = new EventEmitter();
      const record = { url: url.href, options };
      requests.push(record);
      options.lookup(url.hostname, {}, (_, address, family) => Object.assign(record, { address, family }));
      const fixture = responses.shift();
      if (fixture === 'pending') {
        options.signal.addEventListener('abort', () => request.emit('error', options.signal.reason));
      } else {
        const { status = 200, headers, body = '' } = fixture;
        const response = Readable.from([body].flat().map(chunk => Buffer.from(chunk)));
        response.statusCode = status;
        response.headers = { 'content-type': 'text/html', ...headers };
        queueMicrotask(() => send(response));
      }
      return request;
    });
  }
  return requests;
}

test('pins fresh DNS results across redirects and returns normalized inline spans', async t => {
  const body = `
    <title>Generic</title><meta property="og:title" content="An &amp; B">
    <meta property="og:site_name" content="World News">
    <meta property="article:published_time" content="2026-12-15T23:55:00-06:00">
    <link rel="canonical" href="https://other.example.com/"><base href="/archive/">
    <nav><p>Navigation</p></nav><main><p>Other story</p>
    <article><header><h1>A header</h1><p>By Chris</p></header>
    <p> 🌐 A <a href="source" title="Source documents">  re<strong>port</strong> </a>
      and <a href="//data.example.com/report#page-2" title="PDF">report</a>.<br>Next&nbsp;line.</p>
    <p>Read <a href="#note">note</a> <a href="/story#note">here</a>.
      <a href="mailto:mail@example.com">Email</a> or <a href="javascript:void(0)">share</a>.
      <a href="http://127.0.0.1">Local</a> and <a href="https://hidden.example.com/">private</a>.
      <a href="https://unknown.example.com/">Missing</a> <a href="?key=one&amp;b=2">link</a>.</p>
    <script>document.querySelector("article").remove()</script>
    <p style="display: none">Hidden</p><p hidden>More hidden</p><aside><p>Side story</p></aside>
    <p class="newsletter">Newsletter</p><div id="comments"><p>Comments</p></div>
    </article></main><footer><p>Footer</p></footer>`;
  const requests = offline(t, [
    { status: 301, headers: { location: story, 'set-cookie': 'session=ignored' } },
    { body },
  ], host => ({
    'entry.example.com': ['8.8.8.8'],
    'hidden.example.com': ['10.1.2.3'],
    'unknown.example.com': [],
  })[host] ?? [publicIP]);
  const article = await importArticle('http://entry.example.com/start#top');
  assert.deepEqual(requests.map(({ url, address, family }) => [url, address, family]), [
    ['http://entry.example.com/start', '8.8.8.8', 4], [story, publicIP, 4],
  ]);
  for (const { options } of requests) {
    assert.equal(options.agent, false);
    assert.equal(options.autoSelectFamily, false);
    assert.ok(!Object.keys(options.headers).some(key => key.toLowerCase() === 'cookie'));
  }
  const first = '🌐 A report and report. Next line.';
  const second = 'Read note here. Email or share. Local and private. Missing link.';
  assert.deepEqual(article, {
    title: 'An & B', publisher: 'World News', date: '2026-12-15', url: story,
    paragraphs: [
      { text: first, links: [
        { url: 'https://news.example.com/archive/source', title: 'Source documents', start: 5, end: 11 },
        { url: 'https://data.example.com/report#page-2', title: 'report', start: 16, end: 22 },
      ] },
      { text: second, links: [
        { url: 'https://news.example.com/archive/?key=one&b=2', title: 'link',
          start: second.indexOf('link'), end: second.indexOf('link') + 4 },
      ] },
    ],
  });
});

test('extracts article JSON-LD metadata and only the story body; accepts public IPv6', async t => {
  const requests = offline(t, [{ body: `
    <script type="application/ld+json">not valid JSON</script>
    <script type="application/ld+json">{"@graph":[{"@type":"NewsArticle",
      "headline":"A headline","publisher":{"name":"A publisher"},"datePublished":"2024-02-29"}]}</script>
    <article><p>A card</p></article><article><p>A summary</p>
      <div itemprop="articleBody"><p>It's true.</p><p>Very true.</p></div>
    </article>` }], () => ['2606:4700:4700::1111']);
  assert.deepEqual(await importArticle(story), {
    title: 'A headline', publisher: 'A publisher', url: story, date: '2024-02-29',
    paragraphs: [{ text: "It's true.", links: [] }, { text: 'Very true.', links: [] }],
  });
  assert.equal(requests[0].family, 6);
});

test('drops a trailing site name and a language-switch lead', async t => {
  offline(t, [{ body: `
    <meta property="og:title" content="Warmest year - NASA">
    <meta property="og:site_name" content="NASA">
    <article>
      <p>Lee esta nota de prensa en español <a href="https://www.nasa.gov/es">aquí</a>.</p>
      <p>Earth’s average surface temperature reached a new high.</p>
    </article>` }]);
  const article = await importArticle('https://www.nasa.gov/story');
  assert.equal(article.title, 'Warmest year');
  assert.deepEqual(article.paragraphs.map(p => p.text),
    ['Earth’s average surface temperature reached a new high.']);
});

test('does not invent metadata or normalize impossible dates; limits paragraph count', async t => {
  const body = '<meta name="date" content="2025-02-29">' +
    Array.from({ length: 75 }, (_, i) => `<p>Story paragraph ${i}.</p>`).join('');
  offline(t, [{ body }]);
  const article = await importArticle(story);
  assert.deepEqual([article.title, article.publisher, article.date], ['', '', '']);
  assert.equal(article.paragraphs.length, 60);
  assert.equal(article.paragraphs.at(-1).text, 'Story paragraph 59.');
});

test('checks a bounded number of linked hosts without requesting those pages or removing their text', async t => {
  const anchors = Array.from({ length: 25 }, (_, i) => `<a href="https://s${i}.example.com/">item ${i}</a>`);
  const names = new Set();
  const requests = offline(t, [{ body: `
    <article><h1>Directory</h1><time datetime="2024-05-12"></time>
    <div role="paragraph">Review ${anchors.join(', ')}.</div></article>` }], host => {
    names.add(host);
    return [publicIP];
  });
  const article = await importArticle(story);
  assert.equal(article.title, 'Directory');
  assert.equal(article.date, '2024-05-12');
  assert.equal(requests.length, 1);
  assert.equal(names.size, 25); // 1 article + 24 linked hosts
  const [paragraph] = article.paragraphs;
  assert.equal(paragraph.links.length, 24);
  assert.match(paragraph.text, /item 24\.$/);
  for (const { title, start, end } of paragraph.links) {
    assert.equal(paragraph.text.slice(start, end), title);
  }
});

test('rejects unsupported protocols, credentials, nonstandard ports and special destinations before GET', async t => {
  const requests = offline(t);
  for (const url of [
    undefined, 12, '', 'news.example.com', 'ftp://news.example.com', 'file:///path',
    'https://me:password@news.example.com', 'https://news.example.com:8443', 'http://news.example.com:443',
    'http://localhost', 'http://name.localhost.', 'http://router.local', 'http://10.1.2.3',
    'http://127.1', 'http://2130706433', 'http://0x7f000001', 'http://0.0.0.0',
    'http://169.254.169.254', 'http://168.63.129.16', 'http://100.64.0.1', 'http://192.0.2.1',
    'http://[::1]', 'http://[::ffff:127.0.0.1]', 'https://[fe80::1]', 'https://[fc00::1]',
    'http://[2001:db8::1]', 'http://[64:ff9b::1]', 'http://[2002::1]',
  ]) await assert.rejects(importArticle(url), { status: 400 });
  assert.equal(requests.length, 0);
});

test('rejects mixed public/private DNS and revalidates even same-host redirects', async t => {
  let lookups = 0;
  const requests = offline(t, [{ status: 302, headers: { location: '/other' } }],
    () => ++lookups <= 2 ? [publicIP] : [publicIP, 'fd12::1']);
  await assert.rejects(importArticle(story), { status: 400 });
  assert.equal(requests.length, 1);
  await assert.rejects(importArticle(story), { status: 400 });
  assert.equal(requests.length, 1);
});

test('allows synthetic DNS only for exact HTTPS example origins, including inline links', async t => {
  const hosts = ['www.nasa.gov', 'data.giss.nasa.gov', 'www.noaa.gov',
    'www.ncei.noaa.gov', 'climate.copernicus.eu', 'www.metoffice.gov.uk'];
  const links = hosts.map(host => `https://${host}/report`);
  const hrefs = [...links, 'http://www.nasa.gov/old', 'https://example.org/', 'https://198.18.128.23/'];
  const requests = offline(t, [
    { status: 302, headers: { location: 'https://data.giss.nasa.gov/gistemp/' } },
    { body: `<meta name="parsely-pub-date" content="2025-01-10T16:01:30Z">
      <p>Reports: ${hrefs.map(url => `<a href="${url}">${url}</a>`).join(', ')}</p>
      <p>-end-</p><p>Press contacts</p>` },
  ], host => [host === 'www.nasa.gov' ? '198.18.128.23' : '198.19.1.1']);
  const article = await importArticle('https://www.nasa.gov/story');
  assert.deepEqual(requests.map(r => r.address), ['198.18.128.23', '198.19.1.1']);
  assert.equal(article.date, '2025-01-10');
  assert.equal(article.paragraphs.length, 1);
  assert.deepEqual(article.paragraphs[0].links.map(link => link.url), links);
});

test('rejects proxy lookalikes, downgrades, mixed answers and non-example redirects', async t => {
  const requests = offline(t, [
    { status: 307, headers: { location: 'https://other.nasa.gov/' } },
    { status: 301, headers: { location: 'http://www.nasa.gov/' } },
  ], host => host === 'www.noaa.gov' ? ['198.18.0.23', '10.1.2.3'] : ['198.18.128.23']);
  const proxyError = { message: 'This network uses proxy addresses. Try pasting the article text instead.' };
  for (const url of [story, 'https://www.nasa.gov.example.org/', 'https://www.nasa.gov./',
    'https://sub.www.noaa.gov/', 'http://www.nasa.gov/']) {
    await assert.rejects(importArticle(url), proxyError);
  }
  await assert.rejects(importArticle('https://198.18.128.23/'), { status: 400 });
  await assert.rejects(importArticle('https://www.noaa.gov/'), { status: 400 });
  assert.equal(requests.length, 0);
  await assert.rejects(importArticle('https://www.nasa.gov/'), proxyError);
  await assert.rejects(importArticle('https://www.nasa.gov/'), proxyError);
  assert.equal(requests.length, 2);
});

test('limits redirects and refuses a redirect to a private address', async t => {
  const requests = offline(t, [
    { status: 307, headers: { location: 'http://192.168.0.1' } },
    ...Array(4).fill({ status: 308, headers: { location: '/next' } }),
  ]);
  await assert.rejects(importArticle(story), { status: 400 });
  await assert.rejects(importArticle(story), /Too many redirects/);
  assert.equal(requests.length, 5);
});

test('rejects blocked, unsupported, oversized and subscription-only responses', async t => {
  offline(t, [
    { status: 403 },
    { headers: { 'content-type': 'application/pdf' } },
    { headers: { 'content-encoding': 'gzip' } },
    { headers: { 'content-length': '10000000' } },
    { body: [Buffer.alloc(2 * 1024 * 1024), '1'] },
    { body: `<article><p>${'word '.repeat(31_000)}</p></article>` },
    { body: '<article><p>Subscribe to keep reading.</p></article><footer><p>Info</p></footer>' },
  ]);
  for (const message of [/blocked access/, /HTML/, /HTML/, /too large/, /too large/, /too large/, /subscription/]) {
    await assert.rejects(importArticle(story), message);
  }
});

test('bounds simultaneous requests, aborts stalled imports and releases capacity', async t => {
  const controller = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => controller.signal);
  const requests = offline(t, Array(4).fill('pending'));
  const inFlight = Array.from({ length: 4 }, () => assert.rejects(importArticle(story), { status: 504 }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.length, 4);
  await assert.rejects(importArticle(story), { status: 429 });
  controller.abort();
  await Promise.all(inFlight);
  AbortSignal.timeout.mock.restore();
  await assert.rejects(importArticle('bad URL'), { status: 400 });
});
