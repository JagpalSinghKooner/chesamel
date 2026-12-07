import { createCn } from "cn/config"

// Fulldev's class merger (ADR-0005). Every size is Tailwind's own (type
// `text-xs` … `text-9xl`, spacing and `rounded-*` steps, ADR-0015), which it
// already knows, so it needs no extension.
export const cn = createCn({})
