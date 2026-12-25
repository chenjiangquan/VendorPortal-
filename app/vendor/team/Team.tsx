"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { UserPlus } from "lucide-react";
type Member = { user_id: string; email: string; permissions: string[]; active: boolean };
export function Team({ members }: { members: Member[] }) {
  const { language, t } = useI18n(),
    zh = language === "zh";
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  function row(member?: Member) {
    return (
      <form
        key={member?.user_id ?? "invite"}
        className="flex flex-wrap items-center gap-4 border-b border-line py-5 text-sm"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget,
            fd = new FormData(form);
          const permissions = fd.getAll("permissions");
          if (!permissions.length)
            return toast.error(zh ? "请至少选择一项权限" : "Choose at least one permission");
          const payload = member
            ? { user: member.user_id, active: fd.has("active"), permissions }
            : { email: fd.get("email"), permissions };
          setBusy(true);
          try {
            const res = await fetch("/api/vendor/team", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });
            if (!res.ok) {
              if (!member && res.status === 409)
                return toast.error(
                  zh
                    ? "邀请失败，请使用未注册的邮箱。"
                    : "Invitation failed. Use an unregistered email address.",
                );
              throw Error();
            }
            if (!member) form.reset();
            toast.success(
              member ? (zh ? "权限已更新" : "Access updated") : zh ? "邀请已发送" : "Invitation sent",
            );
            router.refresh();
          } catch {
            toast.error(t("portal.unavailable"));
          } finally {
            setBusy(false);
          }
        }}
      >
        {member ? (
          <strong className="min-w-0 flex-1 basis-48 break-all">{member.email}</strong>
        ) : (
          <input
            aria-label="Email"
            type="email"
            name="email"
            required
            className="min-w-0 flex-1 basis-48 rounded-md border p-2"
            placeholder="name@example.com"
          />
        )}
        {(["products", "orders", "sales"] as const).map((key) => (
          <label className="flex items-center gap-2" key={key}>
            <input
              type="checkbox"
              name="permissions"
              value={key}
              defaultChecked={member?.permissions.includes(key)}
            />
            {t(`nav.${key}`)}
          </label>
        ))}
        {member && (
          <label className="flex items-center gap-2">
            <input type="checkbox" name="active" defaultChecked={member.active} />
            {zh ? "启用" : "Active"}
          </label>
        )}
        <button
          disabled={busy}
          className="flex items-center gap-2 rounded-md bg-[#103f27] px-4 py-2 text-white disabled:opacity-50"
        >
          {!member && <UserPlus size={16} />}
          {member ? (zh ? "保存" : "Save") : zh ? "发送邀请" : "Send invite"}
        </button>
      </form>
    );
  }
  return (
    <section className="rounded-lg border border-line bg-white p-5">
      <h2 className="text-lg font-semibold">
        {t("nav.team")} · {members.length}/20
      </h2>
      <p className="mt-2 text-sm text-stone-600">
        {zh
          ? "子账号仅可查看所选模块。请使用未注册的员工邮箱。"
          : "Read-only access to selected sections. Use a new staff email address."}
      </p>
      {members.length < 20 && row()}
      {members.map((m) => row(m))}
    </section>
  );
}
