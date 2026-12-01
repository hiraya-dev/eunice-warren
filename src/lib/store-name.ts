export type StoreName = "fake" | "d1";

export const readStoreName = (value: unknown): StoreName =>
  typeof value === "string" && value.trim() === "fake" ? "fake" : "d1";
