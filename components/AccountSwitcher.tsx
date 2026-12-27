"use client";
import { useEffect, useState } from "react";
import { supabase, getAccounts, switchAccount, logoutCurrent, type SavedAccount } from "../lib/accounts";

export default function AccountSwitcher() {
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [currentId, setCurrentId] = useState<string>();

  useEffect(() => {
    const load = () => setAccounts(getAccounts());
    load();
    window.addEventListener("accounts-changed", load);
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setCurrentId(s?.user.id));
    return () => {
      window.removeEventListener("accounts-changed", load);
      data.subscription.unsubscribe();
    };
  }, []);

  const current = accounts.find((a) => a.id === currentId);

  return (
    <>
      <button onClick={() => setOpen(true)} className="font-bold">
        {current?.name ?? "Accounts"} ▾
      </button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center" onClick={() => setOpen(false)}>
          <div className="w-full max-w-sm rounded-t-2xl bg-[#161616] p-4 text-white sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <h2 className="mb-3 text-center font-bold">Switch account</h2>
            {accounts.map((a) => (
              <button
                key={a.id}
                onClick={() => (a.id === currentId ? setOpen(false) : switchAccount(a))}
                className="flex w-full items-center gap-3 rounded-lg p-3 text-left hover:bg-white/5"
              >
                {a.avatar ? (
                  <img src={a.avatar} alt="" className="h-11 w-11 rounded-full object-cover" />
                ) : (
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#D4AF37] font-bold text-black">
                    {a.name[0].toUpperCase()}
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{a.name}</span>
                  <span className="block truncate text-xs text-white/60">{a.email}</span>
                </span>
                {a.id === currentId && <span className="text-[#D4AF37]">✓</span>}
              </button>
            ))}
            <a href="/login" className="block rounded-lg p-3 font-semibold text-[#D4AF37]">+ Add account</a>
            <button onClick={logoutCurrent} className="w-full rounded-lg p-3 text-left text-red-400">Log out</button>
          </div>
        </div>
      )}
    </>
  );
}
