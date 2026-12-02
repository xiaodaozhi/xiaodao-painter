import type { Point, Stroke } from '../types';
import { computeBoundingBox, type Bounds } from './geometry';

type Modifiers = { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean };

function snapped(dx: number, dy: number) {
  const angle = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI) / 4;
  const length = Math.hypot(dx, dy);
  return { x: Math.round(Math.cos(angle) * length), y: Math.round(Math.sin(angle) * length) };
}

export function drawBounds(type: Stroke['type'], start: Point, end: Point, keys: Modifiers): Bounds {
  let dx = Math.round(end.x - start.x),
    dy = Math.round(end.y - start.y);
  let x = Math.round(start.x),
    y = Math.round(start.y);
  if (type === 'line') {
    if (keys.shiftKey) ({ x: dx, y: dy } = snapped(dx, dy));
  } else {
    if (keys.ctrlKey || keys.metaKey) {
      const size = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (Math.sign(dx) || 1) * size;
      dy = (Math.sign(dy) || 1) * size;
    }
    if (keys.shiftKey) {
      x -= dx;
      y -= dy;
      dx *= 2;
      dy *= 2;
    }
    if (type === 'circle' || type === 'rect') {
      x += Math.min(0, dx);
      y += Math.min(0, dy);
      dx = Math.abs(dx);
      dy = Math.abs(dy);
    }
  }
  return { x, y, width: dx, height: dy };
}

export function resizeStroke(
  stroke: Stroke,
  box: Bounds,
  handle: string,
  dx: number,
  dy: number,
  keys: Modifiers,
): Stroke {
  if (stroke.type === 'line') {
    const start = { x: stroke.x, y: stroke.y };
    const end = { x: start.x + stroke.width, y: start.y + stroke.height };
    const moving = handle === 'line-start' ? start : end;
    const fixed = moving === start ? end : start;
    moving.x += dx;
    moving.y += dy;
    if (keys.shiftKey) {
      const delta = snapped(moving.x - fixed.x, moving.y - fixed.y);
      moving.x = fixed.x + delta.x;
      moving.y = fixed.y + delta.y;
    }
    return { ...stroke, x: start.x, y: start.y, width: end.x - start.x, height: end.y - start.y };
  }
  let left = box.x,
    right = box.x + box.width,
    top = box.y,
    bottom = box.y + box.height;
  const west = handle.includes('w'),
    east = handle.includes('e');
  const north = handle.includes('n'),
    south = handle.includes('s');
  if (west) left += dx;
  if (east) right += dx;
  if (north) top += dy;
  if (south) bottom += dy;
  if (keys.shiftKey) {
    if (west) right -= dx;
    if (east) left -= dx;
    if (north) bottom -= dy;
    if (south) top -= dy;
  }
  if ((keys.ctrlKey || keys.metaKey) && stroke.type !== 'text') {
    const size =
      west || east
        ? north || south
          ? Math.max(Math.abs(right - left), Math.abs(bottom - top))
          : Math.abs(right - left)
        : Math.abs(bottom - top);
    const w = (Math.sign(right - left) || 1) * size,
      h = (Math.sign(bottom - top) || 1) * size;
    if (keys.shiftKey || !(west || east)) left = box.x + (box.width - w) / 2;
    else if (west) left = right - w;
    if (keys.shiftKey || !(north || south)) top = box.y + (box.height - h) / 2;
    else if (north) top = bottom - h;
    right = left + w;
    bottom = top + h;
  }
  const x = Math.round(Math.min(left, right)),
    y = Math.round(Math.min(top, bottom));
  const width = Math.round(Math.abs(right - left)),
    height = Math.round(Math.abs(bottom - top));
  if (stroke.type === 'text') return { ...stroke, x, width: Math.max(1, width), textAutoWidth: false };
  if (stroke.type === 'pencil') {
    const points = stroke.points.map((p) => ({
      x: Math.round(left + (box.width ? (p.x - box.x) / box.width : 0.5) * (right - left)),
      y: Math.round(top + (box.height ? (p.y - box.y) / box.height : 0.5) * (bottom - top)),
    }));
    return { ...stroke, ...computeBoundingBox(points), points };
  }
  const inverted = (stroke.type === 'triangle' || stroke.type === 'star') && stroke.height < 0 !== bottom < top;
  return { ...stroke, x, y: inverted ? y + height : y, width, height: inverted ? -height : height };
}
