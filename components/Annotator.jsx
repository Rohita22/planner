'use client';
// Full-screen view of a picture or PDF that you can write on. The original file is never changed.
import { useEffect, useRef, useState } from 'react';
import { InkLayer, InkTools, startingTool } from './Ink';

async function openPdf(url) {
  // The "legacy" build also runs on older tablet browsers
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();
  return pdfjs.getDocument({ url, cMapUrl: '/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/pdfjs/standard_fonts/', wasmUrl: '/pdfjs/wasm/' });
}

// Pages are only painted while they are near the screen, to save memory
function PdfPage({ doc, number, width }) {
  const ref = useRef(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const watcher = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: '800px' });
    watcher.observe(ref.current);
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    if (!near) { canvas.width = 0; canvas.height = 0; return undefined; }
    let task, cancelled = false;
    doc.getPage(number).then((page) => {
      if (cancelled) return;
      const sharp = Math.min(2, window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale: (width * sharp) / page.getViewport({ scale: 1 }).width });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      task = page.render({ canvas, viewport });
      task.promise.catch(() => {});
    });
    return () => { cancelled = true; task?.cancel(); };
  }, [doc, number, width, near]);

  return <canvas ref={ref} />;
}

export default function Annotator({ file, url, onSave, onDownload, onClose }) {
  const ref = useRef(null);
  const body = useRef(null);
  const [pages, setPages] = useState(file.annotations?.pages || {});
  const [history, setHistory] = useState([]);
  const [settings, setSettings] = useState(startingTool);
  const [writing, setWriting] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [room, setRoom] = useState(0);
  const [sheets, setSheets] = useState(null); // [{ number, ratio }]
  const [doc, setDoc] = useState(null);
  const [state, setState] = useState('');
  const pending = useRef({ data: null, timer: null, chain: Promise.resolve() });
  const pdf = file.mime === 'application/pdf';

  function save() {
    const p = pending.current;
    clearTimeout(p.timer);
    p.chain = p.chain.then(async () => {
      const data = p.data;
      if (!data) return;
      p.data = null;
      try {
        await onSave(data);
        if (!p.data) setState('Saved');
      } catch {
        p.data ||= data;
        setState('Not saved. Check your connection.');
        p.timer = setTimeout(save, 5000);
      }
    });
  }

  function commit(next) {
    setPages(next);
    pending.current.data = { pages: next };
    setState('Saving…');
    clearTimeout(pending.current.timer);
    pending.current.timer = setTimeout(save, 700);
  }

  useEffect(() => {
    if (!ref.current.open) ref.current.showModal();
    const element = body.current; // the last resize can arrive after closing
    const watcher = new ResizeObserver(() => { if (element.clientWidth) setRoom(element.clientWidth - 32); });
    watcher.observe(element);
    const warn = (e) => { if (pending.current.data) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => { watcher.disconnect(); window.removeEventListener('beforeunload', warn); save(); };
  }, []);

  useEffect(() => {
    if (!url || !pdf) return undefined;
    let task, cancelled = false;
    openPdf(url).then(async (opened) => {
      task = opened;
      const loaded = await opened.promise;
      const list = [];
      for (let number = 1; number <= loaded.numPages; number++) {
        const view = (await loaded.getPage(number)).getViewport({ scale: 1 });
        list.push({ number, ratio: view.height / view.width });
      }
      if (!cancelled) { setDoc(loaded); setSheets(list); }
    }).catch((e) => { if (!cancelled) setState(`Could not open this PDF: ${e.message}`); });
    return () => { cancelled = true; task?.destroy(); };
  }, [url, pdf]);

  const width = Math.max(200, Math.min(room, 900)) * zoom;
  const draw = (number, strokes) => {
    setHistory((h) => [...h.slice(-50), pages]);
    commit({ ...pages, [number]: strokes });
  };
  const undo = () => {
    commit(history.at(-1));
    setHistory((h) => h.slice(0, -1));
  };

  const sheet = (number, ratio, content) => (
    <div key={number} className="paper" style={{ width, height: ratio ? width * ratio : undefined }}>
      {content}
      {ratio > 0 && <InkLayer strokes={pages[number]} height={1000 * ratio} settings={writing ? settings : null} onChange={(s) => draw(number, s)} />}
    </div>
  );

  return (
    <dialog ref={ref} className="annotator" onClose={onClose}>
      <div className="annotator-bar">
        <strong>{file.name}</strong>
        <span className="muted" role="status">{state}</span>
        <span className="spacer" />
        {onSave && <button className={writing ? 'primary' : ''} aria-pressed={writing} onClick={() => setWriting(!writing)}>✎ {writing ? 'Done writing' : 'Write'}</button>}
        <div className="stepper">
          <button onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} aria-label="Zoom out">−</button>
          <button onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
          <button onClick={() => setZoom((z) => Math.min(3, z + 0.25))} aria-label="Zoom in">+</button>
        </div>
        <button onClick={onDownload} title="The original file, without your writing">Download</button>
        <button onClick={() => ref.current.close()}>Close</button>
      </div>
      {writing && <InkTools settings={settings} onSettings={setSettings} onUndo={undo} canUndo={history.length > 0} />}
      <div className="annotator-body" ref={body}>
        {!url || (pdf && !sheets) ? <p className="muted">Opening…</p> : pdf
          ? sheets.map(({ number, ratio }) => sheet(number, ratio, <PdfPage doc={doc} number={number} width={width} />))
          : <Picture url={url} name={file.name} sheet={sheet} />}
      </div>
    </dialog>
  );
}

// A picture is a single page whose shape is known once it has loaded
function Picture({ url, name, sheet }) {
  const [ratio, setRatio] = useState(0);
  return sheet(1, ratio, <img src={url} alt={name} draggable={false} onLoad={(e) => setRatio(e.target.naturalHeight / e.target.naturalWidth)} />);
}
