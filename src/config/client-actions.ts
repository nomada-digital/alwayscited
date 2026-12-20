/**
 * One-off actions for a single client, shown on that client's Overview as a card (Danny, 15 Dec 2026: Volunteero's
 * proposal promised a case study restructure; "is there a way we can include this in their alwayscited dashboard as
 * an action somewhere, keep in mind they use Claude for site updates now").
 *
 * The mechanism is the plan nudge's: a card in the page's own palette (components/dash/NudgeCard.tsx), with the
 * copy-and-paste brief of the schema page's "Ask an AI to add it" tab (components/dash/SchemaTabs.tsx). What is
 * new is only the switch: a card is hidden from the client until `app_settings.<settingKey>` is true, so it can be
 * built, checked in the hub's "What the customer sees" view, and released later without a deploy.
 *
 * Pure data, no imports, so `node --test` loads it. The facts on a card are dated: they are what was read on the
 * live site that day, and the brief tells Claude to check each step before doing it, because the site moves.
 */

export type ClientAction = {
  id: string;
  /** The client this is for. Nobody else ever sees it. */
  slug: string;
  /** `app_settings` key; the card shows to the client only while its value is the JSON true. Missing reads as off. */
  settingKey: string;
  title: string;
  lead: string;
  /** What was read on the live site, dated by `checkedOn`. */
  checkedOn: string;
  evidence: string[];
  /** The "what done looks like" list Claude can check itself; also appended to the brief. */
  done: string[];
  /** The text the client copies into Claude. */
  brief: string;
};

const CASE_STUDY_DONE = [
  "Fetched with JavaScript off, the case studies page lists every case study in the sitemap, each with its name and a link. The two counts match.",
  "Every case study address names the organisation. Each old or mistyped address answers with a permanent redirect (301 or 308) to its new one, checked with curl -I. No /major-events-2 or misspelt address still serves a page.",
  "Fetched with JavaScript off, each case study shows its fact panel as text: client, sector, size, what Volunteero did, result, year.",
  "Each case study carries valid Article data with no errors, checked on the five priority pages and five others at validator.schema.org or Google's Rich Results Test.",
  "Each hub, fetched with JavaScript off, links every case study in it by name, and each case study links back to its hubs.",
  "The comparison page is no longer under case studies, and its old address redirects.",
  "Organisations, volunteers, hours and largest deployment are stated the same way on the homepage, About, Pricing and the case studies page. Every counter is readable text in the HTML. No figure is live that Ash has not confirmed.",
  "The sitemap lists the new addresses and none of the old ones.",
];

const VOLUNTEERO_BRIEF = `You are updating volunteero.org so that every Volunteero case study can be read, understood and quoted by AI tools (ChatGPT, Claude, Gemini, Perplexity, Google AI Overviews) from the page HTML alone, with no JavaScript. The site is on Framer.

RULES
- No design changes. Same layout, fonts, colours and components. Add content in the styles the site already has.
- Do not publish a number unless it is already on a Volunteero page or Ash has confirmed it. Where a figure is missing, or two pages disagree, leave it out and list it under QUESTIONS FOR ASH at the end.
- Some of this may already be done. Before each step, check it. If it passes, say so and move on.
- Work in the order below, in small batches, and check the live page after each batch.

STEP 0. BASELINE
Fetch /case-studies and /sitemap.xml with JavaScript off (curl or a plain fetch). Write down: how many case study links are in the HTML; how many case study addresses are in the sitemap; which addresses do not name the organisation; which addresses redirect and where.

STEP 1. EVERY CASE STUDY IN THE PAGE HTML
- The case studies page must list every case study, with its name and link, in the HTML as served. Nothing may depend on a Load More button or JavaScript for the content or the links.
- Keep Load More as a nicety if you want it, as long as the full list is already in the HTML.

STEP 2. A FACT PANEL ON EACH CASE STUDY
Put a short panel near the top of each case study, as text, with these fields:
- Client
- Sector
- Size: volunteers, shifts, locations, events, whichever the case study states
- What Volunteero did
- Result
- Year
Use only facts already stated on that case study. Add the same facts to its Article structured data (JSON-LD), and describe the client as an Organization in it.
Do the five priority pages first, fully, then the rest:
1. ICC Women's T20 World Cup (1,160 volunteers, 3,000+ shifts)
2. FISU World University Games (2,000+ volunteers)
3. Citizens Advice Witness Service (2,000+ volunteers, 250+ locations)
4. Oxford University Hospitals (300 volunteers, four sites)
5. The Brain Tumour Charity (800+ in its Involvement Network)
If a case study page gives a different figure from the one in brackets, or two figures that disagree, use neither and put it under QUESTIONS FOR ASH.

STEP 3. CATEGORY HUBS
Make a hub page for each size band and sector that links every case study in it, by name, in the HTML. Start with: 1,000+ volunteers; major events; NHS and hospital trusts; charities and hospices; universities. The site already has sector pages under /sectors: build on those rather than duplicating them, and check that each links every case study in its sector. Each case study links back to its hubs. Add the hubs to the sitemap.

STEP 4. FIX THE ADDRESSES
- Make a list of every case study address that does not name the organisation, and give each a clear new one before you change anything.
- Remove /major-events-2 and any other numbered duplicate: redirect it to the case study it really is.
- Fix every misspelt address (for example ardgowan-hopsice is a typo for ardgowan-hospice).
- Every old address gets a permanent redirect (301 or 308) to the new one. Update every internal link and the sitemap to the new address.
- The comparison page does not belong under case studies. Move it to the knowledge centre or a comparisons section and redirect the old address.

STEP 5. ONE SET OF SIZE FACTS
- Today the homepage, Pricing and the case studies page say 300+ organisations and only the About page says 150+. Pick one wording and use it everywhere.
- Ask Ash to confirm these four figures before you publish any of them: active organisations; volunteers on the platform; hours logged; the largest single deployment. Do not publish a number until Ash confirms it.
- Every counter (the animated figures) must be readable text in the HTML, not a number that only appears once JavaScript runs.

WHAT DONE LOOKS LIKE. Check each of these yourself and report pass or fail for each:
{{DONE}}

WHEN IT IS DONE, report back with: the live addresses of the case studies page, the priority pages and every hub; a list of old address to new address; and QUESTIONS FOR ASH. Send those live addresses to Nomada so we can re-crawl and check them.`;

const NUMBERED = (items: string[]) => items.map((d, i) => `${i + 1}. ${d}`).join("\n");

export const CLIENT_ACTIONS: readonly ClientAction[] = [
  {
    id: "case-studies-ai",
    slug: "volunteero-org",
    settingKey: "client_action_volunteero_case_studies",
    title: "Make every case study readable by AI",
    lead: "Your proposal included restructuring the case studies so AI tools can read your scale. Copy the brief below into Claude and let it make the changes on volunteero.org, in order, with no design changes.",
    checkedOn: "20 December 2026",
    evidence: [
      "The case studies page lists all 34 case studies in its HTML, and the old /major-events-2 address now redirects to the ICC Women's T20 World Cup case study. Keep it that way.",
      "No case study states client, sector and size as a panel of plain facts for a crawler to quote. The Oxford University Hospital Trust case study says around 200 volunteers in one place and a 300-strong cohort in another. There are sector pages under /sectors, but no size hubs such as 1,000+ volunteers.",
      "The homepage, Pricing and the case studies page say 300+ organisations. Only the About page still says 150+.",
    ],
    done: CASE_STUDY_DONE,
    brief: VOLUNTEERO_BRIEF.replace("{{DONE}}", NUMBERED(CASE_STUDY_DONE)),
  },
];

/** The action with this id for this client, or null: an action is never shown to a client it was not written for. */
export function actionFor(slug: string, id: string, actions: readonly ClientAction[] = CLIENT_ACTIONS): ClientAction | null {
  return actions.find((a) => a.slug === slug && a.id === id) ?? null;
}

/** The actions written for this client, released or not. Empty for everyone else, so no other client's page asks the database anything. */
export function actionsForClient(slug: string, actions: readonly ClientAction[] = CLIENT_ACTIONS): ClientAction[] {
  return actions.filter((a) => a.slug === slug);
}

/**
 * Which of this client's actions show. A customer sees an action only when its setting is on; the hub's "What the
 * customer sees" link (`preview`) also sees the unreleased ones, marked as a draft, so Danny can check before he
 * turns it on. `released` is the set of setting keys that read as true.
 */
export function visibleActions(
  slug: string,
  released: ReadonlySet<string>,
  preview: boolean,
  actions: readonly ClientAction[] = CLIENT_ACTIONS,
): { action: ClientAction; draft: boolean }[] {
  return actionsForClient(slug, actions)
    .map((action) => ({ action, draft: !released.has(action.settingKey) }))
    .filter((x) => !x.draft || preview);
}
