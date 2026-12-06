import { test, type Page } from '@playwright/test';

// Ticket 438: the Team Member card's icon buttons at rest, live's glyph against
// its box as rendered. Live draws a white glyph on Indigo at 20%, so the photo
// behind shows through and the backdrop changes from box to box. This takes a
// screenshot of each visible box (at rest, the mouse away from the photo),
// reads its pixels outside the glyph's own box (2px margin) and prints the
// glyph's contrast (WCAG 2) against the mean, lightest and darkest of them,
// on live and on our build, at 1440 and 390.
//
// It reads live, so it never runs on CI: run it by hand with
//   npx playwright test tests/team-icon-contrast-live.spec.ts
// and read the printed lines.

const lum = ([r, g, b]: number[]) => {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

async function measure(page: Page, url: string, boxSel: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(url, { waitUntil: 'load' });
  await page.mouse.move(5, 5);
  await page.waitForTimeout(3000);
  const boxes = page.locator(boxSel).filter({ visible: true });
  const n = await boxes.count();
  const out: string[] = [];
  for (let i = 0; i < Math.min(n, 4); i++) {
    const box = boxes.nth(i);
    await box.scrollIntoViewIfNeeded();
    await page.mouse.move(5, 5);
    await page.waitForTimeout(1500);
    const info = await box.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const svg = el.querySelector('svg')!.getBoundingClientRect();
      const g = getComputedStyle(el.querySelector('svg path') ?? el.querySelector('svg')!);
      return {
        r: { x: r.x, y: r.y, w: r.width, h: r.height },
        s: { x: svg.x - r.x, y: svg.y - r.y, w: svg.width, h: svg.height },
        bg: getComputedStyle(el).backgroundColor,
        fill: g.fill,
        stroke: g.stroke,
        label: el.getAttribute('aria-label') ?? el.getAttribute('href') ?? '',
      };
    });
    const png = await page.screenshot({ clip: { x: info.r.x, y: info.r.y, width: info.r.w, height: info.r.h } });
    const px = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return { w: img.width, h: img.height, d: Array.from(ctx.getImageData(0, 0, img.width, img.height).data) };
    }, png.toString('base64'));
    const back: number[][] = [];
    const s = info.s;
    for (let y = 0; y < px.h; y++)
      for (let x = 0; x < px.w; x++) {
        if (x >= s.x - 2 && x <= s.x + s.w + 2 && y >= s.y - 2 && y <= s.y + s.h + 2) continue;
        const k = (y * px.w + x) * 4;
        back.push([px.d[k], px.d[k + 1], px.d[k + 2]]);
      }
    const mean = [0, 1, 2].map((j) => Math.round(back.reduce((t, p) => t + p[j], 0) / back.length));
    const lightest = back.reduce((m, p) => (lum(p) > lum(m) ? p : m));
    const darkest = back.reduce((m, p) => (lum(p) < lum(m) ? p : m));
    const glyphRaw = info.fill !== 'none' ? info.fill : info.stroke;
    const glyph = (glyphRaw.match(/\d+/g) ?? []).slice(0, 3).map(Number);
    out.push(
      `${url} @${width} box ${i} ${info.label.slice(0, 40)} | box bg ${info.bg} | glyph ${glyphRaw} | ` +
        `rendered backdrop mean rgb(${mean}) lightest rgb(${lightest}) darkest rgb(${darkest}) | ` +
        `ratio glyph:mean ${ratio(glyph, mean).toFixed(2)}, glyph:lightest ${ratio(glyph, lightest).toFixed(2)}, glyph:darkest ${ratio(glyph, darkest).toFixed(2)}`,
    );
  }
  return out;
}

test('Team Member icon boxes: glyph contrast at rest, live and ours', async ({ page }) => {
  test.skip(!!process.env.CI, 'Reads live chesamel.com: run by hand');
  test.setTimeout(180_000);
  const lines: string[] = [];
  for (const w of [1440, 390]) {
    lines.push(...(await measure(page, 'https://chesamel.com/who-we-are/our-team/', 'a.link-box', w)));
    lines.push(...(await measure(page, '/who-we-are/our-team/', '[data-team-photo] a', w)));
  }
  console.log(lines.join('\n'));
});
