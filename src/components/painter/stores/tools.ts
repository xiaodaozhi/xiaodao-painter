import { ref, reactive, provide, inject } from 'vue';
import type { ToolType } from '../types';
import type { CanvasStore } from './canvas';

const toolsKey = Symbol('painter-tools');

export function provideToolsStore(canvas: CanvasStore) {
  const activeTool = ref<ToolType>('select');
  function setTool(tool: ToolType) {
    if (activeTool.value === 'select' && tool !== 'select') canvas.clearSelection();
    activeTool.value = tool;
  }
  const tools = reactive({ activeTool, setTool });
  provide(toolsKey, tools);
  return tools;
}

export function useToolsStore() {
  return inject<ReturnType<typeof provideToolsStore>>(toolsKey)!;
}
