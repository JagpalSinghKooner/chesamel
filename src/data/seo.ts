// Site-wide facts for search engines, social cards and AI assistants (#54).
// Each page's own title, description and share image live in its content or
// in page-seo.json; see src/lib/seo.ts.

export const siteName = 'Chesamel';

// British English, as the site is written.
export const locale = { lang: 'en-GB', og: 'en_GB' };

// The brandmark live's structured data names (chesamel-c.svg), drawn at the
// 512×512 search engines ask of an Organization logo.
export const logo = { src: '/images/share/chesamel-logo.png', width: 512, height: 512 };

// Shared when a page has neither a share image on live nor a hero or card
// image of its own: live's homepage share image (Untitled-design-50.png) cut
// to 1200×630, the size social cards show (Project Manager, #54).
export const defaultShareImage = '/images/share/chesamel.jpg';

export const podcastSeries = { name: 'Chesamel Unplugged', href: '/insights/podcasts/' };
