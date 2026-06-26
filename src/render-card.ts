import { chromium } from "playwright";
import { resolve, extname } from "node:path";
import { ROOT, OUTPUT_DIR, PHOTOS_DIR, ensureDirs, type Product } from "./catalog";

const TEMPLATE = await Bun.file(resolve(ROOT, "src/product-card.html")).text();

type Palette = { bg: string; fg: string };
export const PALETTES: Record<string, Palette> = {
  tan:    { bg: "#d4a574", fg: "#2d1810" },
  cream:  { bg: "#e8d5b7", fg: "#3d2614" },
  rust:   { bg: "#b8704a", fg: "#fff8ed" },
  forest: { bg: "#5a6b4c", fg: "#fff8ed" },
};

function mimeFor(path: string): string {
  const e = extname(path).toLowerCase();
  if (e === ".jpg" || e === ".jpeg") return "image/jpeg";
  if (e === ".png") return "image/png";
  if (e === ".webp") return "image/webp";
  if (e === ".gif") return "image/gif";
  throw new Error(`Unsupported image extension: ${e}`);
}

async function photoDataUrl(path: string): Promise<string> {
  const buf = await Bun.file(path).bytes();
  return `data:${mimeFor(path)};base64,${Buffer.from(buf).toString("base64")}`;
}

const TRANSPARENT_PX =
  "data:image/svg+xml;base64," +
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="rgba(0,0,0,0.05)"/></svg>`,
  ).toString("base64");

/** Render a product into output/<id>.png. Returns the output filename. */
export async function renderCard(p: Product): Promise<string> {
  ensureDirs();
  const pal = PALETTES[p.palette ?? "tan"] ?? PALETTES.tan;

  const photoUrl = p.photo
    ? await photoDataUrl(resolve(PHOTOS_DIR, p.photo))
    : TRANSPARENT_PX;

  // strip heavy/irrelevant fields from the injected blob
  const data = {
    name: p.name,
    weaveTime: p.weaveTime,
    price: p.price,
    weight: p.weight,
    height: p.height,
    width: p.width,
    material: p.material,
    color: p.color,
    frame: p.frame,
    brandName: p.brandName,
    brandTag: p.brandTag,
    handle: p.handle,
  };

  const html = TEMPLATE
    .replaceAll("__PHOTO__", photoUrl)
    .replace("/*__DATA__*/ {}", JSON.stringify(data))
    .replace(/__BG__/g, pal.bg)
    .replace(/__FG__/g, pal.fg);

  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1080, height: 1350 } });
    const page = await ctx.newPage();
    await page.setContent(html, { waitUntil: "networkidle" });
    try { await page.evaluate(() => (document as any).fonts.ready); } catch {}
    try { await page.waitForFunction(() => (window as any).__READY__ === true, { timeout: 5000 }); } catch {}

    const outName = `${p.id}.png`;
    const outPath = resolve(OUTPUT_DIR, outName);
    await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width: 1080, height: 1350 } });
    return outName;
  } finally {
    await browser.close();
  }
}

// CLI fallback: bun run src/render-card.ts <id>  (re-renders a stored product)
if (import.meta.main) {
  const id = process.argv[2];
  if (!id) {
    console.error("usage: bun run src/render-card.ts <productId>");
    process.exit(1);
  }
  const { loadCatalog } = await import("./catalog");
  const p = (await loadCatalog()).find((x) => x.id === id);
  if (!p) { console.error(`no product with id ${id}`); process.exit(1); }
  const out = await renderCard(p);
  console.log(`wrote output/${out}`);
}
