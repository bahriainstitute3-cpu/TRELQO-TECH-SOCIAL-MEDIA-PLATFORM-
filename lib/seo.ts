// Apna asli domain NEXT_PUBLIC_APP_URL mein set karein (hosting ke environment variables mein).
export const siteUrl = (process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000').replace(/\/$/, '');
export const siteName = 'Qlipzagram';
