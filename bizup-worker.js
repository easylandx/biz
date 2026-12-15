// BizUp worker: Google Maps link or "name, city" -> business data via Google Places API (New).
// Secret: GOOGLE_PLACES_KEY (wrangler secret put GOOGLE_PLACES_KEY). Restrict the key to Places API in Google Cloud.
const ALLOWED = ["https://easylandx.github.io", "http://localhost:8000", "http://127.0.0.1:8000"];
const HOSTS = /(^|\.)(google\.[a-z.]+|goo\.gl|g\.page)$/i;
const FIELDS = "id,displayName,formattedAddress,nationalPhoneNumber,internationalPhoneNumber,websiteUri,googleMapsUri,rating,userRatingCount,regularOpeningHours.weekdayDescriptions,editorialSummary,primaryTypeDisplayName,reviews,photos,location";
const json = (o, status, cors) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...cors } });

async function resolveInput(q) {
  if (!/^https?:\/\//i.test(q)) return { text: q };
  let u = new URL(q);
  if (!HOSTS.test(u.hostname)) throw new Error("Use a Google Maps link, or type the name and city.");
  if (/(goo\.gl|g\.page)$/i.test(u.hostname) || u.searchParams.get("cid")) {
    const r = await fetch(u, { redirect: "follow", headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", "accept-language": "es,en;q=0.8" } });
    u = new URL(r.url);
    if (/^consent\./.test(u.hostname) && u.searchParams.get("continue")) u = new URL(u.searchParams.get("continue"));
  }
  const p = u.searchParams, out = {};
  out.placeId = p.get("placeid") || p.get("query_place_id") || (u.href.match(/ChIJ[\w-]{20,}/) || [])[0];
  const name = (u.pathname.match(/\/place\/([^/]+)/) || [])[1];
  if (name) out.text = decodeURIComponent(name.replace(/\+/g, " "));
  else out.text = p.get("query") || p.get("q") || "";
  const c = u.href.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || u.href.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (c) out.lat = +c[1], out.lng = +c[2];
  if (!out.placeId && !out.text) throw new Error("That link has no business data. Try the name and city, e.g. Café Central, Madrid.");
  return out;
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get("origin") || "", cors = { "access-control-allow-origin": ALLOWED.includes(origin) ? origin : ALLOWED[0], vary: "origin" };
    if (req.method === "OPTIONS") return new Response(null, { headers: { ...cors, "access-control-allow-methods": "GET" } });
    if (origin && !ALLOWED.includes(origin)) return json({ error: "Forbidden" }, 403, cors);
    const url = new URL(req.url), key = env.GOOGLE_PLACES_KEY, lang = url.searchParams.get("lang") === "es" ? "es" : "en";
    if (!key) return json({ error: "Missing GOOGLE_PLACES_KEY" }, 500, cors);
    try {
      const img = url.searchParams.get("img");
      if (img) { // photo proxy, keeps the key private
        if (!origin || !/^places\/[\w-]+\/photos\/[\w-]+$/.test(img)) return json({ error: "Bad photo" }, 400, cors);
        const r = await fetch(`https://places.googleapis.com/v1/${img}/media?maxWidthPx=1000&key=${key}`);
        if (!r.ok) return json({ error: "Photo unavailable" }, 502, cors);
        return new Response(r.body, { status: r.status, headers: { "content-type": r.headers.get("content-type") || "image/jpeg", "cache-control": "no-store", ...cors } });
      }
      const q = (url.searchParams.get("q") || "").trim().slice(0, 300);
      if (!q) return json({ error: "Missing q" }, 400, cors);
      const i = await resolveInput(q), h = { "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELDS, "content-type": "application/json" };
      let place;
      if (i.placeId) {
        const r = await fetch(`https://places.googleapis.com/v1/places/${i.placeId}?languageCode=${lang}`, { headers: h });
        if (r.ok) place = await r.json(); else if (!i.text) throw new Error("That link has no business data. Try the name and city.");
      }
      if (!place && i.text) {
        const body = { textQuery: i.text, languageCode: lang, pageSize: 1 };
        if (i.lat) body.locationBias = { circle: { center: { latitude: i.lat, longitude: i.lng }, radius: 500 } };
        const r = await fetch("https://places.googleapis.com/v1/places:searchText", { method: "POST", headers: { ...h, "X-Goog-FieldMask": FIELDS.split(",").map(f => "places." + f).join(",") }, body: JSON.stringify(body) });
        place = (await r.json()).places?.[0];
      }
      if (!place) return json({ error: lang === "es" ? "No se encontró el negocio. Prueba con nombre y ciudad." : "Business not found. Try the name and city." }, 404, cors);
      return json({
        name: place.displayName?.text || "",
        bio: place.editorialSummary?.text || place.primaryTypeDisplayName?.text || "",
        address: place.formattedAddress || "",
        phone: place.internationalPhoneNumber || place.nationalPhoneNumber || "",
        website: place.websiteUri || "",
        mapsUrl: place.googleMapsUri || "",
        rating: place.rating || 0, count: place.userRatingCount || 0,
        hours: place.regularOpeningHours?.weekdayDescriptions || [],
        reviews: (place.reviews || []).filter(r => r.rating >= 4 && (r.text?.text || "").length > 20).slice(0, 3)
          .map(r => ({ author: r.authorAttribution?.displayName || "Google", rating: r.rating, text: r.text.text })),
        photos: (place.photos || []).slice(0, 8).map(p => p.name)
      }, 200, cors);
    } catch (e) { return json({ error: e.message || "Error" }, 500, cors); }
  }
};
