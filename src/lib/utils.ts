import { createCn } from "cn/config"

// Fulldev's class merger (ADR-0005), told about the theme's own named corners
// (`--radius-*` in global.css), so `rounded-delivery-tile` replaces a Card's
// `rounded-xl` (#484). Type sizes are Tailwind's own (`text-xs` …
// `text-9xl`, ADR-0015), which it already knows.
export const cn = createCn({
  extend: {
    classGroups: {
      rounded: [{ rounded: ["slider-button", "delivery-tile"] }],
    },
  },
})
