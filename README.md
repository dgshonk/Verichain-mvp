# VeriChain

VeriChain keeps an article connected to the pages behind it. Click a highlighted passage, follow the source map, and open the original page.

The idea comes from Ted Nelson’s Project Xanadu: documents should stay linked to their sources, so a reader can see where a claim came from.

## What this version does

- Opens with a curated climate example: “2024 was the hottest year on record.”
- Maps three reports (NASA, NOAA, Copernicus) to four underlying records, including the shared GISTEMP dataset.
- Imports a public HTML article and keeps its inline links.
- Lets you paste text, keep browser links, and attach a source to selected text.
- Follows a linked page with “Trace further,” then lets you choose which of its links to add.
- Saves traces in this browser. Copy or download a numbered citation list.

Imported links are unverified. A link shows that a page points somewhere. It does not prove the claim.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

```bash
npm test
npm start
```

`npm start` builds the reader and serves it on port 3000.

## Limits

- URL import works for public HTML pages. Paywalls, logins, and script-only pages need pasted text.
- The local importer only fetches public addresses. Some development networks rewrite DNS; on those networks, paste the article instead.
- Traces stay in the browser. Export a copy if you want to keep or share one.
