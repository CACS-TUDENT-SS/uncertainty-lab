# Uncertainty Lab

A static web app for IB Physics and Chemistry lab data. Paste a table and get a linear regression, error bars, steepest and shallowest gradients, propagated slope and intercept uncertainty, and an exportable figure (PNG or SVG).

Everything runs in the browser. There is no build step and no backend.

Live site: <https://cacs-tudent-ss.github.io/uncertainty-lab/>  
Source: <https://github.com/CACS-TUDENT-SS/uncertainty-lab>

## Run it locally

From the project folder:

```bash
python3 -m http.server 4173 --bind 127.0.0.1
```

Open <http://127.0.0.1:4173>.

## What it does

- Starts with a layout choice: `x, y`, `x, y, ±y`, `x, y, ±x`, or `x, y, ±x, ±y`.
- Opens a sheet-like grid with those column headings. Type in cells, move with arrow keys and Enter, add rows, or delete rows with ×.
- Accepts a pasted block copied from Google Sheets or Excel. Use the **Paste from clipboard** button, or click a cell and press Ctrl/⌘+V. A first row of column names is skipped and fills the axis labels. If the pasted block has a different number of columns, the layout switches to match it.
- Fits an ordinary least-squares line and reports slope, intercept, and R².
- Draws x and y error bars, the best-fit line, and the steepest and shallowest gradient lines.
- Sorts points by x. The steepest gradient joins the lower-right edge of the first error bar to the upper-left edge of the last; the shallowest gradient joins the opposite edges. `u_m = (m_max − m_min) / 2`.
- Propagates the extreme lines to the intercept: `u_c = |c_steep − c_shallow| / 2`.
- Falls back to least-squares standard errors when there are no usable error bars for the endpoint method (needs 3+ points).
- Exports a standalone SVG and a 2× PNG (2000 × 1280 px).
- Keeps table data in the browser. No table values are sent to any service.

Limits: ordinary least squares treats all points equally (no weighting), up to 500 rows, linear fits only. Blank uncertainty cells count as zero.

## Files

```
index.html                  Page markup
styles.css                  Styles
config.js                   Analytics, feedback, and repo settings
js/uncertainty.js           Grid and paste parsing, regression, uncertainty maths, formatting
js/figure.js                Standalone SVG figure builder
js/app.js                   UI logic, export, analytics events, feedback dialog
tests/uncertainty.test.mjs  Focused maths checks
.github/workflows/pages.yml GitHub Pages deployment
```

## Track usage with GoatCounter (free)

The app counts page views and anonymous click events only when an endpoint is set. The live site uses the `cricket` site (`https://cricket.goatcounter.com/count`).

1. Create a free site at <https://www.goatcounter.com/>. Pick a site code, for example `yourlab`.
2. Open `config.js` and set:

   ```js
   analytics: {
     goatcounterUrl: "https://yourlab.goatcounter.com/count",
   },
   ```

3. Open the GoatCounter dashboard for your site to see page views and events. Events appear under `/events/...` (for example `/events/export-png`).

Events sent: `analysis-complete`, `example-physics`, `example-chemistry`, `export-png`, `export-svg`, `feedback-open`, `feedback-form-open`, and `method-notes-open`. No table values, axis labels, or personal data are sent. GoatCounter sets no analytics cookies.

Leave `goatcounterUrl` empty to turn tracking off. Local previews are not tracked.

## Collect feedback with Tally (free)

The live feedback form is <https://tally.so/r/2jkvdA> (form ID `2jkvdA`).

1. Create a free form at <https://tally.so/>. Suggested questions:
   - What were you trying to do?
   - Did the tool give the result you expected?
   - What should be clearer or easier?
2. Publish the form and copy the ID from its share link (`https://tally.so/r/XXXXXX`).
3. Open `config.js` and set:

   ```js
   feedback: {
     tallyFormId: "XXXXXX",
     contactEmail: "",
   },
   ```

The **Send feedback** button opens a dialog with a link to your Tally form. Tally stores the responses and shows them in your Tally account. You can also put a full Tally URL in `tallyFormId`; the app extracts the ID.

If you want a fallback link before Tally is ready, set `feedback.contactEmail` or `project.repoUrl` in `config.js`.

## Host for free on GitHub Pages

The live site is deployed from <https://github.com/CACS-TUDENT-SS/uncertainty-lab> with the workflow in `.github/workflows/pages.yml`. To host a copy, the site uses only relative paths, so it works at `https://<user>.github.io/<repo>/`.

1. Create a new **public** repository on GitHub (for example `uncertainty-lab`) without a README.
2. In this folder, connect the repo and push `main`:

   ```bash
   git init -b main
   git add .
   git commit -m "Build Uncertainty Lab static app"
   git remote add origin https://github.com/<user>/<repo>.git
   git push -u origin main
   ```

3. In the repository, open **Settings → Pages → Build and deployment**.
4. Set **Source** to **GitHub Actions**.
5. Open the **Actions** tab and wait for “Deploy static site to GitHub Pages” to finish. The workflow also runs on each push to `main`.
6. Your site is at `https://<user>.github.io/<repo>/`.

Alternative without Actions: set **Source** to **Deploy from a branch**, branch `main`, folder `/ (root)`. The included workflow is the recommended path.

After the URL is live:

- Update `feedback.tallyFormId` and `project.repoUrl` (if you use a GitHub issue fallback) and push again.
- Open the site once and check GoatCounter's real-time view for the page view.
- Click **Export PNG**, **Export SVG**, and **Send feedback** once to confirm the events and form link work.

## Checks

```bash
"$FREEBUFF_BUN" tests/uncertainty.test.mjs
```

Or with Bun on your PATH:

```bash
bun tests/uncertainty.test.mjs
```
