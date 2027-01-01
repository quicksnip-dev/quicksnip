import { describe, expect, it } from "vitest";
import { ensureExports } from "./snippet-code";

describe("ensureExports", () => {
  it("exports top-level declarations", () => {
    expect(ensureExports("function a() {}")).toBe("export function a() {}");
    expect(ensureExports("async function b() {}")).toBe("export async function b() {}");
    expect(ensureExports("function* generator() {}")).toBe("export function* generator() {}");
    expect(ensureExports("var x = 1;")).toBe("export var x = 1;");
    expect(ensureExports("const y = 2;")).toBe("export const y = 2;");
    expect(ensureExports("class C {}")).toBe("export class C {}");
  });

  it("leaves code that already has an export alone", () => {
    const source = "export function a() {}\nconst helper = 1;";
    expect(ensureExports(source)).toBe(source);
  });
});
