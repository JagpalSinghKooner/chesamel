// Site-wide links and facts used by the header, footer and homepage.
// Taken from the live chesamel.com, minus its known defects: country links
// that go nowhere and the admin "Edit Profile" link.

import type { IconName } from '../design-system/icons';
import { cookieSettingsHref } from './consent';

export interface Link {
  label: string;
  href: string;
}

// A header section, as live's mega menu has it (#87): its label links to the
// section's own page, and its panel shows the featured links as buttons (the
// first filled Lime, a second outlined) beside a grid of the rest. The phone
// menu lists only `links` under each label. Wording copied from live.
export interface NavSection {
  label: string;
  href: string;
  featured: Link[];
  links: Link[];
}

export const mainNav: NavSection[] = [
  {
    label: 'Who we are',
    href: '/who-we-are/',
    featured: [{ label: 'Who We Are', href: '/who-we-are/' }],
    links: [
      { label: 'Our Teams', href: '/who-we-are/our-team/' },
      { label: 'Our Network', href: '/who-we-are/network/' },
    ],
  },
  {
    label: 'What we do',
    href: '/what-we-do/',
    featured: [{ label: 'What We Do', href: '/what-we-do/' }],
    links: [
      { label: 'Digital Transformation', href: '/services/digital-transformation/' },
      { label: 'Investments & Impact Transformation', href: '/services/investment-impact-transformation/' },
      { label: 'Hybrid Workforce', href: '/services/hybrid-workforce/' },
      { label: 'Marketing Engine', href: '/services/marketing-engine/' },
    ],
  },
  {
    label: 'Insights',
    href: '/insights/',
    featured: [
      { label: 'All our Insights', href: '/insights/' },
      { label: 'View Industries', href: '/industries/' },
    ],
    links: [
      { label: 'News', href: '/insights/blog/' },
      { label: 'Webinars', href: '/insights/webinars/' },
      { label: 'Podcast', href: '/insights/podcasts/' },
      { label: 'Our Work', href: '/insights/our-work/' },
    ],
  },
  {
    label: 'Culture & Careers',
    href: '/culture/',
    featured: [{ label: 'Our Values', href: '/culture/' }],
    links: [
      { label: 'Culture', href: '/culture/' },
      { label: 'Careers', href: '/careers/' },
    ],
  },
];

// The two buttons at the foot of live's phone menu, above its controls: the
// first outlined, the second filled Lime.
export const phoneMenuLinks: Link[] = [
  { label: 'View Industries', href: '/industries/' },
  { label: 'All our Services', href: '/what-we-do/' },
];

export const contactLink: Link = { label: 'Let’s Talk', href: '/contact/' };

// The only country with its own page. The live site's other country links
// pointed at "#" or at addresses that return 404.
export const qatarLink: Link = { label: 'Qatar', href: '/ar/who-we-are/' };

// The footer's Global Offices, each with its address as live's footer gives
// it (an accordion below 1024px opens each).
export const officeCities: { city: string; address: string[] }[] = [
  { city: 'London', address: ['Office 403', '29 Lincoln’s Inn Fields', 'Holborn, London', 'WC2A 3EG, UK'] },
  { city: 'Doha', address: ['Office 16, M floor', 'Workinton', 'Burj Alfardan', 'Doha', 'Qatar'] },
  { city: 'Riyadh', address: ['6th Floor', 'Samama Tower', 'King Fahad Road', 'Riyadh', 'Saudi Arabia'] },
  { city: 'San Francisco', address: ['580 California Street', 'San Francisco', 'CA 94104', 'USA'] },
  { city: 'Stockholm', address: ['Kungsbro Strand 29', 'Stockholm', '112 26', 'Sweden'] },
  { city: 'Lisbon', address: ['Tv. das Pedras Negras nº 1', '1st Floor 1100-404', 'Lisbon', 'Portugal'] },
  { city: 'Sandton', address: ['33 Riley Street', 'Woodmead', 'Sandton 2191', 'South Africa'] },
];

export const footerLinks: Link[] = [
  { label: 'Our Network', href: '/who-we-are/network/' },
  { label: 'Our Work', href: '/insights/our-work/' },
  { label: 'Blog', href: '/insights/blog/' },
  { label: 'Contact', href: '/contact/' },
  // Reopens the cookie banner (CookieBanner.astro) rather than going anywhere.
  { label: 'Cookie settings', href: cookieSettingsHref },
];

export const legalLinks: Link[] = [
  { label: 'Acceptable Use Policy', href: '/acceptable-use-policy/' },
  { label: 'Privacy & Cookies Policy', href: '/wp-content/uploads/2024/12/chesamel-website-private-policy.pdf' },
  { label: 'Terms and Conditions', href: '/wp-content/uploads/2024/12/chesamel-website-terms-conditions.pdf' },
  { label: 'Modern Slavery Act', href: '/modern-slavery-statement/' },
];

export const socialLinks: { label: string; href: string; icon: IconName }[] = [
  { label: 'Chesamel on YouTube', href: 'https://www.youtube.com/@ChesamelGroup', icon: 'youtube' },
  { label: 'Chesamel on Instagram', href: 'https://www.instagram.com/chesamel/', icon: 'instagram' },
  { label: 'Chesamel on LinkedIn', href: 'https://www.linkedin.com/company/chesamel-communications-llp', icon: 'linkedin' },
];

export const accreditations = [
  { label: 'APSCo United Kingdom member', href: 'https://www.apscouk.org/', image: '/images/accreditations/apsco.png', width: 128, height: 44 },
  { label: 'Made in Britain member', href: 'https://www.madeinbritain.org/members/chesamel-group-limited', image: '/images/accreditations/made-in-britain.png', width: 154, height: 37 },
  { label: 'BSI ISO certified', href: 'https://www.iso.org/home.html', image: '/images/accreditations/bsi.png', width: 85, height: 52 },
  { label: 'HubSpot certified partner', href: 'https://www.hubspot.com/', image: '/images/accreditations/hubspot.png', width: 114, height: 52 },
];

// How to reach Chesamel, as Contact's hero lists it on live.
export const contactEmail: Link = { label: 'enquiries@chesamel.com', href: 'mailto:enquiries@chesamel.com' };
// A phone line: `prefix` is plain text before the link, as live's UK and QA
// lines link only the number while its KSA line links the whole line (#1141).
export interface ContactPhone extends Link {
  prefix?: string;
}
export const contactPhones: ContactPhone[] = [
  { prefix: 'UK: ', label: '+44 203 371 8331', href: 'tel:+442033718331' },
  { prefix: 'QA: ', label: '+974 40078422', href: 'tel:+97440078422' },
  { label: 'KSA: +966 011 2432 694', href: 'tel:+9660112432694' },
];
