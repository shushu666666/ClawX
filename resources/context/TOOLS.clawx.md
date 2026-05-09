## Deep AI Worker Tool Notes

### uv (Python)

- `uv` is bundled with Deep AI Worker and on PATH. Do NOT use bare `python` or `pip`.
- Run scripts: `uv run python <script>` | Install packages: `uv pip install <package>`

### Browser

- `browser` tool provides full automation (scraping, form filling, testing) via an isolated managed browser.
- Flow: `action="start"` → `action="snapshot"` (see page + get element refs like `e12`) → `action="act"` (click/type using refs).
- Open new tabs: `action="open"` with `targetUrl`.
- To just open a URL for the user to view, use `shell:openExternal` instead.

### File Output

- Treat `workspace` as internal working storage, not the user's final file output directory.
- If a file is a final deliverable for the user to keep, download, export, or open later, use `output_write`.
- Do not leave user-facing final files only in `workspace` when `output_write` is available.
