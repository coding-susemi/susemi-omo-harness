# ui-ux-db v2: local design seeds

Run from this directory or resolve `scripts/search.py` relative to it. Python only; no installer, remote lookup or new skill. See [LICENSE](LICENSE) and [source pin](../../ATTRIBUTION.md) §3.

For a new screen or redesign, generate **one** candidate after checking the approved app and shipped references. Reuse it in Stitch Stage 1. Keep approved tokens and [mobile craft](../mobile-craft-v5.md) constraints (Korean 1.3×, Android targets ≥48dp and gaps ≥8dp); never treat a suggestion as QA approval.

```sh
python -B scripts/search.py "mobile delivery navigation" --design-system --density 7 --motion 3 --variance 5 --tokens dtcg
python -B scripts/search.py "navigation touch target" --stack jetpack-compose
python -B scripts/search.py "compact mobile touch target" --domain ux
```

- Dials range from 1 to 10: spacious to dense, subtle to complex motion, centered to asymmetric. Set density to include spacing tokens. Choose `--tokens dtcg` for JSON or `--tokens css` for CSS variables on stdout. Use `--json` with the seed for the full design rationale plus token data.
- Stack guidance requires its own query: `--design-system` **ignores** `--stack` with a stderr notice. See `--help` for 23 stacks. Do not mix `--domain` with either mode. Zero hits are not guidance: search for the implementation topic (e.g. `dashboard responsive layout` rather than `dashboard`).
- For files, add `-p "Project" --persist --output-dir "<project-root>"` to the seed. Under `design-system/<project-slug>/`, review `MASTER.md`, `tokens.json` and (CSS mode only) `tokens.css` before adopting. Do not force overwrites.
- Optional lookups: [quick reference](references/quick-reference.md), [pro rules](references/pro-rules.md). These upstream notes are advisory; use the local commands above and `visual-qa` v5 for regression review.
