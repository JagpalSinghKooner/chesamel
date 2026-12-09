// Shared by Button.astro and every Component that takes a list of buttons.

// Passed to Fulldev's Button wherever the brand's own button or link-button
// is drawn (ADR-0005): its fixed height, single line, medium weight, centring
// and press nudge give way to the size and look each Component sets.
export const brandButton = 'h-auto justify-start whitespace-normal font-semibold transition-colors active:not-aria-[haspopup]:translate-y-0';

// The visible keyboard-focus outline every link and button with a hover
// effect shares; pair it with an outline colour that suits the background.
// Fulldev's `outline-none` clears the outline style, so this sets it again.
export const focusOutline = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid';

// The header's controls (Header, SiteSearch), as live's (#87): 48px tall,
// text from lg growing with the window to 16px (ticket 503; 14.15px in the
// phone menu), on Tailwind's nearest steps (ADR-0015), changing over 0.3s
// ease-in-out.
export const headerControl = [brandButton, focusOutline, 'h-12 text-sm leading-none lg:text-base transition-all duration-300 ease-header-control'];

// The Menu button: translucent on the dark header, grey on the white one
// (its `data-tone`). Live's "Menu" is 14.44px bold.
export const headerTint =
  'gap-2 rounded-md border-0 bg-control-on-dark px-4 text-sm font-bold text-inverse hover:bg-control-on-dark-hover focus-visible:outline-inverse group-data-[tone=light]/header:bg-control-on-light group-data-[tone=light]/header:text-heading group-data-[tone=light]/header:hover:bg-header-control-on-light-hover group-data-[tone=light]/header:focus-visible:outline-heading';

// The Qatar link and the search button: grey in the phone menu (always
// light) and on the white header, translucent on the dark header from lg.
export const headerMenuTint =
  'gap-2 rounded-md border-0 bg-control-on-light px-4 text-heading hover:bg-header-control-on-light-hover focus-visible:outline-heading lg:group-data-[tone=dark]/header:bg-control-on-dark lg:group-data-[tone=dark]/header:text-inverse lg:group-data-[tone=dark]/header:hover:bg-control-on-dark-hover lg:group-data-[tone=dark]/header:focus-visible:outline-inverse';

// cta: the call to action (live's Lime), on dark bands
// primary: Indigo, on any background
// dark: on light backgrounds    light: bordered, on light backgrounds
// outline: bordered, on dark and Indigo backgrounds
// outline-muted: bordered, on a dark band, its text in live's medium grey and
// its ↗ Indigo, filled black with white text on hover, as Our Network's
// "Partner with us" (#1093)
// accent: filled with a Pillar's accent (Button's `accent` prop), as on
// live's Pillar and Service heroes
// partner: Systango's orange, on its partnership page
// shortcut: bordered, in the homepage Latest Insights shortcuts' grey, filled
// dark on hover, as live's "All Insights" (#796)
export type ButtonTone = 'cta' | 'primary' | 'dark' | 'light' | 'outline' | 'outline-muted' | 'partner' | 'accent' | 'shortcut';

// Each tone's fill, text and hover, all theme roles (ADR-0006), without the
// focus outline. A control on a background of its own (the newsletter's
// submit on Indigo) pairs a fill with the outline that suits it.
export const buttonFills: Record<ButtonTone, string> = {
  cta: 'border-0 bg-cta text-cta-foreground hover:bg-cta-hover hover:text-cta-hover-foreground',
  primary: 'border-0 bg-primary text-primary-foreground hover:bg-primary-hover',
  dark: 'border-0 bg-button-dark text-button-dark-foreground hover:bg-button-dark-hover hover:text-button-dark-hover-foreground',
  light:
    'border-button-light-border bg-button-light text-button-light-foreground hover:border-button-light-hover-border hover:bg-button-light-hover hover:text-button-light-hover-foreground',
  outline: 'border-button-outline-border bg-transparent text-inverse hover:bg-button-outline-hover hover:text-button-outline-hover-foreground',
  'outline-muted':
    'border-cta-outline-border bg-transparent text-button-outline-muted-foreground hover:border-button-outline-hover hover:bg-button-outline-hover hover:text-button-outline-hover-foreground',
  // The fill is the Pillar's, from the Button's data-accent (theme.css).
  partner: 'border-0 bg-partner text-inverse hover:bg-button-dark hover:text-button-dark-foreground',
  accent: 'border-0 bg-pillar-fill text-on-pillar-fill hover:bg-button-dark hover:text-button-dark-foreground',
  shortcut: 'border-border-strong bg-transparent text-shortcut-text hover:border-button-dark hover:bg-button-dark hover:text-button-dark-foreground',
};

// The focus outline's colour for each tone, on the background it is made for.
const focusColours: Record<ButtonTone, string> = {
  cta: 'focus-visible:outline-inverse',
  primary: 'focus-visible:outline-focus',
  dark: 'focus-visible:outline-heading',
  light: 'focus-visible:outline-heading',
  outline: 'focus-visible:outline-inverse',
  'outline-muted': 'focus-visible:outline-inverse',
  partner: 'focus-visible:outline-heading',
  accent: 'focus-visible:outline-heading',
  shortcut: 'focus-visible:outline-heading',
};

// Each tone's colours, hover and focus outline (see Button.astro). Shared so
// a plain <button>, such as the cookie banner's, can wear the same tone.
export const buttonTones = Object.fromEntries(
  (Object.keys(buttonFills) as ButtonTone[]).map((tone) => [tone, `${buttonFills[tone]} ${focusColours[tone]}`]),
) as Record<ButtonTone, string>;

// The compact control size: 20px by 12px padding and 16px text on one line.
// The cookie banner's buttons, the Our Team filter and the Pillar tag.
export const compactControl = 'px-5 py-3 text-base leading-none';

// A button's size, as on live (ticket 229): 56px tall, padded on Tailwind's
// steps nearest live's (ADR-0015). lg, every content button: 20px text, 18.15px on phones.
// lg-compact, an open role's "Apply for this role": 16px text, 14.61px on
// phones.
export type ButtonSize = 'lg' | 'lg-compact';
// leading-none follows the sizes: `cn` drops a leading class a size follows.
export const buttonSize = (size: ButtonSize, tone: ButtonTone) => [
  'h-14',
  size === 'lg' ? 'text-lg lg:text-xl leading-none' : 'text-sm lg:text-base leading-none',
  tone === 'light' || tone === 'outline' || tone === 'outline-muted' || tone === 'shortcut' ? 'px-5 py-4' : 'px-5 py-5',
];

export interface ButtonAction {
  label: string;
  href: string;
  tone: Exclude<ButtonTone, 'accent'>;
  size?: ButtonSize;
  // `lime`: the ↗ in live's Lime until hovered, as the closing call to
  // action's outline button (ticket 779); else the tone's own arrow colour.
  // `none`: no arrow, as live's Systango "Read more" (#1064).
  arrow?: 'lime' | 'none';
}

// A content Section's links as buttons. A link may name its own tone, as
// live varies them; otherwise the first leads in Indigo and the rest suit
// the band: light ones on a light band, outlined ones on a dark or Indigo
// band. A link's `icon: none` draws its button with no ↗, as live's Systango
// "Read more" (#1064).
export type SectionLink = { label: string; href: string; tone?: ButtonAction['tone']; icon?: 'none' };
export const linkTones = (links: SectionLink[], band: 'light' | 'surface' | 'dark' | 'indigo' = 'light'): ButtonAction[] =>
  links.map(({ icon, ...link }, i) => ({
    ...link,
    tone: link.tone ?? (i === 0 ? 'primary' : band === 'light' || band === 'surface' ? 'light' : 'outline'),
    ...(icon === 'none' ? { arrow: 'none' as const } : {}),
  }));

// The buttons beside a Case Study or Insights slider's heading, as live's
// Pillar pages have them: "View All" (the listing) and "Let's Talk".
export const viewAllAndTalk = (href: string): ButtonAction[] => [
  { label: 'View All', href, tone: 'light' },
  { label: 'Let’s Talk', href: '/contact/', tone: 'primary' },
];

// The two buttons every closing call to action offers, "Let’s Chat" with
// live's curly apostrophe (ticket 779).
export const closingActions: ButtonAction[] = [
  { label: 'What We Do', href: '/what-we-do/', tone: 'cta' },
  { label: 'Let’s Chat', href: '/contact/', tone: 'outline' },
];

// A closing call to action's look (CtaBlock's `tone`): `lime`, live's usual,
// or `grey`, What We Do's (ticket 535), whose band leads with an Indigo
// "About us" in place of "What We Do", as live's.
export type CtaTone = 'lime' | 'grey';
export const ctaActions = (tone: CtaTone = 'lime'): ButtonAction[] =>
  tone === 'grey' ? [{ label: 'About us', href: '/who-we-are/', tone: 'primary' }, closingActions[1]] : closingActions;

// A filter's square toggle button, in place of Fulldev's rounded grey
// toggle: outlined, filled Indigo when pressed (data-state="on"). Each
// listing adds its own size and colours, as on live.
export const toggleButton =
  'h-auto min-w-0 cursor-pointer whitespace-normal border font-semibold data-[state=on]:border-primary data-[state=on]:bg-primary data-[state=on]:text-inverse data-[state=on]:hover:text-inverse';

// A text link whose underline fades in on hover or keyboard focus: a card's
// linked heading, a brand's "visit website".
export const textLink = 'underline decoration-transparent underline-offset-4 transition-colors duration-300 hover:decoration-current focus-visible:decoration-current';

// The pause and play toggle of a scrolling strip (a Marquee): client logos,
// the Join us photos. On a light band, or `dark` for a dark one.
export const marqueeToggle = (dark: boolean) => [
  focusOutline,
  'size-10 shrink-0 rounded-md',
  dark
    ? 'border-control-border-on-dark bg-transparent text-inverse hover:bg-panel hover:text-heading focus-visible:outline-inverse'
    : 'border-border-strong bg-panel text-heading hover:bg-band-dark hover:text-inverse focus-visible:outline-heading',
];
