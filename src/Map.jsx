import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight, ChartNoAxesCombined, ChevronRight, Database, FileText, Globe,
  List, Maximize2, Minimize2, Minus, Network, Plus, Scan, Waypoints, X,
} from 'lucide-react';
import { connected, host } from './traces.js';
import { IconButton, External } from './ui.jsx';

const kinds = { root: 'Article', report: 'Report', primary: 'Primary source', link: 'Web link' };
const marks = { NASA: '/nasa.svg', NOAA: '/noaa.svg', Copernicus: '/copernicus.png' };

function Symbol({ node }) {
  if (node.kind === 'report') return <img src={marks[node.label]} alt="" draggable="false" />;
  const Icon = node.kind === 'root' ? FileText : node.kind === 'link' ? Globe :
    node.label === 'NOAA NCEI' ? ChartNoAxesCombined : Database;
  return <Icon strokeWidth={1.8} />;
}

// Percentages in the drawing area. The example places the shared GISTEMP
// record between the two reports that cite it.
const example = {
  'This article': [44, 47], NASA: [21, 23], GISTEMP: [51, 8],
  Copernicus: [73, 33], NOAA: [29, 71], 'NOAA NCEI': [11, 91],
  NOAAGlobalTemp: [88, 61], HadCRUT5: [65, 87],
};

function layout(trace, graph) {
  const root = { label: 'This article', url: '', title: trace.title, kind: 'root' };
  const nodes = [root, ...trace.sources];
  if (trace.id === 'climate') {
    return nodes.map(node => ({ ...node, point: example[node.label] }));
  }
  // Shortest distance from the article, even for circular or shared citations.
  const levels = [['']];
  const visited = new Set(['']);
  for (const level of levels) {
    const next = [];
    for (const url of level) {
      for (const child of graph.children.get(url)) {
        if (!visited.has(child)) next.push(child);
        visited.add(child);
      }
    }
    if (next.length) levels.push(next);
  }
  return levels.flatMap((level, i) => level.map((url, j) => {
    const x = levels.length === 1 ? 50 : 10 + i * 80 / (levels.length - 1);
    const y = 50 + (j - (level.length - 1) / 2) * Math.min(46, 88 / Math.max(1, level.length - 1));
    return { ...(graph.byUrl.get(url) || root), point: [x, y], level: i, count: level.length };
  }));
}

function Connections({ nodes, graph, focus }) {
  const lookup = new Map(nodes.map(node => [node.url, node]));
  return <svg className="connections" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
    {['report', 'primary'].map(kind => <marker key={kind} id={`arrow-${kind}`} viewBox="0 0 10 10"
      refX="5" refY="5" markerUnits="userSpaceOnUse" markerWidth="1.8" markerHeight="1.8" orient="auto">
      <polygon points="1,0 10,5 1,10 3,5" fill={kind === 'primary' ? '#46a693' : '#8978ee'} />
    </marker>)}
    {nodes.flatMap(({ url, point: [x, y] }) =>
      graph.children.get(url).map(child => {
        const { point: [a, b], kind } = lookup.get(child);
        const dim = focus && !(focus.has(url) && focus.has(child));
        const bend = a === x ? 12 : (b - y) * 0.17;
        // Split the quadratic at its midpoint for a direction arrow clear of both labels.
        const cx = (x + a) / 2 + bend;
        const cy = (y + b) / 2 - (a - x) * 0.17;
        const path = `M${x} ${y} Q${(x + cx) / 2} ${(y + cy) / 2} ${(x + 2 * cx + a) / 4} ${(y + 2 * cy + b) / 4} T${a} ${b}`;
        return <path key={JSON.stringify([url, child])} d={path} vectorEffect="non-scaling-stroke"
          markerMid={`url(#arrow-${kind === 'primary' ? 'primary' : 'report'})`}
          className={`${kind} ${dim ? 'dim' : ''}`} />;
      }))}
  </svg>;
}

function Drawing({ trace, graph, active, onSelect, onHover, focus }) {
  const nodes = layout(trace, graph);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState([0, 0]);
  const drag = useRef(null);
  const viewport = useRef(null);
  const columns = 1 + Math.max(...nodes.map(n => n.level || 0));
  const rows = Math.max(...nodes.map(n => n.count || 0));
  const large = rows > 3 || columns > 2;

  function reset() {
    setOffset([0, 0]);
    setZoom(1);
  }
  useEffect(() => {
    if (!large || !active) return;
    const el = viewport.current.querySelector('.selected');
    if (el) {
      const rect = el.getBoundingClientRect();
      const box = viewport.current.getBoundingClientRect();
      setOffset(([x, y]) => [x + box.left + box.width / 2 - rect.left - rect.width / 2,
        y + box.top + box.height / 2 - rect.top - rect.height / 2]);
    }
  }, [active, large, nodes.length]);

  return <div className="viewport" ref={viewport}
    onPointerDown={event => {
      if (event.target.closest('button') || event.button !== 0) return;
      drag.current = [event.clientX - offset[0], event.clientY - offset[1]];
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      if (!drag.current) return;
      setOffset([event.clientX - drag.current[0], event.clientY - drag.current[1]]);
    }}
    onLostPointerCapture={() => { drag.current = null; }}>
    <div className="drawing" style={{
      transform: `translate(${offset[0]}px, ${offset[1]}px) scale(${zoom})`,
      minWidth: columns > 2 ? `${columns * 155}px` : undefined,
      minHeight: rows > 3 ? `${rows * 105}px` : undefined,
    }}>
      <Connections nodes={nodes} graph={graph} focus={focus} />
      {nodes.map(node => {
        const { point: [x, y], url, label, kind } = node;
        return <button key={url} style={{ left: `${x}%`, top: `${y}%` }} title={node.title}
          aria-label={url ? `${label}: ${node.title}` : 'Show article'}
          className={`node ${kind} ${active === url ? 'selected' : ''} ${focus && !focus.has(url) ? 'dim' : ''}`}
          onMouseEnter={() => onHover(url)} onMouseLeave={() => onHover(null)}
          onClick={() => onSelect(url)}>
          <span className="symbol"><Symbol node={node} /></span>
          <span className="node-name">{label}</span>
        </button>;
      })}
    </div>
    <div className="zoom control">
      <IconButton icon={Plus} label="Zoom in" disabled={zoom >= 2} onClick={() => setZoom(zoom + 0.25)} />
      <IconButton icon={Minus} label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom(zoom - 0.25)} />
      <IconButton icon={Scan} label="Reset view" onClick={reset} />
    </div>
  </div>;
}

function Sources({ trace, active, onSelect }) {
  const [query, setQuery] = useState('');
  const matches = trace.sources.filter(s =>
    [s.title, s.publisher, s.url, s.label].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="sources">
    <input type="search" placeholder="Search sources" aria-label="Search sources" value={query}
      onChange={e => setQuery(e.target.value)} />
    {matches.map(s => <button key={s.url} className={`source-row ${s.kind} ${active === s.url ? 'current' : ''}`}
      onClick={() => onSelect(s.url)}>
      <span className="symbol"><Symbol node={s} /></span>
      <span><small>{trace.sources.indexOf(s) + 1} · {kinds[s.kind]} · {host(s.url)}</small>{s.title}</span><ChevronRight size={18} />
    </button>)}
    {!matches.length && <p className="muted">No matching sources.</p>}
  </div>;
}

function Detail({ source, graph, onSelect, onArticle, onExpand }) {
  const { url, kind, title, summary, excerpt } = source;
  const parents = graph.parents.get(url);
  const children = graph.children.get(url);
  return <section className={`detail ${kind}`} aria-label="Source details" key={url}>
    <div className="row">
      <span className="tag"><i />{kinds[kind]}</span>
      <small>{host(url)}</small>
      <IconButton className="push" icon={X} label="Close source" onClick={() => onSelect(null)} />
    </div>
    <h3>{title}</h3>
    {summary && <p>{summary}</p>}
    {excerpt && <blockquote>{excerpt}</blockquote>}
    {[['Cited by', parents], ['Links to', children]].map(([name, urls]) =>
      urls.length > 0 && <div className="relations" key={name}>
        <small>{name}</small>
        {urls.map(target => <button key={target} title={target || 'View passage'} className="chip"
          onClick={() => target ? onSelect(target) : onArticle(url)}>
          {graph.byUrl.get(target)?.label || 'This article'} <ChevronRight size={12} />
        </button>)}
      </div>)}
    <div className="row actions">
      <External href={url} className="primary-btn">Open source <ArrowUpRight size={16} /></External>
      {kind === 'link' && <button className="secondary-btn" onClick={onExpand}>
        <Network size={16} /> Trace further
      </button>}
    </div>
  </section>;
}

export default function SourceMap({ trace, graph, active, onSelect, hover, onHover, onArticle,
  onExpand, full, onFull }) {
  const [list, setList] = useState(graph.direct.length > 5);
  const selected = graph.byUrl.get(active);
  const point = hover || active;
  const focus = point && new Set([...connected(point, graph.parents), ...connected(point, graph.children)]);
  const count = trace.sources.length;
  return <aside className={`map ${selected ? 'inspecting' : ''}`} aria-label="Source map">
    <div className="map-heading row">
      <h2>Source map</h2>
      <span className="count">{count} source{count === 1 ? '' : 's'}</span>
      <div className="control row push">
        <IconButton label="Graph view" icon={Waypoints} aria-pressed={!list} onClick={() => setList(false)} />
        <IconButton label="List view" icon={List} aria-pressed={list} onClick={() => setList(true)} />
      </div>
      <IconButton label={full ? 'Exit full screen' : 'Expand map'} icon={full ? Minimize2 : Maximize2}
        className="control expand" onClick={onFull} />
    </div>
    {!count ? <div className="no-links">
      <Waypoints size={32} /><h3>No linked sources yet</h3>
      <p>Select a phrase in the article and choose “Add source” to start a trail.</p>
      <button className="secondary-btn" onClick={() => onArticle()}>Read article</button>
    </div> : list ? <Sources {...{ trace, active, onSelect }} /> :
      <Drawing {...{ trace, graph, active, onSelect, onHover, focus }} />}
    {selected ? <Detail source={selected} {...{ graph, onSelect, onArticle, onExpand }} /> :
      !list && !!count && <div className="legend">
        {['root', ...new Set(trace.sources.map(s => s.kind))].map(kind =>
          <span className={`tag ${kind}`} key={kind}><i />{kinds[kind]}</span>)}
      </div>}
  </aside>;
}
