'use client';
// Handwriting: S Pen, mouse or trackpad. Strokes are kept as points, 1000 units wide, so they scale.
import { getStroke } from 'perfect-freehand';
import { memo, useRef, useState } from 'react';

export const COLORS = ['#141318', '#5443e8', '#e0265e', '#0b8a63', '#f5b700'];
export const SIZES = [3, 6, 12];
export const startingTool = { tool: 'pen', color: COLORS[0], size: SIZES[0], finger: false };

function outline(stroke) {
  const marker = stroke.tool === 'marker';
  const edge = getStroke(stroke.points, {
    size: marker ? stroke.size * 6 : stroke.size * 1.4,
    thinning: marker ? 0 : 0.6,
    smoothing: 0.5,
    streamline: 0.35,
    simulatePressure: !stroke.pressure,
  });
  if (!edge.length) return '';
  return edge.reduce((d, [x, y], i) => {
    const [nx, ny] = edge[(i + 1) % edge.length];
    return `${d} ${x.toFixed(1)} ${y.toFixed(1)} ${((x + nx) / 2).toFixed(1)} ${((y + ny) / 2).toFixed(1)}`;
  }, `M ${edge[0][0].toFixed(1)} ${edge[0][1].toFixed(1)} Q`) + ' Z';
}

const Stroke = memo(function Stroke({ stroke }) {
  return <path d={outline(stroke)} fill={stroke.color} opacity={stroke.tool === 'marker' ? 0.35 : 1} />;
});

// Is the point within `reach` of any part of the stroke?
function touches(stroke, [px, py], reach) {
  const pts = stroke.points;
  return pts.some(([ax, ay], i) => {
    const [bx, by] = pts[i + 1] || pts[i];
    const dx = bx - ax, dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy) < reach + stroke.size;
  });
}

// With drawing on, a finger scrolls instead (so your hand can rest on the screen)
function scrollBy(element, dx, dy) {
  for (let box = element.parentElement; box; box = box.parentElement) {
    const style = getComputedStyle(box);
    if (/(auto|scroll)/.test(style.overflowY) && box.scrollHeight > box.clientHeight) { box.scrollBy(dx, dy); return; }
  }
  window.scrollBy(dx, dy);
}

// `settings` is null when only looking. `height` is in the same units as the 1000 width.
export function InkLayer({ strokes = [], height, settings, onChange }) {
  const [live, setLive] = useState(null); // stroke being drawn
  const [erased, setErased] = useState(null); // what is left while erasing
  const current = useRef(null);
  const penDown = useRef(false);

  const pointsFrom = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const scale = 1000 / rect.width;
    const events = e.nativeEvent.getCoalescedEvents?.() || [];
    return (events.length ? events : [e.nativeEvent]).map((p) => [
      Math.round((p.clientX - rect.left) * scale * 10) / 10,
      Math.round((p.clientY - rect.top) * scale * 10) / 10,
      Math.round((p.pressure || 0.5) * 100) / 100,
    ]);
  };

  function down(e) {
    const touch = e.pointerType === 'touch';
    if (current.current && !(e.pointerType === 'pen' && current.current.kind !== 'ink')) return;
    if (touch && penDown.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    if (touch && !settings.finger) {
      current.current = { id: e.pointerId, kind: 'scroll', x: e.clientX, y: e.clientY };
      return;
    }
    penDown.current = e.pointerType === 'pen';
    // The S Pen's side button erases
    const erase = settings.tool === 'eraser' || (e.pointerType === 'pen' && (e.buttons & 34) !== 0);
    const points = pointsFrom(e);
    if (erase) {
      current.current = { id: e.pointerId, kind: 'erase', left: strokes.filter((s) => !touches(s, points[0], 12)) };
      setErased(current.current.left);
    } else {
      const stroke = { tool: settings.tool, color: settings.color, size: settings.size, pressure: e.pointerType === 'pen', points };
      current.current = { id: e.pointerId, kind: 'ink', stroke };
      setLive(stroke);
    }
  }

  function move(e) {
    const c = current.current;
    if (!c || c.id !== e.pointerId) return;
    if (c.kind === 'scroll') {
      scrollBy(e.currentTarget, c.x - e.clientX, c.y - e.clientY);
      c.x = e.clientX;
      c.y = e.clientY;
    } else if (c.kind === 'erase') {
      for (const point of pointsFrom(e)) c.left = c.left.filter((s) => !touches(s, point, 12));
      setErased(c.left);
    } else {
      c.stroke = { ...c.stroke, points: [...c.stroke.points, ...pointsFrom(e)] };
      setLive(c.stroke);
    }
  }

  function up(e) {
    const c = current.current;
    if (!c || c.id !== e.pointerId) return;
    current.current = null;
    penDown.current = false;
    if (c.kind === 'ink') onChange([...strokes, c.stroke]);
    if (c.kind === 'erase' && c.left.length !== strokes.length) onChange(c.left);
    setLive(null);
    setErased(null);
  }

  return (
    <svg className={`ink ${settings ? 'drawing' : ''}`} viewBox={`0 0 1000 ${height}`} preserveAspectRatio="xMinYMin meet"
      {...(settings && { onPointerDown: down, onPointerMove: move, onPointerUp: up, onPointerCancel: up, onContextMenu: (e) => e.preventDefault() })}>
      {(erased || strokes).map((stroke, i) => <Stroke key={i} stroke={stroke} />)}
      {live && <Stroke stroke={live} />}
    </svg>
  );
}

export function InkTools({ settings, onSettings, onUndo, canUndo }) {
  const set = (part) => onSettings({ ...settings, ...part });
  return (
    <div className="inktools" role="toolbar" aria-label="Drawing tools">
      <div className="toggle">
        {[['pen', 'Pen'], ['marker', 'Highlight'], ['eraser', 'Eraser']].map(([tool, label]) => (
          <button key={tool} type="button" className={settings.tool === tool ? 'on' : ''} aria-pressed={settings.tool === tool}
            onClick={() => set({ tool, ...(tool === 'marker' && settings.color === COLORS[0] && { color: COLORS[4] }) })}>{label}</button>
        ))}
      </div>
      <div className="swatches">
        {COLORS.map((color) => (
          <button key={color} type="button" className={settings.color === color ? 'on' : ''} style={{ background: color }}
            aria-label={`Colour ${color}`} aria-pressed={settings.color === color} onClick={() => set({ color, ...(settings.tool === 'eraser' && { tool: 'pen' }) })} />
        ))}
      </div>
      <div className="swatches sizes">
        {SIZES.map((size, i) => (
          <button key={size} type="button" className={settings.size === size ? 'on' : ''} aria-label={['Thin', 'Medium', 'Thick'][i]}
            aria-pressed={settings.size === size} onClick={() => set({ size })}><i style={{ width: 4 + i * 4, height: 4 + i * 4 }} /></button>
        ))}
      </div>
      <button type="button" onClick={onUndo} disabled={!canUndo}>Undo</button>
      <label className="finger"><input type="checkbox" checked={settings.finger} onChange={(e) => set({ finger: e.target.checked })} />Finger draws</label>
    </div>
  );
}
