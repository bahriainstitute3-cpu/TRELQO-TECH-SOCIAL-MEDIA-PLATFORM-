import { createClient, type Session } from "@supabase/supabase-js";

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } }
);

export type SavedAccount = {
  id: string;
  email: string;
  name: string;
  avatar?: string;
  access_token: string;
  refresh_token: string;
};

const KEY = "trelqo_accounts";

export function getAccounts(): SavedAccount[] {
  if (typeof window === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

function write(list: SavedAccount[]) {
  localStorage.setItem(KEY, JSON.stringify(list));
  window.dispatchEvent(new Event("accounts-changed"));
}

function save(s: Session) {
  const meta = s.user.user_metadata;
  const account: SavedAccount = {
    id: s.user.id,
    email: s.user.email ?? "",
    name: meta.full_name || meta.username || s.user.email?.split("@")[0] || "User",
    avatar: meta.avatar_url,
    access_token: s.access_token,
    refresh_token: s.refresh_token,
  };
  const list = getAccounts();
  const i = list.findIndex((a) => a.id === account.id);
  if (i >= 0) list[i] = account;
  else list.push(account);
  write(list);
}

// Har login aur token refresh par saved account taaza hota hai
if (typeof window !== "undefined") {
  supabase.auth.onAuthStateChange((_event, session) => {
    if (session) save(session);
  });
}

export async function switchAccount(a: SavedAccount) {
  const { error } = await supabase.auth.setSession({
    access_token: a.access_token,
    refresh_token: a.refresh_token,
  });
  if (error) {
    write(getAccounts().filter((x) => x.id !== a.id));
    window.location.href = "/login?email=" + encodeURIComponent(a.email);
    return;
  }
  window.location.href = "/";
}

export async function logoutCurrent() {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  await supabase.auth.signOut({ scope: "local" });
  write(getAccounts().filter((a) => a.id !== id));
  const next = getAccounts()[0];
  if (next) await switchAccount(next);
  else window.location.href = "/login";
}
