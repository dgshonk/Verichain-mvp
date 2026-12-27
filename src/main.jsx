import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BookOpen, Bookmark, ChevronRight, CircleHelp, Compass, LibraryBig, Plus, Trash2, Waypoints } from 'lucide-react';
import '@fontsource-variable/inter';
import '@fontsource-variable/newsreader/standard.css';
import './styles.css';
import { featured } from './featured.js';
import { graphOf } from './traces.js';
import Reader from './Reader.jsx';
import SourceMap from './Map.jsx';
import { Dialog, IconButton } from './ui.jsx';
import { AddCitation, Expand, Help, NewTrace, Share } from './Dialogs.jsx';

const storageKey = 'verichain:library:1';

function readLibrary() {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey));
    if (Array.isArray(data?.items)) {
      const items = data.items.map(item => item.id === featured.id ? { ...featured, saved: item.saved } : item);
      return { items, id: data.id };
    }
  } catch { /* Private browsing can disable storage. */ }
  return { items: [featured], id: featured.id };
}

function Library({ items, open, remove }) {
  const [bookmarks, setBookmarks] = useState(false);
  const [query, setQuery] = useState('');
  const matches = items.filter(item => (!bookmarks || item.saved) &&
    `${item.title} ${item.publisher}`.toLowerCase().includes(query.trim().toLowerCase()));
  return <main className="library">
    <section>
      <h1>Library</h1>
      <p className="muted">Your traces are stored in this browser.</p>
      <div className="row filters">
        <div className="tabs">
          <button aria-pressed={!bookmarks} onClick={() => setBookmarks(false)}>All traces</button>
          <button aria-pressed={bookmarks} onClick={() => setBookmarks(true)}>Bookmarked</button>
        </div>
        <input type="search" aria-label="Search library" placeholder="Search traces" value={query} onChange={e => setQuery(e.target.value)} />
      </div>
      {!matches.length && <p className="muted">{query ? 'No matching traces.' : 'Bookmark an article to see it here.'}</p>}
      {matches.map(item => <div key={item.id} className="library-item row">
        <button onClick={() => open(item)}>
          {item.id === featured.id ? <img src="/icebergs.webp" alt="" /> : <span><BookOpen /></span>}
          <span>{item.title}<small>{item.publisher} · {item.sources.length} sources</small></span>
          {item.saved && <Bookmark className="saved" size={17} />}
          <ChevronRight className="push" size={18} />
        </button>
        {item.id !== featured.id && <IconButton icon={Trash2} label="Delete trace" onClick={() => remove(item)} />}
      </div>)}
    </section>
  </main>;
}

function App() {
  const [{ items, id }, setLibrary] = useState(readLibrary);
  const [library, showLibrary] = useState(false);
  const [active, setActive] = useState(null);
  const [hover, setHover] = useState(null);
  const [full, setFull] = useState(false);
  const [mobileMap, setMobileMap] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [jump, setJump] = useState(null);
  const [storageError, setStorageError] = useState(false);
  const trace = items.find(item => item.id === id) || featured;
  const graph = useMemo(() => graphOf(trace), [trace]);
  const close = () => setDialog(null);
  const start = () => setDialog({ type: 'new' });

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ id, items }));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [items, id]);

  useEffect(() => {
    function escape(e) {
      if (e.key !== 'Escape' || dialog) return;
      if (active) setActive(null);
      else setFull(false);
    }
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [dialog, active]);

  function store(item) {
    setLibrary({ items: [item, ...items.filter(s => s.id !== item.id)], id: item.id });
  }
  function open(item) {
    store(item);
    close();
    setFull(false);
    setActive(null);
    setJump(null);
    setHover(null);
    showLibrary(false);
    setMobileMap(false);
  }
  function select(url) {
    setActive(url || null);
    setHover(null);
    if (url) setMobileMap(true);
    if (url === '') {
      setMobileMap(false);
      setFull(false);
    }
  }
  function update(item, url) {
    store(item);
    close();
    select(url);
  }
  function onArticle(url) {
    select('');
    if (url) setJump({ url });
  }
  const common = { trace, graph, hover, onHover: setHover, active, onSelect: select };
  return <>
    <header>
      <button className="brand" onClick={() => open(items.find(s => s.id === featured.id))}>
        <img src="/mark.svg" alt="" />VeriChain
      </button>
      <nav>
        <button aria-current={!library ? 'page' : undefined} onClick={() => showLibrary(false)}>
          <Compass /> Explorer</button>
        <button aria-current={library ? 'page' : undefined} onClick={() => showLibrary(true)}>
          <LibraryBig /> Library</button>
      </nav>
      <button className="help push" aria-label="How it works" onClick={() => setDialog({ type: 'help' })}>
        <CircleHelp size={18} /><span>How it works</span>
      </button>
      <button className="primary-btn new" onClick={start}><Plus size={18} /> New trace</button>
    </header>
    {storageError && <div className="warning" role="alert">Changes are in memory only. Free browser storage or export before leaving.</div>}
    {library ? <Library items={items} open={open} remove={item => setDialog({ type: 'delete', item })} /> :
      <main key={trace.id} className={`workspace ${full ? 'full' : ''} ${mobileMap ? 'on-map' : ''}`}>
        <div className="mobile-nav tabs">
          <button aria-pressed={!mobileMap} onClick={() => setMobileMap(false)}><BookOpen size={16} />Article</button>
          <button aria-pressed={mobileMap} onClick={() => setMobileMap(true)}><Waypoints size={16} />Source map</button>
        </div>
        <Reader {...common} jump={jump} onBookmark={() => store({ ...trace, saved: !trace.saved })}
          onShare={() => setDialog({ type: 'share' })} onCite={selection => setDialog({ type: 'cite', selection })} />
        <SourceMap {...common} full={full} onFull={() => setFull(!full)} onArticle={onArticle}
          onExpand={() => setDialog({ type: 'expand' })} />
      </main>}
    {dialog?.type === 'new' && <NewTrace {...{ close, open }} />}
    {dialog?.type === 'cite' && <AddCitation {...{ close, trace, update }} selection={dialog.selection} />}
    {dialog?.type === 'expand' && <Expand {...{ close, trace, update }} source={trace.sources.find(s => s.url === active)} />}
    {dialog?.type === 'help' && <Help {...{ close, start }} />}
    {dialog?.type === 'share' && <Share {...{ close, trace }} />}
    {dialog?.type === 'delete' && <Dialog title="Delete trace?" close={close}>
      <p>“{dialog.item.title}” and its source map will be removed from this browser.</p>
      <button className="primary-btn wide danger" onClick={() => {
        setLibrary({ id: id === dialog.item.id ? featured.id : id, items: items.filter(s => s.id !== dialog.item.id) });
        close();
      }}>Delete trace</button>
    </Dialog>}
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
