import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

export const ids=Object.fromEntries(["buyer","buyer2","vendor","vendor2","factory","factory2","admin","admin2"].map((s,i)=>[s,"00000000-0000-4000-8000-00000000000"+i]));
export async function database(){
  const db=new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;
    create schema auth;create table auth.users(id uuid primary key,email text);
    create table public.profiles(id uuid primary key references auth.users,role text);
    create table public.app_settings(key text primary key,value jsonb);
    create table public.vendors(id uuid primary key,user_id uuid,status text,company_name text,shopify_vendor_name text,email text);
    create table public.vendor_products(shopify_product_gid text,vendor_id uuid);
    create table public.vendor_orders(vendor_id uuid,currency text,status text,financial_status text,
      vendor_subtotal numeric,commission_amount numeric,payout_amount numeric);`);
  for(const name of ["buyer","buyer2","vendor","vendor2","admin","admin2"])
    await db.query("insert into auth.users values ($1,$2)",[ids[name],name+"@example.test"]);
  for(const [name,account,seller] of [["factory","vendor","Sample Oak Furniture"],["factory2","vendor2","Sample Studio"]])
    await db.query("insert into public.vendors values ($1,$2,'active',$3,$3,$4)",[ids[name],ids[account],seller,account+"@example.test"]);
  await db.exec(await readFile(new URL("../../supabase/migrations/012_buyer_messages.sql",import.meta.url),"utf8"));
  await db.exec(await readFile(new URL("../../supabase/migrations/013_admin_support_inbox.sql",import.meta.url),"utf8"));
  await db.exec(await readFile(new URL("../../supabase/migrations/014_vendor_support_and_finance.sql",import.meta.url),"utf8"));
  for(const name of ["vendor","vendor2"])await db.query("insert into public.profiles values ($1,'vendor')",[ids[name]]);
  for(const name of ["admin","admin2"])await db.query("insert into public.profiles values ($1,'admin')",[ids[name]]);
  await db.query("insert into public.app_settings values ('message_support_admin_id',to_jsonb($1::text))",[ids.admin]);
  async function rpc({actor,side,task,peer=null,note=null,card=null,cursor_id=null,search_term=""}){
    const r=await db.query("select public.message_box($1,$2,$3,$4,$5,$6,$7,$8) as data",[actor,side,task,peer,note,card?JSON.stringify(card):null,cursor_id,search_term]);
    return r.rows[0].data;
  }
  async function support({actor,side,task,peer=null,note=null,cursor_id=null}){
    const r=await db.query("select public.vendor_support_box($1,$2,$3,$4,$5,$6) as data",[actor,side,task,peer,note,cursor_id]);
    return r.rows[0].data;
  }
  return {db,rpc,support};
}
