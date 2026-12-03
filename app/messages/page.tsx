import { BuyerAccess, Inbox } from "@/components/messages/Inbox";
import { buyerSession, handlePattern } from "@/lib/messaging";
import { z } from "zod";

export default async function BuyerInbox({searchParams}:{searchParams:Promise<{product?:string;contact?:string;expired?:string}>}) {
  const {product,expired,contact:raw}=await searchParams;
  const contact=z.uuid().safeParse(raw).data;
  const handle=product && handlePattern.test(product) ? product : undefined;
  const {data:{user}}=await (await buyerSession()).auth.getUser();
  return <main className="mx-auto max-w-6xl px-4 py-6">
    <header className="mb-5"><p className="text-sm font-medium text-emerald-800">Direct Source Home</p><h1 className="text-2xl font-semibold">My messages</h1></header>
    {user?.email_confirmed_at?<Inbox side="buyer" product={handle} contact={contact}/>:<BuyerAccess product={handle} contact={contact} expired={!!expired}/>}
  </main>;
}
