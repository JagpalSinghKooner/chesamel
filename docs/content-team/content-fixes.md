# Content fixes

Mistakes in the content copied from the live site. Each one needs new wording, so the content team writes it. Kept by hand: remove a row once it is fixed.

| Page | Problem | Fix | Raised |
| --- | --- | --- | --- |
| /case-studies/google-financial-services-series/ | Its excerpt (the hero subtitle and the fallback meta description) is the Wembley Case Study's word for word: "Delivering end-to-end turnkey event implementation for Google Cloud’s Partner Kickstart (PKO) at Wembley…". | Write its own summary in `excerpt` in `src/content/case-studies/google-financial-services-series.md`, then remove the pair's exemption in `tests/seo.spec.ts`. | #54 |
