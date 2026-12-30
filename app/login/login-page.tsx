"use client";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/accounts";

const field = "w-full rounded-lg border border-[#D4AF37]/40 bg-transparent p-3 text-white";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEmail(new URLSearchParams(window.location.search).get("email") ?? "");
  }, []);

  const login = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) return setMsg("Email ya password ghalat hai. Password bhool gaye to neeche dabayein.");
    window.location.href = "/";
  };

  const forgot = async () => {
    if (!email.trim()) return setMsg("Pehle apna email likhein.");
    setBusy(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    setMsg(error ? error.message : "Agar account hai to recovery link email par aa jayega.");
  };

  const google = async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin, queryParams: { prompt: "select_account" } },
    });
    if (error) setMsg(error.message);
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0A0A0A] p-6 text-white">
      <form onSubmit={login} className="w-full max-w-sm space-y-4">
        <h1 className="text-2xl font-bold">Login to Qlipzagram</h1>
        <input className={field} type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className={field} type="password" required placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button type="button" onClick={forgot} disabled={busy} className="block text-sm text-[#D4AF37]">
          Forgot password?
        </button>
        <button disabled={busy} className="w-full rounded-lg bg-[#D4AF37] py-3 font-bold text-black disabled:opacity-60">
          Login
        </button>
        <button type="button" onClick={google} className="w-full rounded-lg bg-white py-3 font-semibold text-black">
          Continue with Google
        </button>
        {msg && <p role="status" className="text-sm">{msg}</p>}
      </form>
    </main>
  );
}
