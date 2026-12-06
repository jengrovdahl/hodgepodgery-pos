# The Hodgepodgery POS

Joint market register for **Hen House & Co** and **Timber & Twine**.

- Pulls each brand's live product list from its own POS backend. Nothing is copied: if you edit a product in Hen House POS or Timber & Twine POS, reload here.
- Product buttons use each brand's color: green for Hen House, pink for Timber & Twine.
- The customer pays once. At checkout, each brand's lines are split out and saved permanently to that brand's own database:
  - **Hen House:** sales list, stock, FIFO inventory lots, and `/sale`, exactly as the Hen House app records them
  - **Timber & Twine:** `/sale`, with the event and creator picked in Setup
- The combined sale also goes into this app's own ledger: on the device first, then the Hodgepodgery Turso database.
- Every sale is saved on the device before anything is sent. It retries every 20 seconds until both brands have it. Sale IDs make every write safe to repeat.
- The Sales tab shows totals per brand, works out who owes whom based on who collected each payment, verifies that every sale is in both brands' records, and exports a CSV.

## One-time setup for the ledger database

```
turso db create hodgepodgery
turso db show hodgepodgery --url        # put this (with https://) in worker/wrangler.toml
turso db tokens create hodgepodgery
cd worker
npx wrangler secret put TURSO_AUTH_TOKEN
npx wrangler deploy
```

The worker creates its own table on first use. Until it's deployed, the app keeps its ledger on the device, and both brands' sales still save normally.

## Rules at a joint market

Use only this app for booth sales. Close Hen House POS on other devices, or reload it after the market. That app saves its whole sales list at once, so a copy left open from before the market could write over the booth sales. If that happens, tap **Verify records** on the Sales tab and the missing sales are re-sent.
