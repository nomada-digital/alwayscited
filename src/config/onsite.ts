/**
 * Who makes the on-site changes the monthly suggestions describe (Danny, 22 Dec 2026: anything on-site for alwayscited
 * clients is "us to recommend but usually them to implement").
 *
 * 23 Dec 2026: who it is, per customer, is stored in the database (client_onsite, read by lib/proof/proof-data.ts) and
 * edited by staff in view-as. It is not listed here: this repository is public. No row reads as the customer. This file
 * keeps only the wording that follows from it. "redesign" is a customer whose changes wait for their new site.
 */
export type OnSiteBy = "team" | "us" | "redesign";

export type OnSiteCopy = {
  /** The line under the section heading that says who does what, for the month that is this month. */
  line: string;
  /** The same for any other month. */
  lineOther: string;
  needsClient: string;
  empty: string;
  badge: string;
  notRead: string;
  noProof: string;
  /** The tracking plan's line, completed by the tier name and " plan." */
  upsell: string;
};

const TEAM: OnSiteCopy = {
  line: "We recommend these changes and your team makes them on your site.",
  lineOther: "We recommend these changes and your team makes them on your site.",
  needsClient: "Needs your input",
  empty: "No recommendations yet this month. We set the first ones from this audit.",
  badge: "On-site recommendations",
  notRead: "as part of our on-site recommendations",
  noProof: "That is the first thing we would recommend adding.",
  upsell: "Our recommendations for closing these gaps are part of the",
};

const COPY: Record<OnSiteBy, OnSiteCopy> = {
  team: TEAM,
  us: {
    line: "What we\u2019re doing about it this month.",
    lineOther: "We make these changes for you.",
    needsClient: "We need something from you",
    empty: "Nothing planned yet this month. We set the first actions from this audit.",
    badge: "On-site work",
    notRead: "as part of the on-site work",
    noProof: "That is the first thing we would fix.",
    upsell: "Fixing these gaps is part of the",
  },
  redesign: {
    ...TEAM,
    line: "There is nothing to change on your current site for now.",
    lineOther: "There is nothing to change on your current site for now.",
    empty: "No ideas for your new site yet.",
    badge: "Ideas for your new site",
    notRead: "for your new site",
    noProof: "That is worth building into your new site.",
  },
};

export const onSiteCopy = (by: OnSiteBy): OnSiteCopy => COPY[by];
