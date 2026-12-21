---
name: website-legal-checklist
description: Use whenever building, redesigning, or shipping a website, landing page, or web app (including new pages, sign-up/checkout flows, forms, or emails). Applies Nyar's 20-point legal, privacy, and accessibility checklist so the site doesn't expose the business to lawsuits or regulatory complaints.
---

# Website legal & compliance checklist

Nyar's standing rule: every website or web app Claude builds must cover all 20 items
below. Treat them as part of "done", not as optional polish. When a change only touches
part of a site, apply the items that part affects and check that existing coverage still holds.

## Legal pages
1. **Privacy policy:** what data is collected, why, who it is shared with, how long it is kept, and how to contact the business. Link it in the footer and next to every form that collects data.
2. **Terms of service:** rules of use, limits of liability, governing law, and account termination. Link it in the footer.
3. **Refund policy:** required wherever anything is sold. State the window, conditions, and how to request a refund.
4. **Cookie policy:** list the cookies and trackers used, what each is for, and how long it lasts.

## Consent & data
5. **Cookie consent banner:** load no non-essential cookies or trackers (analytics, ads, pixels) until the visitor opts in. Make "Reject" as easy to click as "Accept", and let visitors change their choice later.
6. **Check form consents:** marketing opt-in checkboxes start unticked and are separate from accepting the terms. Link the privacy policy beside every form.
7. **Collect no unnecessary data:** ask only for the fields the feature needs (data minimisation). Mark optional fields as optional.
8. **Audit third-party SDKs:** list every third-party script, SDK, font CDN, and embed. Remove the unused ones, disclose the rest in the privacy and cookie policies, and gate the tracking ones behind consent.

## Honest UX
9. **Remove dark patterns:** no confirmshaming, pre-ticked boxes, fake urgency or countdowns, disguised ads, or cancellation that is harder than sign-up.
10. **Remove hidden fees:** show the full price, including fees, taxes, and shipping where knowable, before checkout. No surprise charges at the last step.
11. **Remove fake reviews:** use only real, attributable testimonials. Never invent ratings, user counts, or "as seen in" logos.
12. **Remove unsupported claims:** no "#1", "guaranteed", "best", or health, financial, or performance claims without evidence. Soften the wording or cite a source.

## Accessibility (WCAG 2.1 AA)
13. **Accessibility alt text:** give every meaningful image descriptive `alt` text. Decorative images get `alt=""`.
14. **Fix color contrast:** body text needs at least 4.5:1 contrast, and large text and UI components at least 3:1.
15. **Keyboard navigation:** everything interactive must work by keyboard, with a visible focus state and a logical tab order, and must never trap focus. Modals close with Esc.

## Business & compliance
16. **Add business details:** legal business name, contact email, and a physical address or registered office where the law requires one. Put them in the footer or on a Contact/Imprint page.
17. **Age consent for kids' data:** if children could use the site, add an age gate or verifiable parental consent before collecting their data (COPPA under 13, GDPR-K under 13–16). Otherwise say in the terms that the site is not for children.
18. **Unsubscribe link in emails:** every marketing email needs a working one-click unsubscribe and the sender's postal address (CAN-SPAM / GDPR).
19. **License fonts and images:** use only assets licensed for this use, such as Google Fonts, owned assets, or properly licensed stock. Record the source and license. No scraped or watermarked images.
20. **Data deletion request:** give users a way to request access to or deletion of their data, such as an in-app button or a documented email address, and honour it within the legal deadline.

## How to apply
- Before saying a website task is finished, go through the 20 items. In the final summary, list each one as done, not applicable (with the reason), or needing Nyar's input.
- Where real business facts are needed (legal name, address, refund terms, governing law), use clearly marked placeholders and ask Nyar for them. Never invent them.
- Policies Claude drafts are templates, not legal advice. Say so, and suggest a lawyer review them before launch.
