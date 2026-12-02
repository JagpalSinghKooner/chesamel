// The page side of text.mjs (#153): runs inside the browser (page.evaluate),
// so it must use nothing from outside this function. Kept in its own file so
// tests/site-agents-measure-live.spec.ts can run it on fixed HTML.
//
// One line per run of text, in reading order:
//   - a block is any element shown as a block (a heading, a paragraph, a list
//     item, a div, a card link…), so text placed straight in a div gets its
//     own line instead of joining a page-wide one;
//   - <br> is a line break (the line goes on, indented), never glued words;
//   - text in a hidden block is kept and marked [hidden] (a closed panel, a
//     slide off screen); text fetched only on a click isn't in the page; text hidden inside a visible block is left
//     out, as on screen;
//   - a link inside a sentence stays in the sentence, and its address follows
//     on its own `link:` line;
//   - every image, with its real address (a lazy image's data-src) and alt.

export function extractText() {
  const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|IFRAME|SELECT)$/i;
  const BLOCK_TAGS =
    /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BODY|DD|DETAILS|DIALOG|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H[1-6]|HEADER|HR|LI|MAIN|NAV|OL|P|PRE|SECTION|SUMMARY|TABLE|TBODY|TD|TFOOT|TH|THEAD|TR|UL)$/;
  const visible = (el) => (el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : true);
  const isBlock = (el) => {
    if (BLOCK_TAGS.test(el.tagName)) return true;
    const d = getComputedStyle(el).display;
    // A hidden element has display none: fall back to its tag (above).
    return d !== 'none' && d !== 'contents' && !d.startsWith('inline');
  };
  const clean = (s) =>
    s
      .split('\n')
      .map((l) => l.replace(/[ \t\r\f\v ]+/g, ' ').trim())
      .filter(Boolean)
      .join('\n    ');

  const out = [];
  const visit = (block) => {
    const hidden = !visible(block);
    const label = block.tagName === 'A' ? `A (${block.getAttribute('href')})` : block.tagName === 'BODY' ? 'TEXT' : block.tagName;
    let buf = '';
    let links = [];
    const flush = () => {
      const text = clean(buf);
      if (text) {
        out.push(`${hidden ? '[hidden] ' : ''}${label}: ${text}`);
        for (const l of links) out.push(`    link: ${JSON.stringify(l.text)} -> ${l.href}`);
      }
      buf = '';
      links = [];
    };
    const walk = (node) => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          // Inside a visible block, leave out what isn't on screen.
          if (hidden || visible(child.parentElement)) buf += child.textContent.replace(/\n/g, ' ');
          continue;
        }
        if (child.nodeType !== Node.ELEMENT_NODE || SKIP.test(child.tagName)) continue;
        if (child.tagName === 'BR') {
          buf += '\n';
        } else if (child.tagName === 'IMG') {
          flush();
          const src = [child.currentSrc, child.src, child.dataset.src, child.dataset.lazySrc].find((u) => u && !u.startsWith('data:')) ?? child.src;
          const alt = child.hasAttribute('alt') ? JSON.stringify(child.getAttribute('alt')) : '(no alt attribute)';
          out.push(`${hidden || !visible(child) ? '[hidden] ' : ''}IMG ${src} alt=${alt}`);
        } else if (isBlock(child)) {
          flush();
          visit(child);
        } else {
          if (child.tagName === 'A' && child.getAttribute('href')) {
            const text = clean(child.textContent ?? '').replace(/\n {4}/g, ' ');
            if (text) links.push({ text, href: child.getAttribute('href') });
          }
          walk(child);
        }
      }
    };
    walk(block);
    flush();
  };
  visit(document.body);
  return out;
}
