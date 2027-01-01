import {describe,it,expect} from "vitest";
import {distanceInKm} from "./pricing";

describe("route distance calculation",()=>{
  it("returns zero for identical coordinates",()=>{
    expect(distanceInKm(6.5244,3.3792,6.5244,3.3792)).toBe(0);
  });
  it("is symmetric for two points",()=>{
    const forward=distanceInKm(6.5244,3.3792,7.3775,3.9470);
    const reverse=distanceInKm(7.3775,3.9470,6.5244,3.3792);
    expect(forward).toBeGreaterThan(0);
    expect(Math.abs(forward-reverse)).toBeLessThan(0.000001);
  });
});
