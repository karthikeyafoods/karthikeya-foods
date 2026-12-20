/**
 * Site copy for the story, serving ideas, help and policy pages.
 *
 * Sign-off: these pages are owner-approved, and contact details and reviews
 * must be real and verified. Nothing here is approved yet, so every page
 * shows a draft notice and is kept out of search engines until the owner
 * sets `approved: true` after reading it. Text marked [OWNER] needs the
 * owner's own words or facts; do not fill it with guesses.
 */

export type Section = { heading?: string; paragraphs?: string[]; list?: string[] };

export type ContentPage = {
  slug: string;
  title: string;
  description: string;
  approved: boolean;
  sections: Section[];
};

export const CONTENT_PAGES = {
  about: {
    slug: "about",
    title: "Our story",
    description: "Who makes Karthikeya Foods podis and pickles, and how.",
    approved: false,
    sections: [
      {
        paragraphs: [
          "Karthikeya Foods makes Andhra podis and pickles in small batches, packed in 100 g packs for everyday meals.",
          "[OWNER] The founder story goes here in the owner's own words: who started Karthikeya Foods, where the recipes come from, and how each batch is made.",
        ],
      },
      {
        heading: "How we make it",
        paragraphs: [
          "[OWNER] Describe roasting, grinding and packing as it is actually done, including where batches are made.",
        ],
      },
    ],
  },
  servingIdeas: {
    slug: "serving-ideas",
    title: "Serving ideas",
    description: "Simple ways to eat Andhra podis and pickles.",
    approved: false,
    sections: [
      {
        heading: "Podi with hot rice",
        paragraphs: [
          "Put the rice on. Mix a spoon or two of podi into hot rice with a little ghee or gingelly oil, and eat it straight away while the rice is steaming.",
        ],
      },
      {
        heading: "With idli and dosa",
        paragraphs: [
          "Make a well in a little podi, pour in ghee or oil and stir to a paste. Dip idli in it, or spread it over dosa before folding.",
        ],
      },
      {
        heading: "On curd rice",
        paragraphs: ["Sprinkle podi over curd rice for crunch and heat, or eat a pickle alongside it."],
      },
      {
        heading: "Beyond rice",
        list: [
          "Toss with roasted vegetables or potato fry at the end of cooking.",
          "Sprinkle over buttered toast, upma or a plain omelette.",
          "Stir a little pickle into dal rice.",
        ],
      },
    ],
  },
  help: {
    slug: "help",
    title: "Help",
    description: "Ordering, delivery, payment and storage questions.",
    approved: false,
    sections: [
      {
        heading: "How do I order?",
        paragraphs: [
          "Choose a pack and check delivery to your PIN code. You can check out as a guest and track your order with your order number and email.",
        ],
      },
      {
        heading: "Where do you deliver?",
        paragraphs: [
          "Enter your PIN code on any product page to check.",
          "[OWNER] Confirm serviceable areas and delivery times before launch.",
        ],
      },
      {
        heading: "How can I pay?",
        paragraphs: ["UPI and cards. Cash on delivery is not offered at present."],
      },
      {
        heading: "How should I store podis?",
        paragraphs: [
          "Follow the storage instructions on each pack and product page. Close the pack after use and always use a dry spoon.",
        ],
      },
    ],
  },
  delivery: {
    slug: "delivery",
    title: "Delivery",
    description: "Delivery across India is planned. Availability and the fee depend on your PIN code.",
    approved: false,
    sections: [
      {
        paragraphs: [
          "We plan to deliver across India, wherever our courier partners can reach you. Enter your six-digit PIN code on the product page to check availability.",
          "Your basket shows the confirmed delivery fee before payment. Availability depends on your PIN code and the packs you choose. If your PIN is unavailable, we cannot accept the order yet.",
          "[OWNER] Delivery policy: serviceable areas, delivery fees, dispatch and delivery times, and what happens if a parcel is delayed.",
        ],
      },
    ],
  },
  returns: {
    slug: "returns",
    title: "Returns and refunds",
    description: "What to do if something is wrong with your order.",
    approved: false,
    sections: [
      {
        paragraphs: [
          "[OWNER] Returns policy for food products: which problems qualify (damaged or wrong pack), how to report them, the time limit, and how refunds are paid.",
        ],
      },
    ],
  },
  privacy: {
    slug: "privacy",
    title: "Privacy",
    description: "How Karthikeya Foods uses your details.",
    approved: false,
    sections: [
      {
        paragraphs: [
          "[OWNER] Privacy policy, reviewed by the owner: what details are collected at checkout, why, who they are shared with (payment gateway, courier), how long they are kept, and how to ask for them to be removed.",
        ],
      },
    ],
  },
  contact: {
    slug: "contact",
    title: "Contact us",
    description: "How to reach Karthikeya Foods.",
    approved: false,
    sections: [
      {
        paragraphs: [
          "For an existing order, use Track order with your order number and checkout email.",
          "[OWNER] Support phone or WhatsApp number, support email, business address and support hours.",
        ],
      },
    ],
  },
} satisfies Record<string, ContentPage>;

export type ContentKey = keyof typeof CONTENT_PAGES;

/** Placeholder markers are never shown to customers as if they were real text. */
export function isOwnerPlaceholder(text: string): boolean {
  return text.startsWith("[OWNER]");
}
