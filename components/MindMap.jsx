'use client';
// The lesson drawn as a tree: topic, main ideas, smaller ideas
import { useEffect, useRef, useState } from 'react';

const ROW = 56, GAP = 14;
const COLUMNS = [{ x: 0, width: 190 }, { x: 246, width: 200 }, { x: 502, width: 200 }];
const WIDTH = 702;
const COLOURS = [['#5443e8', '#e9e6ff'], ['#d9531e', '#ffe6d8'], ['#0b8a63', '#d8f4e7'], ['#0a78b5', '#dcf0fc'], ['#a21caf', '#f9e3fc'], ['#8a5a00', '#fdecc0'], ['#c9215f', '#ffe0ec']];

// Leaves are stacked top to bottom; each parent sits beside the middle of its children
function layout(steps) {
  const nodes = [];
  const links = [];
  let y = ROW / 2;
  const middle = (list) => (list[0].y + list.at(-1).y) / 2;

  const branches = steps.filter((s) => s.key !== 'root' && !s.key.includes('.')).map((branch) => {
    const colour = COLOURS[branch.branch % COLOURS.length];
    const children = steps.filter((s) => s.key.startsWith(`${branch.key}.`)).map((child) => {
      const node = { ...child, column: 2, y, colour };
      y += ROW;
      return node;
    });
    const node = { ...branch, column: 1, colour, y: children.length ? middle(children) : y };
    if (!children.length) y += ROW;
    y += GAP;
    nodes.push(node, ...children);
    children.forEach((child) => links.push([node, child]));
    return node;
  });

  const root = { ...steps[0], column: 0, y: branches.length ? middle(branches) : ROW / 2, colour: ['#141318', '#141318'] };
  nodes.unshift(root);
  branches.forEach((branch) => links.push([root, branch]));
  return { nodes, links, height: Math.max(ROW, y - GAP) };
}

export default function MindMap({ steps, selected, done, onSelect }) {
  const { nodes, links, height } = layout(steps);
  const box = useRef(null);
  const [fit, setFit] = useState(1);
  const [zoom, setZoom] = useState(null); // null follows the screen width
  const scale = zoom ?? fit;

  useEffect(() => {
    // Keep hold of the element: the last resize can arrive after the page has been left
    const element = box.current;
    const watcher = new ResizeObserver(() => {
      if (element.clientWidth) setFit(Math.max(0.6, Math.min(1.15, (element.clientWidth - 32) / WIDTH)));
    });
    watcher.observe(element);
    return () => watcher.disconnect();
  }, []);

  return (
    <div className="map-card">
      <div className="stepper map-zoom">
        <button onClick={() => setZoom(Math.max(0.5, scale - 0.15))} aria-label="Zoom out">−</button>
        <button onClick={() => setZoom(null)}>Fit</button>
        <button onClick={() => setZoom(Math.min(2, scale + 0.15))} aria-label="Zoom in">+</button>
      </div>
      <div className="map-scroll" ref={box}>
        <div style={{ width: WIDTH * scale, height: height * scale, margin: '0 auto' }}>
          <div className="map" style={{ width: WIDTH, height, transform: `scale(${scale})` }}>
            <svg width={WIDTH} height={height} aria-hidden="true">
              {links.map(([from, to]) => {
                const x1 = COLUMNS[from.column].x + COLUMNS[from.column].width, x2 = COLUMNS[to.column].x, half = (x1 + x2) / 2;
                return <path key={to.key} d={`M${x1} ${from.y} C${half} ${from.y} ${half} ${to.y} ${x2} ${to.y}`} stroke={to.colour[0]} />;
              })}
            </svg>
            {nodes.map((n) => (
              <button key={n.key} className={`map-node level-${n.column} ${selected === n.key ? 'on' : ''}`} title={n.summary || n.title}
                aria-pressed={selected === n.key} onClick={() => onSelect(n.key)}
                style={{ left: COLUMNS[n.column].x, top: n.y, width: COLUMNS[n.column].width, '--c': n.colour[0], '--b': n.colour[1] }}>
                <span>{n.title}</span>{done.includes(n.key) && <i aria-label="read">✓</i>}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
