import { describe, it, expect } from "vitest";
import { homedir, userInfo } from "node:os";
import { realmemoryHome } from "../src/service/paths";

describe("test isolation", () => {
  it("never resolves the default store or settings to the developer's own home", () => {
    expect(homedir()).toBe(process.env.REALMEMORY_TEST_HOME);
    expect(homedir()).not.toBe(userInfo().homedir);
    expect(realmemoryHome().startsWith(homedir())).toBe(true);
  });
});
