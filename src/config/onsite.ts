/**
 * Who makes the on-site changes the "How well do you articulate your experience?" section lists (Danny, 22 Dec 2026:
 * anything on-site for alwayscited clients is "us to recommend but usually them to implement").
 *
 * The default for every client is "team": we recommend, their team makes the changes on the site. A client we have
 * agreed to make the changes for is listed here, and keeps the "we are doing it" wording. Server components only: a
 * client component importing this would put the list in every customer's browser.
 */
import { type ActionStatus, STATUS_LABEL } from "../lib/proof/rules.ts";

export type OnSiteBy = "team" | "us";

/** Clients whose on-site changes we make. propelo-co-uk: Danny told them we would handle the changes (22 Dec 2026). */
const WE_IMPLEMENT: readonly string[] = ["propelo-co-uk"];

export const onSiteBy = (slug: string): OnSiteBy => (WE_IMPLEMENT.includes(slug) ? "us" : "team");

export type OnSiteCopy = {
  heading: string;
  /** The line under the heading that says who does what. Null where we do the work. */
  note: string | null;
  /** The Your plan card's list heading, before the month. */
  listHeading: string;
  status: Record<ActionStatus, string>;
  needsClient: string;
  empty: string;
  badge: string;
  notRead: string;
  noProof: string;
  /** The tracking plan's line, completed by the tier name and " plan." */
  upsell: string;
};

const COPY: Record<OnSiteBy, OnSiteCopy> = {
  team: {
    heading: "What we recommend your team does this month",
    note: "We recommend these changes and your team makes them on your site.",
    listHeading: "Recommended for your team",
    status: { ...STATUS_LABEL, planned: "Recommended" },
    needsClient: "Needs your input",
    empty: "No recommendations yet this month. We set the first ones from this audit.",
    badge: "On-site recommendations",
    notRead: "as part of our on-site recommendations",
    noProof: "That is the first thing we would recommend adding.",
    upsell: "Our recommendations for closing these gaps are part of the",
  },
  us: {
    heading: "What we\u2019re doing about it this month",
    note: null,
    listHeading: "This month",
    status: STATUS_LABEL,
    needsClient: "We need something from you",
    empty: "Nothing planned yet this month. We set the first actions from this audit.",
    badge: "On-site work",
    notRead: "as part of the on-site work",
    noProof: "That is the first thing we would fix.",
    upsell: "Fixing these gaps is part of the",
  },
};

export const onSiteCopy = (by: OnSiteBy): OnSiteCopy => COPY[by];
