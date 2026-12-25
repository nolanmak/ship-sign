# shipusign

An open source, self-hosted **DocuSign alternative**. Send someone a link to a PDF, let them sign it in the browser, and get the signed copy by email. It runs in your own AWS account, and comes with a skill so Claude Code can send documents for you.

1. You run one command with a PDF and the email of whoever should sign. It prints a private link. It emails nobody.
2. They open the link, type their email, and get a 6-digit code. Emails that aren't on the list are turned away.
3. They read the PDF, type their name, tick the agreement and click Sign.
4. Their signature, name, title and date go on the signature line. A last page records who signed, when, from which email and IP address, and the original file's SHA-256 fingerprint. Both sides get the signed PDF by email.

## Is it right for you?

**It does:** one PDF, one outside signer, a typed signature, and wording that follows the document ("Sign this NDA").

**It doesn't, on purpose:** accounts and passwords, several signers in order, fillable fields, templates, reminders, or a web admin. It isn't a certificate-based (PAdES or eIDAS qualified) signature. Don't use it for documents that need a notary or witness, or to collect Social Security or bank numbers.

Typed electronic signatures are valid for most business agreements in many places, but rules differ. This isn't legal advice.

## Try it on your computer

Needs Node 22 or newer. No AWS account needed.

    npm ci
    npm run dev                 # sign in as test@example.com; the code prints in the terminal
    npm run dev -- my.pdf       # use your own PDF

## Set it up

You need an AWS account with the [AWS CLI](https://aws.amazon.com/cli/) signed in, [Terraform](https://developer.hashicorp.com/terraform/install) 1.11 or newer, and a domain whose DNS you can edit. For a small business the AWS cost is usually well under a dollar a month.

1. **Settings.** `cp config.example.json config.json`, then fill it in. Git ignores this file.
2. **`npm run setup`** asks AWS for a certificate and permission to email from your domain, then prints four DNS records. Add them at your DNS provider with any proxy turned off.
3. **`npm run deploy`** waits for those records, puts the site up, and prints one last DNS record to add.
4. **Email approval.** New AWS accounts can only email addresses they have verified. In the SES console, choose "Request production access" and say you send sign-in codes and signed copies to people you do business with. Your own domain works right away for testing.

| Setting | What it is |
|---|---|
| `company` | Your name as it appears in your documents. Also used to tell your side of the signature block from theirs |
| `host` | Address for signing pages |
| `mailDomain`, `from` | Domain you send from, and the sending address on it. The address doesn't need an inbox: replies go to `owners` |
| `owners` | Who on your side gets signed copies |
| `timezone` | Used for the date on the signature line |
| `awsAccountId`, `region` | Where it runs. Deploys stop if you're signed in to a different account |
| `name` | Name for the AWS resources |
| `bucket` | Where PDFs are kept. Must be unique across all of AWS |

**Already sending email with SES?** If your domain is already set up in SES, run this after `npm run setup` stops with "already exists", then run setup again:

    terraform -chdir=infra import aws_sesv2_email_identity.mail example.com

## Use it

    node cli/shipusign.mjs preview nda.pdf --type NDA --client "Northwind Traders" --out sample.pdf
    node cli/shipusign.mjs create  nda.pdf --type NDA --client "Northwind Traders" --title "Mutual NDA" --emails ann@northwind.example
    node cli/shipusign.mjs list

Sign your own side before you send it. `--individual` is for people signing for themselves. `--help` shows the rest, including `void`, `resend` and `download`.

**Where the signature goes.** It finds the signature block in two layouts: side by side (each party has its own Signature, Name, Title and Date) and a table with a column per party. For anything else, `layout` shows where the text sits and `--fields` places the signature. Without either, the signature appears only on the last page.

### With Claude Code

    ln -s "$PWD/skill" ~/.claude/skills/shipusign

Then say "send this NDA to Ann for signing". Claude checks the placement, confirms the details with you, and gives you the link.

## Security

- Links have 128 random bits, and opening one still needs a code sent to an allowed email.
- Codes last 10 minutes, work once, and die after five wrong guesses. Each person can get one a minute and five an hour. Only a keyed hash is stored.
- PDFs sit in a private, versioned bucket. The browser gets links to them that last 15 minutes.
- The original's fingerprint is checked before signing, and only one signature is ever accepted.
- Someone who already has a link can find out whether an email is on its list. That is the price of telling people plainly when they mistype.
- **Anyone with broad access to your AWS account can read every document.**

Found a problem? Please use "Report a vulnerability" in the Security tab rather than opening an issue.

## Infrastructure

Lambda and API Gateway serve the site, S3 holds PDFs, DynamoDB holds the lists, codes and signatures, SES sends email. It is all in `infra/`, in Terraform.

`npm run deploy -- --plan` shows changes without making them. A deploy stops if it would delete or replace anything, and the PDFs, table and email domain are also protected in Terraform. Terraform's records live in `<bucket>-tfstate`.

## Limits

- One outside signature per document, and a signed document can't be changed or voided.
- Names need letters the bundled fonts have: Latin with accents, and Cyrillic. Others are asked for Latin letters.
- PDFs up to 15 MB, so the signed copy fits in an email.

## License

MIT. The bundled fonts, Great Vibes and PT Sans, are under the SIL Open Font License (see `assets/`).

Not affiliated with or endorsed by DocuSign, Inc. DocuSign is their trademark.
