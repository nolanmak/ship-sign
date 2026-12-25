---
name: shipusign
description: Send a PDF to someone for e-signing with shipusign, a self-hosted DocuSign alternative - proposals, statements of work, NDAs, contractor or employment agreements, or anything one outside person needs to sign. Uploads the PDF, limits it to the emails you give, and returns a private link. Use when a document is finished and going to someone to sign, and when asked whether someone has opened or signed one, to void a link, or to get the signed copy.
---

# shipusign: signing links

This folder is `skill/` in the shipusign checkout. Run commands from the checkout: `SIGN` below means `node cli/shipusign.mjs`. If it says there are no settings, follow the README.

## Pick the wording from the document

| Document | `--type` | `--client` | Add |
|---|---|---|---|
| Proposal, statement of work, change order | `proposal`, `statement of work`, `change order` | Their company | |
| NDA | `NDA` | Their company, or the person | `--individual` for a person |
| Contractor or employment agreement | `contractor agreement`, `employment agreement` | Their name | `--individual` |
| Contractor signing through a company | `contractor agreement` | Their company | |
| Anything else | A short plain name, up to 40 characters | Whichever fits | |

`--individual` changes the agreement from "I am authorized to sign for Northwind" to "I am signing for myself". Getting it wrong puts a false statement on a legal record, so ask if it is unclear.

## Sending a document

1. **Check the PDF is final.** No unfilled blanks or `[brackets]` except the other side's signature, name, title and date.
2. **The user's side is signed first.** The site collects only the other side's signature. If their side is blank, say so and ask before continuing.
3. **Preview.** Nothing is uploaded. Use the same wording options as in step 6.

       SIGN preview nda.pdf --type NDA --client "Northwind Traders" --out /tmp/sample.pdf

   Look at every page it names, and the last page.
4. **If the signature is missing or badly placed, place it by hand.**

       SIGN layout agreement.pdf --page 5        # where each piece of text is; pages count from 0
       SIGN preview agreement.pdf ... --fields '[{"page":5,"boxes":{"signature":{"x":140,"y":471,"width":160},"date":{"x":88,"y":440,"width":120}}}]'

   `x`, `y` are points from the bottom left, and `y` is the line to write on. `name`, `title` and `date` are optional. Add an entry for each place to sign. Preview until it looks right, then pass the same `--fields` to `create`.
5. **Confirm with the user:** the final PDF, who is signing and for whom, and the exact emails allowed. Never guess an email. Anyone on the list can sign.
6. **Create the link.**

       SIGN create nda.pdf --type NDA --title "Mutual NDA" --client "Northwind Traders" --emails ann@northwind.example

7. **Give the user the link.** This emails nobody. Send it yourself only if the user asks. Say which email address the signer must use.

## Afterwards

- `SIGN list`: who opened or signed what. If it says COPY NOT EMAILED, run `SIGN resend LINK`.
- `SIGN void LINK`: closes an unsigned link. To change a document, void it and create a new one.
- `SIGN download LINK --out signed.pdf`: the signed PDF.

## Don't

- Sign on the site as the other side, or read their code out of a mailbox.
- Use it for forms that collect Social Security, bank or ID numbers, or for anything needing a notary, a witness or several outside signers.
