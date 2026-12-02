import { createCn } from "cn/config"
import { typeSizes } from "./type-sizes"

// Fulldev's class merger (ADR-0005), told about the theme's own type sizes,
// so `text-quote` replaces `text-sm` and leaves `text-inverse` alone.
export const cn = createCn({
  extend: { classGroups: { "font-size": [{ text: [...typeSizes] }] } },
})
