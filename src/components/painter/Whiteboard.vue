<script setup lang="ts">
import { ref, toRef, onMounted, onUnmounted, computed } from 'vue';
import { useCanvasStore } from './stores/canvas';
import { useToolsStore } from './stores/tools';
import { useDrawing } from './composables/useDrawing';
import { useI18n, useRootEl } from './composables/useI18n';
import StrokeRenderer from './StrokeRenderer.vue';
import SelectionOverlay from './SelectionOverlay.vue';
import TextStroke from './TextStroke.vue';
import { DEFAULT_FONT_SIZE } from './types';

const props = defineProps<{ editable: boolean }>();
const editable = toRef(props, 'editable');
const canvasStore = useCanvasStore();
const toolsStore = useToolsStore();
const { t } = useI18n();
const root = useRootEl();
const wrapperRef = ref<HTMLElement | null>(null);
const drawing = useDrawing(wrapperRef, editable);
const { previewStroke, displayed, resized, resizeCursor, startResize } = drawing;
defineExpose({ commitText: drawing.commitText });

const cursorStyle = computed(() => {
  if (!editable.value || toolsStore.activeTool === 'pan') return 'grab';
  if (resizeCursor.value) return resizeCursor.value;
  if (toolsStore.activeTool === 'zoom') return 'zoom-in';
  if (toolsStore.activeTool === 'text') return canvasStore.hoveredTextId ? 'pointer' : 'text';
  return toolsStore.activeTool === 'select' ? 'default' : 'crosshair';
});
const isZoomActive = computed(() => !editable.value || toolsStore.activeTool === 'zoom');
const hoveredTextBounds = computed(() => {
  const s = canvasStore.hoveredTextId && canvasStore.strokes.find(st => st.id === canvasStore.hoveredTextId);
  return s ? canvasStore.getStrokeDisplayBounds(s) : null;
});
const singleSelectedText = computed(() => canvasStore.selectedStroke?.type === 'text' ? canvasStore.selectedStroke : null);

function zoomAtCenter(factor: number) {
  const el = wrapperRef.value?.parentElement;
  if (el) canvasStore.zoomAt(el.clientWidth / 2, el.clientHeight / 2, factor);
}
function wheel(e: WheelEvent) {
  if (!(e.ctrlKey || e.metaKey) || !e.deltaY) return;
  e.preventDefault();
  const rect = (e.currentTarget as Element).getBoundingClientRect();
  canvasStore.zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.25 : 0.8);
}
function resetView(fit: boolean) {
  const el = wrapperRef.value?.parentElement;
  if (!el) return;
  const scale = fit ? Math.min(el.clientWidth / canvasStore.canvasWidth, el.clientHeight / canvasStore.canvasHeight) : 1;
  canvasStore.continuousZoomAt(0, 0, scale);
  canvasStore.setPan((el.clientWidth - canvasStore.canvasWidth * canvasStore.zoomLevel) / 2,
    (el.clientHeight - canvasStore.canvasHeight * canvasStore.zoomLevel) / 2);
}

function handleKeydown(e: KeyboardEvent) {
  const target = e.target;
  if (!editable.value || e.defaultPrevented || e.isComposing || !(target instanceof Element) ||
      target.closest('.wb-root') !== root?.value || target.closest('input,textarea,select') || (target instanceof HTMLElement && target.isContentEditable)) return;
  const key = e.key.toLowerCase();
  const ctrl = e.ctrlKey || e.metaKey;
  const selected = canvasStore.selectedStrokeIds.size > 0;
  if (key === 'escape') { drawing.release(); canvasStore.clearSelection(); }
  else if ((key === 'backspace' || key === 'delete') && selected) canvasStore.deleteSelectedStrokes();
  else if (ctrl && key === 'z' && !e.shiftKey && canvasStore.canUndo) { drawing.release(); canvasStore.undo(); }
  else if (ctrl && (key === 'y' || (key === 'z' && e.shiftKey)) && canvasStore.canRedo) { drawing.release(); canvasStore.redo(); }
  else if (ctrl && key === 'x' && selected) canvasStore.cutSelectedStrokes();
  else if (ctrl && key === 'c' && selected) canvasStore.copySelectedStrokes();
  else if (ctrl && key === 'v' && canvasStore.clipboard.length) canvasStore.pasteStrokes();
  else return;
  e.preventDefault();
  e.stopPropagation();
}

function endTextEdit(save: boolean) {
  if (save) drawing.commitText();
  else drawing.cancelText();
  if (toolsStore.activeTool === 'text') toolsStore.setTool('select');
}

function changeFontSize(delta: number) {
  const s = singleSelectedText.value;
  if (!s) return;
  const fontSize = Math.max(8, Math.min(200, (s.fontSize ?? DEFAULT_FONT_SIZE) + delta));
  if (fontSize === s.fontSize) return;
  const el = wrapperRef.value?.querySelector<HTMLElement>(`[data-text-id="${CSS.escape(s.id)}"]`);
  if (!el) return;
  el.style.fontSize = el.style.minWidth = el.style.minHeight = fontSize + 'px';
  canvasStore.updateStroke(s.id, { fontSize, width: s.textAutoWidth ? el.offsetWidth : s.width, height: el.offsetHeight });
}
function setTextAlign(align: 'left' | 'center' | 'right') {
  const s = singleSelectedText.value;
  if (s && (s.textAlign ?? 'left') !== align) canvasStore.updateStroke(s.id, { textAlign: align });
}

let textObserver: ResizeObserver | undefined;
function observeText(el: HTMLElement) {
  textObserver ??= new ResizeObserver(entries => {
    for (const { target } of entries) {
      const node = target as HTMLElement;
      if (node.isConnected) canvasStore.textSizes.set(node.dataset.textId!, { width: node.offsetWidth, height: node.offsetHeight });
    }
  });
  textObserver.observe(el);
}
function unobserveText(el: HTMLElement) { textObserver?.unobserve(el); }
let viewportObserver: ResizeObserver | undefined;

onMounted(() => {
  root?.value?.addEventListener('keydown', handleKeydown);
  window.addEventListener('blur', drawing.release);
  const el = wrapperRef.value!.parentElement!;
  let width = el.clientWidth, height = el.clientHeight;
  canvasStore.setPan((width - canvasStore.canvasWidth) / 2, (height - canvasStore.canvasHeight) / 2);
  viewportObserver = new ResizeObserver(() => {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    canvasStore.setPan(canvasStore.panX + (w-width)/2, canvasStore.panY + (h-height)/2);
    width = w; height = h;
  });
  viewportObserver.observe(el);
});
onUnmounted(() => {
  root?.value?.removeEventListener('keydown', handleKeydown);
  window.removeEventListener('blur', drawing.release);
  viewportObserver?.disconnect();
  textObserver?.disconnect();
});
</script>

<template>
  <div
    class="whiteboard"
    tabindex="0"
    :aria-label="t('board.label')"
    @contextmenu.prevent
    @pointerdown="drawing.down"
    @pointermove="drawing.move"
    @pointerup="drawing.up"
    @pointercancel="drawing.cancelPointer"
    @lostpointercapture="drawing.cancelPointer"
    @pointerleave="canvasStore.hoveredTextId = null"
    @dblclick="drawing.doubleClick"
    @wheel="wheel"
  >
    <div
      ref="wrapperRef"
      class="canvas-wrapper"
      :style="{
        width: canvasStore.canvasWidth + 'px',
        height: canvasStore.canvasHeight + 'px',
        transform: canvasStore.canvasTransform,
        transformOrigin: '0 0',
      }"
    >
      <svg
        class="canvas"
        :viewBox="canvasStore.viewBox"
        width="100%"
        height="100%"
        :style="{ cursor: cursorStyle }"
        :class="{ checker: canvasStore.canvasBackgroundColor === 'transparent' }"
      >
        <!-- 画布背景区域 -->
        <rect
          x="0"
          y="0"
          :width="canvasStore.canvasWidth"
          :height="canvasStore.canvasHeight"
          :fill="canvasStore.canvasBackgroundColor"
        />

        <!-- 画布边框（浅色实线） -->
        <rect
          x="0"
          y="0"
          :width="canvasStore.canvasWidth"
          :height="canvasStore.canvasHeight"
          fill="none"
          :stroke="canvasStore.theme === 'dark' ? '#4a4a5a' : '#c0c0c0'"
          stroke-width="2"
        />

        <g class="strokes-layer">
          <template
            v-for="stroke in displayed"
            :key="stroke.id"
          >
            <!-- Text strokes rendered as foreignObject -->
            <TextStroke
              v-if="stroke.type === 'text'"
              :stroke="stroke" :editing="editable && canvasStore.editingTextId === stroke.id"
              :transform="drawing.moveTransform(stroke.id)"
              :observe="observeText" :unobserve="unobserveText"
              @commit="drawing.commitText" @finish="endTextEdit(true)" @cancel="endTextEdit(false)"
            />
            <StrokeRenderer
              v-else
              :transform="drawing.moveTransform(stroke.id)"
              :stroke="stroke"
              :is-selected="canvasStore.isSelected(stroke.id)"
            />
          </template>
        </g>

        <StrokeRenderer
          v-if="previewStroke"
          :stroke="previewStroke"
          :is-selected="false"
        />

        <SelectionOverlay
          v-for="s in canvasStore.selectedStrokes"
          :key="'sel-' + s.id"
          :stroke="resized?.id === s.id ? resized : s"
          :transform="drawing.moveTransform(s.id)"
          :start-resize="startResize"
        />

        <rect
          v-if="canvasStore.isSelecting && canvasStore.selectionBox"
          :x="canvasStore.selectionBox.x"
          :y="canvasStore.selectionBox.y"
          :width="canvasStore.selectionBox.width"
          :height="canvasStore.selectionBox.height"
          fill="rgba(99, 102, 241, 0.08)"
          stroke="#6366f1"
          stroke-width="1"
          stroke-dasharray="6 4"
        />

        <!-- Text tool hover outline -->
        <rect
          v-if="hoveredTextBounds"
          :x="hoveredTextBounds.x - 4"
          :y="hoveredTextBounds.y - 4"
          :width="hoveredTextBounds.width + 8"
          :height="hoveredTextBounds.height + 8"
          fill="none"
          stroke="#6366f1"
          stroke-width="1"
          stroke-dasharray="4 3"
          pointer-events="none"
        />
      </svg>
    </div>

    <!-- 画布右上角工具栏 -->
    <div
      v-if="editable"
      class="canvas-toolbar"
      @pointerdown.stop
      @pointerup.stop
      @click.stop
    >
      <button
        type="button"
        class="canvas-tb-btn"
        :disabled="!canvasStore.canUndo"
        :title="t('toolbar.undo')"
        @click="canvasStore.undo()"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M3 10h10a5 5 0 0 1 0 10H9" />
          <polyline points="7 6 3 10 7 14" />
        </svg>
      </button>
      <button
        type="button"
        class="canvas-tb-btn"
        :disabled="!canvasStore.canRedo"
        :title="t('toolbar.redo')"
        @click="canvasStore.redo()"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M21 10H11a5 5 0 0 0 0 10h4" />
          <polyline points="17 6 21 10 17 14" />
        </svg>
      </button>
      <button
        v-if="canvasStore.selectedStrokeIds.size > 0"
        type="button"
        class="canvas-tb-btn"
        :title="t('toolbar.bringToFront')"
        @click="canvasStore.moveSelectedUp()"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m18 15-6-6-6 6" />
        </svg>
      </button>
      <button
        v-if="canvasStore.selectedStrokeIds.size > 0"
        type="button"
        class="canvas-tb-btn"
        :title="t('toolbar.sendToBack')"
        @click="canvasStore.moveSelectedDown()"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <button
        v-if="canvasStore.selectedStrokeIds.size > 0"
        type="button"
        class="canvas-tb-btn canvas-tb-btn--danger"
        :title="t('toolbar.delete')"
        @click="canvasStore.deleteSelectedStrokes()"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <polyline points="3 6 5 6 21 6" />
          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
          <path d="M10 11v6" />
          <path d="M14 11v6" />
          <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
        </svg>
      </button>
    </div>

    <!-- 缩放控制器：选择放大镜工具时常驻显示，否则临时显示 -->
    <div
      v-if="isZoomActive || canvasStore.showZoomIndicator"
      class="zoom-control"
      @pointerdown.stop
    >
      <button
        v-if="isZoomActive"
        type="button"
        class="zoom-btn"
        :title="t('zoom.zoomOut')"
        @click="zoomAtCenter(0.8)"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <line
            x1="5"
            y1="12"
            x2="19"
            y2="12"
          />
        </svg>
      </button>
      <button type="button" class="zoom-btn zoom-percent" :title="t('zoom.reset')" @click="resetView(false)">
        {{ canvasStore.getZoomPercent() }}%
      </button>
      <button v-if="isZoomActive" type="button" class="zoom-btn" :title="t('zoom.fit')" @click="resetView(true)">
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M9 4H4v5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5" />
        </svg>
      </button>
      <button
        v-if="isZoomActive"
        type="button"
        class="zoom-btn"
        :title="t('zoom.zoomIn')"
        @click="zoomAtCenter(1.25)"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <line
            x1="12"
            y1="5"
            x2="12"
            y2="19"
          />
          <line
            x1="5"
            y1="12"
            x2="19"
            y2="12"
          />
        </svg>
      </button>
    </div>

    <!-- 文本格式化控制器：单选文本框时显示 -->
    <div
      v-if="editable && singleSelectedText"
      class="text-format-control"
      @pointerdown.stop
    >
      <button
        type="button"
        class="font-size-btn"
        :aria-label="t('font.smaller')"
        @click="changeFontSize(-1)"
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <line
            x1="5"
            y1="12"
            x2="19"
            y2="12"
          />
        </svg>
      </button>
      <span class="font-size-value">{{ singleSelectedText.fontSize ?? DEFAULT_FONT_SIZE }}</span>
      <button
        type="button"
        class="font-size-btn"
        :aria-label="t('font.larger')"
        @click="changeFontSize(1)"
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <line
            x1="12"
            y1="5"
            x2="12"
            y2="19"
          />
          <line
            x1="5"
            y1="12"
            x2="19"
            y2="12"
          />
        </svg>
      </button>
      <div class="text-align-separator" />
      <button
        type="button"
        :class="['text-align-btn', { active: singleSelectedText.textAlign === 'left' || !singleSelectedText.textAlign }]"
        :title="t('textAlign.left')"
        @click="setTextAlign('left')"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <line
            x1="3"
            y1="6"
            x2="21"
            y2="6"
          />
          <line
            x1="3"
            y1="10"
            x2="17"
            y2="10"
          />
          <line
            x1="3"
            y1="14"
            x2="21"
            y2="14"
          />
          <line
            x1="3"
            y1="18"
            x2="15"
            y2="18"
          />
        </svg>
      </button>
      <button
        type="button"
        :class="['text-align-btn', { active: singleSelectedText.textAlign === 'center' }]"
        :title="t('textAlign.center')"
        @click="setTextAlign('center')"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <line
            x1="3"
            y1="6"
            x2="21"
            y2="6"
          />
          <line
            x1="5"
            y1="10"
            x2="19"
            y2="10"
          />
          <line
            x1="3"
            y1="14"
            x2="21"
            y2="14"
          />
          <line
            x1="7"
            y1="18"
            x2="17"
            y2="18"
          />
        </svg>
      </button>
      <button
        type="button"
        :class="['text-align-btn', { active: singleSelectedText.textAlign === 'right' }]"
        :title="t('textAlign.right')"
        @click="setTextAlign('right')"
      >
        <svg
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <line
            x1="3"
            y1="6"
            x2="21"
            y2="6"
          />
          <line
            x1="7"
            y1="10"
            x2="21"
            y2="10"
          />
          <line
            x1="3"
            y1="14"
            x2="21"
            y2="14"
          />
          <line
            x1="9"
            y1="18"
            x2="21"
            y2="18"
          />
        </svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.checker { background: repeating-conic-gradient(var(--wb-grid-a) 0 25%, var(--wb-grid-b) 0 50%) 0 0 / 16px 16px; }
.whiteboard {
  touch-action: none;
  flex: 1;
  overflow: hidden;
  background: var(--wb-canvas-surround);
  position: relative;
}

.canvas-wrapper {
  position: absolute;
  /* pan 后默认居中 */
  margin: auto;
  will-change: transform;
}

.canvas {
  display: block;
}

.canvas-toolbar {
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 50;
}

.canvas-tb-btn {
  width: 28px;
  height: 28px;
  border: 1px solid var(--wb-border);
  border-radius: 4px;
  background: var(--wb-surface);
  color: var(--wb-text);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  transition: all var(--wb-transition);
  opacity: 0.85;
}

.canvas-tb-btn:hover:not(:disabled) {
  background: var(--wb-surface-hover);
  opacity: 1;
}

.canvas-tb-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.canvas-tb-btn--danger:hover:not(:disabled) {
  color: #ef4444;
  border-color: #ef4444;
}

.tb-separator {
  height: 1px;
  background: var(--wb-border);
  margin: 2px 4px;
}

.zoom-control {
  position: absolute;
  bottom: 16px;
  right: 16px;
  display: flex;
  align-items: center;
  gap: 4px;
  background: rgba(0, 0, 0, 0.7);
  color: #fff;
  padding: 4px 6px;
  border-radius: 6px;
  font-size: 13px;
  font-family: system-ui, sans-serif;
  z-index: 100;
}

.zoom-btn {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  transition: background 0.15s ease;
  flex-shrink: 0;
}

.zoom-btn:hover {
  background: rgba(255, 255, 255, 0.3);
}

.zoom-percent {
  width: auto;
  min-width: 48px;
  padding: 0 4px;
  font: inherit;
  font-variant-numeric: tabular-nums;
  user-select: none;
}

/* Text formatting controls */
.text-format-control {
  position: absolute;
  bottom: 16px;
  right: 16px;
  display: flex;
  align-items: center;
  gap: 2px;
  background: rgba(0, 0, 0, 0.7);
  color: #fff;
  padding: 4px 6px;
  border-radius: 6px;
  font-size: 13px;
  font-family: system-ui, sans-serif;
  z-index: 100;
}

.font-size-btn {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  transition: background 0.15s ease;
  flex-shrink: 0;
}

.font-size-btn:hover {
  background: rgba(255, 255, 255, 0.3);
}

.font-size-value {
  min-width: 28px;
  text-align: center;
  user-select: none;
  font-size: 12px;
}

.text-align-separator {
  width: 1px;
  height: 16px;
  background: rgba(255, 255, 255, 0.3);
  margin: 0 4px;
}

.text-align-btn {
  width: 28px;
  height: 24px;
  border: none;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  transition: background 0.15s ease;
  flex-shrink: 0;
}

.text-align-btn:hover {
  background: rgba(255, 255, 255, 0.3);
}

.text-align-btn.active {
  background: rgba(99, 102, 241, 0.6);
}
</style>
