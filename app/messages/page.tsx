import { BuyerAccess, Inbox } from "@/components/messages/Inbox";
import { buyerSession, handlePattern } from "@/lib/messaging";
import { z } from "zod";
import { notFound } from "next/navigation";

export default async function BuyerInbox({searchParams}:{searchParams:Promise<{product?:string;contact?:string;expired?:string;view?:string}>}) {
  const {product,expired,contact:raw,view}=await searchParams;
  const contact=z.uuid().safeParse(raw).data;
  const handle=product && handlePattern.test(product) ? product : undefined;
  const single=view==="brand";
  const replyNotice=single&&process.env.MESSAGE_RESEND_API_KEY&&process.env.MESSAGE_EMAIL_FROM
    ? "We’ll email you when this brand replies, at most once a day for this conversation." : undefined;
  if(single&&!handle)notFound();
  const {data:{user}}=await (await buyerSession()).auth.getUser();
  return <main className={single?"flex h-dvh min-h-0 flex-col bg-white":"mx-auto max-w-6xl px-4 py-6"}>
    {!single&&<header className="mb-5"><p className="text-sm font-medium text-emerald-800">Direct Source Home</p><h1 className="text-2xl font-semibold">My messages</h1></header>}
    {user?.email_confirmed_at?<><Inbox side="buyer" product={handle} contact={single?undefined:contact} single={single}/>
      {replyNotice&&<p className="shrink-0 px-4 pb-3 text-xs text-slate-600">{replyNotice}</p>}</>:
      <BuyerAccess product={handle} contact={single?undefined:contact} expired={!!expired} single={single} replyNotice={replyNotice}/>}
  </main>;
}
