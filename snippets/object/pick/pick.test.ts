import { expect, it } from "vitest";
import { pick } from "./pick";

it("keeps only the requested keys", () => {
  const user = { id: 1, name: "Ada", password: "secret" };
  expect(pick(user, ["id", "name"])).toEqual({ id: 1, name: "Ada" });
});

it("skips keys that are not present", () => {
  const obj: { a: number; b?: number } = { a: 1 };
  expect(pick(obj, ["a", "b"])).toEqual({ a: 1 });
});

it("keeps an own __proto__ key without changing the prototype", () => {
  const obj = { ["__proto__"]: 1, id: 2 };
  const picked = pick(obj, ["__proto__"]);
  expect(Object.prototype.hasOwnProperty.call(picked, "__proto__")).toBe(true);
  expect(picked["__proto__"]).toBe(1);
  expect(Object.getPrototypeOf(picked)).toBe(Object.prototype);
});
