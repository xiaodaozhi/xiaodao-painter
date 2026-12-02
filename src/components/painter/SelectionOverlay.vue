<script setup lang="ts">
import { computed } from 'vue';
import type { Stroke } from './types';
import { useCanvasStore } from './stores/canvas';

const props = defineProps<{
  stroke: Stroke;
  startResize: (strokeId: string, handle: string, cursor: string, event: PointerEvent) => void;
}>();

const canvasStore = useCanvasStore();

const pad = computed(() => 6 / canvasStore.zoomLevel);
const handleSize = computed(() => 10 / canvasStore.zoomLevel);

const box = computed(() => {
  const b = canvasStore.getStrokeDisplayBounds(props.stroke);
  return {
    x: b.x - pad.value,
    y: b.y - pad.value,
    w: b.width + pad.value * 2,
    h: b.height + pad.value * 2,
  };
});

const isLine = computed(() => props.stroke.type === 'line');

const lineHandlePositions = computed(() => {
  const s = props.stroke;
  return [
    { name: 'line-start', cx: s.x, cy: s.y, cursor: 'move' },
    { name: 'line-end', cx: s.x + s.width, cy: s.y + s.height, cursor: 'move' },
  ];
});

const isText = computed(() => props.stroke.type === 'text');

const nonLineHandlePositions = computed(() => {
  const b = box.value;
  const all = [
    { name: 'nw', cx: b.x, cy: b.y, cursor: 'nwse-resize' },
    { name: 'n',  cx: b.x + b.w / 2, cy: b.y, cursor: 'ns-resize' },
    { name: 'ne', cx: b.x + b.w, cy: b.y, cursor: 'nesw-resize' },
    { name: 'e',  cx: b.x + b.w, cy: b.y + b.h / 2, cursor: 'ew-resize' },
    { name: 'se', cx: b.x + b.w, cy: b.y + b.h, cursor: 'nwse-resize' },
    { name: 's',  cx: b.x + b.w / 2, cy: b.y + b.h, cursor: 'ns-resize' },
    { name: 'sw', cx: b.x, cy: b.y + b.h, cursor: 'nesw-resize' },
    { name: 'w',  cx: b.x, cy: b.y + b.h / 2, cursor: 'ew-resize' },
  ];
  if (isText.value) {
    return all.filter((h) => h.name !== 'n' && h.name !== 's');
  }
  return all;
});

function onHandleStart(handle: string, cursor: string, e: PointerEvent) {
  e.preventDefault();
  e.stopPropagation();
  props.startResize(props.stroke.id, handle, cursor, e);
}
</script>

<template>
  <g v-if="stroke">
    <!-- 选择框（虚线） -->
    <rect
      :x="box.x"
      :y="box.y"
      :width="box.w"
      :height="box.h"
      fill="none"
      stroke="#6366f1"
      stroke-width="2" vector-effect="non-scaling-stroke"
      stroke-dasharray="6 4"
      rx="4"
    />

    <!-- 直线：首尾两个手柄 -->
    <rect
      v-for="h in lineHandlePositions"
      v-show="isLine"
      :key="h.name"
      :x="h.cx - handleSize / 2"
      :y="h.cy - handleSize / 2"
      :width="handleSize"
      :height="handleSize"
      fill="white"
      stroke="#6366f1"
      stroke-width="1.5" vector-effect="non-scaling-stroke"
      rx="1"
      :style="{ cursor: h.cursor }"
      @pointerdown.stop.prevent="onHandleStart(h.name, h.cursor, $event)"
    />

    <!-- 其余图形：八个手柄 -->
    <rect
      v-for="h in nonLineHandlePositions"
      v-show="!isLine"
      :key="h.name"
      :x="h.cx - handleSize / 2"
      :y="h.cy - handleSize / 2"
      :width="handleSize"
      :height="handleSize"
      fill="white"
      stroke="#6366f1"
      stroke-width="1.5" vector-effect="non-scaling-stroke"
      rx="1"
      :style="{ cursor: h.cursor }"
      @pointerdown.stop.prevent="onHandleStart(h.name, h.cursor, $event)"
    />
  </g>
</template>
