import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { webUrl } from './traces.js';

export function IconButton({ icon: Icon, label, className = '', ...props }) {
  return <button type="button" title={label} aria-label={label} className={`icon ${className}`} {...props}>
    <Icon size={18} strokeWidth={1.8} />
  </button>;
}

export function External({ href, children, ...props }) {
  return <a target="_blank" rel="noopener noreferrer" href={webUrl(href) || undefined} {...props}>{children}</a>;
}

export function Dialog({ title, close, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="dialog-content">
      <div className="row">
        <h2 id="dialog-title">{title}</h2>
        <IconButton className="push" icon={X} label="Close dialog" onClick={close} />
      </div>
      {children}
    </div>
  </dialog>;
}
