// Text with a limit. Whoever wrote too much is told by how much: "too big: expected string to have <=1000 characters" makes a model guess again and again.
import { z } from "zod";

export const atMost = (max: number) => z.string().max(max, { error: (i) => { const n = typeof i.input === "string" ? i.input.length : 0; return `${n} characters, ${n - max} too many (at most ${max})`; } });
