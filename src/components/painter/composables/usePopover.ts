import { nextTick, ref, watch, type Ref } from 'vue';
import { useRootEl } from './useI18n';

export function usePopover(
  panel: Ref<HTMLElement | null>,
  open: Readonly<Ref<boolean>>,
  close: () => void,
  bottomOffset: number,
) {
  const root = useRootEl();
  const position = ref({ left: '0px', top: '0px' });
  watch(open, (visible, _, cleanup) => {
    if (!visible) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    function place() {
      if (!root?.value || !panel.value) return;
      const rect = root.value.getBoundingClientRect();
      const left = Math.max(4, Math.min(rect.left + 60, innerWidth - panel.value.offsetWidth - 4));
      const top = Math.max(
        4,
        Math.min(
          rect.bottom - panel.value.offsetHeight - bottomOffset,
          innerHeight - panel.value.offsetHeight - 4,
        ),
      );
      position.value = { left: left + 'px', top: top + 'px' };
    }
    let observer: ResizeObserver | undefined;
    nextTick(() => {
      if (!open.value || !panel.value || !root?.value) return;
      place();
      panel.value
        .querySelector<HTMLElement>('input:not([type="hidden"]),button')
        ?.focus({ preventScroll: true });
      observer = new ResizeObserver(place);
      observer.observe(root.value);
      observer.observe(panel.value);
    });
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    cleanup(() => {
      observer?.disconnect();
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      if (
        trigger?.isConnected &&
        (panel.value?.contains(document.activeElement) || document.activeElement === document.body)
      )
        trigger.focus({ preventScroll: true });
    });
  });
  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== 'Tab' || !panel.value) return;
    const items = Array.from(
      panel.value.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)'),
    ).filter((el) => el.tabIndex >= 0);
    const first = items[0],
      last = items.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  }
  return { position, keydown };
}
