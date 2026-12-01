<script setup lang="ts">
import { ref, watch, onMounted } from 'vue';
import PainterApp from './components/painter/Painter.vue';
import type { PainterData } from './components/painter/types';
import { DEFAULT_CANVAS_WIDTH, DEFAULT_CANVAS_HEIGHT } from './components/painter/types';

const editable = ref(true);
const data = ref<PainterData>({
  strokes: [],
  canvasWidth: DEFAULT_CANVAS_WIDTH,
  canvasHeight: DEFAULT_CANVAS_HEIGHT,
});

watch(data, (newVal) => {
  console.log(newVal);
});

onMounted(() => {
  document.title = '小刀画板工具 | Xiaodao Painter';
});
</script>

<template>
  <main class="demo">
    <div class="mode-switch" role="group" aria-label="画板模式">
      <button type="button" :aria-pressed="!editable" @click="editable = false">
        浏览
      </button>
      <button type="button" :aria-pressed="editable" @click="editable = true">
        编辑
      </button>
    </div>
    <PainterApp v-model="data" :editable="editable" theme="light" locale="zh-CN" />
  </main>
</template>

<style scoped>
.demo {
  height: 100%;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
}

.mode-switch {
  display: flex;
  justify-content: flex-end;
  gap: 4px;
  padding: 4px 8px;
  border-bottom: 1px solid var(--wb-border);
}

.mode-switch button {
  padding: 4px 12px;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--wb-text-secondary);
  font: inherit;
  cursor: pointer;
}

.mode-switch button[aria-pressed="true"] {
  background: var(--wb-accent-light);
  color: var(--wb-text);
  font-weight: 600;
}
</style>
