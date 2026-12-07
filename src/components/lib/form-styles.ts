// The look of the contact and newsletter forms' parts (issue #11), shared by
// Form and its fields. `light` is the Contact hero's form, `indigo` the
// newsletter band's. Theme roles (ADR-0006); see Form.astro for why the
// errors and the newsletter's fields look as they do.
export type FormTone = 'light' | 'indigo';

export const formTones: Record<FormTone, { input: string; error: string; consent: string; checkbox: string; link: string }> = {
  indigo: {
    input: 'border-2 border-transparent bg-field-on-indigo py-3.5 text-base leading-6 text-inverse placeholder:text-inverse aria-invalid:border-detail lg:text-lg lg:leading-7 focus-visible:outline-inverse',
    error: 'bg-error-fill px-2 py-1 text-inverse',
    consent: 'bg-field-on-indigo px-4.5 py-3.5 text-inverse',
    checkbox: 'accent-checkbox-on-indigo focus-visible:outline-inverse',
    link: 'text-inverse',
  },
  light: {
    input: 'border border-border bg-field py-3.5 text-lg leading-7 text-heading placeholder:text-body aria-invalid:border-error aria-invalid:ring-1 aria-invalid:ring-error focus-visible:outline-focus',
    error: 'bg-error-fill px-2 py-1 text-error-foreground',
    consent: 'text-body',
    checkbox: 'accent-checkbox focus-visible:outline-focus',
    link: 'text-body',
  },
};

// The forms' small print: consent text and notes.
export const smallText = 'text-xs font-medium';
// An error message: live's 10px, on Tailwind's smallest step (ADR-0015).
export const errorText = 'text-xs leading-normal font-medium';
