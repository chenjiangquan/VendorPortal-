// Loopback-only development dependencies. Nothing in the deployed application imports this file.
import http from "node:http";
import {randomUUID,createHash} from "node:crypto";
import {spawn} from "node:child_process";
import {readFileSync,existsSync} from "node:fs";
import {database,ids} from "./db.mjs";
const store="http://127.0.0.1:3411",portal="http://127.0.0.1:3410";
const {rpc,db,support}=await database();
const products=[
  {id:randomUUID(),title:"Oak Dining Table",sku:"OAK-01",product_images:[],status:"submitted"},
  {id:randomUUID(),title:"Bouclé Lounge Chair",sku:"BCL-02",product_images:[],status:"draft"},
  {id:randomUUID(),title:"Linen Corner Sofa",sku:"LIN-03",product_images:[],status:"rejected"}
];
const orders=[850,520,245].map((amount,i)=>({
  id:randomUUID(),shopify_order_name:"#"+(1082-i),currency:"GBP",ordered_at:new Date(Date.now()-i*86400000),
  status:i===0?"open":"closed",financial_status:"PAID",vendor_subtotal:amount,commission_amount:amount*.05,payout_amount:amount*.95
}));
for(const o of orders)await db.query("insert into vendor_orders values ($1,$2,$3,$4,$5,$6,$7)",
  [ids.factory,o.currency,o.status,o.financial_status,o.vendor_subtotal,o.commission_amount,o.payout_amount]);
const sessions=new Map(), codes=new Map(), letters=new Map();
const directory={"oak-table":[101,"Oak dining table"],"oak-chair":[102,"Oak dining chair"],"unmapped-chair":[103,"Unmapped chair","Unlisted Studio"]};
const accounts=Object.fromEntries(["buyer","buyer2","vendor","vendor2","admin","admin2"].map(n=>[n+"@example.test",{id:ids[n],email:n+"@example.test",aud:"authenticated",role:"authenticated",email_confirmed_at:new Date().toISOString(),app_metadata:{provider:"email"},user_metadata:{},identities:[]}]));
function token(user){
 const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url");
 const access_token=enc({alg:"HS256",typ:"JWT"})+"."+enc({sub:user.id,exp:Math.floor(Date.now()/1000)+3600})+"."+Buffer.from(randomUUID()).toString("base64url");
 sessions.set(access_token,user);return {access_token,refresh_token:randomUUID(),token_type:"bearer",expires_in:3600,user};
}
const liquid=f=>readFileSync(new URL("../../storefront/"+f,import.meta.url),"utf8")
 .replace(/{% if pages\.messages\.template_suffix == 'messages' %}([\s\S]*?){% else %}[\s\S]*?{% endif %}/g,"$1")
 .replaceAll("https://vendors.directsourcehome.com",portal).replaceAll("{{ pages.messages.url }}","/pages/messages").replaceAll("{{ section.id }}","preview").replace(/{% comment %}[\s\S]*?{% endcomment %}/g,"").replace(/{% schema %}[\s\S]*?{% endschema %}/g,"").replace(/{%[^%]*%}/g,"");
const html=s=>'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Storefront preview</title><style>body{margin:0;font:16px system-ui;color:#1b2920}header,main{padding:16px}header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #ddd}a{color:#246143}p{line-height:1.6}</style><header><b>Direct Source Home · Local</b>'+liquid("snippets/dsh-messages-entry.liquid")+"</header><main>"+s+"</main>";
const srv=http.createServer(async(req,res)=>{
 const u=new URL(req.url,store), path=u.pathname;
 const send=(status,data,type="application/json")=>{res.writeHead(status,{"Content-Type":type+"; charset=utf-8","Cache-Control":"no-store"});res.end(type==="application/json"?JSON.stringify(data):data);};
 try{
 if(req.headers.host!==new URL(store).host)return send(403,{});
 const body=[];for await(const chunk of req)body.push(chunk);const b=body.length?JSON.parse(Buffer.concat(body).toString()):{};
 const bearer=req.headers.authorization?.replace(/^Bearer /i,""),user=sessions.get(bearer);
 if(path==="/rest/v1/rpc/vendor_support_box"){
   if(bearer!=="fixture-service")return send(403,{});return send(200,await support(b));
 }
 if(path==="/rest/v1/rpc/message_box"){
   if(bearer!=="fixture-service")return send(403,{});return send(200,await rpc(b));
 }
 if(path==="/auth/v1/otp"){
   if(!accounts[b.email]?.email.startsWith("buyer"))return send(400,{msg:"Use buyer@example.test"});
   const dest=new URL(u.searchParams.get("redirect_to"));if(dest.origin!==portal)return send(400,{});
   const code=randomUUID();codes.set(code,{email:b.email,challenge:b.code_challenge});dest.searchParams.set("code",code);letters.set(b.email,dest.href);return send(200,{});
 }
 if(path==="/auth/v1/token"){
   if(u.searchParams.get("grant_type")==="pkce"){
     const item=codes.get(b.auth_code);
     if(!item||createHash("sha256").update(b.code_verifier).digest("base64url")!==item.challenge)return send(400,{msg:"Invalid link"});
     codes.delete(b.auth_code);return send(200,token(accounts[item.email]));
   }
   if(!/^(vendor|admin)/.test(accounts[b.email]?.email??"")||b.password!=="preview-only")return send(400,{msg:"Invalid login credentials"});
   return send(200,token(accounts[b.email]));
 }
 if(path==="/auth/v1/user")return user?send(200,user):send(401,{msg:"Not logged in"});
 if(path==="/auth/v1/logout"){sessions.delete(bearer);return send(200,{});}
 if(path.startsWith("/rest/v1/")){
   if(!user)return send(403,{});
   if(path.endsWith("/profiles"))return send(200,{id:user.id,role:user.email.startsWith("admin")?"admin":"vendor",email:user.email});
   if(path.endsWith("/app_settings")&&user.email.startsWith("admin")&&u.searchParams.get("key")==="eq.message_support_admin_id")return send(200,[{value:ids.admin}]);
   const vendor=user.id===ids.vendor?ids.factory:ids.factory2;
   if(path.endsWith("/vendors"))return send(200,{id:vendor,user_id:user.id,status:"active",company_name:user.id===ids.vendor?"Sample Oak Furniture":"Sample Studio"});
   if(path.endsWith("/vendor_finance"))return send(200,(await db.query("select * from vendor_finance where vendor_id=$1",[vendor])).rows);
   if(path.endsWith("/vendor_orders")||path.endsWith("/vendor_products")){
     const status=u.searchParams.get("status");
     const rows=(path.endsWith("/vendor_orders")?orders:products).filter(row=>user.id===ids.vendor&&(!status?.startsWith("eq.")||status==="eq."+row.status));
     res.setHeader("Content-Range","*/"+rows.length);
     return send(200,rows);
   }
   return send(200,[]);
 }
 const tpl=(s)=>send(200,html(s),"text/html");
 if(path==="/mail")return tpl("<h2>Local test mailbox</h2>"+[...letters].map(([email,link])=>'<p><a target="_top" href="'+link.replaceAll("&","&amp;")+'">Sign in as '+email+"</a></p>").join(""));
 if(path==="/pages/messages")return tpl(liquid("sections/dsh-buyer-inbox.liquid"));
 const handle=path.split("/").pop().replace(/\.js$/,""),product=Object.hasOwn(directory,handle)&&directory[handle];
 if(path.startsWith("/products/")&&product){
   const vendor=product[2]??"Sample Oak Furniture";
   if(path.endsWith(".js"))return send(200,{id:product[0],handle,title:product[1],vendor,featured_image:null});
   return tpl("<h1>"+product[1]+"</h1><p>"+vendor+"</p>"+liquid("snippets/dsh-product-enquiry.liquid").replace("{{ product.handle | url_encode }}",handle));
 }
 if(path!=="/")return send(404,{});
 return tpl('<h1>Messaging test shop</h1><p><a href="/products/oak-table">Oak dining table</a> · <a href="/products/oak-chair">Oak dining chair</a></p><p>Buyer: buyer@example.test · <a href="/mail">Local test mailbox</a></p><p><a href="'+portal+'/vendor/messages">Supplier inbox</a> · vendor@example.test / preview-only</p>');
 }catch(e){return send(400,{code:e.code??"fixture_error",message:e.message});}
});
await new Promise((resolve,reject)=>srv.once("error",reject).listen(3411,"127.0.0.1",resolve));
const blank=Object.fromEntries((existsSync(".env.local")?readFileSync(".env.local","utf8"):"").split("\n").map(x=>x.match(/^([\w]+)=/)?.[1]).filter(Boolean).map(x=>[x,""]));
const child=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--webpack","-H","127.0.0.1","-p","3410"],{stdio:"inherit",env:{...process.env,...blank,
 NEXT_PUBLIC_SUPABASE_URL:store,NEXT_PUBLIC_SUPABASE_ANON_KEY:"fixture-anon",SUPABASE_SERVICE_ROLE_KEY:"fixture-service",MESSAGE_PORTAL_ORIGIN:portal,MESSAGE_STOREFRONT_ORIGIN:store,MESSAGE_RESEND_API_KEY:"",MESSAGE_EMAIL_FROM:""}});
console.log("Local storefront:",store,"| Inbox:",portal+"/messages");
for(const signal of ["SIGTERM","SIGINT"])process.on(signal,()=>child.kill(signal));
child.on("exit",async(code)=>{srv.close();await db.close();process.exit(code??0);});
