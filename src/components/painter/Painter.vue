<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Locale } from './utils/i18n';
import { provideLocale, provideRootEl } from './composables/useI18n';
import { useCanvasStore } from './stores/canvas';
import { useToolsStore } from './stores/tools';
import type { PainterData } from './types/index';
import { DEFAULT_CANVAS_WIDTH, DEFAULT_CANVAS_HEIGHT } from './types/index';
import Toolbar from './Toolbar.vue';
import Whiteboard from './Whiteboard.vue';
import ColorPalette from './ColorPalette.vue';
import './style.css';

const props = withDefaults(defineProps<{
  theme?: 'light' | 'dark';
  locale?: string;
  modelValue?: PainterData;
  editable?: boolean;
  width?: string | number;
  height?: string | number;
}>(), {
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

provideLocale(resolvedLocale.value);

const rootEl = ref<HTMLElement | null>(null);
provideRootEl(rootEl);

const canvasStore = useCanvasStore();
const toolsStore = useToolsStore();

// Reset all state on component initialization to ensure a clean slate
canvasStore.reset();
toolsStore.reset();

function cloneStrokes(strokes: PainterData['strokes']): PainterData['strokes'] {
  return strokes.map((stroke) => ({
    ...stroke,
    points: stroke.points.map((point) => ({ ...point })),
  }));
}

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

watch(
  [
    () => props.modelValue.canvasWidth,
    () => props.modelValue.canvasHeight,
    () => props.modelValue.canvasBackgroundColor,
  ],
  ([width, height, background]) => {
    canvasStore.canvasWidth = width ?? DEFAULT_CANVAS_WIDTH;
    canvasStore.canvasHeight = height ?? DEFAULT_CANVAS_HEIGHT;
    canvasStore.canvasBackgroundColor = background ?? 'transparent';
  },
  { immediate: true },
);

// parent -> store (strokes)
watch(
  () => props.modelValue.strokes,
  (val) => canvasStore.syncFromParent(val),
  { immediate: true, deep: true },
);

// store -> parent (emit merged data)
function emitUpdate() {
  emit('update:modelValue', {
    strokes: cloneStrokes(canvasStore.strokes),
    canvasWidth: canvasStore.canvasWidth,
    canvasHeight: canvasStore.canvasHeight,
    canvasBackgroundColor: canvasStore.canvasBackgroundColor,
  });
}

watch(() => canvasStore.dataVersion, emitUpdate);
</script>

<template>
  <div
    ref="rootEl"
    :class="['wb-root', themeClass]"
    :style="rootStyle"
  >
    <Toolbar v-if="editable" />
    <Whiteboard :editable="editable" />
    <ColorPalette v-if="editable" />
  </div>
</template>

<style scoped>
.wb-root {
  width: 100%;
  height: 100%;
  display: flex;
  position: relative;
  overflow: hidden;
}
</style>
