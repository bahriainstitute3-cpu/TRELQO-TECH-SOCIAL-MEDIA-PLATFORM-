export const ADMIN_EMAILS = [
  "trelqotechcontact@gmail.com",
  "anusch2026@gmail.com",
  "bahriainstitute3@gmail.com" 
];

export const isAdmin = (email?: string | null) =>
  !!email && ADMIN_EMAILS.includes(email.toLowerCase());