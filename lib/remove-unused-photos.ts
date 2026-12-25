import type { createAdminClient } from "@/lib/supabase/admin";

export async function removeUnusedPhotos(db: ReturnType<typeof createAdminClient>, vendor: string, paths: Set<string>, migratedIds: string[] = []) {
  if (!paths.size) return;
  // A copied image can also be referenced by URL or inside an unfinished change request.
  for (const [table, fields] of [
    ["product_images", "id,storage_path,url"],
    ["product_autosaves", "snapshot->product_images"],
    ["product_change_requests", "proposed_data"]
  ]) {
    for (let offset = 0; paths.size; offset += 500) {
      let query = db.from(table).select(fields).eq("vendor_id", vendor);
      if (table === "product_change_requests") query = query.eq("status", "pending");
      const { data, error } = await query.order("id").range(offset, offset + 499);
      if (error) throw error;
      const references = JSON.stringify(table === "product_images"
        ? data.filter(row => !("id" in row && migratedIds.includes(String(row.id)))) : data);
      for (const path of paths) if (references.includes(path)) paths.delete(path);
      if (data.length < 500) break;
    }
  }
  const files = [...paths];
  for (let i = 0; i < files.length; i += 500) {
    const { error } = await db.storage.from("product-images").remove(files.slice(i, i + 500));
    if (error) throw error;
  }
}
