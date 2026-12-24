"use client";

import { Suspense, useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { LanguageSelect } from "@/components/layout/LanguageSelect";
import { LanguageProvider, useI18n } from "@/lib/i18n";
import smallPhoto from "./vendor-login-760.avif";
import largePhoto from "./vendor-login-1122.avif";

export default function LoginPage() {
  return <LanguageProvider><LoginForm /></LanguageProvider>;
}

// Only the account notice depends on the query string during rendering.
function AccountNotice() {
  const { t } = useI18n();
  const search = useSearchParams();
  return search.get("suspended") && <div role="alert" className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-700">{t("login.suspended")}</div>;
}

function LoginForm() {
  const { t } = useI18n();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // The static form can be filled before hydration, but submission requires JS.
  useEffect(() => setReady(true), []);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const credentials = {
      email: String(formData.get("email")),
      password: String(formData.get("password"))
    };
    setLoading(true);
    const result = await signIn(credentials)
      .catch(() => ({ ok: false as const, error: "Network error" }))
      .finally(() => setLoading(false));
    if (!result.ok) {
      toast.error(t(loginErrorKey(result.error)));
      return;
    }
    if (formData.has("rememberPassword")) {
      void savePassword(credentials);
    }
    toast.success(t("login.success"));
    const search = new URLSearchParams(window.location.search);
    const support=search.get("supportInbox");
    const contact=support||search.get("inbox");
    router.push(contact && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(contact) ? (support?"/admin":"/vendor")+"/messages?contact="+contact : "/dashboard");
  }

  const inputStyle = "focus-ring h-12 w-full rounded-md border border-stone-300 bg-white px-4 placeholder:text-stone-500 xl:h-14";
  return (
    <main className="grid min-h-dvh grid-rows-[auto_auto_1fr_auto] bg-white text-stone-900 md:grid-cols-[46%_54%] md:grid-rows-[auto_1fr_auto] lg:grid-cols-[52%_48%]">
      <picture className="relative row-start-2 h-[clamp(7rem,21svh,14rem)] bg-[#41462b] md:col-start-1 md:row-span-3 md:row-start-1 md:h-auto">
        <source type="image/avif" media="(max-width: 767px)" srcSet={smallPhoto.src} />
        <source type="image/avif" srcSet={largePhoto.src} />
        <Image src="/images/vendor-login.webp" alt="" fill unoptimized loading="eager" fetchPriority="low" className="object-cover object-[50%_48%] md:object-center" />
      </picture>
      <header className="z-10 col-start-1 row-start-1 flex items-center justify-between gap-2 px-4 py-3 md:col-end-3 md:items-start md:py-6 md:pl-[4%] md:pr-6">
        <div className="flex items-center gap-2 text-sm font-medium leading-tight text-[#103f27] md:gap-3 md:text-xl md:font-normal md:text-white lg:gap-4 lg:text-2xl xl:text-3xl">
          <span className="grid size-9 shrink-0 place-items-center bg-[#103f27] font-bold text-white md:size-12 md:bg-white md:text-[#103f27] lg:size-14 xl:size-16 xl:text-2xl">DSH</span>
          <span className="md:drop-shadow-md">Direct Source Home</span>
        </div>
        <LanguageSelect variant="login" />
      </header>
      <div className="flex items-center px-6 py-8 md:col-start-2 md:row-start-2 md:px-[10%]">
        <form method="post" onSubmit={login} className="mx-auto w-full max-w-[34rem]">
          <p className="text-sm font-bold uppercase text-[#103f27] xl:text-lg">{t("login.portal")}</p>
          <h1 className="mt-2 font-serif text-[2.5rem] leading-tight max-[360px]:text-[2rem] lg:text-5xl xl:text-7xl">{t("login.welcome")}</h1>
          <p className="mt-2 text-base text-stone-600 xl:mt-3 xl:text-xl">{t("login.intro")}</p>
          <Suspense fallback={null}><AccountNotice /></Suspense>
          <div className="mt-6 space-y-5 lg:mt-9 lg:space-y-7">
            <label className="block">
              <span className="mb-2 block font-semibold">{t("login.email")}</span>
              <input name="email" type="email" autoComplete="username" placeholder="name@company.com" required className={inputStyle} />
            </label>
            <div>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-1">
                <label htmlFor="password" className="font-semibold">{t("login.password")}</label>
                <Link href="/forgot-password" prefetch={false} className="text-sm font-semibold text-[#103f27] hover:underline">{t("login.forgot")}</Link>
              </div>
              <div className="relative">
                <input id="password" name="password" autoComplete="current-password" placeholder={t("login.placeholder")} type={showPassword ? "text" : "password"} required className={`${inputStyle} pr-14`} />
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-md text-stone-500 hover:text-stone-900"
                  aria-label={showPassword ? t("login.hide") : t("login.show")}
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
              <label className="mt-4 flex w-fit cursor-pointer items-center gap-2 text-sm font-medium">
                <input type="checkbox" name="rememberPassword" disabled={loading} className="focus-ring size-4 accent-[#103f27]" />
                {t("login.rememberPassword")}
              </label>
            </div>
          </div>
          <button type="submit" disabled={!ready || loading} className="mt-6 flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-[#103f27] px-4 py-3 text-white hover:bg-[#0a301c] disabled:opacity-60 lg:mt-8 xl:min-h-14">
            <span className="text-lg font-semibold">{loading ? t("login.busy") : t("login.signIn")}</span>
            {!loading && <ArrowRight aria-hidden size={21} />}
          </button>
          <p className="mt-5 text-center text-sm text-stone-600 xl:mt-6 xl:text-base">
            {t("login.help")} <a className="font-medium text-[#103f27] underline underline-offset-2" href="https://wa.me/447521530350" target="_blank" rel="noopener noreferrer">{t("login.support")}</a>
          </p>
        </form>
      </div>
      <footer className="px-4 pb-6 text-center text-sm text-stone-500 md:col-start-2 md:row-start-3 md:pb-10 md:pt-6">&copy; Direct Source Home</footer>
    </main>
  );
}

async function savePassword({ email, password }: { email: string; password: string }) {
  const { PasswordCredential } = window as Window & {
    PasswordCredential?: new (data: { id: string; password: string }) => Credential;
  };
  if (!PasswordCredential || !navigator.credentials?.store) return;
  try {
    await navigator.credentials.store(new PasswordCredential({ id: email, password }));
  } catch {
    // Declining a browser save prompt must not interrupt sign-in.
  }
}

function loginErrorKey(message: string) {
  if (/invalid login credentials|valid email and password/i.test(message)) return "login.invalid";
  if (/email not confirmed/i.test(message)) return "login.unconfirmed";
  if (/too many|rate limit/i.test(message)) return "login.rateLimit";
  if (/fetch|network|timed out|connection/i.test(message)) return "login.network";
  return "login.failed";
}

async function signIn(credentials: { email: string; password: string }) {
  const serverResult = await signInWithServerRoute(credentials);
  if (serverResult.ok) {
    return serverResult;
  }

  if (!serverResult.shouldFallback) {
    return serverResult;
  }

  const browserResult = await signInWithBrowserClient(credentials);
  if (browserResult.ok) {
    return browserResult;
  }

  return {
    ok: false as const,
    error: browserResult.error || serverResult.error || "Login failed. Please check your connection and try again."
  };
}

async function signInWithServerRoute(credentials: { email: string; password: string }) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 10000);

  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify(credentials)
    });
    const json = await response.json().catch(() => ({}));

    if (response.ok) {
      return { ok: true as const };
    }

    return {
      ok: false as const,
      shouldFallback: response.status === 504,
      error: json?.error ?? "Login failed. Please check your connection and try again."
    };
  } catch (error) {
    const isAbort = error instanceof Error && error.name === "AbortError";
    return {
      ok: false as const,
      shouldFallback: true,
      error: isAbort ? "Login request timed out. Trying another login route..." : "Login request failed. Trying another login route..."
    };
  } finally {
    window.clearTimeout(timeout);
  }
}

async function signInWithBrowserClient(credentials: { email: string; password: string }) {
  const { createClient } = await import("@/lib/supabase/client");
  const supabase = createClient();
  const { error } = await supabase.auth.signInWithPassword(credentials);
  if (error) {
    return {
      ok: false as const,
      error: error.message || "Could not sign in."
    };
  }
  return { ok: true as const };
}
