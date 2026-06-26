# raffia-shop — Instagram product-card studio & Telegram bot

A small full-stack tool that turns **one phone photo of a handmade product** into a polished, editorial Instagram product card — driven either by a **conversational Telegram bot** or a local **web studio**.

Built for a real family micro-business (handmade raffia crochet bags & hats). The owner sends a photo, answers a few short questions, and gets back a finished card.

![example card](assets/example-card.png)

## What it does

Send a photo → answer a few questions (name, weave time, weight, colour, price) → get a card where:

- the **whole photo** becomes a sharp **black-and-white background** (scene/model kept, nothing erased),
- a **zoomed, full-colour view of the product** sits in a framed inset (the product is found automatically),
- the frame has a **fixed, uniform border** on all sides, with the brand wordmark, price and specs laid over it.

The same engine powers a **web studio** (drag a photo, fill a form, get the card + a saved catalog entry).

## How it works

```
photo ──► Telegram bot (wizard)  ──┐
                                   ├─► composeCard() ──► renderCard() ──► PNG
photo ──► web studio (form/API)  ──┘   (image pipeline)   (HTML→PNG)
```

- **`src/bot.ts`** — Telegram bot (plain `fetch` long-poll, no SDK). A stateful, one-question-at-a-time wizard with per-chat sessions and an access allowlist.
- **`src/photo-edit.ts`** — the image pipeline. [`rembg`](https://github.com/danielgatis/rembg) finds the product (AI background removal); [ImageMagick](https://imagemagick.org/) builds a 1080×1350 canvas: B&W full-scene background + a colour, uniformly-framed product inset (edge-extended so the border never breaks).
- **`src/render-card.ts` + `src/product-card.html`** — the card is an HTML/CSS template (RTL Persian, Vazirmatn + Cormorant Garamond) rendered to PNG by driving **headless Chrome** via Playwright.
- **`src/server.ts` + `src/admin.html`** — `Bun.serve` HTTP API + a vanilla RTL admin form; saves a JSON catalog.
- **`src/catalog.ts`** — typed product model + JSON store.

## Tech stack

**Bun · TypeScript · Telegram Bot API · Playwright (headless Chrome) · ImageMagick · rembg (ONNX) · HTML/CSS · systemd**

## Run it

```bash
bun install
cp .env.example .env        # add your BOT_TOKEN from @BotFather

bun run src/bot.ts          # the Telegram bot
bun studio                  # the web studio at http://localhost:4178
```

Optional, for the selective-colour cutout:

```bash
python3 -m venv .venv && .venv/bin/pip install "rembg[cli]" "rembg[cpu]"
```

Card rendering uses your system Chrome (`chromium.launch({ channel: "chrome" })`).

## Notes

- Designed for **Persian/RTL** output (Iranian market): تومان pricing, Persian digits, Persian labels.
- Deployable as a **systemd user service** so it auto-starts on boot and restarts on failure.
- No secrets in the repo — `BOT_TOKEN` and all photos/catalog data are git-ignored.

---

*Personal project. Product photos, generated cards and catalog data are intentionally excluded from this repository.*
