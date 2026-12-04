# prompts-2026-12.txt: method

`prompts-2026-12.txt` holds 100 real coding-agent prompts, one per line, redacted for publication. No prompt in it is invented or hand-written.

## Source

- One developer's own Claude Code prompt history (the typed prompt of each entry).
- 4271 history entries. 1577 entries passed the eligibility filter (2026-06-15 to 2026-12-04). The sampled prompts span 2026-09-13 to 2026-12-03.
- The raw history stays on the developer's machine. The filter and sample scripts ran locally and are not committed.

## Eligibility filter

An entry is dropped when it:

1. starts with `/` (slash command) or `!` (shell escape),
2. contains a pasted block (`[Pasted text`, `[Image`),
3. is longer than 600 characters or has more than 4 lines,
4. has fewer than 5 words,
5. is an acknowledgement one-liner (starts with ok/yes/continue/go ahead/... and has fewer than 8 words),
6. looks like a log or stack trace (`Error:`, `Traceback`, `status code`, shell prompt, ...),
7. is mostly code (more than 6% code symbols),
8. is about a private topic (205 entries): prompts about the author's job search, outreach, clients, pricing, personal accounts, employers or portfolio strategy are excluded for privacy. This is a broad keyword list applied to the original text (for example job, apply to, outreach, client, gig, resume, CV, portfolio, proof, employer, account, salary, interview, recruiter, email/mail, warm-up, lead, price, payment, credits, role, any email address, any money amount). When a word is unsure, it is on the list.
9. has no request signal (341 entries): no question mark, no "can you / please / let's / should we" form and no imperative verb at a clause start. This drops pasted tool output such as login banners.
10. is a duplicate of an earlier entry (case and whitespace ignored).

The filter keeps timestamp order.

## Sample

- Seeded Fisher-Yates shuffle (mulberry32, seed 255) of the eligible list. The first 100 entries of the shuffled order are used, then sorted back to timestamp order.
- No prompt was hand-picked. Consecutive prompts were not stitched together.
- A prompt that contains a secret-looking string (key prefixes, JWT, a 32+ character token with letters and digits) is dropped and the next one in shuffled order is used. No sampled prompt was dropped by this check.
- Multi-line prompts are joined into one line.

## Redaction

Replaced with generic placeholders (`<app>`, `<name>`, `<person>`, `<host>`, `<path>`, `<url>`):

- person names, company and employer names,
- private project and product names (public OSS names stay),
- emails, URLs, host names, IP addresses, file paths with a user name, commit hashes.

Placeholders do not contain a routing keyword (for example `<repo>` is not used, because `repo` is a `lookup` scope). Routing words in `bundles.json` (review, fix, debug, implement, explain, ...) are not changed. Redaction changed 13 of the 100 prompts; 87 needed no change.

## Routing parity

Each prompt was classified with `classify` + `merge` and the repo `bundles.json`, before and after redaction, with no previous profile.

- Same top profile and same model for 100/100 prompts. No redaction needed a second fix.
- The replay script runs the prompts in file order with sticky inheritance. One short prompt inherits `review` from the prompt before it, so the replay mix has 1 more `review` and 1 less `default` than the per-prompt mix.
