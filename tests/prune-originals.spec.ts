import { test, expect } from '@playwright/test';
import { unusedImages } from '../scripts/prune-originals';

// #220: the build deletes the upload copies in dist/_astro that no built file
// names, and keeps every image a page, a stylesheet or a script does.
test('keeps the images a built file names and deletes the rest', () => {
  const images = ['Izaac-Chong.B2ds0SzX.png', 'Izaac-Chong.B2ds0SzX_Z1uQ1W3.webp', 'Amanda.D_5KUcXI_2k1M6C.webp', 'join-us.IcPZs39h.jpg', 'Two%20Words.Ab12.webp'];
  const html = '<img src="/_astro/Izaac-Chong.B2ds0SzX_Z1uQ1W3.webp" srcset="/_astro/Izaac-Chong.B2ds0SzX_Z1uQ1W3.webp 320w, /_astro/Amanda.D_5KUcXI_2k1M6C.webp 480w" sizes="100vw">';
  const css = '.a{background:url(/_astro/Two%20Words.Ab12.webp)}';
  expect(unusedImages(images, [html, css])).toEqual(['Izaac-Chong.B2ds0SzX.png', 'join-us.IcPZs39h.jpg']);
});

test('deletes nothing when every image is named', () => {
  expect(unusedImages(['a.X1.webp'], ["import x from '/_astro/a.X1.webp';"])).toEqual([]);
});
