// Addresses built from content: a phone number as a tap-to-call link.

// "+44 203 371 8331" as "tel:+442033718331".
export const telHref = (phone: string) => `tel:${phone.replace(/[^+\d]/g, '')}`;
