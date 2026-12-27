"use client";
import { useEffect, useState } from "react";
import { supabase } from "../../lib/accounts";

const field = "w-full rounded-lg border border-[#D4AF37]/40 bg-transparent p-3 text-white";

export default function ResetPasswordPage() {
  const [state, setState] = useState<"checking" | "ready" | "expired">("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    const failed = (window.location.search + window.location.hash).includes("error");
    supabase.auth.getSession().then(({ data }) => setState(!failed && data.session ? "ready" : "expired"));
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirm) return setMsg("Dono passwords same nahi hain.");
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return setMsg(error.message);
    window.location.href = "/";
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0A0A0A] p-6 text-white">
      {state === "checking" && <p>Link check ho raha hai...</p>}
      {state === "expired" && (
        <p>Link expire ya ghalat hai. <a href="/login" className="text-[#D4AF37] underline">Naya link mangwayein</a></p>
      )}
      {state === "ready" && (
        <form onSubmit={save} className="w-full max-w-sm space-y-4">
          <h1 className="text-2xl font-bold">Naya password</h1>
          <input className={field} type="password" required minLength={8} placeholder="Naya password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <input className={field} type="password" required minLength={8} placeholder="Dobara likhein" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          <button className="w-full rounded-lg bg-[#D4AF37] py-3 font-bold text-black">Save password</button>
          {msg && <p role="status" className="text-sm">{msg}</p>}
        </form>
      )}
    </main>
  );
}
