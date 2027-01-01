/** Returns a new object with only the given keys. */
export function pick<T extends object, K extends keyof T>(obj: T, keys: readonly K[]): Pick<T, K> {
  const result = {} as Pick<T, K>;
  for (const key of keys) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      // defineProperty keeps keys like "__proto__" as own data properties instead of changing the prototype.
      Object.defineProperty(result, key, { value: obj[key], enumerable: true, writable: true, configurable: true });
    }
  }
  return result;
}
