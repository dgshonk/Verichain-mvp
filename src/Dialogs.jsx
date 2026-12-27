import React, { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Check, Copy, Download, Link2, LoaderCircle, Waypoints } from 'lucide-react';
import { Dialog, External } from './ui.jsx';
import { addCitation, citationText, createTrace, extendTrace, fetchArticle, fromText, host, pastedMarkdown, webUrl } from './traces.js';
import { featured } from './featured.js';

function ErrorText({ error }) {
  return error && <p className="error" role="alert">{error}</p>;
}

function pasteLinks(e) {
  const value = pastedMarkdown(e.clipboardData.getData('text/html'), document);
  if (!value) return;
  const field = e.currentTarget;
  if (value.length + field.value.length - field.selectionEnd + field.selectionStart > field.maxLength) return;
  e.preventDefault();
  field.setRangeText(value, field.selectionStart, field.selectionEnd, 'end');
}

export function NewTrace({ close, open }) {
  const [paste, setPaste] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [controller] = useState(() => new AbortController());
  useEffect(() => () => controller.abort(), [controller]);
  async function submit(e) {
    e.preventDefault();
    const { url, title, text } = Object.fromEntries(new FormData(e.target));
    setBusy(true);
    setError('');
    try {
      const trace = paste ? fromText(title, text) : createTrace(await fetchArticle(url.trim(), controller.signal));
      open(trace);
    } catch (err) {
      setBusy(false);
      setError(err.message);
    }
  }
  return <Dialog title="New trace" close={close}>
    <p>Map the sources behind an article, or add citations to your own writing.</p>
    <div className="tabs">
      {['Article URL', 'Paste text'].map((name, i) => <button key={name} disabled={busy}
        aria-pressed={paste === !!i} onClick={() => { setPaste(!!i); setError(''); }}>{name}</button>)}
    </div>
    <form onSubmit={submit}>
      <fieldset hidden={paste} disabled={paste}>
        <label>Article URL<input name="url" type="url" maxLength={4096} required placeholder="https://example.com/article" /></label>
        <small>Use a public HTML page. VeriChain reads its text and links, without logging in or bypassing paywalls.</small>
        <button type="button" className="sample" disabled={busy} onClick={e => {
          e.currentTarget.form.elements.url.value = featured.sources[0].url;
          setError('');
        }}>Try NASA’s 2024 temperature report</button>
      </fieldset>
      <fieldset hidden={!paste} disabled={!paste}>
        <label>Title (optional)<input name="title" maxLength={180} placeholder="Article title" /></label>
        <label>Article text<textarea name="text" rows="6" maxLength={60000} required onPaste={pasteLinks}
          placeholder="Paste an article or write your own…" /></label>
        <small>Paste from your browser to keep links. URLs and [linked phrases](https://example.org) become sources. You can also select text to add links afterward.</small>
      </fieldset>
      <ErrorText error={error} />
      <button className="primary-btn wide" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={17} /> Reading article…</> :
        <>Create trace <ArrowRight size={16} /></>}</button>
    </form>
  </Dialog>;
}

export function AddCitation({ close, trace, selection, update }) {
  const [error, setError] = useState('');
  const { paragraph, start, end } = selection;
  function submit(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    try {
      data.url = webUrl(data.url);
      update(addCitation(trace, selection, data), data.url);
    } catch (err) { setError(err.message); }
  }
  return <Dialog title="Add source" close={close}>
    <blockquote>{trace.paragraphs[paragraph].text.slice(start, end)}</blockquote>
    <form onSubmit={submit}>
      <label>Source URL<input name="url" type="url" maxLength={4096} required placeholder="https://…" /></label>
      <label>Source title (optional)<input name="title" maxLength={180} /></label>
      <label>Evidence note (optional)<textarea name="summary" maxLength={800} rows="3" placeholder="What does this source say?" /></label>
      <small>Reusing a URL links to its existing entry and keeps the original title and note.</small>
      <ErrorText error={error} />
      <button className="primary-btn wide"><Link2 size={16} /> Add source</button>
    </form>
  </Dialog>;
}

export function Expand({ trace, source, close, update }) {
  const [article, setArticle] = useState(null);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState([]);
  const [manual, setManual] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetchArticle(source.url, controller.signal).then(setArticle).catch(err => {
      setError(err.message);
      setManual(true);
    });
    return () => controller.abort();
  }, [source.url]);
  const choices = new Map();
  for (const p of article?.paragraphs || []) {
    for (const link of p.links) {
      if (![source.url, article.url, trace.url].includes(link.url) && !source.links.some(s => s.url === link.url)) {
        choices.set(link.url, link);
      }
    }
  }
  function apply() {
    try {
      update(extendTrace(trace, source, article, checked.map(url => choices.get(url))), source.url);
    } catch (err) { setError(err.message); }
  }
  return <Dialog title="Trace further" close={close}>
    {!article && !error && <p className="row"><LoaderCircle className="spin" size={18} /> Reading {source.label}…</p>}
    <ErrorText error={error} />
    {manual ? <form onSubmit={e => {
      e.preventDefault();
      try {
        const { paragraphs } = fromText(source.title, e.target.elements.body.value);
        setArticle({ ...source, paragraphs });
        setChecked([]);
        setError('');
        setManual(false);
      } catch (err) { setError(err.message); }
    }}>
      <label>Paste text from <External href={source.url}>{source.label} ↗</External>
        <textarea name="body" rows="5" maxLength={60000} required onPaste={pasteLinks}
          placeholder="Include linked text or a reference URL from the page…" />
      </label>
      <button className="primary-btn wide">Find links</button>
    </form> : article && <>
      <h3>{article.title}</h3>
      <p>{choices.size ? 'Choose links from this page to include in the map. A link alone doesn’t establish support.' :
        'No new inline links found. You can still keep the page title and opening excerpt.'}</p>
      <div className="choices">{[...choices.values()].map(({ url, title }) =>
        <label className="choice" key={url}>
          <input type="checkbox" checked={checked.includes(url)}
            onChange={e => setChecked(e.target.checked ? [...checked, url] : checked.filter(item => item !== url))} />
          <span>{title}<small>{host(url)}</small></span>
        </label>)}</div>
      <button className="primary-btn wide" onClick={apply}>
        {checked.length ? `Add ${checked.length} link${checked.length !== 1 ? 's' : ''}` : 'Keep page details'}
      </button>
      <button className="sample" onClick={() => setManual(true)}>Paste source text instead</button>
    </>}
  </Dialog>;
}

export function Share({ trace, close }) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const text = citationText(trace);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setError('Clipboard unavailable. Download a copy instead.');
    }
  }
  function download() {
    const a = document.createElement('a');
    a.download = 'verichain-trace.txt';
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return <Dialog title="Share this trace" close={close}>
    <p>Copy or download the article with numbered citations, source URLs and connections. Nothing is published online.</p>
    <ErrorText error={error} />
    <button className="primary-btn wide" onClick={copy}>
      {copied ? <><Check size={17} /> Copied</> : <><Copy size={17} /> Copy article and sources</>}
    </button>
    <button className="secondary-btn wide" onClick={download}><Download size={17} /> Download text file</button>
  </Dialog>;
}

export function Help({ close, start }) {
  return <Dialog title="How VeriChain works" close={close}>
    <p>Inspired by <External href="https://www.xanadu.com/xuTheModel/index.html">Ted Nelson’s Project Xanadu ↗</External>, VeriChain keeps passages connected to their sources.</p>
    <h3><BookOpen size={18} /> Start with a passage</h3>
    <p>Click highlighted text to see its source. In your own traces, select text to attach a URL and an evidence note.</p>
    <h3><Waypoints size={18} /> Follow the trail</h3>
    <p>Pick a node to see which pages cite it and what it links to. Choose “This article” under “Cited by” to jump back. Drag the map to pan.</p>
    <h3><Link2 size={18} /> Check the original</h3>
    <p>The climate example is hand-curated. Imported links are unverified. Use “Trace further” to read a linked page and choose its relevant links. Check the source before relying on a claim.</p>
    <p>Traces are saved in this browser only. Export a copy to keep or share.</p>
    <button className="primary-btn wide" onClick={start}>New trace <ArrowRight size={16} /></button>
  </Dialog>;
}
