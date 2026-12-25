export type CountdownParts = {
  complete: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
};

export function getCountdownParts(targetAt: string | number, now: number): CountdownParts {
  const target = typeof targetAt === 'number' ? targetAt : new Date(targetAt).getTime();
  const remaining = Number.isFinite(target) ? Math.max(0, target - now) : 0;
  const totalSeconds = Math.floor(remaining / 1000);
  return {
    complete: remaining === 0,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  };
}
