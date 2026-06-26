// Telegram front-end for the raffia product studio — conversational wizard.
//
// Flow:  user sends a PHOTO  →  bot asks name / weave-time / weight / color /
// price / palette one question at a time  →  bot renders the card (photo embedded)
// via the same renderCard() pipeline the studio (localhost:4178) uses, saves it to
// the catalog, and sends the finished PNG back.
//
//   bun run src/bot.ts        (needs BOT_TOKEN in .env)
import { resolve, extname } from "node:path";
import {
  PHOTOS_DIR, OUTPUT_DIR, ensureDirs, upsertProduct, makeId, type Product,
} from "./catalog";
import { renderCard } from "./render-card";
import { composeCard } from "./photo-edit";

const TOKEN = process.env.BOT_TOKEN;
const API = `https://api.telegram.org/bot${TOKEN}`;
const FILE_API = `https://api.telegram.org/file/bot${TOKEN}`;

const ALLOWED = new Set(
  (process.env.ALLOWED_CHAT_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean),
);

// ── the wizard questions, asked in order ───────────────────────────────────
type Step = { field: keyof Product; q: string; required?: boolean; palette?: boolean };
const STEPS: Step[] = [
  { field: "name",      q: "✏️ اسم محصول چیه؟", required: true },
  { field: "weaveTime", q: "⏳ چقدر طول کشید تا بافته بشه؟ (مثلا «۳ روز») — یا بنویس «رد»" },
  { field: "weight",    q: "⚖️ وزنش چنده؟ (به گرم) — یا «رد»" },
  { field: "color",     q: "🎨 رنگش چیه؟ — یا «رد»" },
  { field: "material",  q: "🧶 جنسش چیه؟ (مثلا رافیا) — یا «رد»" },
  { field: "price",     q: "💰 قیمتش چنده؟ (تومان) — یا «رد» تا «تماس بگیرید» بخوره" },
];

const PALETTE_MAP: Record<string, string> = {
  tan: "tan", cream: "cream", rust: "rust", forest: "forest",
  "قهوه ای": "tan", "کرم": "cream", "نسکافه ای": "rust", "آجری": "rust",
  "زیتونی": "forest", "سبز": "forest",
};

const SKIP_RE = /^(رد|بعدی|skip|-|\.|خالی|ندارم|نمیدونم)$/i;

function norm(s: string): string {
  return s.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ").trim();
}

// ── per-chat session state ─────────────────────────────────────────────────
type Session = { photo: string; fields: Partial<Product>; step: number };
const sessions = new Map<number, Session>();

/** Advance past any already-answered fields; return the next step to ask, or null when done. */
function nextStep(s: Session): Step | null {
  while (s.step < STEPS.length && s.fields[STEPS[s.step]!.field] != null) s.step++;
  return s.step < STEPS.length ? STEPS[s.step]! : null;
}

const HELP = [
  "سلام 👋 من کارت محصول رافیا می‌سازم.",
  "",
  "۱) یک *عکس* از محصول بفرست.",
  "۲) چند تا سؤال کوتاه می‌پرسم (اسم، زمان بافت، وزن، رنگ، قیمت…).",
  "۳) کارت آماده و مینیمال رو برات می‌فرستم. ✅",
  "",
  "هر سؤالی رو نخواستی، بنویس «رد».  برای شروع دوباره: /cancel",
].join("\n");

// ── telegram helpers (plain fetch, no SDK) ─────────────────────────────────
async function tg(method: string, body: unknown): Promise<any> {
  const res = await fetch(`${API}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function sendText(chatId: number, text: string): Promise<void> {
  await tg("sendMessage", { chat_id: chatId, text, parse_mode: "Markdown" });
}

async function sendCard(chatId: number, pngPath: string, caption: string): Promise<void> {
  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("caption", caption);
  form.append("photo", Bun.file(pngPath), "card.png");
  await fetch(`${API}/sendPhoto`, { method: "POST", body: form });
}

async function downloadPhoto(fileId: string, base: string): Promise<string> {
  const info = await tg("getFile", { file_id: fileId });
  const filePath: string = info?.result?.file_path;
  if (!filePath) throw new Error("getFile failed");
  const ext = extname(filePath) || ".jpg";
  const res = await fetch(`${FILE_API}/${filePath}`);
  const name = `${base}${ext}`;
  await Bun.write(resolve(PHOTOS_DIR, name), await res.arrayBuffer());
  return name;
}

// ── build + send the card from a finished session ──────────────────────────
async function renderAndSend(chatId: number, s: Session): Promise<void> {
  await tg("sendChatAction", { chat_id: chatId, action: "upload_photo" });
  await sendText(chatId, "⏳ دارم کارت رو می‌سازم…");

  const now = Date.now();
  const id = makeId(String(s.fields.name), now);

  // compose the card image: blurred B&W background + sharp colour product,
  // plus the product bounding box for the selection frame
  let photo = s.photo;
  let frame;
  try {
    const ccName = `${id}-cc.png`;
    const r = await composeCard(resolve(PHOTOS_DIR, s.photo), resolve(PHOTOS_DIR, ccName));
    photo = ccName;
    frame = r.frame;
  } catch (e) { console.error("photo compose failed:", e); }

  const product: Product = {
    id,
    name: String(s.fields.name),
    weaveTime: s.fields.weaveTime,
    weight: s.fields.weight,
    color: s.fields.color,
    material: s.fields.material,
    price: s.fields.price,
    palette: s.fields.palette ?? "tan",
    frame,
    brandName: process.env.SHOP_NAME,
    photo,
    createdAt: new Date(now).toISOString(),
  };

  product.card = await renderCard(product);
  await upsertProduct(product);
  sessions.delete(chatId);

  await sendCard(chatId, resolve(OUTPUT_DIR, product.card),
    `✅ «${product.name}» آماده شد و توی کاتالوگ ذخیره شد.\nبرای محصول بعدی، یه عکس جدید بفرست 📷`);
}

// ── ask the current question (or finish) ───────────────────────────────────
async function ask(chatId: number, s: Session): Promise<void> {
  const step = nextStep(s);
  if (!step) { await renderAndSend(chatId, s); return; }
  await sendText(chatId, step.q);
}

// ── per-message handling ───────────────────────────────────────────────────
async function handleMessage(msg: any): Promise<void> {
  const chatId: number = msg.chat.id;

  if (ALLOWED.size && !ALLOWED.has(String(chatId))) {
    console.warn(`⛔ blocked chat ${chatId}`);
    await sendText(chatId, "دسترسی ندارید.");
    return;
  }
  if (!ALLOWED.size) console.log(`ℹ️  message from chat id ${chatId} (set ALLOWED_CHAT_IDS to lock down)`);

  const text: string = (msg.caption ?? msg.text ?? "").trim();

  if (/^\/(start|help)/.test(text)) { await sendText(chatId, HELP); return; }
  if (/^\/cancel/.test(text)) {
    sessions.delete(chatId);
    await sendText(chatId, "باشه، لغو شد. یه عکس بفرست تا از نو شروع کنیم 📷");
    return;
  }

  // a photo starts (or restarts) a session
  if (Array.isArray(msg.photo) && msg.photo.length) {
    const largest = msg.photo[msg.photo.length - 1]; // last = highest resolution
    let photo: string;
    try {
      photo = await downloadPhoto(largest.file_id, `tg-${chatId}-${msg.message_id}`);
    } catch (e) {
      console.error("photo download failed:", e);
      await sendText(chatId, "نتونستم عکس رو بگیرم، یه بار دیگه بفرست.");
      return;
    }
    sessions.set(chatId, { photo, fields: {}, step: 0 });
    await sendText(chatId, "📷 عکس گرفته شد. حالا چند تا سؤال:");
    await ask(chatId, sessions.get(chatId)!);
    return;
  }

  // otherwise, it's an answer to the current question
  const s = sessions.get(chatId);
  if (!s) { await sendText(chatId, "اول یک *عکس* از محصول بفرست 📷"); return; }
  if (!text) { await sendText(chatId, "لطفاً متنی بنویس، یا «رد»."); return; }

  const step = STEPS[s.step];
  if (!step) { await renderAndSend(chatId, s); return; }
  const skip = SKIP_RE.test(norm(text).toLowerCase());
  if (skip && step.required) { await sendText(chatId, "این یکی الزامیه 🙂 " + step.q); return; }

  if (!skip) {
    if (step.palette) s.fields.palette = PALETTE_MAP[norm(text).toLowerCase()] ?? norm(text).toLowerCase();
    else (s.fields as Record<string, string>)[step.field] = norm(text);
  }
  s.step++;
  await ask(chatId, s);
}

// ── long-poll loop ─────────────────────────────────────────────────────────
async function main(): Promise<void> {
  if (!TOKEN) {
    console.error("✗ BOT_TOKEN is not set. Put it in raffia-shop/.env  (BOT_TOKEN=123:abc)");
    process.exit(1);
  }
  ensureDirs();
  const me = await tg("getMe", {});
  if (!me.ok) {
    console.error("✗ getMe failed — token wrong or can't reach api.telegram.org", me);
    process.exit(1);
  }
  console.log(`✓ raffia card bot up as @${me.result.username}`);
  console.log(ALLOWED.size ? `  allowlist: ${[...ALLOWED].join(", ")}` : "  open to all (no ALLOWED_CHAT_IDS set)");

  let offset = 0;
  for (;;) {
    try {
      const res = await tg("getUpdates", { offset, timeout: 30, allowed_updates: ["message"] });
      if (!res.ok) { await Bun.sleep(2000); continue; }
      for (const u of res.result) {
        offset = u.update_id + 1;
        if (!u.message) continue;
        try { await handleMessage(u.message); }
        catch (e) {
          console.error("handler error:", e);
          try { await sendText(u.message.chat.id, `خطا: ${e instanceof Error ? e.message : e}`); } catch {}
        }
      }
    } catch (e) {
      console.error("poll error:", e);
      await Bun.sleep(3000);
    }
  }
}

if (import.meta.main) main();
