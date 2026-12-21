import { describe, expect, it } from "vitest";
import { moveIdOrder, toggleSelection } from "./productSelectorUtils";

describe("lógica de selección de ProductSelector", () => {
  it("selección múltiple agrega y quita sin duplicados", () => {
    let ids: string[] = [];
    ids = toggleSelection(ids, "a", true);
    ids = toggleSelection(ids, "b", true);
    ids = toggleSelection(ids, "a", true);
    expect(ids).toEqual(["b"]);
  });
  it("selección individual reemplaza la selección previa", () => {
    expect(toggleSelection(["a", "b"], "c", false)).toEqual(["c"]);
  });
  it("reordena preservando el resto de referencias", () => {
    expect(moveIdOrder(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"]);
    expect(moveIdOrder(["a", "b", "c"], "a", -1)).toEqual(["a", "b", "c"]);
    expect(moveIdOrder(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"]);
    expect(moveIdOrder(["a", "b", "c"], "inexistente", 1)).toEqual(["a", "b", "c"]);
  });
});
