import { ref, computed, reactive, shallowRef, shallowReactive, inject, provide, onScopeDispose, toRaw } from 'vue';
import type { Stroke, PainterData } from '../types';
import { STROKE_WIDTH, DEFAULT_CANVAS_WIDTH, DEFAULT_CANVAS_HEIGHT, DEFAULT_FONT_SIZE } from '../types';
import { strokeBounds, hitTestStroke, type Bounds } from '../utils/geometry';
import type { Point } from '../types';
import { generateUuid } from '../utils/idGenerator';

export function cloneStroke(stroke: Stroke): Stroke {
  return { ...stroke, points: stroke.points.map(point => ({ ...point })) };
}

const HISTORY_LIMIT = 100;
const canvasKey = Symbol('painter-canvas');

function createCanvasStore() {
  const strokes = shallowRef<Stroke[]>([]);
  const documentVersion = ref(0);
  const selectedStrokeIds = ref<Set<string>>(new Set());
  const foregroundColor = ref('#000000');
  const backgroundColor = ref('transparent');
  const activeColorSlot = ref<'foreground' | 'background' | 'textColor'>('foreground');
  const showColorPalette = ref(false);
  const strokeWidth = ref(STROKE_WIDTH);
  const canvasBackgroundColor = ref('transparent');
  const theme = ref<'light' | 'dark'>('light');
  const dataVersion = ref(0);

  // Text tool state
  const textColor = ref('#000000');
  const editingTextId = ref<string | null>(null);
  const hoveredTextId = ref<string | null>(null);

  // Canvas size and pan/zoom
  const canvasWidth = ref(DEFAULT_CANVAS_WIDTH);
  const canvasHeight = ref(DEFAULT_CANVAS_HEIGHT);
  const panX = ref(0);
  const panY = ref(0);
  const zoomLevel = ref(1);
  const showZoomIndicator = ref(false);
  let zoomIndicatorTimer: ReturnType<typeof setTimeout> | null = null;

  // viewBox is always fixed to the canvas dimensions
  const viewBox = computed(() => `0 0 ${canvasWidth.value} ${canvasHeight.value}`);

  const canvasTransform = computed(() => {
    return `translate(${panX.value}px, ${panY.value}px) scale(${zoomLevel.value})`;
  });

  function setPan(x: number, y: number) {
    panX.value = x;
    panY.value = y;
  }

  function setCanvasSettings(w: number, h: number, background: string) {
    if (canvasWidth.value === w && canvasHeight.value === h && canvasBackgroundColor.value === background) return;
    pushUndo();
    canvasWidth.value = w;
    canvasHeight.value = h;
    canvasBackgroundColor.value = background;
    dataVersion.value++;
  }

  const ZOOM_STEPS = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 5, 6, 8, 10];

  function zoomAt(screenX: number, screenY: number, factor: number) {
    const cur = zoomLevel.value;
    const zoomingIn = factor > 1;

    let nextZoom: number | null = null;
    for (const step of ZOOM_STEPS) {
      if (zoomingIn) {
        if (step > cur + 0.001) {
          nextZoom = step;
          break;
        }
      } else {
        if (step < cur - 0.001) nextZoom = step;
      }
    }
    if (nextZoom === null) return;

    const canvasX = (screenX - panX.value) / cur;
    const canvasY = (screenY - panY.value) / cur;

    panX.value = screenX - canvasX * nextZoom;
    panY.value = screenY - canvasY * nextZoom;
    zoomLevel.value = nextZoom;

    showZoomIndicator.value = true;
    if (zoomIndicatorTimer) clearTimeout(zoomIndicatorTimer);
    zoomIndicatorTimer = setTimeout(() => {
      showZoomIndicator.value = false;
    }, 1500);
  }

  function continuousZoomAt(screenX: number, screenY: number, newZoom: number) {
    const minZoom = ZOOM_STEPS[0]!;
    const maxZoom = ZOOM_STEPS[ZOOM_STEPS.length - 1]!;
    newZoom = Math.max(minZoom, Math.min(maxZoom, newZoom));

    const cur = zoomLevel.value;
    const canvasX = (screenX - panX.value) / cur;
    const canvasY = (screenY - panY.value) / cur;

    panX.value = screenX - canvasX * newZoom;
    panY.value = screenY - canvasY * newZoom;
    zoomLevel.value = newZoom;

    showZoomIndicator.value = true;
    if (zoomIndicatorTimer) clearTimeout(zoomIndicatorTimer);
    zoomIndicatorTimer = setTimeout(() => {
      showZoomIndicator.value = false;
    }, 1500);
  }

  function getZoomPercent(): number {
    return Math.round(zoomLevel.value * 100);
  }

  // undo/redo
  const undoStack = shallowRef<PainterData[]>([]);
  const redoStack = shallowRef<PainterData[]>([]);

  // 框选拖拽状态
  const isSelecting = ref(false);
  const selectionBox = ref<{ x: number; y: number; width: number; height: number } | null>(null);

  function setStrokeWidth(w: number) {
    strokeWidth.value = w;
  }

  function toggleColorPalette() {
    showColorPalette.value = !showColorPalette.value;
  }

  function hideColorPalette() {
    showColorPalette.value = false;
  }

  const selectedStrokes = computed(() => {
    if (!selectedStrokeIds.value.size) return [];
    return strokes.value.filter((s) => selectedStrokeIds.value.has(s.id));
  });

  const selectedStrokeColor = computed<string | null>(() => {
    const sel = selectedStrokes.value.filter((s) => s.type !== 'text');
    if (sel.length === 0) return null;
    const first = sel[0]!.strokeColor;
    return sel.every((s) => s.strokeColor === first) ? first : null;
  });

  const selectedFillColor = computed<string | null>(() => {
    const fills = selectedStrokes.value
      .filter((s) => s.type !== 'line' && s.type !== 'pencil' && s.type !== 'text');
    if (fills.length === 0) return null;
    const first = fills[0]!.fillColor;
    return fills.every((s) => s.fillColor === first) ? first : null;
  });

  const selectedTextColor = computed<string | null>(() => {
    const texts = selectedStrokes.value
      .filter((s) => s.type === 'text');
    if (texts.length === 0) return null;
    const first = texts[0]!.textColor ?? foregroundColor.value;
    return texts.every((s) => (s.textColor ?? foregroundColor.value) === first) ? first : null;
  });

  const selectedStroke = computed(() => {
    const arr = selectedStrokes.value;
    return arr.length === 1 ? arr[0] : null;
  });

  const selectedStrokeId = computed(() => {
    return selectedStroke.value?.id ?? null;
  });

  function isSelected(id: string): boolean {
    return selectedStrokeIds.value.has(id);
  }

  function selectStroke(id: string | null) {
    selectedStrokeIds.value = id ? new Set([id]) : new Set();
  }

  function selectStrokes(ids: string[]) {
    selectedStrokeIds.value = new Set(ids);
  }

  function clearSelection() {
    selectedStrokeIds.value = new Set();
  }

  function addStroke(stroke: Stroke) {
    pushUndo();
    strokes.value = [...strokes.value, stroke];
    dataVersion.value++;
  }

  function replaceStrokes(changes: Map<string, Stroke>) {
    if (!changes.size) return;
    pushUndo();
    strokes.value = strokes.value.map(s => changes.get(s.id) ?? s);
    dataVersion.value++;
  }

  function updateStroke(id: string, changes: Partial<Stroke>) {
    const current = strokes.value.find(s => s.id === id);
    if (!current || Object.entries(changes).every(([key, value]) => current[key as keyof Stroke] === value)) return;
    replaceStrokes(new Map([[id, { ...current, ...changes }]]));
  }

  function deleteSelectedStrokes() {
    const idSet = selectedStrokeIds.value;
    if (idSet.size === 0) return;
    pushUndo();
    strokes.value = strokes.value.filter((s) => !idSet.has(s.id));
    selectedStrokeIds.value = new Set();
    dataVersion.value++;
  }

  const canUndo = computed(() => undoStack.value.length > 0);
  const canRedo = computed(() => redoStack.value.length > 0);

  // 剪贴板（画布内部复制粘贴）
  const clipboard = shallowRef<Stroke[]>([]);

  function cutSelectedStrokes() {
    if (selectedStrokeIds.value.size === 0) return;
    clipboard.value = selectedStrokes.value.map(cloneStroke);
    deleteSelectedStrokes();
  }

  function copySelectedStrokes() {
    if (selectedStrokeIds.value.size === 0) return;
    clipboard.value = selectedStrokes.value.map(cloneStroke);
  }

  function pasteStrokes() {
    if (clipboard.value.length === 0) return;
    pushUndo();
    clearSelection();
    const pasted: Stroke[] = [];
    for (const s of clipboard.value) {
      const newStroke: Stroke = {
        ...s,
        id: createStrokeId(),
        x: s.x + 20,
        y: s.y + 20,
        points: s.points.map((p) => ({ x: p.x + 20, y: p.y + 20 })),
      };
      pasted.push(newStroke);
    }
    strokes.value = [...strokes.value, ...pasted];
    selectStrokes(pasted.map(s => s.id));
    dataVersion.value++;
  }

  function snapshot(): PainterData {
    return { strokes: strokes.value, canvasWidth: canvasWidth.value, canvasHeight: canvasHeight.value, canvasBackgroundColor: canvasBackgroundColor.value };
  }

  function restore(data: PainterData) {
    strokes.value = data.strokes;
    canvasWidth.value = data.canvasWidth ?? DEFAULT_CANVAS_WIDTH;
    canvasHeight.value = data.canvasHeight ?? DEFAULT_CANVAS_HEIGHT;
    canvasBackgroundColor.value = data.canvasBackgroundColor ?? 'transparent';
  }

  function pushUndo() {
    undoStack.value = [...undoStack.value.slice(1 - HISTORY_LIMIT), snapshot()];
    redoStack.value = [];
  }

  function stepHistory(from: typeof undoStack, to: typeof undoStack) {
    const last = from.value.at(-1);
    if (!last) return;
    to.value = [...to.value, snapshot()];
    from.value = from.value.slice(0, -1);
    restore(last);
    clearSelection();
    dataVersion.value++;
  }

  function undo() { stepHistory(undoStack, redoStack); }
  function redo() { stepHistory(redoStack, undoStack); }

  function moveLayer(direction: 1 | -1) {
    const items = strokes.value.slice();
    let changed = false;
    for (let i = direction === 1 ? items.length - 2 : 1; i >= 0 && i < items.length; i -= direction) {
      const current = items[i]!;
      const adjacent = items[i + direction]!;
      if (isSelected(current.id) && !isSelected(adjacent.id)) {
        items[i] = adjacent;
        items[i + direction] = current;
        changed = true;
      }
    }
    if (changed) {
      pushUndo();
      strokes.value = items;
      dataVersion.value++;
    }
  }

  function syncFromParent(data: PainterData) {
    documentVersion.value++;
    restore({ ...data, strokes: (toRaw(data.strokes) ?? []).map(s => cloneStroke(toRaw(s))) });
    undoStack.value = [];
    redoStack.value = [];
    clearSelection();
    hoveredTextId.value = null;
    editingTextId.value = null;
    hideColorPalette();
  }

  const textSizes = shallowReactive(new Map<string, Pick<Bounds, 'width' | 'height'>>());

  function getStrokeDisplayBounds(stroke: Stroke): Bounds {
    if (stroke.type === 'text') return { ...strokeBounds(stroke), ...textSizes.get(stroke.id) };
    return strokeBounds(stroke);
  }

  function hitAt(point: Point) {
    const list = strokes.value;
    for (let i = list.length - 1; i >= 0; i--) {
      const stroke = list[i]!;
      if (hitTestStroke(point, stroke, zoomLevel.value, getStrokeDisplayBounds(stroke))) return stroke;
    }
  }

  function setColorSlot(slot: 'foreground' | 'background' | 'textColor') {
    activeColorSlot.value = slot;
  }

  function setColor(color: string) {
    if (selectedStrokeIds.value.size > 0) {
      const changes = new Map<string, Stroke>();
      for (const stroke of selectedStrokes.value) {
        const slot = activeColorSlot.value;
        const field = slot === 'foreground' ? 'strokeColor' : slot === 'background' ? 'fillColor' : 'textColor';
        if (slot !== 'background' && color === 'transparent') continue;
        if ((slot === 'textColor') !== (stroke.type === 'text')) continue;
        if (slot === 'background' && (stroke.type === 'line' || stroke.type === 'pencil')) continue;
        if (stroke[field] !== color) changes.set(stroke.id, { ...stroke, [field]: color });
      }
      replaceStrokes(changes);
    } else {
      if (activeColorSlot.value === 'foreground') {
        if (color === 'transparent') return;
        foregroundColor.value = color;
      } else if (activeColorSlot.value === 'textColor') {
        if (color === 'transparent') return;
        textColor.value = color;
      } else {
        backgroundColor.value = color;
      }
    }
  }

  function createStrokeId(): string {
    return generateUuid();
  }

  function buildStroke(
    type: Stroke['type'],
    x: number,
    y: number,
    width: number,
    height: number,
    points: Stroke['points'],
  ): Stroke {
    return {
      id: createStrokeId(),
      type,
      x: Math.round(x),
      y: Math.round(y),
      width: Math.round(width),
      height: Math.round(height),
      points: points.map((p) => ({ x: Math.round(p.x), y: Math.round(p.y) })),
      strokeColor: foregroundColor.value,
      fillColor: type === 'pencil' || type === 'line' ? 'none' : backgroundColor.value,
      strokeWidth: strokeWidth.value,
      ...(type === 'text'
        ? {
            text: '',
            fontSize: DEFAULT_FONT_SIZE,
            textAlign: 'left' as const,
            textColor: foregroundColor.value,
            textAutoWidth: true,
            fillColor: 'transparent',
            strokeColor: 'transparent',
            width: 0,
            height: 0,
          }
        : {}),
    };
  }

  onScopeDispose(() => { if (zoomIndicatorTimer) clearTimeout(zoomIndicatorTimer); });

  return reactive({
    strokes,
    selectedStrokeIds,
    selectedStrokeId,
    selectedStroke,
    selectedStrokes,
    selectedStrokeColor,
    selectedFillColor,
    selectedTextColor,
    foregroundColor,
    backgroundColor,
    activeColorSlot,
    showColorPalette,
    isSelecting,
    selectionBox,
    toggleColorPalette,
    hideColorPalette,
    addStroke,
    updateStroke,
    selectStroke,
    selectStrokes,
    clearSelection,
    isSelected,
    deleteSelectedStrokes,
    setColorSlot,
    setColor,
    buildStroke,
    strokeWidth,
    setStrokeWidth,
    canvasBackgroundColor,
    canUndo,
    canRedo,
    snapshot,
    replaceStrokes,
    undo,
    redo,
    moveSelectedUp: () => moveLayer(1),
    moveSelectedDown: () => moveLayer(-1),
    syncFromParent,
    getStrokeDisplayBounds,
    hitAt,
    textSizes,
    clipboard,
    cutSelectedStrokes,
    copySelectedStrokes,
    pasteStrokes,
    canvasWidth,
    canvasHeight,
    panX,
    panY,
    zoomLevel,
    showZoomIndicator,
    viewBox,
    canvasTransform,
    setPan,
    setCanvasSettings,
    zoomAt,
    continuousZoomAt,
    getZoomPercent,
    dataVersion,
    theme,
    textColor,
    editingTextId,
    hoveredTextId,
    documentVersion,
  });
}

export type CanvasStore = ReturnType<typeof createCanvasStore>;

export function provideCanvasStore() {
  const canvas = createCanvasStore();
  provide(canvasKey, canvas);
  return canvas;
}

export function useCanvasStore() {
  return inject<CanvasStore>(canvasKey)!;
}
