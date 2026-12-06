// Every icon the site may show, by name. Icon.astro is the only thing that
// draws them (ADR-0005, Toolkit). To add one, import it here.
//
// Interface icons come from Lucide (@lucide/astro), one import per icon so
// only those used are bundled. Lucide icons are outlines; `solid` marks the
// ones the site shows filled.
//
// Brand logos come from Simple Icons (CC0, simpleicons.org), saved in
// ./icons/ with their <title> and role removed, since Icon sets the label.
// From 16.38.1, except two Simple Icons removed: LinkedIn from 13.21.0 and
// Amazon Music from 14.15.0. Simple Icons has no Podchaser, so Podchaser
// shows Lucide's podcast icon (issue #41).
import ArrowDown from '@lucide/astro/icons/arrow-down';
import ArrowRight from '@lucide/astro/icons/arrow-right';
import ArrowUpRight from '@lucide/astro/icons/arrow-up-right';
import AudioLines from '@lucide/astro/icons/audio-lines';
import Calendar from '@lucide/astro/icons/calendar';
import ChevronDown from '@lucide/astro/icons/chevron-down';
import ChevronLeft from '@lucide/astro/icons/chevron-left';
import ChevronRight from '@lucide/astro/icons/chevron-right';
import ChevronsLeft from '@lucide/astro/icons/chevrons-left';
import ChevronsRight from '@lucide/astro/icons/chevrons-right';
import Clock from '@lucide/astro/icons/clock';
import Download from '@lucide/astro/icons/download';
import Link from '@lucide/astro/icons/link';
import Mail from '@lucide/astro/icons/mail';
import MapPin from '@lucide/astro/icons/map-pin';
import Menu from '@lucide/astro/icons/menu';
import Mic from '@lucide/astro/icons/mic';
import MicSignal from '@lucide/astro/icons/mic-signal';
import Pause from '@lucide/astro/icons/pause';
import Search from '@lucide/astro/icons/search';
import Close from '@lucide/astro/icons/x';
import Play from '@lucide/astro/icons/play';
import Triangle from '@lucide/astro/icons/triangle';
import Award from '@lucide/astro/icons/award';
import Dog from '@lucide/astro/icons/dog';
import HeartHandshake from '@lucide/astro/icons/heart-handshake';
import MailOpen from '@lucide/astro/icons/mail-open';
import Minus from '@lucide/astro/icons/minus';
import PartyPopper from '@lucide/astro/icons/party-popper';
import Plus from '@lucide/astro/icons/plus';
import Quote from '@lucide/astro/icons/quote';
import Scale from '@lucide/astro/icons/scale';
import Share2 from '@lucide/astro/icons/share-2';
import Smartphone from '@lucide/astro/icons/smartphone';
import Sun from '@lucide/astro/icons/sun';
import AmazonMusic from './icons/amazon-music.svg';
import Facebook from './icons/facebook.svg';
import GoogleMaps from './icons/google-maps.svg';
import Instagram from './icons/instagram.svg';
import LinkedIn from './icons/linkedin.svg';
import Pinterest from './icons/pinterest.svg';
import PodcastAddict from './icons/podcast-addict.svg';
import Spotify from './icons/spotify.svg';
import X from './icons/x.svg';
import YouTube from './icons/youtube.svg';
import CardDots from './icons/card-dots.svg';
import SortArrow from './icons/sort-arrow.svg';
import SliderPrevious from './icons/slider-previous.svg';
import SliderNext from './icons/slider-next.svg';
import BioChevron from './icons/bio-chevron.svg';
import BreadcrumbSlash from './icons/breadcrumb-slash.svg';
import BreadcrumbChevron from './icons/breadcrumb-chevron.svg';

export interface IconEntry {
  // An Astro component that draws an <svg>: a Lucide icon or an imported file.
  svg: (props: Record<string, unknown>) => unknown;
  // Filled with currentColor rather than outlined.
  solid: boolean;
}

const outline = (svg: IconEntry['svg']): IconEntry => ({ svg, solid: false });
const solid = (svg: IconEntry['svg']): IconEntry => ({ svg, solid: true });

export const interfaceIcons = {
  // Opens a section of the phone menu (#87).
  'arrow-down': outline(ArrowDown),
  'arrow-right': outline(ArrowRight),
  'arrow-up-right': outline(ArrowUpRight),
  'audio-lines': outline(AudioLines),
  calendar: outline(Calendar),
  'chevron-down': outline(ChevronDown),
  'chevron-left': outline(ChevronLeft),
  'chevron-right': outline(ChevronRight),
  'chevrons-left': outline(ChevronsLeft),
  'chevrons-right': outline(ChevronsRight),
  clock: outline(Clock),
  download: outline(Download),
  link: outline(Link),
  mail: outline(Mail),
  'map-pin': outline(MapPin),
  menu: outline(Menu),
  mic: outline(Mic),
  pause: solid(Pause),
  search: outline(Search),
  // Closes a panel (the search panel). Named `close`, as `x` is the brand.
  close: outline(Close),
  play: solid(Play),
  triangle: solid(Triangle),
  award: outline(Award),
  dog: outline(Dog),
  'heart-handshake': outline(HeartHandshake),
  'mail-open': outline(MailOpen),
  minus: outline(Minus),
  'party-popper': outline(PartyPopper),
  plus: outline(Plus),
  quote: solid(Quote),
  scale: outline(Scale),
  share: outline(Share2),
  smartphone: outline(Smartphone),
  sun: outline(Sun),
  // Live's own arrow on the Careers "Sorting" control (#69), copied from its
  // inline SVG: an 8 x 5 chevron, stroked 1.75. Size it w-2 h-1.25.
  'sort-arrow': outline(SortArrow),
  // Live's own arrows on a light Slider's buttons (ticket 392), copied from
  // its inline SVGs: 16 x 16, stroked 1.75. Size them size-4.
  'slider-previous': outline(SliderPrevious),
  'slider-next': outline(SliderNext),
};

export const brandIcons = {
  linkedin: solid(LinkedIn),
  facebook: solid(Facebook),
  x: solid(X),
  pinterest: solid(Pinterest),
  youtube: solid(YouTube),
  instagram: solid(Instagram),
  spotify: solid(Spotify),
  'amazon-music': solid(AmazonMusic),
  'podcast-addict': solid(PodcastAddict),
  podchaser: outline(MicSignal),
  'google-maps': solid(GoogleMaps),
};

// Decorative patterns, drawn by Icon too so no Component holds an inline
// <svg>. Not icons, so the style guide's icon grid leaves them out.
// card-dots: live's dot grid on a hovered job card (ticket 151), copied from live's
// inline SVG: 17 x 16 dots of radius 1, 30 apart from (-40, -39), in live's
// 400 x 373 viewBox. Live fills them white at 15%; here currentColor does.
// bio-chevron: the 8 x 5 chevron after live's "read full bio" (ticket 94),
// copied from live's inline SVG, stroked in currentColor.
// breadcrumb-slash: the 8 x 16 slash between live's breadcrumb steps (ticket
// 368), copied from live's inline SVG, stroked 1.75 in currentColor. Live
// strokes it grey at half opacity: Breadcrumb gives it text-subtle
// opacity-50 (ticket 398). Size it w-2 h-4.
// breadcrumb-chevron: the 10 x 6 chevron on live's phone breadcrumb button
// (ticket 400), copied from live's inline SVG (`M1 1L5 5L9 1`, stroked 1.75),
// in currentColor. Size it w-2.5 h-1.5.
export const patternIcons = {
  'card-dots': solid(CardDots),
  'bio-chevron': outline(BioChevron),
  'breadcrumb-slash': outline(BreadcrumbSlash),
  'breadcrumb-chevron': outline(BreadcrumbChevron),
};

export type IconName = keyof typeof interfaceIcons | keyof typeof brandIcons | keyof typeof patternIcons;

export const icons: Record<IconName, IconEntry> = { ...interfaceIcons, ...brandIcons, ...patternIcons };

