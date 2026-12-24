import { test } from "node:test";
import assert from "node:assert/strict";
import { database,ids } from "./db.mjs";
import { vendorChatEmail } from "../../lib/inbox-email.ts";

test("vendor support is private, with one admin email per unread batch", async () => {
  const {db,support,rpc}=await database();
  const vendor=(task,extra={})=>support({actor:ids.vendor,side:"vendor",task,...extra});
  const admin=(task,extra={})=>support({actor:ids.admin,side:"admin",task,...extra});
  try {
    assert.deepEqual(await vendor("history"),[]);
    const {contact:peer,recipient,id}=await vendor("send",{note:"Help"});
    assert.equal(recipient,"admin@example.test");
    const email=vendorChatEmail(peer,id,"https://portal.test");
    assert.ok(email.html.includes("https://portal.test/admin/messages?contact="+peer));
    assert.ok(email.text.includes("Reply to vendor"));
    assert.equal((await vendor("send",{note:"More"})).recipient,undefined);
    const third=await vendor("send",{note:"Details"});
    assert.equal(third.recipient,undefined);
    assert.equal(await admin("unread"),3);
    assert.equal((await admin("threads"))[0].name,"Sample Oak Furniture");
    assert.deepEqual(await rpc({actor:ids.admin,side:"admin",task:"threads"}),[]);
    assert.deepEqual(await vendor("history",{actor:ids.vendor2}),[]);
    await assert.rejects(vendor("history",{actor:ids.vendor2,peer}),{code:"42501"});
    await assert.rejects(admin("history",{actor:ids.admin2,peer}),{code:"42501"});
    await assert.rejects(admin("send",{actor:ids.vendor,peer,note:"test"}),{code:"42501"});
    await admin("read",{peer,cursor_id:third.id});
    assert.equal(await admin("unread"),0);
    const reply=await admin("send",{peer,note:"We can help."});
    assert.equal(reply.recipient,undefined);
    assert.equal(await vendor("unread"),1);
    assert.equal((await vendor("history")).at(-1).body,"We can help.");
    await vendor("read",{cursor_id:reply.id});
    assert.equal(await vendor("unread"),0);
    assert.equal((await vendor("send",{note:"Thanks"})).recipient,recipient);
    await db.exec("update public.vendors set status='suspended'");
    await assert.rejects(vendor("send",{note:"Hello"}));
    await db.exec("set role authenticated");
    await assert.rejects(admin("threads"),{code:"42501"});
    await assert.rejects(db.query("select * from public.vendor_support_messages"),{code:"42501"});
  } finally { await db.close(); }
});

test("finance separates sellers and currencies, excluding cancelled, unpaid and refund orders",async()=>{
  const {db}=await database();
  try {
    await db.query(`insert into vendor_orders values
      ($1,'GBP','open','PAID',100,2,98),($1,'GBP','closed','paid',50,2.5,47.5),
      ($1,'GBP','cancelled','PAID',10,1,9),($1,'GBP','open','PENDING',10,1,9),
      ($1,'GBP','open','REFUNDED',10,1,9),($1,'GBP','open','PARTIALLY_REFUNDED',10,1,9),
      ($1,'USD','open','PAID',20,1,19),($2,'GBP','open','PAID',20,1,19)`,[ids.factory,ids.factory2]);
    const {rows}=await db.query("select * from vendor_finance where vendor_id=$1 order by currency",[ids.factory]);
    assert.equal(rows.length,2);
    assert.deepEqual(rows.map(r=>[r.currency,+r.orders,+r.gross,+r.commission,+r.estimated,+r.partial_refunds]),
      [["GBP",2,150,4.5,145.5,1],["USD",1,20,1,19,0]]);
  } finally { await db.close(); }
});

test("real inbox migration: pairing, snapshots, unread cursors, isolation and grants",async()=>{
 const {db,rpc}=await database();
 try {
 const buyer=(task,extra={})=>rpc({actor:ids.buyer,side:"buyer",task,peer:ids.factory,...extra});
 const vendor=(task,extra={})=>rpc({actor:ids.vendor,side:"vendor",task,peer:ids.buyer,...extra});
 const card={title:"Oak Table",gid:"gid://shopify/Product/100",seller:"Sample Oak Furniture",url:"https://example.test/products/oak",image:null};
 assert.equal((await buyer("directory",{search_term:"Studio"}))[0].id,ids.factory2);
 assert.equal((await buyer("contact")).name,"Sample Oak Furniture");
 assert.equal((await buyer("resolve",{card})).id,ids.factory);
 assert.equal((await buyer("send",{note:"General enquiry"})).contact,ids.buyer);
 await buyer("send",{card,note:"About this table"});
 await buyer("send",{card:{...card,title:"Chair"},note:"And this chair"});
 assert.equal((await buyer("threads")).length,1);
 const inbox=await vendor("threads");assert.equal(inbox[0].unread,3);assert.equal(await vendor("unread"),3);
 const rows=await vendor("history");assert.deepEqual(rows.map(x=>x.product?.title??null),[null,"Oak Table","Chair"]);
 await vendor("read",{cursor_id:rows.at(-1).id});assert.equal((await vendor("threads"))[0].unread,0);assert.equal(await vendor("unread"),0);
 assert.equal((await vendor("send",{note:"Yes, both are available."})).contact,ids.factory);assert.equal((await buyer("threads"))[0].unread,1);
 assert.deepEqual(await buyer("threads",{actor:ids.buyer2}),[]);
 assert.deepEqual(await vendor("threads",{actor:ids.vendor2}),[]);
 await assert.rejects(vendor("history",{actor:ids.vendor2}),{code:"42501"});
 await assert.rejects(vendor("send",{actor:ids.vendor2,note:"not my customer"}),{code:"42501"});
 await assert.rejects(buyer("send",{peer:ids.factory2,note:"wrong factory",card}),{code:"22023"});
 assert.equal((await buyer("history",{cursor_id:rows[1].id})).length,1);
 await db.exec("set role authenticated");
 await assert.rejects(buyer("threads"),{code:"42501"});
 await assert.rejects(db.query("select * from public.inbox_messages"),{code:"42501"});
 }finally{await db.close();}
});

test("unmatched enquiries reach only the assigned admin, with a separate thread and read cursors",async()=>{
  const {db,rpc}=await database();
  let contact;
  const buyer=(task,extra={})=>rpc({actor:ids.buyer,side:"buyer",task,peer:contact,...extra});
  const admin=(task,extra={})=>rpc({actor:ids.admin,side:"admin",task,peer:contact,...extra});
  const card={gid:"gid://shopify/Product/99",seller:"Unregistered company",title:"Chair"};
  try{
    const brand=await buyer("resolve",{peer:null,card});
    contact=brand.id;
    assert.equal(brand.name,card.seller);
    assert.notEqual(contact,ids.admin);
    assert.equal((await buyer("resolve",{peer:null,card:{...card,gid:"another",seller:" Unregistered Company "}})).id,contact);
    assert.deepEqual(await admin("threads"),[]);
    assert.deepEqual(await buyer("history"),[]);
    await assert.rejects(buyer("send",{actor:ids.buyer2,note:"Not my thread"}),{code:"22023"});
    const first=await buyer("send",{card,note:"Who makes this chair?"});
    assert.equal(first.recipient,"admin@example.test");
    await buyer("send",{peer:ids.factory,note:"Separate vendor conversation"});
    assert.equal((await admin("threads")).length,1);
    assert.equal((await admin("history"))[0].product.title,"Chair");
    assert.equal(await admin("unread"),1);
    await admin("read",{cursor_id:first.id});
    assert.equal(await admin("unread"),0);
    const reply=await admin("send",{note:"We will check."});
    assert.equal(reply.contact,contact);
    assert.equal(reply.recipient,"buyer@example.test");
    assert.equal((await buyer("contact")).name,card.seller);
    assert.equal((await buyer("history")).at(-1).sender,"vendor");
    assert.equal(await buyer("unread"),1);
    assert.equal((await buyer("threads")).length,2);
    assert.equal((await rpc({actor:ids.vendor,side:"vendor",task:"history",peer:ids.buyer})).length,1);
    await assert.rejects(admin("history",{actor:ids.admin2}),{code:"42501"});
    await assert.rejects(admin("threads",{actor:ids.vendor}),{code:"42501"});
    await assert.rejects(admin("send",{peer:ids.buyer2,note:"No such request"}),{code:"42501"});
    await assert.rejects(buyer("send",{card:{...card,seller:"Sample Oak Furniture"},note:"Wrong recipient"}),{code:"22023"});
    const second=await buyer("resolve",{peer:null,card:{...card,seller:"Other Studio"}});
    assert.notEqual(second.id,contact);
    await buyer("send",{peer:second.id,note:"Different brand"});
    await admin("send",{peer:second.id,note:"Different reply"});
    assert.equal((await buyer("history")).length,2);
    assert.equal((await buyer("history",{peer:second.id})).length,2);
    assert.equal((await admin("threads")).length,2);
    const noName=await buyer("resolve",{peer:null,card:{...card,seller:""}});
    assert.equal(noName.name,"Chair");
    assert.notEqual(noName.id,(await buyer("resolve",{peer:null,card:{...card,seller:"",gid:"another"}})).id);
    await db.query("update public.vendors set shopify_vendor_name='Shared'");
    assert.equal((await buyer("resolve",{peer:null,card:{...card,seller:"Shared"}})).name,"Shared");
    await db.query("insert into public.vendor_products values ($1,$2)",[card.gid,ids.factory2]);
    assert.equal((await buyer("resolve",{peer:null,card:{...card,seller:"Shared"}})).id,ids.factory2);
    await db.query("update public.vendors set status='suspended' where id=$1",[ids.factory2]);
    assert.equal((await buyer("resolve",{peer:null,card})).id,contact);
    await db.query("delete from public.app_settings");
    await assert.rejects(buyer("resolve",{peer:null,card}),{code:"P0002"});
    await assert.rejects(admin("threads"),{code:"42501"});
  }finally{await db.close();}
});
