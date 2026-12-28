# PR #20 · Navigation visibility

[Before](before/) is the previous 7d50492 local Expo web export. [After](after/) uses the same QA Library fixture on Home and QA Park (pin 2) in Map. Browser QA uses Chromium, a synthetic location and gray QA tiles. No native or live routing claim. The 2× pass doubles text and line heights in the browser. Native Dynamic Type, VoiceOver and safe areas remain for independent device review.

| Viewport | Home Navigate bottom | Map Navigate bottom | Map card bottom | Search field top |
| --- | ---: | ---: | ---: | ---: |
| 390 × 844 | 316 | 621 | 650 | 727 |
| 320 × 568 | 316 | 401 | 430 | 451 |
| 390 × 844 with 200% text | 480 | 544 | 592 | 629 |
| 1100 × 800 | 363 | 319 | 348 | 683 |

Measurements are CSS pixels from the viewport top before scrolling. The test checks the button center with elementFromPoint, checks bottom edges and minimum height, and captures the actual view. The selected card keeps compact facts and opens the full inventory on the profile. Very close map points can overlap, particularly at 320 or enlarged text. The numbered list provides an independent selector.

Run `QA_LAYOUT=after npm run qa:browsercheck` from the repository root. Use `QA_LAYOUT=before` only with the prior export via QA_BROWSERCHECK_REUSE_BUILD. The original prototype is [archived separately](../../design-reference/approved-prototype/).
