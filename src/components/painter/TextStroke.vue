<script setup lang="ts">
import { ref, watch, onScopeDispose } from 'vue';
import type { Stroke } from './types';
import { useCanvasStore } from './stores/canvas';

const props = defineProps<{ stroke: Stroke; editing: boolean; observe: (el: HTMLElement) => void; unobserve: (el: HTMLElement) => void }>();
const emit = defineEmits<{ commit: []; finish: []; cancel: [] }>();
const el = ref<HTMLDivElement | null>(null);
const canvas = useCanvasStore();

watch(el, (node, old) => {
  if (old) props.unobserve(old);
  if (!node) return;
  props.observe(node);
  if (props.editing) {
    node.focus({ preventScroll: true });
    const range = document.createRange();
    range.selectNodeContents(node);
    range.collapse(false);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }
}, { flush: 'post' });
onScopeDispose(() => {
  if (el.value) props.unobserve(el.value);
  canvas.textSizes.delete(props.stroke.id);
});
function keydown(e: KeyboardEvent) {
  if (e.isComposing || e.keyCode === 229 || !props.editing) return;
  if (e.key !== 'Escape' && (e.key !== 'Enter' || e.shiftKey)) return;
  e.preventDefault();
  e.stopPropagation();
  const board = el.value?.closest<HTMLElement>('.whiteboard');
  if (e.key === 'Escape') emit('cancel');
  else emit('finish');
  board?.focus({ preventScroll: true });
}
</script>

<template>
  <foreignObject
    :x="stroke.x" :y="stroke.y" :width="Math.max(1, stroke.width)"
    :height="Math.max(stroke.fontSize ?? 16, stroke.height)" overflow="visible" pointer-events="none"
  >
    <div
      :key="editing ? 'editing' : 'display'"
      ref="el"
      xmlns="http://www.w3.org/1999/xhtml"
      :data-text-id="stroke.id"
      :contenteditable="editing ? 'plaintext-only' : 'false'"
      :class="{ editing }"
      :style="{
        fontSize: (stroke.fontSize ?? 16) + 'px', color: stroke.textColor ?? stroke.strokeColor,
        textAlign: stroke.textAlign, whiteSpace: stroke.textAutoWidth ? 'pre' : 'pre-wrap',
        width: stroke.textAutoWidth ? 'max-content' : '100%',
        minWidth: (stroke.fontSize ?? 16) + 'px', minHeight: (stroke.fontSize ?? 16) + 'px',
      }"
      @keydown="keydown"
      @focusout="editing && emit('commit')"
    >
      {{ stroke.text || '' }}
    </div>
  </foreignObject>
</template>

<style scoped>
div { box-sizing: border-box; padding: 2px 4px; overflow-wrap: anywhere; user-select: none; }
.editing { pointer-events: auto; user-select: text; cursor: text; outline: 2px solid var(--wb-accent); background: var(--wb-surface); }
</style>
