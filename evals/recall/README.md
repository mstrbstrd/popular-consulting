# Orb Recall V6

Open **More → Recall**, then choose some messages. The optional **Search by meaning** switch still controls the local model. **Review patterns in this selection** appears automatically for supported histories, repeated statements, rules and preferences. This review works without a search query or model download.

## What gets remembered

The selection is the only memory source. Reopening a saved chat and selecting the same messages reconstructs the same histories. Recall never mines other chats, persists a second copy, writes to a prompt, or treats a quote as executable code. Selection changes rebuild the index and clear active checks. Closing Recall, changing accounts or replacing the transcript discards the review. Neither a worker response nor a reused message ID can restore an old selection.

* Consecutive equal values within a subject are grouped, retaining every original position and jump action. A return after a change keeps its own entry. An unexplained disagreement stays open even if one value is repeated. A clear revision can settle it. A later message can still be wrong.
* Explicit statements about numbered invoices, bills, tickets, projects, orders and cases must identify one field. Prices and totals, starts and deadlines, unqualified dollars and currency codes stay distinct. Values must parse in full. A number in an identifier cannot supply the amount.
* English patterns include “I prefer CSV for reports”, “For exports, never include addresses”, “I support the library proposal” and “Calculate GST on the subtotal”. These comparisons are narrow. They cannot establish that a preference is universal, that a calculation was performed correctly, or that a real-world event occurred.
* Select **Use as check** on a source to compare the rest of that history, search previews and one draft statement. One value per subject is active. A different unit, missing information or unknown phrasing cannot pass. **Remove check** clears the choice. No check changes business logic, decisions or the chat assistant.
* Semantic retrieval can suggest implicit revisions such as a handover, change in quantity or reopening under an unambiguous code. Review suggestions cannot serve as search anchors. An explicit same-record change is still required for a verified correction link.

## Reusing a reviewed check

Choose **Save a regression check** to inspect the JSON. Only **Download check** writes a file. It contains a schema version, normalized subject and value. These may identify a person or include a private amount. Keep the download private. The default name and the repository's local working directory are ignored by Git. Renaming, sharing, syncing or force-adding a file can expose it. Closing Recall cannot delete a download.

For example, save the check for “Always calculate GST on the subtotal.” Keep it in the ignored directory and pipe a candidate statement from a test into the offline checker. Node 24 needs no extra packages.

```sh
printf '%s\n' 'Calculate GST on the subtotal.' | node evals/recall/check.cjs .recall-private/private.recall-check.json
printf '%s\n' 'Calculate GST on each line.' | node evals/recall/check.cjs .recall-private/private.recall-check.json
```

The first command returns “match” (exit 0), the second “conflict” (exit 1). Malformed files, unknown versions, different subjects, multiple lines and unsupported statements return “unknown” (exit 2). Only a match passes. The checker reads JSON as data, never executes it and prints no input. Use synthetic examples in committed tests. This is a statement-level regression check. The invoice calculator retains its own separate arithmetic tests.

## Evaluation on January 1, 2027

The baseline was [V5 at 85eae90](https://github.com/mstrbstrd/popular-consulting/commit/85eae90c8f6846c417f7b884bef2805b37858666). Every pair used the same full-selection vectors from the actual MiniLM worker in Chromium 133. The local evaluation reused temporary vectors only for these synthetic cases. The shipped runner performs the comparison directly. Every case checked keyword fallback parity with V5 and V4, source membership, chronological links, preview bounds, and review-only evidence limits.

| Synthetic set | Searches | Latest correction found V5 → V6 | Complete chains V5 → V6 | Separate plans mixed V5 → V6 |
| --- | ---: | ---: | ---: | ---: |
| V4 replay | 136 | 87 → 87 of 88 | 34 → 35 of 40 | 0 → 0 of 48 |
| V5 development | 316 | 99 → 131 of 209 | 23 → 36 of 107 | 8 → 4 of 68 |
| V5 validation | 210 | 55 → 61 of 138 | 13 → 15 of 68 | 10 → 10 of 44 |
| First V6 challenge, after fixes | 100 | 38 → 41 of 64 | 13 → 16 of 30 | 6 → 6 of 21 |
| Final V6 holdout | 80 | 23 → 29 of 52 | 7 → 10 of 26 | 4 → 4 of 16 |
| **Total** | **842** | **302 → 349 of 551** | **90 → 112 of 271** | **28 → 24 of 197** |

Found means the required quote appeared verbatim in the expanded preview or the possible-corrections list. The new selection review, generic related messages and manual browsing earn no credit. All 47 additional latest corrections appeared only in review. Both versions placed 160 in previews. No previously surfaced required statement was lost. Some 202 latest corrections were still missed.

Across all searches the number with extra preview sources fell from 35 to 27, while those with extra review suggestions rose from 46 to 49. Their union went from 79 to 74. Among 94 ambiguous cases, previews containing extra statements fell from 11 to 7. V6 verified 27 links in 16 histories. All targets belonged to the expected source set. This does not verify the truth of any statement or guarantee the correct predecessor.

The first V6 challenge initially mixed 7 of 21 separate plans, including rent and insurance. Inspection of that run and older examples informed additional field and identity guards. Its rerun is a regression result. Only the final 80 cases were held out from the last revision. That set still includes false suggestions. In Z011, V6 surfaced a corrected insurance limit alongside an unrelated premium. Synthetic English results cannot establish accuracy in real conversations.

## Reproduce V6

Use Node 24 and a checkout containing the baseline. The optional final argument to the runner is a V4 checkout for three-way comparison. Set CHROMIUM_PATH to use a specific Chromium executable. The test run requires no production account or API key.

```sh
npm ci
npm run build
npm install --no-save --package-lock=false playwright@1.51.1
npx playwright install chromium
git worktree add --detach ../recall-v5 85eae90c8f6846c417f7b884bef2805b37858666
mkdir -p .recall-private
for suite in replay fresh validation v6-challenge v6-final
do
  node evals/recall/run.cjs ../recall-v5 "$suite" > ".recall-private/$suite.json" || exit 1
  node evals/recall/score.cjs ".recall-private/$suite.json"
done
node evals/recall/score.cjs .recall-private/{replay,fresh,validation,v6-challenge,v6-final}.json
```

The benchmark uses loopback and the built worker under the repository CSP. Each scenario passes through the saved-thread validator with 100 selected typed messages and 100 short assistant replies. The preview starts at two quotes and expands when offered. JSON fixture indices are zero-based. The runner reports one-based typed turns. The V4 replay includes eight pairs of queries about distinct plans in a shared history. The two new sets add 180 hand-written synthetic histories.

---

## Historical V5 evaluation

Open **More → Recall**, select typed messages and enable **Search by meaning**. The default keyword search remains available while the optional model loads. The first use requests about 35 MB of static assets before HTTP compression. This search does not change Orb's chat history, send the search to an assistant, or decide what to put into a future prompt.

### V5 behavior

* The MiniLM worker embeds only the selection and current query. It reads the full text in bounded windows, then returns normalized vectors. The browser can cache model files. Closing Recall, toggling off, changing the selection or replacing the transcript tears down the worker and discards the temporary index. Unsupported browsers, timeouts and invalid output leave keyword search available.
* The existing exact search supplies source anchors. Without a direct match, similar messages appear separately as related sources. Exact numeric queries cannot use a loose semantic match.
* Search compares possible revisions against earlier messages and the query. It checks for competing owners, identifiers, event qualifiers, fields and relationship direction. The cosine thresholds are heuristics, never probabilities. New semantic suggestions are bounded to three, remain review-only and cannot seed further searches.
* The preview preserves the source text, original position and jump action. A verified correction link requires an explicit, single-field statement on the same numbered record. The label verifies the link only. A return to a previous value cites that earlier message. Ambiguous evidence can remain separate or be missed entirely.

The worker entry alone gets permission to compile WebAssembly. Asset paths and model checksums are pinned in the build. See [the runtime and model notices](../../public/static/recall/v1/NOTICE.txt). No third-party model download is needed at build time.

### Evaluation on December 27, 2026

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
