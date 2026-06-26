import { resolve } from "node:path";
import { existsSync, mkdirSync } from "node:fs";

export const ROOT = resolve(import.meta.dir, "..");
export const DATA_DIR = resolve(ROOT, "data");
export const PHOTOS_DIR = resolve(ROOT, "photos");
export const OUTPUT_DIR = resolve(ROOT, "output");
const CATALOG_PATH = resolve(DATA_DIR, "catalog.json");

export type Product = {
  id: string;
  name: string;
  /** کیف / کلاه / ... */
  type?: string;
  /** free text e.g. "۳ روز" or "۲۰ ساعت" */
  weaveTime?: string;
  /** toman, free text allowed (e.g. "توافقی") */
  price?: string;
  /** grams */
  weight?: string;
  /** cm */
  height?: string;
  /** cm */
  width?: string;
  material?: string;
  color?: string;
  notes?: string;
  /** filename stored under photos/ */
  photo?: string;
  /** filename stored under output/ */
  card?: string;
  palette?: string;
  /** product bounding box (fractions of the 1080×1350 card) for the selection frame */
  frame?: { x: number; y: number; w: number; h: number };
  brandName?: string;
  brandTag?: string;
  handle?: string;
  createdAt: string;
};

export function ensureDirs() {
  for (const d of [DATA_DIR, PHOTOS_DIR, OUTPUT_DIR]) {
    if (!existsSync(d)) mkdirSync(d, { recursive: true });
  }
}

export async function loadCatalog(): Promise<Product[]> {
  if (!existsSync(CATALOG_PATH)) return [];
  try {
    return JSON.parse(await Bun.file(CATALOG_PATH).text()) as Product[];
  } catch {
    return [];
  }
}

export async function saveCatalog(items: Product[]): Promise<void> {
  ensureDirs();
  await Bun.write(CATALOG_PATH, JSON.stringify(items, null, 2));
}

/** Insert or replace by id. */
export async function upsertProduct(p: Product): Promise<Product[]> {
  const items = await loadCatalog();
  const i = items.findIndex((x) => x.id === p.id);
  if (i >= 0) items[i] = p;
  else items.unshift(p);
  await saveCatalog(items);
  return items;
}

export async function deleteProduct(id: string): Promise<Product[]> {
  const items = (await loadCatalog()).filter((x) => x.id !== id);
  await saveCatalog(items);
  return items;
}

/** url-safe short id without Math.random (slug from name + time). */
export function makeId(name: string, now: number): string {
  const slug = (name || "item")
    .toLowerCase()
    .replace(/[^a-z0-9؀-ۿ]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24) || "item";
  return `${slug}-${now.toString(36)}`;
}
