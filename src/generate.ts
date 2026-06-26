import { chromium } from "playwright";
import { existsSync, mkdirSync } from "node:fs";
import { resolve, extname } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const TEMPLATE = await Bun.file(resolve(ROOT, "src/template.html")).text();

type Palette = { bg: string; fg: string };
const PALETTES: Record<string, Palette> = {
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
  throw new Error(`Unsupported image extension: ${e}`);
}

async function photoDataUrl(path: string): Promise<string> {
  const buf = await Bun.file(path).bytes();
  return `data:${mimeFor(path)};base64,${Buffer.from(buf).toString("base64")}`;
}

async function render(opts: {
  photo: string;
  label: string;
  outName: string;
  palette?: keyof typeof PALETTES;
}) {
  const pal = PALETTES[opts.palette ?? "tan"];
  const html = TEMPLATE
    .replace("__PHOTO__", await photoDataUrl(opts.photo))
    .replace("__LABEL__", opts.label)
    .replace(/__BG__/g, pal.bg)
    .replace(/__FG__/g, pal.fg);

  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ viewport: { width: 1080, height: 1920 } });
  const page = await ctx.newPage();
  await page.setContent(html, { waitUntil: "networkidle" });
  try { await page.evaluate(() => (document as any).fonts.ready); } catch {}

  const outDir = resolve(ROOT, "output");
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
  const outPath = resolve(outDir, `${opts.outName}.png`);
  await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width: 1080, height: 1920 } });
  await browser.close();
  console.log(`wrote ${outPath}`);
  return outPath;
}

// CLI: bun run src/generate.ts <photo> <label> <outName> [palette]
const [photo, label, outName, palette] = process.argv.slice(2);
if (!photo || !label || !outName) {
  console.error("usage: bun run src/generate.ts <photoPath> <label> <outName> [palette]");
  console.error("       palettes: " + Object.keys(PALETTES).join(", "));
  process.exit(1);
}
await render({ photo, label, outName, palette: palette as any });
