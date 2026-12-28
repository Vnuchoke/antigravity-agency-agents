const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(
  tag: string,
  attrs: Record<string, string | number>,
  children: SVGElement[] = [],
): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  for (const child of children) {
    node.appendChild(child);
  }
  return node;
}

export function iconBrandLogo(size = 22): SVGElement {
  return svgEl(
    'svg',
    {
      viewBox: '0 0 128 128',
      width: size,
      height: size,
      fill: 'none',
      'aria-hidden': 'true',
      class: 'brand-logo-svg',
    },
    [
      svgEl('line', { x1: 64, y1: 64, x2: 36, y2: 38, stroke: '#6366F1', 'stroke-width': 6, 'stroke-linecap': 'round' }),
      svgEl('line', { x1: 64, y1: 64, x2: 94, y2: 40, stroke: '#8B5CF6', 'stroke-width': 6, 'stroke-linecap': 'round' }),
      svgEl('line', { x1: 64, y1: 64, x2: 64, y2: 100, stroke: '#10B981', 'stroke-width': 6, 'stroke-linecap': 'round' }),
      svgEl('circle', { cx: 34, cy: 36, r: 14, fill: '#6366F1', 'fill-opacity': 0.18, stroke: '#4F46E5', 'stroke-width': 6 }),
      svgEl('circle', { cx: 34, cy: 36, r: 4.5, fill: '#4F46E5' }),
      svgEl('circle', { cx: 94, cy: 38, r: 14, fill: '#8B5CF6', 'fill-opacity': 0.18, stroke: '#7C3AED', 'stroke-width': 6 }),
      svgEl('circle', { cx: 94, cy: 38, r: 4.5, fill: '#7C3AED' }),
      svgEl('circle', { cx: 64, cy: 100, r: 14, fill: '#10B981', 'fill-opacity': 0.18, stroke: '#059669', 'stroke-width': 6 }),
      svgEl('circle', { cx: 64, cy: 100, r: 4.5, fill: '#059669' }),
      svgEl('circle', { cx: 64, cy: 64, r: 19, fill: '#6366F1', 'fill-opacity': 0.14, stroke: '#6366F1', 'stroke-width': 6.5 }),
      svgEl('path', {
        d: 'M64 53 L66.9 60.1 L74 63 L66.9 65.9 L64 73 L61.1 65.9 L54 63 L61.1 60.1 Z',
        fill: '#F59E0B',
        stroke: '#D97706',
        'stroke-width': 2,
        'stroke-linejoin': 'round',
      }),
      svgEl('circle', { cx: 106, cy: 18, r: 4, fill: '#F59E0B' }),
    ],
  );
}

function strokeIcon(size: number, children: SVGElement[]): SVGElement {
  return svgEl(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      class: 'icon-svg',
    },
    children,
  );
}

export function iconSync(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }),
    svgEl('polyline', { points: '21 3 21 9 15 9' }),
  ]);
}

export function iconUpdate(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M12 3v12' }),
    svgEl('polyline', { points: '7 10 12 15 17 10' }),
    svgEl('path', { d: 'M5 20h14' }),
  ]);
}

export function iconFile(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
    svgEl('polyline', { points: '14 2 14 8 20 8' }),
    svgEl('line', { x1: 8, y1: 13, x2: 16, y2: 13 }),
    svgEl('line', { x1: 8, y1: 17, x2: 13, y2: 17 }),
  ]);
}

export function iconEye(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z' }),
    svgEl('circle', { cx: 12, cy: 12, r: 3 }),
  ]);
}

export function iconClose(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('line', { x1: 18, y1: 6, x2: 6, y2: 18 }),
    svgEl('line', { x1: 6, y1: 6, x2: 18, y2: 18 }),
  ]);
}

export function iconStar(filled = false, size = 14): SVGElement {
  return svgEl(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: filled ? 'currentColor' : 'none',
      stroke: 'currentColor',
      'stroke-width': 2,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      class: 'icon-svg',
    },
    [
      svgEl('polygon', {
        points: '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2',
      }),
    ],
  );
}

export function iconCopy(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('rect', { x: 9, y: 9, width: 13, height: 13, rx: 2, ry: 2 }),
    svgEl('path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }),
  ]);
}

export function iconChat(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }),
  ]);
}

export function iconPlus(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('line', { x1: 12, y1: 5, x2: 12, y2: 19 }),
    svgEl('line', { x1: 5, y1: 12, x2: 19, y2: 12 }),
  ]);
}

export function iconTrash(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('polyline', { points: '3 6 5 6 21 6' }),
    svgEl('path', { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }),
    svgEl('path', { d: 'M10 11v6' }),
    svgEl('path', { d: 'M14 11v6' }),
  ]);
}

export function iconSettings(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('circle', { cx: 12, cy: 12, r: 3 }),
    svgEl('path', {
      d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.09a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
    }),
  ]);
}

export function iconAlert(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z' }),
    svgEl('line', { x1: 12, y1: 9, x2: 12, y2: 13 }),
    svgEl('line', { x1: 12, y1: 17, x2: 12.01, y2: 17 }),
  ]);
}

export function iconCheck(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('polyline', { points: '20 6 9 17 4 12' }),
  ]);
}

export function iconUndo(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('polyline', { points: '1 4 1 10 7 10' }),
    svgEl('path', { d: 'M3.51 15a9 9 0 1 0 2.13-9.36L1 10' }),
  ]);
}

export function iconSparkles(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2z' }),
  ]);
}

export function iconLayers(size = 14): SVGElement {
  return strokeIcon(size, [
    svgEl('polygon', { points: '12 2 2 7 12 12 22 7 12 2' }),
    svgEl('polyline', { points: '2 17 12 22 22 17' }),
    svgEl('polyline', { points: '2 12 12 17 22 12' }),
  ]);
}

export function iconExternal(size = 13): SVGElement {
  return strokeIcon(size, [
    svgEl('path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }),
    svgEl('polyline', { points: '15 3 21 3 21 9' }),
    svgEl('line', { x1: 10, y1: 14, x2: 21, y2: 3 }),
  ]);
}
