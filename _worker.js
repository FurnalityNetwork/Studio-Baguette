/* Studio Baguette : API du site (Cloudflare Pages)
   Liaison D1 : DB.
   Formulaire de contact (e-mail via Resend) : secrets RESEND_API_KEY et DEST_EMAIL,
   variable MAIL_FROM (adresse d'expédition d'un domaine validé chez Resend).
   Tant que ces trois réglages ne sont pas tous faits, le formulaire propose de copier le message. */
const QUERIES = {
  "/api/sb/productions": "SELECT * FROM sb_productions WHERE visible = 1 ORDER BY ordre, titre",
  "/api/sb/equipe": "SELECT * FROM sb_equipe WHERE visible = 1 ORDER BY ordre, pseudo",
  "/api/sb/liens": "SELECT id, label, url FROM sb_footer_links ORDER BY id"
};

const json = (data, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

/* Adresse d'un lien : accepte « instagram.com/x » (ajoute https://) et une adresse e-mail (mailto:) ; sinon vide = lien ignoré */
const fixUrl = (u) => {
  u = String(u || "").trim();
  if (/^(https?:\/\/|mailto:)/i.test(u)) return u;
  if (/^@?[^\s@\/:]+@[^\s@\/:]+\.[^\s@\/:]+$/.test(u)) return "mailto:" + u.replace(/^@/, "");
  if (/^(www\.)?[^\s@\/:]+\.[a-z]{2,}(\/\S*)?$/i.test(u)) return "https://" + u;
  return "";
};
const fixLinks = (arr) => arr.map((l) => ({ ...l, url: fixUrl(l?.url) })).filter((l) => l.url);

const list = (v) => {
  if (!v) return [];
  try { const a = JSON.parse(v); if (Array.isArray(a)) return a; } catch {}
  return String(v).split(",").map((x) => x.trim()).filter(Boolean); // accepte aussi "A, B, C"
};

async function catalogue(env, path) {
  const { results } = await env.DB.prepare(QUERIES[path]).all();
  if (path === "/api/sb/productions") {
    for (const p of results) {
      p.equipe = list(p.equipe);
      p.liens = fixLinks(list(p.liens)).filter((l) => /^https?:\/\//i.test(l.url));
      p.vedette = Boolean(p.vedette);
    }
  }
  if (path === "/api/sb/equipe") {
    // liste blanche : une colonne ajoutée plus tard à la table ne sera pas publiée
    return json(results.map(({ id, nom, pseudo, role, bio, photo, infos, reseaux }) => ({
      id, nom, pseudo, role, bio, photo, infos,
      reseaux: fixLinks(list(reseaux))
    })));
  }
  if (path === "/api/sb/liens") return json(fixLinks(results));
  return json(results);
}

async function contact(request, env, url) {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  if (request.headers.get("Origin") !== url.origin) return json({ error: "origin" }, 403);
  const body = await request.json().catch(() => null);
  const text = body?.text;
  if (typeof text !== "string" || !text || text.length > 5000) return json({ error: "message" }, 400);
  const sender = String(env.MAIL_FROM || "").trim();
  if (!env.RESEND_API_KEY || !env.DEST_EMAIL || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(sender)) return json({ error: "not_configured" }, 503);
  const mail = {
    from: `Studio Baguette <${sender}>`,
    to: [env.DEST_EMAIL],
    subject: "Nouvelle demande de production",
    text
  };
  const from = body.data?.contact;
  if (typeof from === "string" && /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(from)) mail.reply_to = from;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(mail)
  });
  return res.ok ? json({ ok: true }) : json({ error: "send" }, 502);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (Object.hasOwn(QUERIES, url.pathname)) return await catalogue(env, url.pathname);
      if (url.pathname === "/api/contact") return await contact(request, env, url);
    } catch (e) {
      console.error(e);
      return json({ error: "server" }, 500);
    }
    return env.ASSETS.fetch(request);
  }
};
