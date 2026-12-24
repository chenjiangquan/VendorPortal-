import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const store="http://127.0.0.1:3411",portal="http://127.0.0.1:3410";

test("seller help reaches only the support inbox and a reply arrives in the open widget", {timeout:90000},async()=>{
 const browser=await chromium.launch({channel:"chrome",headless:true});
 try {
   async function login(name){
     const page=await browser.newPage();
     const res=await page.request.post(portal+"/api/auth/login",{data:{email:name+"@example.test",password:"preview-only"}});
     assert.equal(res.status(),200);
     return page;
   }
   const seller=await login("vendor"), admin=await login("admin");
   await seller.goto(portal+"/vendor/finance");
   await seller.getByText(/GBP\s*1,615\.00/).waitFor();
   await seller.locator("nav summary").click();
   assert.equal(await seller.locator('nav a[href="/vendor/settings"]').count(),0);
   assert.deepEqual(await seller.locator("nav details a").allTextContents(),["Contact Us","Help Centre"]);
   await seller.locator("nav details a").first().click();
   await seller.getByLabel("Subject").selectOption("finance");
   const message=seller.locator('textarea[name="message"]');
   await message.fill("Question about commission");
   const send=seller.getByRole("button",{name:"Send email"});
   await send.click();
   await seller.getByRole("alert").waitFor();
   assert.equal(await message.inputValue(),"Question about commission");
   await seller.route("**/api/vendor/contact",route=>route.fulfill({status:204}));
   await send.click();
   await seller.getByText(/Email sent/).waitFor();
   assert.equal(await message.inputValue(),"");
   await seller.getByRole("button",{name:"DSH Seller Support"}).click();
   const question="Commission question "+Date.now(), answer="See Finance "+Date.now();
   const input=seller.locator("#vendor-chat-body");
   await input.fill("First message");
   await input.press("Enter");
   await seller.getByText("Automatic reply").waitFor();
   await input.fill(question);
   await input.press("Enter");
   await seller.getByRole("dialog").getByText(question).waitFor();
   await seller.keyboard.press("Escape");
   await seller.getByRole("button",{name:"DSH Seller Support"}).click();
   await seller.getByRole("dialog").getByText(question).waitFor();
   assert.equal(await seller.getByText("Automatic reply").count(),1);
   const threads=await (await admin.request.get(portal+"/api/messages/admin?task=threads")).json();
   const thread=threads.find(t=>t.preview===question);
   assert.ok(thread.support && thread.unread>=1);
   await admin.goto(portal+"/admin/messages?contact="+thread.id);
   await admin.getByRole("article").getByText(question).waitFor();
   await admin.locator("#message-body").fill(answer);
   await admin.locator("#message-body").press("Enter");
   await seller.bringToFront();
   await seller.getByRole("dialog").getByText(answer).waitFor();
   const inbox=await (await seller.request.get(portal+"/api/messages/vendor?task=threads")).json();
   assert.ok(!inbox.some(t=>t.id===thread.id));
 } finally {await browser.close();}
});

test("storefront header, two product cards, one supplier thread and a private reply", {timeout:150000}, async()=>{
 const browser=await chromium.launch({channel:"chrome",headless:true});
 try {
 const buyer=await browser.newContext(), page=await buyer.newPage();
 page.on("pageerror",e=>console.error("Local storefront error:",e.message));
 page.on("requestfailed",r=>{if(r.url().includes("/_next/static/"))console.error("Local asset failed:",new URL(r.url()).pathname);});
 const inbox=()=>page.frameLocator('iframe[title="My messages"][id]');
 const txt=String(Date.now());
 async function assertUnread(badge){
   await badge.waitFor({state:"visible"});
   assert.equal(await badge.evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(185, 28, 28)");
 }
 await page.goto(store);
 await page.getByRole("link",{name:/My messages/}).click();
 await inbox().getByLabel("Email address").fill("buyer@example.test");
 await inbox().getByRole("button",{name:"Email me a sign-in link"}).click();
 await inbox().getByText(/Check your email/).waitFor();
 await page.goto(store+"/mail");
 await page.getByRole("link",{name:"Sign in as buyer@example.test"}).click();
 await inbox().getByRole("button",{name:"New message"}).click();
 await inbox().getByLabel("Search suppliers").fill("Oak");
 await inbox().getByRole("button",{name:"Sample Oak Furniture",exact:true}).click();
 async function send(root,body,keyboard=false){
   const field=root.getByLabel("Message",{exact:true});
   await field.fill(body);
   if(keyboard){
     await field.press("Shift+Enter");
     assert.equal(await field.inputValue(),body+"\n");
     await field.dispatchEvent("keydown",{key:"Enter",isComposing:true,bubbles:true,cancelable:true});
     assert.equal(await field.inputValue(),body+"\n");
     await field.press("Enter");
   }else await root.getByRole("button",{name:"Send",exact:true}).click();
   await root.getByText(body,{exact:true}).last().waitFor();
 }
 await send(inbox(),"Catalogue enquiry "+txt,true);
 const chat=()=>page.frameLocator('dialog iframe[title="Brand conversation"]');
 const lists=[];
 const track=req=>{if(["threads","directory"].includes(new URL(req.url()).searchParams.get("task")))lists.push(req.url());};
 for(const [handle,title] of [["oak-table","Oak dining table"],["oak-chair","Oak dining chair"]]){
   await page.goto(store+"/products/"+handle);
   page.on("request",track);
   assert.equal(await page.locator("dialog iframe").count(),0);
   await page.getByRole("link",{name:"Message brand"}).click();
   await chat().getByRole("heading",{name:"Sample Oak Furniture"}).waitFor();
   await chat().getByText("Catalogue enquiry "+txt,{exact:true}).waitFor();
   await chat().getByRole("link",{name:title}).first().waitFor();
   await send(chat(),title+" enquiry "+txt,true);
   await page.getByRole("button",{name:"Close conversation"}).click();
   await page.locator("dialog iframe").waitFor({state:"detached"});
   assert.equal(page.url(),store+"/products/"+handle);
   page.off("request",track);
 }
 assert.deepEqual(lists,[]);
 const buyerSummary=await buyer.request.get(portal+"/api/messages/buyer?task=threads");
 assert.equal((await buyerSummary.json()).length,1);
 await page.goto(store);
 async function supplier(email){
   const ctx=await browser.newContext();const r=await ctx.request.post(portal+"/api/auth/login",{data:{email,password:"preview-only"}});
   assert.equal(r.status(),200);return ctx;
 }
 const vendor=await supplier("vendor@example.test");const back=await vendor.newPage();
 await back.goto(portal+"/vendor/messages");
 await assertUnread(back.locator('nav a[href="/vendor/messages"]').getByText(/^\d+\+?$/));
 await assertUnread(back.getByRole("button",{name:/Buyer 00000000/}).getByText(/^\d+$/));
 await back.getByRole("button",{name:/Buyer 00000000/}).click();
 await back.getByRole("link",{name:"Oak dining chair"}).first().waitFor();
 await back.getByRole("link",{name:"Oak dining table"}).first().waitFor();
 for(const viewport of [{width:1722,height:1294},{width:390,height:844}]){
   await back.setViewportSize(viewport);
   const bounds=await back.locator("main article").evaluate(el=>{
     const r=el.getBoundingClientRect(),list=el.previousElementSibling.getBoundingClientRect(),top=document.querySelector("header").getBoundingClientRect();
     return {left: innerWidth>=768?list.left:r.left,right:r.right,top:r.top,headerBottom:top.bottom,bottom:r.bottom,
       composer:el.querySelector("form").getBoundingClientRect().bottom,sidebar:document.querySelector("aside").getBoundingClientRect().right};
   });
   assert.ok(Math.abs(bounds.left-bounds.sidebar)<2 && Math.abs(bounds.top-bounds.headerBottom)<2);
   assert.ok(Math.abs(bounds.right-viewport.width)<2 && Math.abs(bounds.bottom-viewport.height)<2 && Math.abs(bounds.composer-viewport.height)<2);
 }
 await send(back,"Yes, we can supply both. "+txt,true);
 const other=await supplier("vendor2@example.test");
 assert.deepEqual(await (await other.request.get(portal+"/api/messages/vendor?task=threads")).json(),[]);
 const peer=(await (await vendor.request.get(portal+"/api/messages/vendor?task=threads")).json())[0].id;
 assert.equal((await other.request.post(portal+"/api/messages/vendor",{headers:{Origin:portal},data:{task:"send",peer,body:"Not my buyer"}})).status(),403);
 await page.setViewportSize({width:390,height:844});
 await page.goto(store);
 await assertUnread(page.locator(".dsh-inbox-entry small"));
 await page.getByRole("link",{name:/My messages/}).click();
 await assertUnread(inbox().getByRole("button",{name:/Sample Oak Furniture/}).getByText(/^\d+$/));
 await inbox().getByRole("button",{name:/Sample Oak Furniture/}).click();
 await inbox().getByText("Yes, we can supply both. "+txt,{exact:true}).last().waitFor();
 const contact=(await buyerSummary.json())[0].id;
 await page.goto(store+"/pages/messages?contact="+contact);
 await inbox().getByRole("heading",{name:"Sample Oak Furniture"}).waitFor();
 await inbox().getByText("Yes, we can supply both. "+txt,{exact:true}).last().waitFor();
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 } finally {await browser.close();}
});

test("email sign-in from the product returns to the same brand dialog", {timeout:90000},async()=>{
 const browser=await chromium.launch({channel:"chrome",headless:true});
 try{
   const page=await browser.newPage({viewport:{width:390,height:844}});
   await page.goto(store+"/products/oak-table");
   await page.getByRole("link",{name:"Message brand"}).click();
   const frame=page.frameLocator('dialog iframe');
   await frame.getByLabel("Email address").fill("buyer2@example.test");
   await frame.getByRole("button",{name:"Email me a sign-in link"}).click();
   await frame.getByText(/Check your email/).waitFor();
   await page.goto(store+"/mail");
   await page.getByRole("link",{name:"Sign in as buyer2@example.test"}).click();
   await frame.getByRole("heading",{name:"Sample Oak Furniture"}).waitFor();
   assert.equal(page.url(),store+"/products/oak-table#message-brand");
   await page.getByRole("button",{name:"Close conversation"}).click();
   await page.waitForURL(store+"/products/oak-table");
   await page.locator("dialog iframe").waitFor({state:"detached"});
   await page.goto(store+"/products/unmapped-chair");
   await page.getByRole("link",{name:"Message brand"}).click();
   await frame.getByRole("heading",{name:"Unlisted Studio"}).waitFor();
   assert.equal(await frame.getByText(/support team|couldn’t be matched/i).count(),0);
   const question="Unmatched product enquiry "+Date.now(),reply="Support reply "+Date.now();
   await frame.getByLabel("Message",{exact:true}).fill(question);
   await frame.getByLabel("Message",{exact:true}).press("Enter");
   await frame.getByText(question,{exact:true}).waitFor();
   const admin=await browser.newPage();
   assert.equal((await admin.request.post(portal+"/api/auth/login",{data:{email:"admin@example.test",password:"preview-only"}})).status(),200);
   await admin.goto(portal+"/admin/messages");
   await admin.locator('nav a[href="/admin/messages"]').waitFor();
   await admin.getByRole("button",{name:new RegExp(question)}).click();
   await admin.getByRole("link",{name:"Unmapped chair"}).first().waitFor();
   await admin.getByLabel("Message",{exact:true}).fill(reply);
   await admin.getByLabel("Message",{exact:true}).press("Enter");
   await frame.getByText(reply,{exact:true}).waitFor();
   await page.goto(store+"/pages/messages");
   const inbox=page.frameLocator('iframe[title="My messages"][id]');
   await inbox.getByRole("button",{name:/Unlisted Studio/}).click();
   await inbox.getByRole("heading",{name:"Unlisted Studio"}).waitFor();
   await inbox.getByRole("article").getByText(reply,{exact:true}).waitFor();
 }finally{await browser.close();}
});
