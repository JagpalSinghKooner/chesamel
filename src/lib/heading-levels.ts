// Heading levels for Markdown bodies (#58, ADR-0007).
//
// A body sits below its page's own <h1>, but Markdown migrated from WordPress
// starts at any level, skips levels and sometimes carries an h1 of its own.
// At build, this step gives each body a clean outline without touching the
// content files.
//
// The outline rule: a heading goes one level below the nearest heading before
// it that outranks it in the Markdown, or becomes h2 if none does, and never
// goes deeper than h6. So a body never holds an h1 and never skips a level:
//
//   h5 h6    -> h2 h3        h3 h5 -> h2 h3        h1 h2 -> h2 h3
//   h4 h4 h3 -> h2 h2 h2     h2 h4 h3 -> h2 h3 h3
//
// A heading whose level changes keeps its old size: it carries
// data-look="h<old level>", and the body styles (the Prose atom's `**:data-[look=h3]:` classes and the like)
// size headings by data-look first. Empty headings are removed. Text,
// <strong> wrappers and anchor IDs are left as they are.
import type { Element, ElementContent, Nodes } from 'hast';
import { defineHastPlugin } from 'satteri';

const HEADING = /^h[1-6]$/;

/** The outline rule: the new level of each heading, from the Markdown's levels in document order. */
export function outlineLevels(levels: readonly number[]): number[] {
  // The headings that still outrank what comes next, outermost first.
  const open: { from: number; to: number }[] = [];
  return levels.map((from) => {
    while (open.length > 0 && open[open.length - 1].from >= from) open.pop();
    const to = Math.min(6, (open[open.length - 1]?.to ?? 1) + 1);
    open.push({ from, to });
    return to;
  });
}

/** Nothing to show: no text, image or raw HTML at any depth (`<h2><strong> </strong></h2>` is empty). */
function isEmpty(node: ElementContent): boolean {
  if (node.type === 'element') return node.tagName !== 'img' && node.children.every(isEmpty);
  if (node.type === 'text' || node.type === 'raw') return node.value.trim() === '';
  return node.type === 'comment';
}

/** Every heading in the tree, in document order. */
function headingsIn(node: Nodes): Element[] {
  if (node.type === 'element' && HEADING.test(node.tagName)) return [node];
  return 'children' in node ? node.children.flatMap(headingsIn) : [];
}

export const headingLevels = defineHastPlugin({
  name: 'heading-levels',
  before(root, ctx) {
    const kept: Element[] = [];
    for (const heading of headingsIn(root)) {
      if (isEmpty(heading)) ctx.removeNode(heading);
      else kept.push(heading);
    }

    const from = kept.map((heading) => Number(heading.tagName[1]));
    outlineLevels(from).forEach((to, i) => {
      if (to === from[i]) return;
      ctx.setField(kept[i], 'tagName', `h${to}`);
      ctx.setProperty(kept[i], 'dataLook', `h${from[i]}`);
    });
  },
});
