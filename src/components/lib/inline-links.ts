// Words inside a paragraph written [like this](/address/) in content are a
// link, as live's Our Network "we deliver solutions" (#1033): the text split
// into plain parts and link parts, every word kept in order.
export type InlinePart = { text: string; href?: string };

export const linkParts = (text: string): InlinePart[] => {
  const parts: InlinePart[] = [];
  let last = 0;
  for (const match of text.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ text: match[1], href: match[2] });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
};
