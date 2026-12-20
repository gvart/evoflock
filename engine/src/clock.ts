export type Clock = { now(): number };
export type FakeClock = Clock & { advance(ms: number): void };

export const systemClock: Clock = { now: () => Date.now() };

export function fakeClock(start: number): FakeClock {
  let t = start;
  return {
    now: () => t,
    advance(ms: number) {
      t += ms;
    },
  };
}
