import { test } from "node:test";
import assert from "node:assert/strict";
import { database,ids } from "./db.mjs";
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
