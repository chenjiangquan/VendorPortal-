import assert from "node:assert/strict";
import { test } from "node:test";
import { createClient } from "@supabase/supabase-js";
import { brandReplyEmail, vendorEnquiryEmail } from "../../lib/inbox-email.ts";
import { database,ids } from "./db.mjs";

test("buyer reply notifications share one stable email per brand, recipient and UTC day",()=>{
  const build=(email,brand,date)=>brandReplyEmail(email,brand,"https://portal.example",new Date(date));
  const a=build("buyer@example.test","brand-a","2026-12-03T00:00Z");
  assert.deepEqual(a,build("buyer@example.test","brand-a","2026-12-03T23:59Z"));
  assert.notEqual(a.key,build("buyer@example.test","brand-a","2026-12-04T00:00Z").key);
  assert.notEqual(a.key,build("other@example.test","brand-a","2026-12-03T12:00Z").key);
  assert.notEqual(a.key,build("buyer@example.test","brand-b","2026-12-03T12:00Z").key);
  assert.ok(!a.key.includes("buyer@example.test"));
  assert.ok(a.text.includes("https://portal.example/messages?contact=brand-a"));
});

test("vendor alerts only for the first unread enquiry per buyer and factory",async()=>{
  const {db,rpc}=await database();
  try{
    const client=createClient("https://example.test","fixture",{global:{fetch:async url=>{
      const {pathname,searchParams:q}=new URL(url);
      assert.equal(pathname,"/rest/v1/inbox_threads");
      assert.equal(q.get("select"),"vendor_read,inbox_messages(id)");
      assert.equal(q.get("inbox_messages.sender"),"eq.buyer");
      assert.equal(q.get("inbox_messages.order"),"id.desc");
      assert.equal(q.get("inbox_messages.limit"),"1");
      const {rows}=await db.query(`select vendor_read,
        (select max(m.id) from public.inbox_messages m where m.thread_id=t.id and m.sender='buyer' and m.id<$3) as previous
        from public.inbox_threads t where buyer_id=$1 and vendor_id=$2`,
        [q.get("buyer_id").slice(3),q.get("vendor_id").slice(3),q.get("inbox_messages.id").slice(3)]);
      const {vendor_read,previous}=rows[0];
      return Response.json({vendor_read,inbox_messages:previous?[{id:previous}]:[]});
    }}});
    const send=(actor=ids.buyer,peer=ids.factory)=>rpc({actor,peer,side:"buyer",task:"send",note:"Enquiry"});
    const read=id=>rpc({actor:ids.vendor,peer:ids.buyer,side:"vendor",task:"read",cursor_id:id});
    const mail=(m,vendor=ids.factory)=>vendorEnquiryEmail(client,m.contact,vendor,m.id,"https://portal.example");
    const first=await send(),second=await send();
    assert.equal(first.recipient,"vendor@example.test");
    assert.equal(await mail(second),null); // Background jobs need not finish in send order.
    const alert=await mail(first);
    assert.ok(alert.text.endsWith("/vendor/messages?contact="+ids.buyer));
    assert.equal((await mail(first)).key,alert.key);
    assert.ok(await mail(await send(ids.buyer2)));
    assert.ok(await mail(await send(ids.buyer,ids.factory2),ids.factory2));
    await read(first.id);
    assert.equal(await mail(first),null);
    const third=await send();assert.equal(await mail(third),null);
    await read(third.id);
    assert.notEqual((await mail(await send())).key,alert.key);
  }finally{await db.close();}
});
