# Orb Recall V5

Open **More → Recall**, select typed messages and enable **Search by meaning**. The default keyword search remains available while the optional model loads. The first use requests about 35 MB of static assets before HTTP compression. This search does not change Orb's chat history, send the search to an assistant, or decide what to put into a future prompt.

## Behavior

* The MiniLM worker embeds only the selection and current query. It reads the full text in bounded windows, then returns normalized vectors. The browser can cache model files. Closing Recall, toggling off, changing the selection or replacing the transcript tears down the worker and discards the temporary index. Unsupported browsers, timeouts and invalid output leave keyword search available.
* The existing exact search supplies source anchors. Without a direct match, similar messages appear separately as related sources. Exact numeric queries cannot use a loose semantic match.
* Search compares possible revisions against earlier messages and the query. It checks for competing owners, identifiers, event qualifiers, fields and relationship direction. The cosine thresholds are heuristics, never probabilities. New semantic suggestions are bounded to three, remain review-only and cannot seed further searches.
* The preview preserves the source text, original position and jump action. A verified correction link requires an explicit, single-field statement on the same numbered record. The label verifies the link only. A return to a previous value cites that earlier message. Ambiguous evidence can remain separate or be missed entirely.

The worker entry alone gets permission to compile WebAssembly. Asset paths and model checksums are pinned in the build. See [the runtime and model notices](../../public/static/recall/v1/NOTICE.txt). No third-party model download is needed at build time.

## Evaluation on December 27, 2026

The baseline was [V4 at cd342c9](https://github.com/mstrbstrd/popular-consulting/commit/cd342c9c1fb0963cb91c7964554d730ab7240c61). We ran the worker locally in Chromium 133. A case counts as surfaced if its latest required statement appeared verbatim in the expanded preview or the possible-corrections list. Generic related results and manual browsing do not count.

| Test set | Searches | Real corrections | Preview V4 → V5 | Review only V4 → V5 | Missed V4 → V5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Previous V4 cases | 136 | 88 | 60 → 60 | 15 → 27 | 13 → 1 |
| First challenge, after fixes | 316 | 209 | 47 → 47 | 30 → 52 | 132 → 110 |
| Final blind validation | 210 | 138 | 19 → 19 | 20 → 36 | 99 → 83 |

The original difficult subset improved from 14/24 to 24/24 with all 12 separate plans kept out. The first challenge initially surfaced 98/209 and suggested an unrelated plan in 11/68 controls. That run exposed a problem with addresses containing “example”, plus gaps in owner, field and direction checks. We used it to refine the rules. The table reports the final replay of that set. Search was frozen before scoring the last 210 cases.

| Independent validation measure | V4 | V5 |
| --- | ---: | ---: |
| Latest correction surfaced | 39/138 | 55/138 |
| All required statements surfaced in a multi-change history | 8/68 | 13/68 |
| Unrelated source in preview on separate plans | 6/44 | 4/44 |
| Unrelated review suggestion on separate plans | 2/44 | 7/44 |
| Uncertain update in preview on ambiguous cases | 2/28 | 1/28 |

Counts of extra previews and extra reviews can overlap. Only one validation history, K053, triggered verification. Both links tracked a change to the same invoice amount, including the return to the original amount. This is too little evidence for a general verification accuracy claim. J041 missed a trail change after two reroutes. J085 confused a book renewal with a library card expiry.

## Reproduce

Use Node 24 and a checkout containing the baseline commit. From the project root, with Playwright available to the benchmark process, run the following commands.

```sh
npm ci
npm run build
npm install --no-save --package-lock=false playwright@1.51.1
npx playwright install chromium
git worktree add --detach ../recall-v4 cd342c9c1fb0963cb91c7964554d730ab7240c61
for suite in replay fresh validation
do
  node evals/recall/run.cjs ../recall-v4 "$suite" > "../$suite.json"
  node evals/recall/score.cjs "../$suite.json"
done
```

Set `CHROMIUM_PATH` to use a specific Chromium executable. The runner uses the built worker and repository CSP on loopback. Node evaluates the search logic and asserts that the no-model output matches V4. Every scenario passes through the thread snapshot validator with 100 selected typed messages interleaved with 100 short assistant replies. The preview starts at two quotes and expands when offered. JSON fixtures use zero-based indices into the focal text list. Output uses one-based typed turns.

The 136 replay queries cover 128 different histories. Eight pairs query separate plans in the same history. The other 526 histories are distinct synthetic examples. Placement is deterministic and uses a shared pool of 98 unrelated filler lines. The last set has 4 to 92 intervening typed turns between focal messages, with a median of 26. These English-language examples measure retrieval under controlled conditions. They cannot establish accuracy on real conversations, mobile battery cost or model download time.
