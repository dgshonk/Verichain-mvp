import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { featured } from '../src/featured.js';
import {
  addCitation, citationText, connected, extendTrace, fromText, graphOf, pastedMarkdown, webUrl,
} from '../src/traces.js';

test('all editorial claims resolve; GISTEMP has two independent paths back to the article', () => {
  const graph = graphOf(featured);
  assert.equal(graph.direct.length, 3);
  assert.equal(graph.byUrl.size, 7);
  for (const { text, links } of featured.paragraphs) {
    let previous = 0;
    for (const { start, end, title, url } of links) {
      assert.ok(previous <= start && start < end && end <= text.length);
      assert.equal(graph.byUrl.get(url).title, title);
      previous = end;
    }
  }
  assert.equal(connected('', graph.children).size, 8);
  const upstream = connected('https://data.giss.nasa.gov/gistemp/', graph.parents);
  assert.ok(upstream.has(''));
  assert.deepEqual([...upstream].filter(Boolean).map(url => graph.byUrl.get(url).label),
    ['GISTEMP', 'NASA', 'Copernicus']);
});

test('rich paste preserves visible link text and ignores active markup', () => {
  const { document } = new JSDOM().window;
  const value = pastedMarkdown(`<p>A <a href="https://example.org/1"><b>bold</b> claim</a>.</p>
    <p>Second <a href="javascript:alert(1)">paragraph</a></p>
    <script>doSomething()</script>`, document);
  const trace = fromText('', value);
  assert.equal(trace.paragraphs.length, 2);
  assert.equal(trace.paragraphs[0].text, 'A bold claim.');
  assert.equal(trace.paragraphs[1].text, 'Second paragraph');
  assert.equal(trace.sources.length, 1);
  assert.equal(trace.sources[0].url, 'https://example.org/1');
  assert.equal(webUrl('data:text/html,test'), '');
  assert.equal(webUrl('https://user:password@example.org/'), '');
});

test('Markdown, repeated URLs and manual citations keep correct offsets and export numbers', () => {
  const original = fromText('Test', '🧊 [Two](https://example.org) icebergs.\nSee https://example.org.');
  assert.equal(original.sources.length, 1);
  assert.equal(original.paragraphs[0].links[0].start, 3);
  const source = { url: 'https://example.com/', title: 'Ice' };
  const range = { paragraph: 0, start: 7, end: 15 };
  const trace = addCitation(original, range, source);
  assert.equal(original.paragraphs[0].links.length, 1);
  assert.throws(() => addCitation(trace, range, source), /existing citation/);
  assert.throws(() => addCitation(original, range, { url: 'file:///home' }), /URL/);
  assert.match(citationText(trace), /🧊 Two \[1\] icebergs \[2\]\.\n\nSee https:\/\/example\.org \[1\]\./);
  assert.match(citationText(trace), /^Test\n\n/);
});

test('following links deduplicates sources and terminates on cycles', () => {
  const trace = fromText('Test', '[A](https://example.org/a) and [B](https://example.org/b)');
  const [a, b] = trace.sources;
  const c = { url: 'https://example.org/c', title: 'C' };
  const page = { ...a, paragraphs: [{ text: 'Summary.' }] };
  const step = extendTrace(trace, a, page, [b, c, c, a]);
  const final = extendTrace(step, b, { ...page, url: b.url }, [a, c]);
  const graph = graphOf(final);
  assert.equal(graph.byUrl.size, 3);
  assert.deepEqual(graph.children.get(a.url), [b.url, c.url]);
  assert.deepEqual(graph.parents.get(c.url), [a.url, b.url]);
  assert.equal(connected(c.url, graph.parents).size, 4);
  assert.match(citationText(final), /Links to: \[2\], \[3\]/);
});
