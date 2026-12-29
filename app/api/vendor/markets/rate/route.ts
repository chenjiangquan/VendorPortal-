import { requireVendorApi } from "@/lib/permissions";
import { currencies } from "@/lib/market-pricing";

export async function GET(req: Request) {
  const ctx = await requireVendorApi();
  if (ctx.error) return ctx.error;
  const query = new URL(req.url).searchParams;
  const base = query.get("base") ?? "",
    quote = query.get("quote") ?? "";
  if (![base, quote].every((v) => Object.values(currencies).includes(v)))
    return new Response(null, { status: 400 });
  try {
    const res = await fetch("https://api.frankfurter.dev/v2/rates?base=" + base + "&quotes=" + quote, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(6000),
    });
    const [row] = await res.json();
    const age = Date.now() - Date.parse(row.date);
    if (
      res.ok &&
      row.base === base &&
      row.quote === quote &&
      Number.isFinite(row.rate) &&
      row.rate > 0 &&
      age >= 0 &&
      age < 7 * 86400000
    )
      return Response.json({ rate: row.rate, date: row.date });
  } catch {}
  return new Response(null, { status: 503 });
}
