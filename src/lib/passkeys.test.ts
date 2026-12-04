import { describe, expect, it } from "vitest";
import { deviceName } from "./passkeys";

describe("deviceName", () => {
  it("names the device from common user agents", () => {
    expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15")).toBe("Mac");
    expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1")).toBe("iPhone");
    expect(deviceName("Mozilla/5.0 (iPad; CPU OS 19_0 like Mac OS X) AppleWebKit/605.1.15")).toBe("iPad");
    expect(deviceName("Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36")).toBe("Android");
    expect(deviceName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/141.0 Safari/537.36")).toBe("Windows");
    expect(deviceName("Mozilla/5.0 (X11; CrOS x86_64 16000.0.0) AppleWebKit/537.36 Chrome/141.0 Safari/537.36")).toBe("ChromeOS");
    expect(deviceName("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/141.0 Safari/537.36")).toBe("Linux");
  });

  it("says nothing when it can't tell", () => {
    expect(deviceName(null)).toBeUndefined();
    expect(deviceName("")).toBeUndefined();
    expect(deviceName("curl/8.9")).toBeUndefined();
  });
});
