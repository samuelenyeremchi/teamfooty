import { describe, it, expect, afterEach } from "vitest"
import { launchGate, isOpenForBusiness } from "./launch-gate"
import { LAUNCH_AT } from "./utils"

const before = new Date(LAUNCH_AT.getTime() - 1000)
const after = new Date(LAUNCH_AT.getTime() + 1000)

afterEach(() => {
  delete process.env.LAUNCH_GATE_BYPASS
})

describe("launchGate", () => {
  it("refuses before the launch moment", () => {
    const gate = launchGate(before)
    expect(gate).not.toBeNull()
    expect(gate?.code).toBe("PRE_LAUNCH")
    expect(gate?.opensAt).toBe(LAUNCH_AT.toISOString())
  })

  it("opens exactly at the launch moment, not a second later", () => {
    expect(launchGate(LAUNCH_AT)).toBeNull()
    expect(launchGate(after)).toBeNull()
  })

  it("stays shut for a bypass value that isn't exactly 1", () => {
    // A truthy-string check here would open the doors on
    // LAUNCH_GATE_BYPASS=0 or ="false", which is how a bypass meant
    // for staging ends up live in production.
    for (const v of ["0", "false", "", "true", "yes"]) {
      process.env.LAUNCH_GATE_BYPASS = v
      expect(isOpenForBusiness(before), `bypass=${JSON.stringify(v)}`).toBe(v === "1" ? true : false)
    }
  })

  it("opens on an explicit bypass", () => {
    process.env.LAUNCH_GATE_BYPASS = "1"
    expect(isOpenForBusiness(before)).toBe(true)
    expect(launchGate(before)).toBeNull()
  })
})
