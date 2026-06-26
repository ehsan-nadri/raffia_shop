import { resolve, extname, basename } from "node:path";
import { existsSync } from "node:fs";
import {
  ROOT, PHOTOS_DIR, OUTPUT_DIR,
  ensureDirs, loadCatalog, upsertProduct, deleteProduct, makeId,
  type Product,
} from "./catalog";
import { renderCard, PALETTES } from "./render-card";
import { composeCard } from "./photo-edit";

ensureDirs();

const ADMIN_HTML = resolve(ROOT, "src/admin.html");
const PORT = Number(process.env.PORT ?? 4178);

const FIELDS = [
  "name", "type", "weaveTime", "price", "weight", "height", "width",
  "material", "color", "notes", "palette", "brandName", "brandTag", "handle",
] as const;

const ALLOWED_IMG = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

async function serveFile(dir: string, name: string): Promise<Response> {
  let decoded: string;
  try { decoded = decodeURIComponent(name); } catch { return new Response("bad request", { status: 400 }); }
  // basename() strips any directory components, so the file can only resolve inside dir
  const path = resolve(dir, basename(decoded));
  if (!path.startsWith(dir) || !existsSync(path)) return new Response("not found", { status: 404 });
  return new Response(Bun.file(path));
}

async function handleCreate(req: Request): Promise<Response> {
  const form = await req.formData();
  const now = Date.now();

  const fields: Record<string, string> = {};
  for (const k of FIELDS) {
    const v = form.get(k);
    if (typeof v === "string" && v.trim() !== "") fields[k] = v.trim();
  }
  if (!fields.name) return json({ error: "نام محصول لازم است" }, 400);

  const existingId = form.get("id");
  const id = typeof existingId === "string" && existingId ? existingId : makeId(fields.name, now);

  // photo upload (optional on edit, keep previous if absent)
  let photo: string | undefined;
  let frame: Product["frame"];
  const file = form.get("photo");
  if (file instanceof File && file.size > 0) {
    const ext = extname(file.name).toLowerCase();
    if (!ALLOWED_IMG.has(ext)) return json({ error: `فرمت عکس پشتیبانی نمی‌شود: ${ext}` }, 400);
    const orig = `${id}-orig${ext}`;
    await Bun.write(resolve(PHOTOS_DIR, orig), await file.arrayBuffer());
    // compose: blurred B&W background + sharp colour product, plus the frame box
    const composed = `${id}-cc.png`;
    const r = await composeCard(resolve(PHOTOS_DIR, orig), resolve(PHOTOS_DIR, composed));
    photo = composed;
    frame = r.frame;
  } else {
    const prev = (await loadCatalog()).find((x) => x.id === id);
    photo = prev?.photo;
    frame = prev?.frame;
  }

  const product: Product = {
    id,
    name: fields.name,
    type: fields.type,
    weaveTime: fields.weaveTime,
    price: fields.price,
    weight: fields.weight,
    height: fields.height,
    width: fields.width,
    material: fields.material,
    color: fields.color,
    notes: fields.notes,
    palette: fields.palette ?? "tan",
    frame,
    brandName: fields.brandName ?? process.env.SHOP_NAME,
    brandTag: fields.brandTag,
    handle: fields.handle,
    photo,
    createdAt: new Date(now).toISOString(),
  };

  product.card = await renderCard(product);
  await upsertProduct(product);
  return json({ product });
}

Bun.serve({
  port: PORT,
  idleTimeout: 120,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === "/" || path === "/index.html") return new Response(Bun.file(ADMIN_HTML));
    if (path === "/api/products" && req.method === "GET") return json({ products: await loadCatalog() });
    if (path === "/api/products" && req.method === "POST") {
      try { return await handleCreate(req); }
      catch (e) { return json({ error: String(e instanceof Error ? e.message : e) }, 500); }
    }
    if (path.startsWith("/api/products/") && req.method === "DELETE") {
      const id = decodeURIComponent(path.slice("/api/products/".length));
      return json({ products: await deleteProduct(id) });
    }
    if (path.startsWith("/photos/")) return serveFile(PHOTOS_DIR, path.slice("/photos/".length));
    if (path.startsWith("/output/")) return serveFile(OUTPUT_DIR, path.slice("/output/".length));

    return new Response("not found", { status: 404 });
  },
});

console.log(`raffia product studio → http://localhost:${PORT}`);
console.log(`palettes: ${Object.keys(PALETTES).join(", ")}`);
