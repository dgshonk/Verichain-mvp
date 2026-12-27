import React, { Fragment, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Bookmark, BookmarkCheck, Link2, Share2 } from 'lucide-react';
import { IconButton, External } from './ui.jsx';
import { connected } from './traces.js';

function selectionIn(container) {
  const selection = window.getSelection();
  if (!selection.rangeCount || selection.isCollapsed || !selection.toString().trim()) return null;
  const range = selection.getRangeAt(0);
  if (!container.contains(range.commonAncestorContainer)) return null;
  const element = range.commonAncestorContainer;
  const p = (element.parentElement.closest('p') || element.closest?.('p'));
  if (!p?.hasAttribute('data-paragraph')) return null;
  const before = document.createRange();
  before.selectNodeContents(p);
  before.setEnd(range.startContainer, range.startOffset);
  const start = before.toString().length;
  const end = start + selection.toString().length;
  const rect = range.getBoundingClientRect();
  return { start, end, paragraph: Number(p.dataset.paragraph),
    top: Math.max(8, rect.top < 110 ? rect.bottom + 8 : rect.top - 47),
    left: Math.min(window.innerWidth - 142, Math.max(8, rect.left)) };
}

export default function Reader({ trace, graph, hover, onHover, active, onSelect, jump,
  onCite, onShare, onBookmark }) {
  const article = useRef(null);
  const [selection, setSelection] = useState(null);
  const [found, setFound] = useState('');
  const example = trace.id === 'climate';
  const words = trace.paragraphs.reduce((n, p) => n + p.text.split(/\s+/).length, 0);
  const minutes = Math.ceil(words / 200);
  const highlighted = connected(hover || active, graph.parents);
  const numbers = new Map(trace.sources.map((s, i) => [s.url, i + 1]));

  useEffect(() => {
    if (example) return;
    function change() { setSelection(selectionIn(article.current)); }
    document.addEventListener('selectionchange', change);
    return () => document.removeEventListener('selectionchange', change);
  }, [example]);

  useEffect(() => {
    if (!jump) return;
    const cited = [...article.current.querySelectorAll('.citation')];
    const upstream = connected(jump.url, graph.parents);
    const target = cited.find(el => upstream.has(el.dataset.url));
    target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    target?.focus({ preventScroll: true });
    setFound(target?.dataset.url || '');
    const timer = setTimeout(() => setFound(''), 1800);
    return () => clearTimeout(timer);
  }, [jump, graph]);

  return <article ref={article} onScroll={() => setSelection(null)}>
    <div className="page">
      <div className="row article-tools">
        <span className="kicker">{example ? 'Climate & Environment' : trace.url ? 'Imported article' : 'Your article'}</span>
        <IconButton className={`push ${trace.saved ? 'saved' : ''}`} label={trace.saved ? 'Remove bookmark' : 'Bookmark trace'}
          onClick={onBookmark} icon={trace.saved ? BookmarkCheck : Bookmark} />
        <IconButton label="Share or export" onClick={onShare} icon={Share2} />
      </div>
      <h1>{trace.title}</h1>
      <div className="row byline">
        {example && <img src="/mark.svg" alt="" />}
        {trace.url ? <External className="row" href={trace.url}>{trace.publisher} <ArrowUpRight size={14} /></External> :
          <strong>{example ? 'VeriChain Editorial' : trace.publisher}</strong>}
        {trace.date && <><b>·</b><time dateTime={trace.date}>{new Date(trace.date + 'T12:00:00')
          .toLocaleDateString('en-US', { day: 'numeric', month: 'short', year: 'numeric' })}</time></>}
        <b>·</b>{minutes} min read
      </div>
      {example && <img className="hero" src="/icebergs.webp" alt="Blue and white icebergs floating in still water" />}
      {!example && <div className="hint"><Link2 size={16} /> Select text in a paragraph to add a source.</div>}
      <div className="prose">
        {trace.paragraphs.map(({ text, links }, index) => <p key={index} data-paragraph={index}>
          {links.map(({ url, start, end }, i) => <Fragment key={start}>
            {text.slice(links[i - 1]?.end ?? 0, start)}
            <button className={`citation ${highlighted.has(url) ? 'highlight' : ''} ${found === url ? 'found' : ''}`}
              data-url={url} data-number={numbers.get(url)} title={graph.byUrl.get(url).title}
              onMouseEnter={() => onHover(url)} onMouseLeave={() => onHover(null)}
              onClick={() => onSelect(url)}>{text.slice(start, end)}</button>
          </Fragment>)}
          {text.slice(links.at(-1)?.end ?? 0)}
        </p>)}
      </div>
      {example && <small>Example trace curated by VeriChain. <External href="https://www.pexels.com/photo/2229887/">Photo via Pexels ↗</External></small>}
      {selection && <button className="selection primary-btn" style={{ top: selection.top, left: selection.left }}
        onMouseDown={e => e.preventDefault()} onClick={() => { onCite(selection); setSelection(null); }}>
        <Link2 size={16} /> Add source
      </button>}
    </div>
  </article>;
}
