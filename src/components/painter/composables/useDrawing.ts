import { computed, onScopeDispose, ref, shallowRef, watch, type Ref } from 'vue';
import { useCanvasStore } from '../stores/canvas';
import { useToolsStore } from '../stores/tools';
import type { Point, Stroke } from '../types';
import type { Bounds } from '../utils/geometry';
import { drawBounds, resizeStroke } from '../utils/transform';

type Gesture =
  | { kind: 'pan'; screen: Point; pan: Point }
  | { kind: 'draw'; stroke: Stroke; start: Point }
  | { kind: 'select' | 'move' | 'text'; start: Point }
  | { kind: 'resize'; start: Point; stroke: Stroke; box: Bounds; handle: string };

export function useDrawing(wrapper: Ref<HTMLElement | null>, editable: Readonly<Ref<boolean>>) {
  const canvas = useCanvasStore();
  const tools = useToolsStore();
  const previewStroke = shallowRef<Stroke | null>(null);
  const resized = shallowRef<Stroke | null>(null);
  const translation = shallowRef<Point | null>(null);
  const draft = shallowRef<Stroke | null>(null);
  const resizeCursor = ref('');
  const pointers = new Map<number, Point>();
  let active: number | null = null;
  let gesture: Gesture | null = null;
  let pinch: { distance: number; zoom: number; anchor: Point } | null = null;
  let lastTextTap: { id: string; time: number } | null = null;
  let frame = 0;
  let pendingMove: { event: PointerEvent; position: Point } | null = null;
  let capture: HTMLElement | null = null;

  const displayed = computed(() => {
    let items = canvas.strokes;
    if (resized.value) items = items.map((s) => (s.id === resized.value!.id ? resized.value! : s));
    return draft.value ? [...items, draft.value] : items;
  });
  function point(e: MouseEvent) {
    const rect = wrapper.value!.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / canvas.zoomLevel, y: (e.clientY - rect.top) / canvas.zoomLevel };
  }
  function viewportPoint(x: number, y: number) {
    const rect = wrapper.value!.parentElement!.getBoundingClientRect();
    return { x: x - rect.left, y: y - rect.top };
  }
  function release() {
    const owner = capture;
    capture = null;
    gesture = null;
    active = null;
    pinch = null;
    pendingMove = null;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    const ids = [...pointers.keys()];
    pointers.clear();
    for (const id of ids) if (owner?.hasPointerCapture(id)) owner.releasePointerCapture(id);
    previewStroke.value = resized.value = translation.value = null;
    resizeCursor.value = '';
    canvas.isSelecting = false;
    canvas.selectionBox = null;
  }
  function track(e: PointerEvent) {
    capture = wrapper.value!.parentElement!;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // Programmatic events have no native pointer to capture.
    if (e.isTrusted) capture.setPointerCapture(e.pointerId);
    capture.focus({ preventScroll: true });
  }
  function commitText() {
    const id = canvas.editingTextId;
    if (!id) return;
    const el = wrapper.value?.querySelector<HTMLElement>('[contenteditable]:not([contenteditable="false"])');
    const stroke = draft.value ?? canvas.strokes.find((s) => s.id === id);
    const text = el?.innerText ?? stroke?.text ?? '';
    const isNew = !!draft.value;
    canvas.editingTextId = null;
    draft.value = null;
    if (!stroke) return;
    if (!text.trim()) {
      if (!isNew) {
        canvas.selectStroke(id);
        canvas.deleteSelectedStrokes();
      }
    } else if (isNew || text !== stroke.text) {
      const dimensions = el
        ? { width: stroke.textAutoWidth ? el.offsetWidth : stroke.width, height: el.offsetHeight }
        : {};
      if (isNew) canvas.addStroke({ ...stroke, ...dimensions, text });
      else canvas.updateStroke(id, { text, ...dimensions });
    }
  }
  function cancelText() {
    canvas.editingTextId = null;
    draft.value = null;
  }
  function editText(stroke: Stroke) {
    if (!editable.value) return;
    commitText();
    canvas.hoveredTextId = null;
    canvas.editingTextId = stroke.id;
  }
  function startResize(id: string, handle: string, cursor: string, e: PointerEvent) {
    if (!editable.value || active !== null || e.button !== 0) return;
    const stroke = canvas.strokes.find((s) => s.id === id);
    if (!stroke) return;
    track(e);
    active = e.pointerId;
    gesture = { kind: 'resize', stroke, handle, box: canvas.getStrokeDisplayBounds(stroke), start: point(e) };
    resizeCursor.value = cursor;
  }
  function pinchMetrics() {
    const [a, b] = Array.from(pointers.values()) as [Point, Point];
    return {
      center: viewportPoint((a.x + b.x) / 2, (a.y + b.y) / 2),
      distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
    };
  }
  function down(e: PointerEvent) {
    if (
      (e.target as Element).closest(
        'button,input,.editing[data-text-id],.canvas-toolbar,.zoom-control,.text-format-control',
      )
    )
      return;
    const tool = tools.activeTool;
    if (e.button !== 0 && !(editable.value && tool === 'zoom' && e.button === 2)) return;
    if (active !== null) {
      if (e.pointerType === 'touch' && !pinch && (tool === 'zoom' || !editable.value)) {
        track(e);
        const { distance, center } = pinchMetrics();
        pinch = {
          distance,
          zoom: canvas.zoomLevel,
          anchor: {
            x: (center.x - canvas.panX) / canvas.zoomLevel,
            y: (center.y - canvas.panY) / canvas.zoomLevel,
          },
        };
        gesture = null;
      }
      return;
    }
    const start = point(e);
    commitText();
    track(e);
    active = e.pointerId;
    if (!editable.value || tool === 'pan')
      gesture = {
        kind: 'pan',
        screen: { x: e.clientX, y: e.clientY },
        pan: { x: canvas.panX, y: canvas.panY },
      };
    else if (tool === 'zoom') {
      if (e.pointerType !== 'touch') {
        const center = viewportPoint(e.clientX, e.clientY);
        canvas.zoomAt(center.x, center.y, e.button === 2 ? 0.8 : 1.25);
      }
    } else if (tool === 'select') {
      const hit = canvas.hitAt(start);
      gesture = { kind: hit && canvas.isSelected(hit.id) ? 'move' : 'select', start };
    } else if (tool === 'text') {
      gesture = { kind: 'text', start };
    } else {
      const stroke = canvas.buildStroke(tool, start.x, start.y, 0, 0, tool === 'pencil' ? [start] : []);
      gesture = { kind: 'draw', start, stroke };
      previewStroke.value = { ...stroke };
    }
  }
  function appendPoint(stroke: Stroke, p: Point) {
    const x = Math.round(p.x),
      y = Math.round(p.y);
    const last = stroke.points.at(-1);
    if (last?.x === x && last.y === y) return;
    stroke.points.push({ x, y });
    const right = Math.max(stroke.x + stroke.width, x),
      bottom = Math.max(stroke.y + stroke.height, y);
    stroke.x = Math.min(x, stroke.x);
    stroke.y = Math.min(y, stroke.y);
    stroke.width = right - stroke.x;
    stroke.height = bottom - stroke.y;
  }
  function update(e: PointerEvent, end: Point) {
    if (!gesture) return;
    if (gesture.kind === 'pan') {
      canvas.setPan(gesture.pan.x + e.clientX - gesture.screen.x, gesture.pan.y + e.clientY - gesture.screen.y);
      return;
    }
    const { start } = gesture;
    const dx = Math.round(end.x - start.x),
      dy = Math.round(end.y - start.y);
    switch (gesture.kind) {
      case 'draw': {
        const { stroke } = gesture;
        if (stroke.type === 'pencil') appendPoint(stroke, end);
        else Object.assign(stroke, drawBounds(stroke.type, start, end, e));
        previewStroke.value = { ...stroke };
        break;
      }
      case 'resize':
        resized.value = dx || dy ? resizeStroke(gesture.stroke, gesture.box, gesture.handle, dx, dy, e) : null;
        break;
      case 'move':
        translation.value = dx || dy ? { x: dx, y: dy } : null;
        break;
      case 'select':
        canvas.isSelecting = true;
        canvas.selectionBox = {
          x: Math.min(start.x, end.x),
          y: Math.min(start.y, end.y),
          width: Math.abs(end.x - start.x),
          height: Math.abs(end.y - start.y),
        };
        break;
    }
  }
  function move(e: PointerEvent) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      if (!pointers.has(e.pointerId)) return;
      const { distance, center } = pinchMetrics();
      canvas.continuousZoomAt(center.x, center.y, (pinch.zoom * distance) / pinch.distance);
      canvas.setPan(center.x - pinch.anchor.x * canvas.zoomLevel, center.y - pinch.anchor.y * canvas.zoomLevel);
      return;
    }
    if (active === null) {
      if (editable.value && tools.activeTool === 'text' && !canvas.editingTextId) {
        const hit = canvas.hitAt(point(e));
        canvas.hoveredTextId = hit?.type === 'text' ? hit.id : null;
      }
      return;
    }
    if (active !== e.pointerId || !gesture) return;
    // Save the position before a layout change (such as hiding the toolbar) can
    // move the canvas underneath the pointer.
    const position = point(e);
    pendingMove = { event: e, position };
    if (gesture.kind === 'draw' && gesture.stroke.type === 'pencil') {
      for (const sample of e.getCoalescedEvents?.() ?? []) appendPoint(gesture.stroke, point(sample));
      appendPoint(gesture.stroke, position);
    }
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (pendingMove) update(pendingMove.event, pendingMove.position);
        pendingMove = null;
      });
  }
  function commitTransform() {
    if (resized.value) {
      const changed = resized.value;
      if (gesture?.kind === 'resize') {
        const old = gesture.stroke;
        if (
          old.x === changed.x &&
          old.y === changed.y &&
          old.width === changed.width &&
          old.height === changed.height &&
          old.textAutoWidth === changed.textAutoWidth &&
          old.points.every((p, i) => p.x === changed.points[i]?.x && p.y === changed.points[i]?.y)
        )
          return;
      }
      canvas.replaceStrokes(new Map([[changed.id, changed]]));
    } else if (translation.value) {
      const { x, y } = translation.value;
      const changes = new Map<string, Stroke>();
      for (const s of canvas.selectedStrokes)
        changes.set(s.id, {
          ...s,
          x: s.x + x,
          y: s.y + y,
          points: s.points.map((p) => ({ x: p.x + x, y: p.y + y })),
        });
      canvas.replaceStrokes(changes);
    }
  }
  function up(e: PointerEvent) {
    if (!pointers.has(e.pointerId)) return;
    if (pinch || !gesture) {
      release();
      return;
    }
    if (e.pointerId !== active) return;
    const end = point(e);
    update(e, end);
    const current = gesture;
    if (current.kind === 'move' || current.kind === 'resize') commitTransform();
    else if (current.kind === 'select') {
      const box = canvas.selectionBox!;
      if (Math.hypot(box.width, box.height) * canvas.zoomLevel < 3)
        canvas.selectStroke(canvas.hitAt(end)?.id ?? null);
      else
        canvas.selectStrokes(
          canvas.strokes
            .filter((s) => {
              const b = canvas.getStrokeDisplayBounds(s);
              return (
                b.x >= box.x &&
                b.y >= box.y &&
                b.x + b.width <= box.x + box.width &&
                b.y + b.height <= box.y + box.height
              );
            })
            .map((s) => s.id),
        );
    } else if (current.kind === 'draw') {
      const { stroke } = current;
      if (stroke.type === 'pencil') canvas.addStroke(stroke);
      else if (Math.max(Math.abs(stroke.width), Math.abs(stroke.height)) >= 3) {
        canvas.addStroke(stroke);
        tools.setTool('select');
      }
    } else if (current.kind === 'text') {
      const hit = canvas.hitAt(current.start);
      if (hit?.type === 'text') editText(hit);
      else {
        draft.value = canvas.buildStroke('text', current.start.x, current.start.y, 0, 0, []);
        canvas.editingTextId = draft.value.id;
      }
    }
    if (e.pointerType === 'touch' && (current.kind === 'select' || current.kind === 'move')) {
      const hit = canvas.hitAt(end);
      if (
        hit?.type === 'text' &&
        Math.hypot(end.x - current.start.x, end.y - current.start.y) * canvas.zoomLevel < 3
      ) {
        if (lastTextTap?.id === hit.id && e.timeStamp - lastTextTap.time < 400) {
          editText(hit);
          lastTextTap = null;
        } else lastTextTap = { id: hit.id, time: e.timeStamp };
      } else lastTextTap = null;
    }
    release();
  }
  function cancelPointer(e: PointerEvent) {
    if (pointers.has(e.pointerId)) release();
  }
  function doubleClick(e: MouseEvent) {
    if ((e.target as Element).closest('.editing[data-text-id]')) return;
    if (editable.value && tools.activeTool === 'select') {
      const hit = canvas.hitAt(point(e));
      if (hit?.type === 'text') editText(hit);
    }
  }
  function moveTransform(id: string) {
    const delta = translation.value;
    return delta && canvas.isSelected(id) ? `translate(${delta.x} ${delta.y})` : undefined;
  }
  watch(
    () => canvas.documentVersion,
    () => {
      release();
      cancelText();
      lastTextTap = null;
    },
    { flush: 'sync' },
  );
  watch(
    () => tools.activeTool,
    () => {
      release();
      commitText();
      canvas.hoveredTextId = null;
    },
    { flush: 'sync' },
  );
  watch(editable, (canEdit) => {
    if (!canEdit) {
      if (pendingMove) update(pendingMove.event, pendingMove.position);
      commitTransform();
      commitText();
      canvas.clearSelection();
      canvas.hideColorPalette();
      canvas.hoveredTextId = null;
    }
    release();
  });
  onScopeDispose(release);
  return {
    down,
    move,
    up,
    release,
    cancelPointer,
    doubleClick,
    startResize,
    previewStroke,
    resizeCursor,
    resized,
    displayed,
    moveTransform,
    commitText,
    cancelText,
  };
}
