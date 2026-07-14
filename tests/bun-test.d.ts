declare module "bun:test" {
  interface Matchers {
    toBe(expected: unknown): void;
    toContain(expected: unknown): void;
    toEqual(expected: unknown): void;
    toHaveLength(expected: number): void;
    toThrow(expected?: unknown): void;
  }

  export function afterAll(callback: () => unknown | Promise<unknown>): void;
  export function beforeAll(callback: () => unknown | Promise<unknown>): void;
  export function describe(name: string, callback: () => void): void;
  export function expect(actual: unknown, message?: string): Matchers;
  export function test(
    name: string,
    callback: () => unknown | Promise<unknown>,
    timeout?: number,
  ): void;
}
