<script setup lang="ts">
import { computed, ref, watch, toRaw, nextTick } from 'vue';
import type { Locale } from './utils/i18n';
import { provideLocale, provideRootEl } from './composables/useI18n';
import { provideCanvasStore, cloneStroke } from './stores/canvas';
import { provideToolsStore } from './stores/tools';
import type { PainterData } from './types/index.js';
import { DEFAULT_CANVAS_WIDTH, DEFAULT_CANVAS_HEIGHT } from './types/index.js';
import Toolbar from './Toolbar.vue';
import Whiteboard from './Whiteboard.vue';
import ColorPalette from './ColorPalette.vue';


const props = withDefaults(defineProps<{
  theme?: 'light' | 'dark';
  locale?: string;
  documentKey?: string | number;
  modelValue?: PainterData;
  editable?: boolean;
  width?: string | number;
  height?: string | number;
}>(), {
  documentKey: undefined,
  theme: 'light',
  locale: 'zh-CN',
  editable: true,
  modelValue: () => ({
    strokes: [],
    canvasWidth: DEFAULT_CANVAS_WIDTH,
    canvasHeight: DEFAULT_CANVAS_HEIGHT,
  }),
  width: '100%',
  height: '100%',
});

const emit = defineEmits<{
  'update:modelValue': [data: PainterData];
}>();

const resolvedLocale = computed<Locale>(() =>
  props.locale === 'en-US' ? 'en-US' : 'zh-CN',
);

const rootStyle = computed(() => {
  const toVal = (v: string | number) => typeof v === 'number' ? `${v}px` : v;
  return {
    width: toVal(props.width!),
    height: toVal(props.height!),
  };
});

provideLocale(resolvedLocale);

const rootEl = ref<HTMLElement | null>(null);
provideRootEl(rootEl);

const canvasStore = provideCanvasStore();
provideToolsStore(canvasStore);
const board = ref<InstanceType<typeof Whiteboard> | null>(null);

watch(
  () => props.theme,
  (newTheme, oldTheme) => {
    canvasStore.theme = newTheme || 'light';

    if (newTheme === 'dark' && canvasStore.foregroundColor === '#000000') {
      canvasStore.foregroundColor = '#ffffff';
    } else if (newTheme === 'light' && oldTheme === 'dark' && canvasStore.foregroundColor === '#ffffff') {
      canvasStore.foregroundColor = '#000000';
    }
  },
  { immediate: true },
);

const themeClass = computed(() => {
  return `wb-theme-${props.theme}`;
});

let lastOutput: PainterData | undefined;
let awaitingEcho = false;
// Subscribe to the public model fields directly. Vue's generic deep traversal also
// enumerates the keys of every Point on every acknowledgement of a local edit.
function observeModel() {
  const model = props.modelValue;
  void model.canvasWidth;
  void model.canvasHeight;
  void model.canvasBackgroundColor;
  for (const stroke of model.strokes ?? []) {
    for (const key of Object.keys(stroke) as (keyof typeof stroke)[]) void stroke[key];
    for (const point of stroke.points) { void point.x; void point.y; }
  }
  return { key: props.documentKey, model: toRaw(model) };
}

function matchesCanvas(model: PainterData) {
  const current = canvasStore.snapshot();
  if (model.canvasWidth !== current.canvasWidth || model.canvasHeight !== current.canvasHeight ||
      (model.canvasBackgroundColor ?? 'transparent') !== current.canvasBackgroundColor ||
      model.strokes?.length !== current.strokes.length) return false;
  return current.strokes.every((stroke, index) => {
    const other = toRaw(model.strokes[index]!);
    if (Object.keys(other).length !== Object.keys(stroke).length) return false;
    for (const key of Object.keys(stroke) as (keyof typeof stroke)[]) {
      if (key !== 'points' && stroke[key] !== other[key]) return false;
    }
    return stroke.points.length === other.points.length &&
      stroke.points.every((p, i) => p.x === other.points[i]!.x && p.y === other.points[i]!.y);
  });
}

watch(observeModel, ({ key, model }, previous) => {
  if (previous && key === previous.key && (model === lastOutput || awaitingEcho) && matchesCanvas(model)) return;
  lastOutput = undefined;
  awaitingEcho = false;
  canvasStore.syncFromParent(model);
}, { immediate: true });

function emitUpdate() {
  const model = canvasStore.snapshot();
  lastOutput = { ...model, strokes: model.strokes.map(cloneStroke) };
  awaitingEcho = true;
  const sent = lastOutput;
  emit('update:modelValue', sent);
  nextTick(() => { if (lastOutput === sent) awaitingEcho = false; });
}

watch(() => canvasStore.dataVersion, emitUpdate, { flush: 'sync' });
defineExpose({ commitText: () => board.value?.commitText() });
</script>

<template>
  <div
    ref="rootEl"
    contenteditable="false"
    :class="['wb-root', themeClass]"
    :style="rootStyle"
  >
    <Toolbar v-if="editable" />
    <Whiteboard ref="board" :editable="editable" />
    <ColorPalette v-if="editable" />
  </div>
</template>

<style src="./style.css"></style>

<style scoped>
.wb-root {
  width: 100%;
  height: 100%;
  display: flex;
  position: relative;
  overflow: hidden;
}
</style>
