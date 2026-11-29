// What sits on a band: its headings and text take their colours from the
// band's tone (ADR-0006).

// A band as what sits on it sees it: light (the page or the off-white
// surface), dark (Black or the deeper band) or Indigo.
export type OnBand = 'light' | 'dark' | 'indigo';

export const onBand = (tone: string): OnBand => (tone === 'indigo' ? 'indigo' : tone === 'dark' || tone === 'deep' ? 'dark' : 'light');

// Body text on each: the page's own on light, and the AA greys on dark and
// Indigo, where live's own greys fail (ADR-0006).
export const textOn: Record<OnBand, string | undefined> = {
  light: undefined,
  dark: 'text-muted-on-dark',
  indigo: 'text-body-on-indigo',
};

// A heading written "+ Join us" shows its plus apart, as live: this splits
// it off. { plus: true, text: "Join us" }.
export const leadingPlus = (heading: string) => (heading.startsWith('+ ') ? { plus: true, text: heading.slice(2) } : { plus: false, text: heading });
