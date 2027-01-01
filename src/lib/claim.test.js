import { describe, it, expect } from "vitest";
import { findRegionAt, polygonToRuns, computeClaim, indexRegions, simplifyPath } from "./claim.js";

const H = 10;
const W = 200;

describe("claim geometry", () => {
  it("rasterizes an Atlas-space square to pixel-centre runs", () => {
    const runs = polygonToRuns(
      [
        { x: 100, y: 200 },
        { x: 110, y: 200 },
        { x: 110, y: 210 },
        { x: 100, y: 210 },
      ],
      1000,
      W
    );
    // 1000 - 210 = row 790 .. 799, x 100..109 -> 10 rows of 10 px.
    expect(runs.length / 3).toBe(10);
    expect(runs.slice(0, 3)).toEqual([790, 100, 110]);
    expect(runs.slice(-3)).toEqual([799, 100, 110]);
  });

  it("finds a region by bbox and row run", () => {
    const regions = [
      { id: 1, areaPx: 8, bbox: [2, 0, 6, 2], runs: [0, 0, 4, 1, 0, 4] },
      { id: 2, areaPx: 2, bbox: [10, 0, 12, 1], runs: [0, 0, 2] },
    ];
    expect(findRegionAt(regions, 3, 0)?.id).toBe(1);
    expect(findRegionAt(regions, 3, 1)?.id).toBe(1);
    expect(findRegionAt(regions, 1, 0)).toBeNull();
    expect(findRegionAt(regions, 5, 2)).toBeNull();
    expect(findRegionAt(regions, 11, 0)?.id).toBe(2);
  });

  it("unions regions and polygons and reports exact bounds/centroid", () => {
    const regions = [
      { id: 1, bbox: [2, 0, 6, 2], runs: [0, 0, 4, 1, 0, 4] },
    ];
    const byId = indexRegions(regions);
    const claim = computeClaim(
      [
        { type: "region", id: 1 },
        {
          type: "polygon",
          points: [
            { x: 4, y: 8 },
            { x: 8, y: 8 },
            { x: 8, y: 10 },
            { x: 4, y: 10 },
          ],
        },
      ],
      byId,
      H
    );
    // Region rows 0..1 x 2..6 plus polygon rows 0..1 x 4..8 -> x 2..8.
    expect(claim.areaPx).toBe(12);
    expect(claim.bbox).toEqual([2, 0, 8, 2]);
    expect(claim.atlasBounds).toEqual({ xMin: 2, xMax: 8, yMin: 8, yMax: 10 });
    expect(claim.centroid.x).toBeCloseTo(5);
    expect(claim.centroid.y).toBeCloseTo(9);
    expect(claim.runs).toEqual([0, 2, 8, 1, 2, 8]);
  });

  it("ignores degenerate polygons and duplicate region parts", () => {
    const regions = [{ id: 1, bbox: [2, 0, 6, 2], runs: [0, 0, 4, 1, 0, 4] }];
    const byId = indexRegions(regions);
    expect(computeClaim([], byId, H).areaPx).toBe(0);
    expect(
      computeClaim(
        [
          { type: "polygon", points: [{ x: 1, y: 1 }, { x: 2, y: 2 }] },
        ],
        byId,
        H
      ).areaPx
    ).toBe(0);
    expect(
      computeClaim(
        [
          { type: "region", id: 1 },
          { type: "region", id: 1 },
        ],
        byId,
        H
      ).areaPx
    ).toBe(8);
  });

  it("simplifies a freehand stroke without moving its endpoints", () => {
    const pts = [];
    for (let i = 0; i <= 20; i++) pts.push({ x: 0, y: i * 10 });
    pts.splice(10, 0, { x: 0.2, y: 102 });
    const out = simplifyPath(pts, 2);
    expect(out.length).toBe(2);
    expect(out[0]).toEqual({ x: 0, y: 0 });
    expect(out[1]).toEqual({ x: 0, y: 200 });
    expect(simplifyPath([], 2)).toEqual([]);
  });
});
