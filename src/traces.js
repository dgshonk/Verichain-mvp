export const maxSources = 100;

export function webUrl(value) {
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    // Invalid links in pasted text remain ordinary text.
  }
  return '';
}

export function host(url) {
  return new URL(url).hostname.replace(/^www\./, '');
}

// A template's content stays inert: never insert clipboard HTML into the
// page. Only carry plain text, paragraph breaks and HTTP links into the draft.
export function pastedMarkdown(html, document) {
  if (!html || html.length > 2_000_000) return '';
  const template = document.createElement('template');
  template.innerHTML = html;
  const content = template.content;
  for (const node of content.querySelectorAll('style, script, template, noscript, [hidden]')) node.remove();
  let count = 0;
  for (const anchor of content.querySelectorAll('a[href]')) {
    const url = webUrl(anchor.getAttribute('href'));
    const title = anchor.textContent.trim().replace(/\s+/g, ' ').replaceAll(']', '］');
    if (!url || !title) continue;
    anchor.replaceWith(`[${title}](${url.replaceAll(')', '%29')})`);
    count++;
  }
  if (!count) return '';
  for (const node of content.querySelectorAll('p, br, div, li, blockquote, h1, h2, h3, h4')) node.after('\n');
  return content.textContent.replace(/\n\s*\n/g, '\n\n').trim();
}

function parseParagraph(input) {
  let text = '';
  const links = [];
  let cursor = 0;
  const pattern = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|https?:\/\/[^\s<>"\]]+/gi;
  for (const match of input.matchAll(pattern)) {
    const raw = match[2] || match[0].replace(/[.,;:!?)]+$/, '');
    const url = webUrl(raw);
    if (!url) continue;
    text += input.slice(cursor, match.index);
    const title = match[1] || raw;
    links.push({ url, title, start: text.length, end: text.length + title.length });
    text += title;
    cursor = match.index + (match[2] ? match[0].length : raw.length);
  }
  return { text: text + input.slice(cursor), links };
}

export function fromText(title, body) {
  const paragraphs = body.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(parseParagraph);
  if (!paragraphs.length) throw new Error('Enter some article text.');
  return createTrace({
    title: title.trim() || paragraphs[0].text.slice(0, 85),
    publisher: 'Your writing', date: '', url: '', paragraphs,
  });
}

function makeSource({ url, title, summary = '' }) {
  const publisher = host(url);
  return { url, title: title || publisher, publisher, label: publisher, kind: 'link', summary, links: [] };
}

export function createTrace(article) {
  const sources = new Map();
  const paragraphs = article.paragraphs.map(({ text, links }) => ({
    text,
    links: links.filter(({ url, title }) => {
      if (!webUrl(url) || article.url === url) return false;
      if (!sources.has(url)) {
        if (sources.size >= maxSources) throw new Error('More than 100 sources. Paste a shorter section instead.');
        sources.set(url, makeSource({ url, title }));
      }
      return true;
    }),
  }));
  return {
    ...article, id: crypto.randomUUID(), paragraphs, sources: [...sources.values()],
    title: article.title || host(article.url), publisher: article.publisher || host(article.url),
  };
}

export function addCitation(trace, { paragraph, start, end }, { url, title, summary }) {
  const p = trace.paragraphs[paragraph];
  if (!webUrl(url) || url === trace.url) throw new Error('Enter a different, valid web URL.');
  if (start < 0 || end <= start || end > p.text.length ||
      p.links.some(link => start < link.end && end > link.start)) {
    throw new Error('Select text in a single paragraph, outside an existing citation.');
  }
  const sources = [...trace.sources];
  if (!sources.some(source => source.url === url)) sources.push(makeSource({ url, title, summary }));
  if (sources.length > maxSources) throw new Error('This trace has reached its 100 source limit.');
  const links = [...p.links, { url, title, start, end }].sort((a, b) => a.start - b.start);
  return {
    ...trace, sources,
    paragraphs: trace.paragraphs.map((item, i) => i === paragraph ? { ...p, links } : item),
  };
}

// Expanding a page never promotes its links to evidence. The reader chooses
// which links to follow, and a URL shared by two pages stays a single node.
export function extendTrace(trace, parent, article, selected) {
  const sources = new Map(trace.sources.map(s => [s.url, s]));
  const links = [...parent.links];
  for (const { url, title } of selected) {
    if (!webUrl(url) || [trace.url, parent.url, article.url].includes(url) ||
        links.some(link => link.url === url)) continue;
    links.push({ url, title });
    if (!sources.has(url)) sources.set(url, makeSource({ url, title }));
  }
  if (sources.size > maxSources) throw new Error(`Select fewer links. A trace can have up to ${maxSources} sources.`);
  sources.set(parent.url, {
    ...parent, links, title: article.title, publisher: article.publisher, date: article.date,
    excerpt: article.paragraphs[0]?.text.slice(0, 500),
  });
  return { ...trace, sources: [...sources.values()] };
}

export function graphOf(trace) {
  const direct = [...new Set(trace.paragraphs.flatMap(p => p.links.map(link => link.url)))];
  const byUrl = new Map(trace.sources.map((s, i) => {
    if (s.kind !== 'link') return [s.url, s];
    let title = (s.title || '').replace(/\s+/g, ' ').trim();
    if (/^https?:\/\//i.test(title)) {
      title = new URL(title).pathname.replace(/\/$/, '').split('/').filter(Boolean).pop() || s.publisher;
    }
    const label = title && title !== s.publisher && title !== s.url
      ? (title.length > 22 ? `${title.slice(0, 20)}…` : title)
      : `${i + 1} · ${s.publisher}`;
    return [s.url, { ...s, label }];
  }));
  const children = new Map([['', direct]]);
  const parents = new Map();
  for (const s of trace.sources) children.set(s.url, s.links.map(link => link.url));
  for (const [url, links] of children) {
    for (const link of links) {
      if (!parents.has(link)) parents.set(link, []);
      parents.get(link).push(url);
    }
  }
  return { byUrl, direct, children, parents };
}

export function connected(start, adjacent) {
  const seen = new Set([start]);
  for (const url of seen) {
    for (const next of adjacent.get(url) || []) seen.add(next);
  }
  return seen;
}

export function citationText(trace) {
  const number = url => trace.sources.findIndex(s => s.url === url) + 1;
  const lines = [trace.title];
  if (trace.url) lines.push(trace.url);
  lines.push('');
  for (const { text, links } of trace.paragraphs) {
    let line = text;
    for (const { url, end } of [...links].reverse()) {
      line = `${line.slice(0, end)} [${number(url)}]${line.slice(end)}`;
    }
    lines.push(line, '');
  }
  lines.push('Sources');
  for (const source of trace.sources) {
    const refs = source.links.map(link => `[${number(link.url)}]`).join(', ');
    lines.push(`[${number(source.url)}] ${source.title}`, source.url);
    if (source.summary) lines.push(source.summary);
    if (refs) lines.push(`Links to: ${refs}`);
    lines.push('');
  }
  return lines.join('\n');
}

export async function fetchArticle(url, signal) {
  const response = await fetch('/api/article', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }), signal,
  });
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Article import is unavailable. Try pasting the text instead.');
  }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
