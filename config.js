/*
 * Site settings for Uncertainty Lab.
 *
 * Analytics uses GoatCounter (free hosted plan, no cookies).
 *   1. Create a site at https://www.goatcounter.com/
 *   2. Set goatcounterUrl to your endpoint, for example:
 *      "https://yourcode.goatcounter.com/count"
 *   Leave it empty to turn analytics off.
 *
 * Feedback uses Tally (free plan).
 *   1. Create and publish a form at https://tally.so/
 *   2. Copy the ID from the share link: https://tally.so/r/XXXXXX
 *   3. Set tallyFormId to "XXXXXX".
 *
 * The repo URL is optional. It gives feedback a fallback link before Tally is set.
 */
window.LAB_CONFIG = {
  analytics: {
    goatcounterUrl: "https://cricket.goatcounter.com/count",
  },
  feedback: {
    tallyFormId: "2jkvdA",
    contactEmail: "",
  },
  project: {
    repoUrl: "https://github.com/CACS-TUDENT-SS/uncertainty-lab",
  },
};
