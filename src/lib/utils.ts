import { createCn } from "cn/config"
import { typeSizes } from "./type-sizes"

// Fulldev's class merger (ADR-0005), told about the theme's own type sizes,
// so `text-quote` replaces `text-sm` and leaves `text-inverse` alone, and
// about its own named corners (`--radius-*` in global.css), so
// `rounded-delivery-tile` replaces a Card's `rounded-xl` (#484).
export const cn = createCn({
  extend: {
    classGroups: {
      "font-size": [{ text: [...typeSizes] }],
      rounded: [{ rounded: ["slider-button", "delivery-tile"] }],
    },
  },
})
